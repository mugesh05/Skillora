import { Link } from 'react-router-dom'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'

const sections = [
  {
    title: 'Account and security',
    questions: [
      ['How do I protect my account?', 'Use a unique password, keep your sign-in link private, and never share passwords or reset tokens. Contact support if you suspect unauthorized access.'],
      ['How do I reset my password?', 'Use “Forgot password” on the login page. A reset email requires the email service to be configured; otherwise contact support.'],
    ],
  },
  {
    title: 'Orders and delivery',
    questions: [
      ['How do orders work?', 'Review the service, scope, price, and delivery timeline before placing an order. Keep project discussions and delivery records in your LynxWorker account.'],
      ['How do I review delivered work?', 'Open Orders to review a delivery, request a revision, or accept it. Contact support before taking action if an order is disputed.'],
      ['Can I share private files?', 'Only share files necessary for the order. Treat delivery links as sensitive and do not post passwords or private credentials in chat.'],
    ],
  },
  {
    title: 'Payments, escrow, and refunds',
    questions: [
      ['Are payments live on mainnet?', 'No. Payments and escrow are unavailable in this release. Do not send funds based on an app screen or transaction reference.'],
      ['What is escrow?', 'Escrow is intended to hold payment until agreed work is reviewed. LynxWorker does not provide an escrow service in this release.'],
      ['How do refunds and disputes work?', 'Open a support ticket and include the order number and relevant details. This release cannot settle or refund funds; a dispute status is not proof of a transfer.'],
    ],
  },
  {
    title: 'Messages and support',
    questions: [
      ['How do I contact the other party?', 'Use Messages on your order to keep communication associated with your account.'],
      ['How do I contact LynxWorker?', 'Sign in and create a support ticket for account-specific help. WhatsApp is available only when LynxWorker has configured an official support number.'],
    ],
  },
]

const configuredNumber = (import.meta.env.VITE_SUPPORT_WHATSAPP_NUMBER || '').replace(/\D/g, '')
const supportNumber = /^\d{8,15}$/.test(configuredNumber) ? configuredNumber : ''

export default function HelpCenter() {
  const whatsappUrl = supportNumber
    ? `https://wa.me/${supportNumber}?text=${encodeURIComponent('Hello LynxWorker Support, I need help with: ')}`
    : null

  return (
    <div className="page">
      <Header />
      <main className="sk-container" style={{ maxWidth: 900, paddingTop: 32, paddingBottom: 48 }}>
        <h1>LynxWorker Help Center</h1>
        <p style={{ color: 'var(--sk-muted)' }}>Guidance for using LynxWorker safely. For account-specific help, create a private support ticket.</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '20px 0 28px' }}>
          <Link className="sk-btn sk-btn-primary" to="/support">Contact support</Link>
          {whatsappUrl
            ? <a className="sk-btn sk-btn-outline" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Contact support on WhatsApp</a>
            : <span className="sk-alert info" role="status">WhatsApp support is not configured. Please use a support ticket.</span>}
        </div>
        {sections.map((section) => (
          <section className="sk-card" key={section.title} style={{ marginBottom: 16 }}>
            <h2>{section.title}</h2>
            {section.questions.map(([question, answer]) => (
              <details key={question} style={{ padding: '12px 0', borderTop: '1px solid var(--sk-border)' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{question}</summary>
                <p style={{ lineHeight: 1.65, color: 'var(--sk-muted)', marginBottom: 0 }}>{answer}</p>
              </details>
            ))}
          </section>
        ))}
        <p style={{ fontSize: 13, color: 'var(--sk-muted)' }}>LynxWorker V1.0 release candidate · Payment and escrow are unavailable in this release.</p>
      </main>
      <Footer />
    </div>
  )
}
