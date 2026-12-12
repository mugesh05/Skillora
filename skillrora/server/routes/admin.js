import { Router } from 'express'
import { db } from '../db.js'
import { requireAuth, requireRole, safeJson, sanitizeUser } from '../middleware/auth.js'
import { escrowMode } from '../services/blockchainVerifier.js'

const router = Router()

// All admin routes require 'admin' role
router.use(requireAuth, requireRole('admin'))

router.get('/stats', (_req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) as c FROM users').get().c
  const totalFreelancers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'freelancer'").get().c
  const totalClients = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'client'").get().c
  const activeGigs = db.prepare("SELECT COUNT(*) as c FROM gigs WHERE status = 'active'").get().c
  const openProjects = db.prepare("SELECT COUNT(*) as c FROM projects WHERE status = 'open'").get().c
  const totalOrders = db.prepare('SELECT COUNT(*) as c FROM orders').get().c
  const inEscrowOrders = db.prepare("SELECT COUNT(*) as c FROM orders WHERE escrow_status = 'in_escrow'").get().c
  const activeDisputes = db.prepare("SELECT COUNT(*) as c FROM disputes WHERE status IN ('open', 'under_review')").get().c
  
  // Volume locked in escrow
  const escrowVolume = db.prepare(`
    SELECT currency, COALESCE(SUM(amount), 0) as total
    FROM orders
    WHERE escrow_status IN ('in_escrow', 'work_delivered', 'disputed')
    GROUP BY currency
  `).all()

  // Total fees collected
  const feesCollected = db.prepare(`
    SELECT crypto_currency as currency, COALESCE(SUM(platform_fee), 0) as total
    FROM payments
    WHERE status = 'verified_paid'
    GROUP BY crypto_currency
  `).all()

  res.json({
    totalUsers,
    totalFreelancers,
    totalClients,
    activeGigs,
    openProjects,
    totalOrders,
    inEscrowOrders,
    activeDisputes,
    escrowVolume,
    feesCollected,
  })
})

router.get('/users', (_req, res) => {
  const items = db.prepare(`
    SELECT id, name, email, role, secondary_role, wallet_address, wallet_network, location, rating, review_count, created_at
    FROM users
    ORDER BY id ASC
  `).all()
  res.json({ items })
})

router.put('/users/:id/role', (req, res) => {
  const { role } = req.body || {}
  if (!['client', 'freelancer', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role specified.' })
  }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, Number(req.params.id))
  res.json({ ok: true, role })
})

router.get('/disputes', (_req, res) => {
  const items = db.prepare(`
    SELECT d.*, o.order_code, o.title as order_title, o.amount, o.currency, o.crypto_network,
           o.escrow_status, o.escrow_tx_hash, o.client_id, o.freelancer_id,
           u_init.name as initiator_name,
           u_client.name as client_name, u_client.wallet_address as client_wallet,
           u_free.name as freelancer_name, u_free.wallet_address as freelancer_wallet
    FROM disputes d
    JOIN orders o ON o.id = d.order_id
    JOIN users u_init ON u_init.id = d.initiator_id
    JOIN users u_client ON u_client.id = o.client_id
    JOIN users u_free ON u_free.id = o.freelancer_id
    ORDER BY d.created_at DESC
  `).all().map((row) => ({
    ...row,
    evidence: safeJson(row.evidence_json, []),
  }))
  res.json({ items })
})

router.put('/disputes/:id/resolve', (req, res) => {
  if (escrowMode() !== 'simulated') {
    return res.status(503).json({ error: 'Dispute settlement is disabled until a reviewed escrow settlement flow is available. No payment state was changed.' })
  }
  const { resolution, admin_notes = '' } = req.body || {}
  if (!['release_to_freelancer', 'refund_to_client'].includes(resolution)) {
    return res.status(400).json({ error: 'Valid resolution action is required.' })
  }

  const dispute = db.prepare('SELECT * FROM disputes WHERE id = ?').get(Number(req.params.id))
  if (!dispute) return res.status(404).json({ error: 'Dispute not found.' })

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(dispute.order_id)
  if (!order) return res.status(404).json({ error: 'Associated order not found.' })

  const newStatus = resolution === 'release_to_freelancer' ? 'resolved_released' : 'resolved_refunded'
  const newEscrow = resolution === 'release_to_freelancer' ? 'approved_released' : 'refunded'
  const newOrder = resolution === 'release_to_freelancer' ? 'completed' : 'cancelled'
  const newPayStatus = resolution === 'release_to_freelancer' ? 'verified_paid' : 'refunded'

  db.prepare(`
    UPDATE disputes
    SET status = ?, admin_notes = ?, resolved_by = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(newStatus, admin_notes, req.user.id, dispute.id)

  db.prepare('UPDATE orders SET status = ?, escrow_status = ? WHERE id = ?').run(newOrder, newEscrow, order.id)
  db.prepare('UPDATE payments SET status = ? WHERE order_id = ?').run(newPayStatus, order.id)

  const bodyMsg = `Dispute on order #${order.order_code} was recorded in simulated mode. No funds were transferred or refunded.`

  db.prepare('INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?)').run(order.client_id, 'escrow', 'Dispute Resolved', bodyMsg, '/orders')
  db.prepare('INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?)').run(order.freelancer_id, 'escrow', 'Dispute Resolved', bodyMsg, '/orders')

  res.json({ ok: true, status: newStatus, escrow_status: newEscrow })
})

router.get('/orders', (_req, res) => {
  const items = db.prepare(`
    SELECT o.*, c.name as client_name, f.name as freelancer_name
    FROM orders o
    JOIN users c ON c.id = o.client_id
    JOIN users f ON f.id = o.freelancer_id
    ORDER BY o.created_at DESC LIMIT 50
  `).all()
  res.json({ items })
})

router.get('/transactions', (_req, res) => {
  const items = db.prepare(`
    SELECT p.*, o.order_code, payer.name as payer_name, payee.name as payee_name
    FROM payments p
    LEFT JOIN orders o ON o.id = p.order_id
    JOIN users payer ON payer.id = p.payer_id
    JOIN users payee ON payee.id = p.payee_id
    ORDER BY p.created_at DESC LIMIT 50
  `).all()
  res.json({ items })
})

// ─── Admin: Review Moderation ──────────────────────────────────────────────────
router.get('/reviews', (_req, res) => {
  const items = db.prepare(`
    SELECT r.*,
           reviewer.name as reviewer_name,
           reviewee.name as reviewee_name,
           o.order_code,
           o.title as order_title
    FROM reviews r
    JOIN users reviewer ON reviewer.id = r.reviewer_id
    JOIN users reviewee ON reviewee.id = r.reviewee_id
    LEFT JOIN orders o ON o.id = r.order_id
    ORDER BY r.created_at DESC
  `).all()
  res.json({ items })
})

router.put('/reviews/:id/moderate', (req, res) => {
  const { action, note = '' } = req.body || {}
  if (!['approve', 'reject', 'flag'].includes(action)) {
    return res.status(400).json({ error: 'Valid action is required: approve, reject, or flag.' })
  }

  const review = db.prepare('SELECT * FROM reviews WHERE id = ?').get(Number(req.params.id))
  if (!review) return res.status(404).json({ error: 'Review not found.' })

  const statusMap = { approve: 'approved', reject: 'rejected', flag: 'flagged' }
  const newStatus = statusMap[action]

  db.prepare('UPDATE reviews SET status = ?, moderation_note = ? WHERE id = ?')
    .run(newStatus, note.trim(), review.id)

  // Log the moderation action
  db.prepare(`
    INSERT INTO review_audit_log (review_id, admin_id, action, note)
    VALUES (?, ?, ?, ?)
  `).run(review.id, req.user.id, action, note.trim())

  // Recompute freelancer rating using only approved reviews
  if (action === 'approve' || action === 'reject') {
    const stats = db.prepare(`
      SELECT AVG(rating) as avg_r, COUNT(*) as cnt
      FROM reviews WHERE reviewee_id = ? AND status = 'approved'
    `).get(review.reviewee_id)
    db.prepare('UPDATE users SET rating = ?, review_count = ? WHERE id = ?')
      .run(Number((stats.avg_r || 0).toFixed(1)), stats.cnt || 0, review.reviewee_id)
  }

  // Notify reviewer if rejected
  if (action === 'reject') {
    db.prepare(`
      INSERT INTO notifications (user_id, type, title, body, link)
      VALUES (?, 'system', 'Review Removed', ?, '/orders')
    `).run(review.reviewer_id, 'Your review was removed by platform moderation for violating community guidelines.')
  }

  res.json({ ok: true, status: newStatus })
})

router.get('/reviews/:id/audit', (req, res) => {
  const logs = db.prepare(`
    SELECT a.*, u.name as admin_name
    FROM review_audit_log a
    JOIN users u ON u.id = a.admin_id
    WHERE a.review_id = ?
    ORDER BY a.created_at ASC
  `).all(Number(req.params.id))
  res.json({ logs })
})

export default router
