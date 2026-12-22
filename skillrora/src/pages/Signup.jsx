import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../context/AuthContext.jsx'

export default function Signup() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [title, setTitle] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [registrationMessage, setRegistrationMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { register } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setSubmitting(true)
    try {
      const result = await register({ name, email, password, title })
      if (!result?.user) throw new Error('Unable to load user profile. Please try again.')
      if (!result.emailSent) {
        setRegistrationMessage(result.message)
        return
      }
      navigate('/select-role', { replace: true })
    } catch (err) {
      setError(err.message || 'Could not create account.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="page">
      <Header />
      <main className="sk-container" style={{ maxWidth: 540, paddingTop: 36 }}>
        <form className="sk-card" onSubmit={handleSubmit}>
          <span className="sk-badge blue" style={{ marginBottom: 10 }}>JOIN LYNXWORKER</span>
          <h1 style={{ margin: '0 0 6px', fontSize: 28 }}>Create your account</h1>
          <p style={{ color: 'var(--sk-muted)', fontSize: 14, margin: '0 0 22px' }}>
            One unified account gives you access to both Buyer and Seller modes.
          </p>

          {error && <div className="sk-alert error" role="alert">{error}</div>}
          {registrationMessage && (
            <div className="sk-alert info" role="status">
              {registrationMessage}{' '}
              <Link to="/select-role" style={{ fontWeight: 700 }}>Continue to LynxWorker</Link>
            </div>
          )}

          <div className="sk-field">
            <label htmlFor="su-name">Full name</label>
            <input id="su-name" className="sk-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Morgan" required />
          </div>
          <div className="sk-field">
            <label htmlFor="su-email">Email address</label>
            <input id="su-email" className="sk-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </div>
          <div className="sk-field">
            <label htmlFor="su-title">Headline or Company (optional)</label>
            <input id="su-title" className="sk-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Full-Stack Developer / Founder" />
          </div>
          <div className="sk-field">
            <label htmlFor="su-pass">Password (min 8 characters)</label>
            <input id="su-pass" className="sk-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create a strong password" required />
          </div>

          <button className="sk-btn sk-btn-primary" style={{ width: '100%', marginTop: 6 }} type="submit" disabled={submitting}>
            {submitting ? 'Creating account...' : 'Create Account'}
          </button>

          <p style={{ textAlign: 'center', margin: '18px 0 0', fontSize: 14, color: 'var(--sk-muted)' }}>
            Already have an account? <Link to="/login" style={{ color: 'var(--sk-primary)', fontWeight: 700 }}>Log in</Link>
          </p>
        </form>
      </main>
      <Footer />
    </div>
  )
}
