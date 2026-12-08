import React, { useEffect, useState } from 'react'
import { api } from '../../lib/api.js'
import { Link } from 'react-router-dom'

// Simple card components
function FreelancerCard({ freelancer }) {
  return (
    <div className="rec-card">
      <img src={freelancer.avatar_url || '/placeholder-avatar.png'} alt={freelancer.name} className="rec-avatar" />
      <h3>{freelancer.name}</h3>
      <p>{freelancer.title}</p>
      <p>Skills: {freelancer.skills.join(', ')}</p>
      <p>Rating: {freelancer.rating.toFixed(1)} ⭐ ({freelancer.review_count})</p>
      <p>Completed orders: {freelancer.completed_orders}</p>
      <p>Starting price: {freelancer.starting_price} {freelancer.currency || 'USDT'}</p>
      <div className="rec-actions">
        <Link className="sk-btn sk-btn-outline" to={`/freelancers/${freelancer.id}`}>View Profile</Link>
        <button className="sk-btn sk-btn-primary" onClick={() => {/* existing hire flow could be triggered */}}>Hire</button>
      </div>
      <small>{freelancer.explanation.join(' • ')}</small>
    </div>
  )
}

function GigCard({ gig }) {
  return (
    <div className="rec-card">
      <img src={gig.thumbnail} alt={gig.title} className="rec-thumb" />
      <h3>{gig.title}</h3>
      <p>By {gig.freelancer_name}</p>
      <p>Category: {gig.category}</p>
      <p>Price: {gig.price} {gig.currency || 'USDT'}</p>
      <p>Rating: {gig.rating} ⭐</p>
      <div className="rec-actions">
        <Link className="sk-btn sk-btn-outline" to={`/gigs/${gig.id}`}>View Gig</Link>
        <button className="sk-btn sk-btn-primary" onClick={() => {/* add to cart / order flow */}}>Order</button>
      </div>
      <small>{gig.explanation.join(' • ')}</small>
    </div>
  )
}

export default function BuyerRecommendations() {
  const [data, setData] = useState({ freelancers: [], gigs: [], page: 1, limit: 10 })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api('/api/recommendations/buyer')
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  if (loading) return <div className="sk-skeleton">Loading recommendations…</div>

  return (
    <section className="buyer-recommendations">
      <h2>Recommended Freelancers</h2>
      <div className="rec-grid">{data.freelancers.map((f) => <FreelancerCard key={f.id} freelancer={f} />)}</div>
      <h2>Recommended Gigs</h2>
      <div className="rec-grid">{data.gigs.map((g) => <GigCard key={g.id} gig={g} />)}</div>
    </section>
  )
}
