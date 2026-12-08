import { db } from '../../server/db.js'
import { safeJson } from '../../server/middleware/auth.js' // reuse safeJson for json parsing

/**
 * Load scoring weights from settings table (JSON string). Fallback to defaults.
 */
function loadWeights() {
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'recommendation_weights'`).get()
  if (row && row.value) {
    try {
      return JSON.parse(row.value)
    } catch (_) {
      // ignore malformed JSON
    }
  }
  // defaults
  return {
    buyer: {
      skill_match: 0.35,
      relevance: 0.25,
      rating: 0.15,
      experience: 0.15,
      budget: 0.10,
    },
    seller: {
      skill_match: 0.40,
      description: 0.20,
      budget: 0.15,
      experience: 0.10,
      category: 0.10,
      freshness: 0.05,
    },
  }
}

/** Utility: Jaccard similarity between two arrays */
function jaccard(a, b) {
  const setA = new Set(a)
  const setB = new Set(b)
  const intersection = new Set([...setA].filter((x) => setB.has(x)))
  const union = new Set([...setA, ...setB])
  return union.size ? intersection.size / union.size : 0
}

/**
 * Score a freelancer for a given buyer (userId).
 * Returns a score between 0 and 1.
 */
function scoreFreelancer(buyer, freelancer) {
  const weights = loadWeights().buyer
  // 1. Skill & category match – compare buyer's recent project categories/skills with freelancer skills
  const buyerSkills = safeJson(buyer.skills_json, [])
  const freelancerSkills = safeJson(freelancer.skills_json, [])
  const skillScore = jaccard(buyerSkills, freelancerSkills)

  // 2. Relevance – using gig count & completed orders (simple proxy)
  const completedOrders = db.prepare(`SELECT COUNT(*) as cnt FROM orders WHERE freelancer_id = ? AND status = 'completed'`).get(freelancer.id).cnt
  const relevanceScore = Math.min(completedOrders / 20, 1) // normalize assuming 20+ orders = max

  // 3. Rating
  const ratingScore = Math.min(freelancer.rating / 5, 1)

  // 4. Experience – number of gigs + years (approx via created_at)
  const gigCount = db.prepare(`SELECT COUNT(*) as cnt FROM gigs WHERE seller_id = ?`).get(freelancer.id).cnt
  const experienceScore = Math.min(gigCount / 30, 1)

  // 5. Budget compatibility – average gig price vs buyer's average budget (if we have)
  const avgPrice = db.prepare(`SELECT AVG(price) as avg FROM gigs WHERE seller_id = ?`).get(freelancer.id).avg || 0
  const buyerBudget = buyer.budget_preference || 0 // custom field could be added later
  const budgetScore = buyerBudget && avgPrice ? 1 - Math.abs(avgPrice - buyerBudget) / Math.max(avgPrice, buyerBudget) : 0.5

  const score =
    weights.skill_match * skillScore +
    weights.relevance * relevanceScore +
    weights.rating * ratingScore +
    (weights.experience || 0) * experienceScore +
    (weights.budget || 0) * budgetScore
  return Math.max(0, Math.min(1, score))
}

/**
 * Get buyer recommendations – freelancers, gigs.
 */
export async function getBuyerRecommendations(userId, { page = 1, limit = 10 } = {}) {
  const buyer = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  if (!buyer) throw new Error('User not found')

  // 1. Freelancers
  const freelancers = db.prepare(`SELECT * FROM users WHERE role = 'freelancer' AND id != ? AND availability = 'available'`).all(buyer.id)
  const scoredFreelancers = freelancers.map((f) => ({
    ...f,
    score: scoreFreelancer(buyer, f),
  }))
  scoredFreelancers.sort((a, b) => b.score - a.score)
  const freelancerPage = scoredFreelancers.slice((page - 1) * limit, page * limit)

  // 2. Gigs – simple relevance based on matching tags/skills
  const buyerSkills = safeJson(buyer.skills_json, [])
  const gigs = db.prepare(`SELECT g.*, u.name as seller_name, u.avatar_url as seller_avatar FROM gigs g JOIN users u ON u.id = g.seller_id WHERE g.status = 'active'`).all()
  const scoredGigs = gigs.map((g) => {
    const gigTags = safeJson(g.tags_json, [])
    const tagScore = jaccard(buyerSkills, gigTags)
    const ratingScore = Math.min(g.rating / 5, 1)
    const weights = loadWeights().buyer
    const score = (weights.skill_match || 0) * tagScore + (weights.rating || 0) * ratingScore
    return { ...g, seller_name: g.seller_name, seller_avatar: g.seller_avatar, score }
  })
  scoredGigs.sort((a, b) => b.score - a.score)
  const gigPage = scoredGigs.slice((page - 1) * limit, page * limit)

  // Explanations generator
  const explainFreelancer = (f) => {
    const explanations = []
    const weights = loadWeights().buyer
    const skillScore = jaccard(safeJson(buyer.skills_json, []), safeJson(f.skills_json, []))
    explanations.push(`Skill match ${(skillScore * 100).toFixed(0)}%`)
    explanations.push(`Rating ${f.rating.toFixed(1)}`)
    return explanations
  }

  const explainGig = (g) => {
    const weights = loadWeights().buyer
    const tagScore = jaccard(safeJson(buyer.skills_json, []), safeJson(g.tags_json, []))
    return [`Tag relevance ${(tagScore * 100).toFixed(0)}%`]
  }

  return {
    freelancers: freelancerPage.map((f) => ({
      id: f.id,
      name: f.name,
      avatar_url: f.avatar_url,
      title: f.title,
      skills: safeJson(f.skills_json, []),
      rating: f.rating,
      review_count: f.review_count,
      completed_orders: db.prepare('SELECT COUNT(*) as cnt FROM orders WHERE freelancer_id = ? AND status = "completed"').get(f.id).cnt,
      starting_price: db.prepare('SELECT MIN(price) as min FROM gigs WHERE seller_id = ?').get(f.id).min || 0,
      explanation: explainFreelancer(f),
    })),
    gigs: gigPage.map((g) => ({
      id: g.id,
      title: g.title,
      thumbnail: g.cover_image,
      freelancer_name: g.seller_name,
      freelancer_avatar: g.seller_avatar,
      price: g.price,
      rating: g.rating,
      category: g.category,
      explanation: explainGig(g),
    })),
    page,
    limit,
  }
}

/** Score a project for a seller */
function scoreProject(seller, project) {
  const weights = loadWeights().seller
  const sellerSkills = safeJson(seller.skills_json, [])
  const projectSkills = safeJson(project.skills_json, [])
  const skillScore = jaccard(sellerSkills, projectSkills)

  const descScore = project.title.toLowerCase().includes(seller.title?.toLowerCase() || '') ? 1 : 0
  const budgetScore = 1 // simple – assume budget compatible; could be refined
  const experienceScore = seller.experience_level === project.experience_level ? 1 : 0
  const categoryScore = project.category === seller.title ? 1 : 0 // placeholder
  const freshnessScore = 1 - Math.min((Date.now() - new Date(project.created_at).getTime()) / (30 * 24 * 60 * 60 * 1000), 1) // newer = higher

  const score =
    (weights.skill_match || 0) * skillScore +
    (weights.description || 0) * descScore +
    (weights.budget || 0) * budgetScore +
    (weights.experience || 0) * experienceScore +
    (weights.category || 0) * categoryScore +
    (weights.freshness || 0) * freshnessScore
  return Math.max(0, Math.min(1, score))
}

export async function getSellerRecommendations(userId, { page = 1, limit = 10 } = {}) {
  const seller = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  if (!seller) throw new Error('User not found')

  const projects = db.prepare(`SELECT p.*, u.name as client_name FROM projects p JOIN users u ON u.id = p.client_id WHERE p.status = 'open'`).all()
  const scored = projects.map((p) => ({ ...p, score: scoreProject(seller, p) }))
  scored.sort((a, b) => b.score - a.score)
  const pageItems = scored.slice((page - 1) * limit, page * limit)

  const explainProject = (p) => {
    const explanations = []
    const sellerSkills = safeJson(seller.skills_json, [])
    const projectSkills = safeJson(p.skills_json, [])
    const skillScore = jaccard(sellerSkills, projectSkills)
    explanations.push(`Skill match ${(skillScore * 100).toFixed(0)}%`)
    return explanations
  }

  return {
    projects: pageItems.map((p) => ({
      id: p.id,
      title: p.title,
      client_name: p.client_name,
      description: p.description,
      required_skills: safeJson(p.skills_json, []),
      budget_range: `${p.budget_min} - ${p.budget_max}`,
      deadline: p.deadline,
      explanation: explainProject(p),
    })),
    page,
    limit,
  }
}
