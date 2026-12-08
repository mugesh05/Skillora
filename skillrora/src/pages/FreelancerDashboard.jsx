import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Upload, ShieldCheck, Coins, Wallet } from 'lucide-react'
import ModeHeader from '../components/ModeHeader.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useWallet } from '../context/WalletContext.jsx'
import { api } from '../lib/api.js'
import { uploadFile } from '../lib/r2Upload.js'

const CRYPTO_CURRENCIES = ['USDT', 'USDC', 'ETH', 'BTC']

export default function FreelancerDashboard() {
  const { user, setUser } = useAuth()
  const { account, isConnected, connectWeb3 } = useWallet()
  const [dash, setDash] = useState(null)
  const [apps, setApps] = useState([])
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({
    name: user?.name || '',
    title: user?.title || '',
    tagline: user?.tagline || '',
    bio: user?.bio || '',
    location: user?.location || 'Global',
    hourly_rate: user?.hourly_rate || 45,
    hourly_currency: user?.hourly_currency || 'USDT',
    experience_level: user?.experience_level || 'intermediate',
    availability: user?.availability || 'available',
    education: user?.education || '',
    skillsText: (user?.skills || []).join(', '),
  })
  const [msg, setMsg] = useState({ type: '', text: '' })

  const load = useCallback(() => {
    api('/api/dashboard').then(setDash).catch(() => {})
    api('/api/my/applications').then((d) => setApps(d.items || [])).catch(() => {})
  }, [])

  useEffect(() => { load() }, [load])

  const saveProfile = async (e) => {
    e.preventDefault()
    setMsg({ type: '', text: '' })
    try {
      const skills = form.skillsText.split(',').map((s) => s.trim()).filter(Boolean)
      const res = await api('/api/profile', {
        method: 'PUT',
        body: {
          ...form,
          hourly_rate: Number(form.hourly_rate),
          skills,
        },
      })
      setUser(res.user)
      setEditing(false)
      setMsg({ type: 'success', text: 'Profile updated successfully.' })
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    }
  }

  const uploadAvatar = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const uploaded = await uploadFile({ file, category: 'profile-photos' })
      if (uploaded.storage === 'r2') {
        const me = await api('/api/auth/me')
        setUser(me.user)
      } else {
        const res = await api('/api/profile', { method: 'PUT', body: { avatar_url: uploaded.url } })
        setUser(res.user)
      }
      setMsg({ type: 'success', text: 'Profile picture updated.' })
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    }
  }

  const s = dash?.stats || {}
  const primaryEarning = s.earningsByCrypto?.[0]
  const verifiedEarningsTotal = primaryEarning?.total ?? s.verifiedEarnings ?? 0
  const verifiedEarningsCurrency = primaryEarning?.crypto_currency || 'USDT'

  return (
    <div className="page">
      <ModeHeader active="dashboard" />
      <main className="sk-container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
          <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="sk-badge blue">FREELANCER CONSOLE</span>
              <span className="sk-escrow-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={13} /> Direct Wallet Settlement
              </span>
            </div>
            <h1 style={{ margin: 0, fontSize: 28 }}>Welcome back, {user?.name}</h1>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/my-gigs" className="sk-btn sk-btn-outline">My Gigs</Link>
            <Link to="/create-gig" className="sk-btn sk-btn-primary">+ Create Crypto Gig</Link>
          </div>
        </div>

        {msg.text && <div className={`sk-alert ${msg.type}`}>{msg.text}</div>}

        {/* Dashboard Stats */}
        <div className="sk-grid-4" style={{ marginBottom: 28 }}>
          <div className="sk-card">
            <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>Proposals Submitted</span>
            <strong style={{ display: 'block', fontSize: 28, marginTop: 6 }}>{s.totalApplications ?? 0}</strong>
          </div>
          <div className="sk-card">
            <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>Active Escrow Orders</span>
            <strong style={{ display: 'block', fontSize: 28, marginTop: 6 }}>{s.activeOrders ?? 0}</strong>
          </div>
          <div className="sk-card">
            <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>Completed Deliverables</span>
            <strong style={{ display: 'block', fontSize: 28, marginTop: 6 }}>{s.completedOrders ?? 0}</strong>
          </div>
          <div className="sk-card">
            <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>Verified Crypto Earnings</span>
            <strong style={{ display: 'block', fontSize: 28, marginTop: 6 }}>
              {verifiedEarningsTotal} <span style={{ fontSize: 16 }}>{verifiedEarningsCurrency}</span>
            </strong>
            <span style={{ fontSize: 11, color: 'var(--sk-muted)' }}>Paid directly to wallet</span>
          </div>
        </div>

        <div className="sk-grid-2" style={{ alignItems: 'start', marginBottom: 28 }}>
          {/* Profile Card */}
          <section className="sk-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>Freelancer Profile</h2>
                <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>Profile completion: <strong>{s.profileCompletion ?? 60}%</strong></span>
              </div>
              <button type="button" className="sk-btn sk-btn-outline sk-btn-sm" onClick={() => setEditing((v) => !v)}>
                {editing ? 'Cancel' : 'Edit Profile'}
              </button>
            </div>

            {!editing ? (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                  <span className="sk-avatar" style={{ width: 64, height: 64, background: user?.tint, fontSize: 20 }}>
                    {user?.avatar_url ? <img src={user.avatar_url} alt={user.name} /> : user?.initials}
                  </span>
                  <div>
                    <strong style={{ display: 'block', fontSize: 17 }}>{user?.name}</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0' }}>
                      <span style={{ fontSize: 14, color: 'var(--sk-muted)' }}>{user?.title}</span>
                      <span className="sk-badge green">{user?.hourly_rate} {user?.hourly_currency || 'USDT'}/hr</span>
                    </div>
                    <span className={`sk-badge ${user?.availability === 'available' ? 'green' : 'amber'}`}>{user?.availability}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  <label className="sk-btn sk-btn-outline sk-btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Upload Photo
                    <input type="file" accept="image/*" onChange={uploadAvatar} style={{ display: 'none' }} />
                  </label>
                  {user?.wallet_address && (
                    <span style={{ fontSize: 12, padding: '4px 8px', background: 'var(--sk-surface-2)', borderRadius: 6, fontFamily: 'monospace', alignSelf: 'center' }}>
                      Wallet: {user.wallet_address.slice(0, 8)}...{user.wallet_address.slice(-6)}
                    </span>
                  )}
                </div>

                <p style={{ fontSize: 14, color: 'var(--sk-ink-2)', lineHeight: 1.6 }}>{user?.bio || 'Add a professional bio to stand out to clients.'}</p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                  {(user?.skills || []).map((sk) => <span key={sk} className="sk-badge blue">{sk}</span>)}
                </div>
              </div>
            ) : (
              <form onSubmit={saveProfile}>
                <div className="sk-grid-2">
                  <div className="sk-field"><label>Full Name</label><input className="sk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
                  <div className="sk-field"><label>Professional Headline</label><input className="sk-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
                  <div className="sk-field">
                    <label>Hourly Rate</label>
                    <input className="sk-input" type="number" min="1" step="any" value={form.hourly_rate} onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })} />
                  </div>
                  <div className="sk-field">
                    <label>Rate Currency</label>
                    <select className="sk-select" value={form.hourly_currency} onChange={(e) => setForm({ ...form, hourly_currency: e.target.value })}>
                      {CRYPTO_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>

                <div className="sk-grid-2">
                  <div className="sk-field">
                    <label>Availability</label>
                    <select className="sk-select" value={form.availability} onChange={(e) => setForm({ ...form, availability: e.target.value })}>
                      <option value="available">Available for Contracts</option>
                      <option value="busy">Busy with Projects</option>
                      <option value="unavailable">Unavailable</option>
                    </select>
                  </div>
                  <div className="sk-field">
                    <label>Location</label>
                    <input className="sk-input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. Remote, Singapore, London" />
                  </div>
                </div>

                <div className="sk-field"><label>Skills (comma separated)</label><input className="sk-input" value={form.skillsText} onChange={(e) => setForm({ ...form, skillsText: e.target.value })} placeholder="Solidity, Rust, React, Web3.js" /></div>
                <div className="sk-field"><label>Education / Certifications</label><input className="sk-input" value={form.education} onChange={(e) => setForm({ ...form, education: e.target.value })} /></div>
                <div className="sk-field"><label>Professional Bio</label><textarea className="sk-textarea" rows={3} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></div>
                <button type="submit" className="sk-btn sk-btn-primary">Save Profile</button>
              </form>
            )}
          </section>

          {/* Messages & Notifications */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <section className="sk-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Recent Messages</h2>
                <Link to="/messages" style={{ fontSize: 13, fontWeight: 700, color: 'var(--sk-primary)' }}>Open inbox →</Link>
              </div>
              {(dash?.recentConversations || []).length === 0 ? (
                <p style={{ margin: 0, fontSize: 14, color: 'var(--sk-muted)' }}>No conversations yet.</p>
              ) : (
                dash.recentConversations.map((c) => (
                  <Link key={c.id} to="/messages" style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--sk-border)' }}>
                    <div><strong style={{ display: 'block', fontSize: 14 }}>{c.peer_name}</strong><span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>{c.last_message || 'No messages yet'}</span></div>
                    {c.unread_count > 0 && <span className="sk-badge blue">{c.unread_count} new</span>}
                  </Link>
                ))
              )}
            </section>

            <section className="sk-card">
              <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Recent Notifications</h2>
              {(dash?.recentNotifications || []).length === 0 ? (
                <p style={{ margin: 0, fontSize: 14, color: 'var(--sk-muted)' }}>All caught up.</p>
              ) : (
                dash.recentNotifications.map((n) => (
                  <Link key={n.id} to={n.link || '/'} style={{ display: 'block', padding: '8px 0', borderTop: '1px solid var(--sk-border)' }}>
                    <strong style={{ display: 'block', fontSize: 13 }}>{n.title}</strong>
                    <span style={{ fontSize: 12, color: 'var(--sk-muted)' }}>{n.body}</span>
                  </Link>
                ))
              )}
            </section>
          </div>
        </div>

        {/* My Applications */}
        <section className="sk-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>My Crypto Job Proposals</h2>
            <Link to="/projects" className="sk-btn sk-btn-outline sk-btn-sm">Browse Open Jobs</Link>
          </div>
          {apps.length === 0 ? (
            <p style={{ color: 'var(--sk-muted)', margin: 0 }}>You haven&rsquo;t applied to any crypto jobs yet.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--sk-border)', color: 'var(--sk-muted)' }}>
                    <th style={{ padding: '10px 8px' }}>Project</th>
                    <th style={{ padding: '10px 8px' }}>Client</th>
                    <th style={{ padding: '10px 8px' }}>Proposed Bid</th>
                    <th style={{ padding: '10px 8px' }}>Timeline</th>
                    <th style={{ padding: '10px 8px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {apps.map((a) => {
                    const curr = a.currency || 'USDT'
                    return (
                      <tr key={a.id} style={{ borderBottom: '1px solid var(--sk-border)' }}>
                        <td style={{ padding: '12px 8px' }}>
                          <Link to={`/projects/${a.project_id}`} style={{ fontWeight: 700, color: 'var(--sk-primary)' }}>
                            {a.project_title}
                          </Link>
                        </td>
                        <td style={{ padding: '12px 8px' }}>{a.client_name}</td>
                        <td style={{ padding: '12px 8px', fontWeight: 600 }}>
                          <span className={`sk-crypto-badge ${curr.toLowerCase()}`} style={{ marginRight: 6 }}>{curr}</span>
                          {a.proposed_budget}
                        </td>
                        <td style={{ padding: '12px 8px', color: 'var(--sk-muted)' }}>{a.delivery_days} days</td>
                        <td style={{ padding: '12px 8px' }}>
                          <span className={`sk-badge ${a.status === 'accepted' ? 'green' : a.status === 'shortlisted' ? 'blue' : a.status === 'rejected' ? 'red' : 'gray'}`}>
                            {a.status}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  )
}
