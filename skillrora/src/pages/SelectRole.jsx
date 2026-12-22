import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Briefcase, CheckCircle2, Rocket, ShieldCheck } from 'lucide-react'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../context/AuthContext.jsx'

export default function SelectRole() {
  const { user, selectMode } = useAuth()
  const navigate = useNavigate()
  const [selected, setSelected] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (user?.role === 'admin') {
      navigate('/admin', { replace: true })
    }
  }, [user, navigate])

  const handleContinue = async (mode) => {
    setError('')
    setSelected(mode)
    setSubmitting(true)
    try {
      const updated = await selectMode(mode)
      if (!updated) throw new Error('Unable to save your selection. Please try again.')
      navigate(updated.role === 'client' ? '/client-dashboard' : '/dashboard', { replace: true })
    } catch (err) {
      setError(err.message || 'Could not update your account mode.')
      setSubmitting(false)
    }
  }

  return (
    <div className="page">
      <Header />
      <main className="sk-container" style={{ maxWidth: 940, paddingTop: 44, paddingBottom: 60 }}>
        <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto 36px' }}>
          <span className="sk-badge blue" style={{ marginBottom: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} /> ONE ACCOUNT · BOTH MODES
          </span>
          <h1 style={{ fontSize: 32, lineHeight: 1.2, margin: '0 0 12px' }}>
            Welcome to LynxWorker! What would you like to do?
          </h1>
          <p style={{ color: 'var(--sk-muted)', fontSize: 16, lineHeight: 1.6, margin: 0 }}>
            Choose how you want to start. You can switch between Buyer and Seller modes anytime using the same account.
          </p>
        </div>

        {error && <div className="sk-alert error" role="alert" style={{ maxWidth: 700, margin: '0 auto 20px' }}>{error}</div>}

        <div className="sk-grid-2" style={{ gap: 24, alignItems: 'stretch' }}>
          {/* Become a Buyer */}
          <div
            className="sk-card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 28,
              border: selected === 'buyer' ? '2px solid var(--sk-primary)' : '1px solid var(--sk-border)',
              transition: 'border-color 0.15s ease, transform 0.15s ease',
            }}
          >
            <div>
              <div style={{
                width: 52, height: 52, borderRadius: 14, background: 'var(--sk-primary-soft)',
                color: 'var(--sk-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 18
              }}>
                <Briefcase size={26} />
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: 24 }}>Become a Buyer</h2>
              <p style={{ color: 'var(--sk-muted)', fontSize: 14, margin: '0 0 20px', lineHeight: 1.5 }}>
                Find talent and manage projects. Payment and escrow are unavailable in this release; app records are not proof of settlement.
              </p>

              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 26px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  'Hire talented freelancers.',
                  'Post projects and receive proposals.',
                  'Manage orders and payments.',
                  'Review completed work.',
                ].map((item) => (
                  <li key={item} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <CheckCircle2 size={17} color="var(--sk-primary)" style={{ flexShrink: 0 }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              className="sk-btn sk-btn-primary"
              style={{ width: '100%' }}
              disabled={submitting}
              onClick={() => handleContinue('buyer')}
            >
              {submitting && selected === 'buyer' ? 'Setting up Buyer mode...' : 'Continue as Buyer'}
            </button>
          </div>

          {/* Become a Seller */}
          <div
            className="sk-card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 28,
              border: selected === 'seller' ? '2px solid var(--sk-primary)' : '1px solid var(--sk-border)',
              transition: 'border-color 0.15s ease, transform 0.15s ease',
            }}
          >
            <div>
              <div style={{
                width: 52, height: 52, borderRadius: 14, background: 'rgba(16, 185, 129, 0.12)',
                color: 'var(--sk-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 18
              }}>
                <Rocket size={26} />
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: 24 }}>Become a Seller</h2>
              <p style={{ color: 'var(--sk-muted)', fontSize: 14, margin: '0 0 20px', lineHeight: 1.5 }}>
                Showcase your expertise, publish services, and get paid securely on-chain.
              </p>

              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 26px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  'Offer your skills and services.',
                  'Create gigs and receive orders.',
                  'Submit completed work.',
                  'Earn money through LynxWorker.',
                ].map((item) => (
                  <li key={item} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <CheckCircle2 size={17} color="var(--sk-success)" style={{ flexShrink: 0 }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              className="sk-btn sk-btn-primary"
              style={{ width: '100%', background: 'var(--sk-success)' }}
              disabled={submitting}
              onClick={() => handleContinue('seller')}
            >
              {submitting && selected === 'seller' ? 'Setting up Seller mode...' : 'Continue as Seller'}
            </button>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  )
}
