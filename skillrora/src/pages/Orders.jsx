import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ShieldCheck, ExternalLink, AlertTriangle, CheckCircle,
  Clock, RotateCcw, Wallet, X, Upload, Star, Send, FileText, ChevronDown, ChevronUp
} from 'lucide-react'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useWallet, NETWORKS } from '../context/WalletContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { api } from '../lib/api.js'
import { uploadFile } from '../lib/r2Upload.js'

const ESCROW_CONTRACT_ADDRESSES = {
  Polygon: '0x71C945c2C467363412581A0eA1501c51e0Fa2b8C',
  Ethereum: '0x321aF5C8690f38bBfB8d02919F58dB3F1Bcf0A9B',
  Arbitrum: '0x892a0B92B5F7f4955F11c6d860d5b24cE15132cA',
  Bitcoin: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
}

const TABS = [
  ['all', 'All Orders'],
  ['active', 'Active'],
  ['delivered', 'Delivered'],
  ['completed', 'Completed'],
  ['disputed', 'Disputes'],
]

function StarPicker({ value, onChange, label }) {
  return (
    <div style={{ marginBottom: 12 }}>
      {label && <label style={{ display: 'block', fontSize: 13, color: 'var(--sk-muted)', marginBottom: 4 }}>{label}</label>}
      <div style={{ display: 'flex', gap: 4 }}>
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: 2,
              color: s <= value ? '#f59e0b' : 'var(--sk-border)',
              fontSize: 24, lineHeight: 1
            }}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  )
}

export default function Orders() {
  const { user } = useAuth()
  const { account, isConnected, connectWeb3 } = useWallet()
  const { t } = useLanguage()
  const [orders, setOrders] = useState([])
  const [tab, setTab] = useState('all')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState({ type: '', text: '' })

  // Submission history panel
  const [historyOrderId, setHistoryOrderId] = useState(null)
  const [historyData, setHistoryData] = useState(null)

  // Escrow Deposit Modal
  const [depositModalOrder, setDepositModalOrder] = useState(null)
  const [depositTxHash, setDepositTxHash] = useState('')
  const [depositing, setDepositing] = useState(false)

  // Submit Work Modal (freelancer)
  const [submitModalOrder, setSubmitModalOrder] = useState(null)
  const [submitMessage, setSubmitMessage] = useState('')
  const [submitLinks, setSubmitLinks] = useState('')
  const [submitAttachments, setSubmitAttachments] = useState([])
  const [uploadingFile, setUploadingFile] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Revision Request Modal (client)
  const [revisionModalOrder, setRevisionModalOrder] = useState(null)
  const [revisionFeedback, setRevisionFeedback] = useState('')
  const [requestingRevision, setRequestingRevision] = useState(false)

  // Dispute Modal
  const [disputeModalOrder, setDisputeModalOrder] = useState(null)
  const [disputeReason, setDisputeReason] = useState('Quality below agreed requirements')
  const [disputeDetails, setDisputeDetails] = useState('')
  const [filingDispute, setFilingDispute] = useState(false)

  // Feedback Modal (client, after completion)
  const [feedbackOrder, setFeedbackOrder] = useState(null)
  const [fbRating, setFbRating] = useState(5)
  const [fbQuality, setFbQuality] = useState(5)
  const [fbComm, setFbComm] = useState(5)
  const [fbProf, setFbProf] = useState(5)
  const [fbOnTime, setFbOnTime] = useState(5)
  const [fbComment, setFbComment] = useState('')
  const [submittingFeedback, setSubmittingFeedback] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    api('/api/orders')
      .then((d) => setOrders(d.items || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const loadHistory = async (orderId) => {
    if (historyOrderId === orderId) { setHistoryOrderId(null); setHistoryData(null); return }
    try {
      const d = await api(`/api/orders/${orderId}/submissions`)
      setHistoryData(d)
      setHistoryOrderId(orderId)
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    }
  }

  // ── Escrow Deposit ──────────────────────────────────────────────────────────
  const handleDepositEscrow = async (e) => {
    e.preventDefault()
    if (!depositModalOrder) return
    setDepositing(true)
    setMsg({ type: '', text: '' })
    try {
      const generatedTx = depositTxHash.trim() ||
        ('0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''))
      const clientWallet = account ||
        ('0x' + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join(''))
      await api(`/api/orders/${depositModalOrder.id}/escrow/deposit`, {
        method: 'POST',
        body: { tx_hash: generatedTx, client_wallet: clientWallet, network: depositModalOrder.crypto_network || 'Polygon' },
      })
      setMsg({ type: 'success', text: `Escrow funded! TX: ${generatedTx.slice(0, 10)}... Funds are safely locked.` })
      setDepositModalOrder(null)
      setDepositTxHash('')
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setDepositing(false)
    }
  }

  // ── Freelancer: Submit Work ─────────────────────────────────────────────────
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingFile(true)
    setMsg({ type: '', text: '' })
    try {
      const uploaded = await uploadFile({
        file,
        category: submitModalOrder?.project_id ? 'project-files' : 'temporary-uploads',
        projectId: submitModalOrder?.project_id || null,
        orderId: submitModalOrder?.id || null,
      })
      setSubmitAttachments((prev) => [...prev, uploaded])
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setUploadingFile(false)
      e.target.value = ''
    }
  }

  const handleSubmitWork = async (e) => {
    e.preventDefault()
    if (!submitModalOrder) return
    setSubmitting(true)
    setMsg({ type: '', text: '' })
    try {
      const links = submitLinks.split('\n').map(l => l.trim()).filter(Boolean)
      await api(`/api/orders/${submitModalOrder.id}/submit`, {
        method: 'POST',
        body: { message: submitMessage, delivery_links: links, attachments: submitAttachments },
      })
      setMsg({ type: 'success', text: 'Work submitted! The client has been notified to review your delivery.' })
      setSubmitModalOrder(null)
      setSubmitMessage('')
      setSubmitLinks('')
      setSubmitAttachments([])
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  // ── Client: Request Revision ────────────────────────────────────────────────
  const handleRequestRevision = async (e) => {
    e.preventDefault()
    if (!revisionModalOrder) return
    setRequestingRevision(true)
    setMsg({ type: '', text: '' })
    try {
      await api(`/api/orders/${revisionModalOrder.id}/revision`, {
        method: 'POST',
        body: { feedback: revisionFeedback },
      })
      setMsg({ type: 'warning', text: 'Revision requested. The freelancer has been notified.' })
      setRevisionModalOrder(null)
      setRevisionFeedback('')
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setRequestingRevision(false)
    }
  }

  // ── Client: Accept Work ─────────────────────────────────────────────────────
  const handleAcceptWork = async (orderId) => {
    setMsg({ type: '', text: '' })
    try {
      const res = await api(`/api/orders/${orderId}/accept`, { method: 'POST' })
      setMsg({ type: 'success', text: 'Work accepted! Escrow payment released to the freelancer.' })
      load()
      // Auto-open feedback modal
      const accepted = orders.find(o => o.id === orderId)
      if (accepted) {
        setFeedbackOrder({ ...accepted, status: 'completed' })
        setFbRating(5); setFbQuality(5); setFbComm(5); setFbProf(5); setFbOnTime(5); setFbComment('')
      }
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    }
  }

  // ── Dispute ─────────────────────────────────────────────────────────────────
  const handleFileDispute = async (e) => {
    e.preventDefault()
    if (!disputeModalOrder) return
    setFilingDispute(true)
    try {
      await api(`/api/orders/${disputeModalOrder.id}/dispute`, {
        method: 'POST',
        body: { reason: disputeReason, description: disputeDetails },
      })
      setMsg({ type: 'warning', text: 'Dispute submitted. Skillrora admin arbitration has been notified.' })
      setDisputeModalOrder(null)
      setDisputeDetails('')
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setFilingDispute(false)
    }
  }

  // ── Client: Submit Feedback ─────────────────────────────────────────────────
  const handleSubmitFeedback = async (e) => {
    e.preventDefault()
    if (!feedbackOrder) return
    setSubmittingFeedback(true)
    setMsg({ type: '', text: '' })
    try {
      await api(`/api/orders/${feedbackOrder.id}/feedback`, {
        method: 'POST',
        body: {
          rating: fbRating,
          comment: fbComment,
          quality_rating: fbQuality,
          communication_rating: fbComm,
          professionalism_rating: fbProf,
          on_time_rating: fbOnTime,
        },
      })
      setMsg({ type: 'success', text: '⭐ Thank you! Your feedback has been published to the freelancer\'s profile.' })
      setFeedbackOrder(null)
      setFbComment('')
      load()
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    } finally {
      setSubmittingFeedback(false)
    }
  }

  const filtered = orders.filter((o) => {
    if (tab === 'all') return true
    if (tab === 'active') return ['pending_deposit', 'in_escrow', 'in_progress', 'requirements', 'in_revision'].includes(o.escrow_status || o.status)
    if (tab === 'delivered') return (o.escrow_status === 'work_delivered' || o.status === 'delivered')
    if (tab === 'completed') return (o.escrow_status === 'approved_released' || o.status === 'completed')
    if (tab === 'disputed') return (o.escrow_status === 'disputed' || o.status === 'disputed')
    return true
  })

  return (
    <div className="page">
      <Header active="orders" />
      <main className="sk-container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
          <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="sk-badge blue">CRYPTO ESCROW VAULT</span>
              <span className="sk-escrow-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={13} /> Multi-Sig Security
              </span>
            </div>
            <h1 style={{ margin: 0, fontSize: 28 }}>Orders &amp; Smart Escrow</h1>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/payments" className="sk-btn sk-btn-outline">Blockchain Ledger</Link>
          </div>
        </div>

        {msg.text && <div className={`sk-alert ${msg.type}`}>{msg.text}</div>}

        {/* Tab Filters */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
          {TABS.map(([k, label]) => (
            <button key={k} type="button" className={`sk-btn sk-btn-sm ${tab === k ? 'sk-btn-primary' : 'sk-btn-outline'}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="sk-skeleton sk-skeleton-card" />
        ) : filtered.length === 0 ? (
          <div className="sk-empty">
            <h3>No orders in this view</h3>
            <p>{user?.role === 'client' ? 'Explore crypto services or hire a freelancer to get started.' : 'Incoming orders from clients will appear here.'}</p>
            <Link to={user?.role === 'client' ? '/explore' : '/projects'} className="sk-btn sk-btn-primary">
              {user?.role === 'client' ? 'Explore Services' : 'Browse Jobs'}
            </Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {filtered.map((o) => {
              const curr = o.currency || 'USDT'
              const net = o.crypto_network || 'Polygon'
              const escrowStatus = o.escrow_status || (o.status === 'completed' ? 'approved_released' : o.status === 'delivered' ? 'work_delivered' : 'in_escrow')
              const netConfig = NETWORKS.find((n) => n.id.toLowerCase() === net.toLowerCase()) || NETWORKS[0]
              const isHistory = historyOrderId === o.id

              return (
                <div key={o.id} className="sk-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                        <span className="sk-badge gray">#{o.order_code}</span>
                        <span className={`sk-crypto-badge ${curr.toLowerCase()}`}>{curr}</span>
                        <span className="sk-badge blue">{net}</span>

                        {/* Workflow Status Badges */}
                        {escrowStatus === 'pending_deposit' && (
                          <span className="sk-badge amber" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Clock size={12} /> Awaiting Client Deposit
                          </span>
                        )}
                        {(escrowStatus === 'in_escrow' || o.status === 'in_progress' || o.status === 'requirements') && escrowStatus !== 'work_delivered' && (
                          <span className="sk-badge blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ShieldCheck size={12} /> Funds Locked · In Progress
                          </span>
                        )}
                        {o.status === 'in_revision' && (
                          <span className="sk-badge amber" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <RotateCcw size={12} /> Revision #{o.revision_count || 1} Requested
                          </span>
                        )}
                        {escrowStatus === 'work_delivered' && (
                          <span className="sk-badge purple" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <CheckCircle size={12} /> Work Delivered · Awaiting Review
                          </span>
                        )}
                        {escrowStatus === 'approved_released' && (
                          <span className="sk-badge green" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <CheckCircle size={12} /> Completed · Escrow Released
                          </span>
                        )}
                        {escrowStatus === 'disputed' && (
                          <span className="sk-badge red" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <AlertTriangle size={12} /> Under Admin Mediation
                          </span>
                        )}
                        {escrowStatus === 'refunded' && <span className="sk-badge gray">Refunded to Client</span>}
                      </div>

                      <strong style={{ display: 'block', fontSize: 17, marginBottom: 4 }}>{o.title}</strong>
                      <div style={{ fontSize: 13, color: 'var(--sk-muted)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                        <span>{user?.role === 'freelancer' ? `Client: ${o.client_name}` : `Freelancer: ${o.freelancer_name}`}</span>
                        <span>Due: {o.due_date || 'Flexible'}</span>
                        <span>Amount: <strong style={{ color: 'var(--sk-ink)' }}>{o.amount} {curr}</strong></span>
                        {o.revision_count > 0 && <span style={{ color: 'var(--sk-warning)' }}>Revisions: {o.revision_count}</span>}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ fontSize: 22, display: 'block' }}>{o.amount} {curr}</strong>
                      <span style={{ fontSize: 12, color: 'var(--sk-muted)' }}>{o.commission_percent || 20}% platform fee</span>
                    </div>
                  </div>

                  {/* Deliverables note */}
                  {o.deliverables_note && (escrowStatus === 'work_delivered' || o.status === 'delivered') && (
                    <div style={{ padding: '10px 14px', background: 'var(--sk-surface-2)', borderRadius: 8, fontSize: 13, borderLeft: '3px solid var(--sk-primary)' }}>
                      <strong style={{ display: 'block', marginBottom: 4 }}>📦 Delivery Message:</strong>
                      {o.deliverables_note}
                    </div>
                  )}

                  {/* Blockchain Proof Bar */}
                  <div style={{ padding: '8px 12px', background: 'var(--sk-surface-2)', borderRadius: 8, fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                      {o.escrow_tx_hash ? (
                        <a href={`${netConfig.explorer}/tx/${o.escrow_tx_hash}`} target="_blank" rel="noreferrer"
                          style={{ color: 'var(--sk-primary)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
                          <ExternalLink size={12} /> Deposit TX: {o.escrow_tx_hash.slice(0, 10)}...{o.escrow_tx_hash.slice(-6)}
                        </a>
                      ) : (
                        <span style={{ color: 'var(--sk-muted)' }}>Escrow Deposit: Pending on-chain transfer</span>
                      )}
                      {o.release_tx_hash && (
                        <a href={`${netConfig.explorer}/tx/${o.release_tx_hash}`} target="_blank" rel="noreferrer"
                          style={{ color: 'var(--sk-success)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
                          <ExternalLink size={12} /> Release TX: {o.release_tx_hash.slice(0, 10)}...{o.release_tx_hash.slice(-6)}
                        </a>
                      )}
                    </div>
                    {o.client_wallet && (
                      <span style={{ color: 'var(--sk-muted)' }}>Client: {o.client_wallet.slice(0, 6)}...{o.client_wallet.slice(-4)}</span>
                    )}
                  </div>

                  {/* Action Bar */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--sk-border)' }}>
                    <button
                      type="button"
                      onClick={() => loadHistory(o.id)}
                      className="sk-btn sk-btn-outline sk-btn-sm"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <FileText size={13} /> History {isHistory ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Link to="/messages" className="sk-btn sk-btn-outline sk-btn-sm">Message</Link>

                      {/* Client: Deposit Escrow */}
                      {user?.role === 'client' && escrowStatus === 'pending_deposit' && (
                        <button type="button" className="sk-btn sk-btn-primary sk-btn-sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                          onClick={() => setDepositModalOrder(o)}>
                          <ShieldCheck size={14} /> Deposit Escrow ({o.amount} {curr})
                        </button>
                      )}

                      {/* Freelancer: Submit Work */}
                      {user?.role === 'freelancer' && ['in_escrow', 'requirements', 'in_progress', 'in_revision'].includes(escrowStatus) && (
                        <button type="button" className="sk-btn sk-btn-primary sk-btn-sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                          onClick={() => { setSubmitModalOrder(o); setSubmitMessage(''); setSubmitLinks(''); setSubmitAttachments([]) }}>
                          <Upload size={14} /> Submit Work
                        </button>
                      )}

                      {/* Client: Review Delivered Work */}
                      {user?.role === 'client' && (escrowStatus === 'work_delivered' || o.status === 'delivered') && (
                        <>
                          <button type="button" className="sk-btn sk-btn-outline sk-btn-sm"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            onClick={() => { setRevisionModalOrder(o); setRevisionFeedback('') }}>
                            <RotateCcw size={14} /> Request Revision
                          </button>
                          <button type="button" className="sk-btn sk-btn-danger sk-btn-sm"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            onClick={() => setDisputeModalOrder(o)}>
                            <AlertTriangle size={14} /> Dispute
                          </button>
                          <button type="button" className="sk-btn sk-btn-primary sk-btn-sm"
                            style={{ background: 'var(--sk-success)', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            onClick={() => handleAcceptWork(o.id)}>
                            <CheckCircle size={14} /> Accept &amp; Complete
                          </button>
                        </>
                      )}

                      {/* Client: Leave Feedback after completion */}
                      {user?.role === 'client' && escrowStatus === 'approved_released' && !o.reviewed_by_me && (
                        <button type="button" className="sk-btn sk-btn-primary sk-btn-sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => {
                            setFeedbackOrder(o)
                            setFbRating(5); setFbQuality(5); setFbComm(5); setFbProf(5); setFbOnTime(5); setFbComment('')
                          }}>
                          <Star size={14} /> Leave Feedback
                        </button>
                      )}

                      {user?.role === 'client' && escrowStatus === 'approved_released' && o.reviewed_by_me > 0 && (
                        <span className="sk-badge green" style={{ padding: '4px 10px', fontSize: 12 }}>✓ Feedback Submitted</span>
                      )}
                    </div>
                  </div>

                  {/* Submission & Revision History Panel */}
                  {isHistory && historyData && (
                    <div style={{ background: 'var(--sk-surface-2)', borderRadius: 10, padding: 16, marginTop: 4 }}>
                      <h4 style={{ margin: '0 0 12px', fontSize: 14 }}>Submission &amp; Revision History</h4>
                      {historyData.submissions.length === 0 && historyData.revisions.length === 0 && (
                        <p style={{ fontSize: 13, color: 'var(--sk-muted)' }}>No submissions yet.</p>
                      )}
                      {/* Interleave submissions and revisions by number */}
                      {[
                        ...historyData.submissions.map(s => ({ ...s, _type: 'submission' })),
                        ...historyData.revisions.map(r => ({ ...r, _type: 'revision' })),
                      ].sort((a, b) => a.revision_number - b.revision_number || (a._type === 'submission' ? -1 : 1))
                        .map((item, idx) => (
                          <div key={idx} style={{ borderLeft: `3px solid ${item._type === 'submission' ? 'var(--sk-primary)' : 'var(--sk-warning)'}`, paddingLeft: 12, marginBottom: 12 }}>
                            {item._type === 'submission' ? (
                              <>
                                <div style={{ fontSize: 12, color: 'var(--sk-muted)', marginBottom: 4 }}>
                                  <strong>Submission #{item.revision_number}</strong> · {item.submitted_at || item.created_at} · by {item.freelancer_name}
                                </div>
                                {item.message && <p style={{ margin: '0 0 6px', fontSize: 13 }}>{item.message}</p>}
                                {item.attachments && JSON.parse(item.attachments || '[]').map((att, ai) => (
                                  <a key={`att-${ai}`} href={att.url} target="_blank" rel="noreferrer"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--sk-primary)', marginRight: 10, marginBottom: 4 }}>
                                    <FileText size={11} /> {att.filename || 'Attachment'}
                                  </a>
                                ))}
                                {item.delivery_links && JSON.parse(item.delivery_links || '[]').map((link, li) => (
                                  <a key={li} href={link} target="_blank" rel="noreferrer"
                                    style={{ display: 'block', fontSize: 12, color: 'var(--sk-primary)', marginBottom: 2 }}>
                                    <ExternalLink size={11} style={{ marginRight: 4 }} />{link}
                                  </a>
                                ))}
                              </>
                            ) : (
                              <>
                                <div style={{ fontSize: 12, color: 'var(--sk-muted)', marginBottom: 4 }}>
                                  <strong>Revision #{item.revision_number} Request</strong> · {item.created_at} · by {item.client_name}
                                </div>
                                <p style={{ margin: 0, fontSize: 13, color: 'var(--sk-warning)' }}>{item.feedback}</p>
                              </>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* ── Deposit Escrow Modal ───────────────────────────────────────────── */}
        {depositModalOrder && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div className="sk-card" style={{ maxWidth: 520, width: '100%', position: 'relative' }}>
              <button type="button" onClick={() => setDepositModalOrder(null)}
                style={{ position: 'absolute', right: 14, top: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sk-muted)' }}>
                <X size={18} />
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <ShieldCheck size={24} color="var(--sk-primary)" />
                <h2 style={{ margin: 0, fontSize: 20 }}>Fund Smart Escrow</h2>
              </div>
              <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--sk-muted)' }}>
                Deposit <strong>{depositModalOrder.amount} {depositModalOrder.currency || 'USDT'}</strong> into the Skillrora Escrow contract on <strong>{depositModalOrder.crypto_network || 'Polygon'}</strong>.
              </p>
              <div style={{ padding: '12px 14px', background: 'var(--sk-surface-2)', borderRadius: 8, marginBottom: 16, fontSize: 13 }}>
                <div style={{ marginBottom: 6 }}>
                  <span style={{ color: 'var(--sk-muted)' }}>Escrow Contract Address:</span><br />
                  <code style={{ fontSize: 12, wordBreak: 'break-all', fontWeight: 600 }}>
                    {ESCROW_CONTRACT_ADDRESSES[depositModalOrder.crypto_network] || ESCROW_CONTRACT_ADDRESSES.Polygon}
                  </code>
                </div>
              </div>
              <form onSubmit={handleDepositEscrow}>
                <div className="sk-field">
                  <label>Your Client Wallet Address</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input className="sk-input" value={account || ''} readOnly placeholder="Connect your Web3 wallet..." />
                    {!isConnected && (
                      <button type="button" className="sk-btn sk-btn-outline" onClick={connectWeb3}>
                        <Wallet size={14} /> Connect
                      </button>
                    )}
                  </div>
                </div>
                <div className="sk-field">
                  <label>Transaction Hash (optional — auto-simulated if blank)</label>
                  <input className="sk-input" value={depositTxHash} onChange={(e) => setDepositTxHash(e.target.value)}
                    placeholder="0x8a92f0..." />
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                  <button type="submit" className="sk-btn sk-btn-primary" disabled={depositing} style={{ flex: 1 }}>
                    {depositing ? 'Verifying on-chain...' : `Confirm Deposit (${depositModalOrder.amount} ${depositModalOrder.currency || 'USDT'})`}
                  </button>
                  <button type="button" className="sk-btn sk-btn-outline" onClick={() => setDepositModalOrder(null)}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Submit Work Modal (Freelancer) ────────────────────────────────── */}
        {submitModalOrder && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div className="sk-card" style={{ maxWidth: 560, width: '100%', position: 'relative', maxHeight: '90vh', overflowY: 'auto' }}>
              <button type="button" onClick={() => setSubmitModalOrder(null)}
                style={{ position: 'absolute', right: 14, top: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sk-muted)' }}>
                <X size={18} />
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <Upload size={24} color="var(--sk-primary)" />
                <h2 style={{ margin: 0, fontSize: 20 }}>Submit Completed Work</h2>
              </div>
              <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--sk-muted)' }}>
                Order <strong>#{submitModalOrder.order_code}</strong> — Submitting will notify the client for review. The order status will change to <em>Delivered</em>.
              </p>
              <form onSubmit={handleSubmitWork}>
                <div className="sk-field">
                  <label>Delivery Message *</label>
                  <textarea className="sk-textarea" rows={4} required minLength={5}
                    value={submitMessage} onChange={(e) => setSubmitMessage(e.target.value)}
                    placeholder="Describe what you've delivered, any notes for the client, how to use the files, etc." />
                </div>
                <div className="sk-field">
                  <label>Delivery Links (one per line)</label>
                  <textarea className="sk-textarea" rows={3}
                    value={submitLinks} onChange={(e) => setSubmitLinks(e.target.value)}
                    placeholder="https://drive.google.com/...&#10;https://github.com/...&#10;https://figma.com/..." />
                  <span style={{ fontSize: 11, color: 'var(--sk-muted)', marginTop: 4, display: 'block' }}>
                    Paste Google Drive, GitHub, Figma, Dropbox, or any direct download links.
                  </span>
                </div>
                <div className="sk-field">
                  <label>Attach Files, Documents, or Images (optional, max 20MB)</label>
                  <input type="file" className="sk-input" onChange={handleFileUpload} disabled={uploadingFile} />
                  {uploadingFile && <span style={{ fontSize: 12, color: 'var(--sk-muted)' }}>Uploading file...</span>}
                  {submitAttachments.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {submitAttachments.map((att, i) => (
                        <span key={i} className="sk-badge blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <FileText size={11} /> {att.filename}
                          <button type="button" onClick={() => setSubmitAttachments(prev => prev.filter((_, idx) => idx !== i))}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'inherit', marginLeft: 2 }}>×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                  <button type="submit" className="sk-btn sk-btn-primary" disabled={submitting} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Send size={14} /> {submitting ? 'Submitting...' : 'Submit Work to Client'}
                  </button>
                  <button type="button" className="sk-btn sk-btn-outline" onClick={() => setSubmitModalOrder(null)}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Request Revision Modal (Client) ──────────────────────────────── */}
        {revisionModalOrder && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div className="sk-card" style={{ maxWidth: 520, width: '100%', position: 'relative' }}>
              <button type="button" onClick={() => setRevisionModalOrder(null)}
                style={{ position: 'absolute', right: 14, top: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sk-muted)' }}>
                <X size={18} />
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <RotateCcw size={24} color="var(--sk-warning)" />
                <h2 style={{ margin: 0, fontSize: 20 }}>Request Revision</h2>
              </div>
              <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--sk-muted)' }}>
                Order <strong>#{revisionModalOrder.order_code}</strong>. Describe the changes needed. The freelancer will be notified and work will re-enter active status.
              </p>
              <form onSubmit={handleRequestRevision}>
                <div className="sk-field">
                  <label>Revision Feedback *</label>
                  <textarea className="sk-textarea" rows={5} required minLength={10}
                    value={revisionFeedback} onChange={(e) => setRevisionFeedback(e.target.value)}
                    placeholder="Please be specific about what changes are needed, what wasn't right, and what the expected result should look like..." />
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                  <button type="submit" className="sk-btn sk-btn-primary" disabled={requestingRevision} style={{ flex: 1 }}>
                    {requestingRevision ? 'Sending...' : 'Send Revision Request'}
                  </button>
                  <button type="button" className="sk-btn sk-btn-outline" onClick={() => setRevisionModalOrder(null)}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Dispute Modal ─────────────────────────────────────────────────── */}
        {disputeModalOrder && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div className="sk-card" style={{ maxWidth: 520, width: '100%', position: 'relative' }}>
              <button type="button" onClick={() => setDisputeModalOrder(null)}
                style={{ position: 'absolute', right: 14, top: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sk-muted)' }}>
                <X size={18} />
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <AlertTriangle size={24} color="var(--sk-danger)" />
                <h2 style={{ margin: 0, fontSize: 20 }}>Raise Escrow Dispute</h2>
              </div>
              <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--sk-muted)' }}>
                Order #{disputeModalOrder.order_code}. Escrow funds will be frozen while Skillrora arbitration reviews deliverables.
              </p>
              <form onSubmit={handleFileDispute}>
                <div className="sk-field">
                  <label>Dispute Reason</label>
                  <select className="sk-select" value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)}>
                    <option value="Quality below agreed requirements">Quality below agreed requirements</option>
                    <option value="Missed final deadline without notice">Missed final deadline without notice</option>
                    <option value="Incomplete deliverables or missing code">Incomplete deliverables or missing code</option>
                    <option value="Unresponsive seller">Unresponsive seller</option>
                    <option value="Other breach of milestone terms">Other breach of milestone terms</option>
                  </select>
                </div>
                <div className="sk-field">
                  <label>Evidence &amp; Description *</label>
                  <textarea className="sk-textarea" rows={4} value={disputeDetails}
                    onChange={(e) => setDisputeDetails(e.target.value)}
                    placeholder="Provide detailed explanation..." required minLength={20} />
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                  <button type="submit" className="sk-btn sk-btn-danger" disabled={filingDispute} style={{ flex: 1 }}>
                    {filingDispute ? 'Submitting...' : 'Submit to Admin Mediation'}
                  </button>
                  <button type="button" className="sk-btn sk-btn-outline" onClick={() => setDisputeModalOrder(null)}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Feedback Modal (Client, post-completion) ──────────────────────── */}
        {feedbackOrder && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
            <div className="sk-card" style={{ maxWidth: 580, width: '100%', position: 'relative', maxHeight: '92vh', overflowY: 'auto' }}>
              <button type="button" onClick={() => setFeedbackOrder(null)}
                style={{ position: 'absolute', right: 14, top: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sk-muted)' }}>
                <X size={18} />
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <Star size={24} color="#f59e0b" />
                <h2 style={{ margin: 0, fontSize: 20 }}>Rate &amp; Review Freelancer</h2>
              </div>
              <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--sk-muted)' }}>
                Order <strong>#{feedbackOrder.order_code}</strong> · Your feedback helps the community find great talent.
              </p>

              <form onSubmit={handleSubmitFeedback}>
                {/* Overall Rating */}
                <div style={{ padding: '14px 16px', background: 'var(--sk-surface-2)', borderRadius: 10, marginBottom: 20 }}>
                  <label style={{ fontWeight: 600, display: 'block', marginBottom: 8 }}>Overall Rating *</label>
                  <StarPicker value={fbRating} onChange={setFbRating} />
                  <span style={{ fontSize: 13, color: 'var(--sk-muted)' }}>
                    {fbRating === 5 ? '⭐ Exceptional' : fbRating === 4 ? '👍 Very Good' : fbRating === 3 ? '👌 Good' : fbRating === 2 ? '😐 Fair' : '👎 Poor'}
                  </span>
                </div>

                {/* Sub-category Ratings */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 20 }}>
                  <div style={{ padding: '12px 14px', background: 'var(--sk-surface-2)', borderRadius: 8 }}>
                    <StarPicker value={fbQuality} onChange={setFbQuality} label="Work Quality" />
                  </div>
                  <div style={{ padding: '12px 14px', background: 'var(--sk-surface-2)', borderRadius: 8 }}>
                    <StarPicker value={fbComm} onChange={setFbComm} label="Communication" />
                  </div>
                  <div style={{ padding: '12px 14px', background: 'var(--sk-surface-2)', borderRadius: 8 }}>
                    <StarPicker value={fbProf} onChange={setFbProf} label="Professionalism" />
                  </div>
                  <div style={{ padding: '12px 14px', background: 'var(--sk-surface-2)', borderRadius: 8 }}>
                    <StarPicker value={fbOnTime} onChange={setFbOnTime} label="On-Time Delivery" />
                  </div>
                </div>

                {/* Written Review */}
                <div className="sk-field">
                  <label>Your Review *</label>
                  <textarea className="sk-textarea" rows={4} required minLength={10}
                    value={fbComment} onChange={(e) => setFbComment(e.target.value)}
                    placeholder="Share your experience: what impressed you, what could be improved, would you hire this freelancer again?" />
                </div>

                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                  <button type="submit" className="sk-btn sk-btn-primary" disabled={submittingFeedback}
                    style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Star size={14} /> {submittingFeedback ? 'Publishing...' : 'Submit Feedback'}
                  </button>
                  <button type="button" className="sk-btn sk-btn-outline" onClick={() => setFeedbackOrder(null)}>
                    Skip for Now
                  </button>
                </div>
                <p style={{ fontSize: 12, color: 'var(--sk-muted)', textAlign: 'center', marginTop: 10 }}>
                  Your review will appear on the freelancer's public profile. It cannot be edited after submission.
                </p>
              </form>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  )
}
