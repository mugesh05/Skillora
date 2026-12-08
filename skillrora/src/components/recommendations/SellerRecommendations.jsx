import React, { useEffect, useState } from 'react'
import { api } from '../../lib/api.js'
import { Link } from 'react-router-dom'

function ProjectCard({ project }) {
  return (
    <div className="rec-card">
      <h3>{project.title}</h3>
      <p>Client: {project.client_name}</p>
      <p>Budget: {project.budget_range}</p>
      <p>Deadline: {project.deadline}</p>
      <p>Required skills: {project.required_skills.join(', ')}</p>
      <div className="rec-actions">
        <Link className="sk-btn sk-btn-outline" to={`/projects/${project.id}`}>View Project</Link>
        <button className="sk-btn sk-btn-primary" onClick={() => {/* submit proposal flow */}}>Submit Proposal</button>
      </div>
      <small>{project.explanation.join(' • ')}</small>
    </div>
  )
}

export default function SellerRecommendations() {
  const [data, setData] = useState({ projects: [], page: 1, limit: 10 })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api('/api/recommendations/seller')
      .then(d => { if (!cancelled) setData(d) })
      .catch(console.error)
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  if (loading) return <div className="sk-skeleton">Loading recommendations…</div>

  return (
    <section className="seller-recommendations">
      <h2>Recommended Projects for You</h2>
      <div className="rec-grid">
        {data.projects.map(p => <ProjectCard key={p.id} project={p} />)}
      </div>
    </section>
  )
}
