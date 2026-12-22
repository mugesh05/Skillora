import { useCallback, useEffect, useState } from 'react'
import Header from '../components/Header.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../lib/api.js'

const categories = [
  ['payment', 'Payment'],
  ['order', 'Order'],
  ['account', 'Account'],
  ['technical_issue', 'Technical issue'],
  ['refund', 'Refund'],
  ['other', 'Other'],
]
const priorities = ['low', 'normal', 'high', 'urgent']
const statuses = ['open', 'in_progress', 'resolved', 'closed']
const pretty = (value) => value.replaceAll('_', ' ')

function TicketDetails({ ticket }) {
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--sk-border)', paddingTop: 8 }}>
      <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{ticket.description}</p>
      {ticket.replies.map((reply) => (
        <div key={reply.id} style={{ borderLeft: '3px solid var(--sk-primary)', padding: '4px 12px', margin: '10px 0' }}>
          <strong>{reply.author_role === 'admin' ? 'LynxWorker Support' : reply.author_name}</strong>
          <p style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{reply.message}</p>
          <small>{reply.created_at}</small>
        </div>
      ))}
    </div>
  )
}

export default function Support() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [tickets, setTickets] = useState([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [filter, setFilter] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('other')
  const [priority, setPriority] = useState('normal')
  const [replies, setReplies] = useState({})
  const [notice, setNotice] = useState({ type: '', text: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const loadTickets = useCallback(async () => {
    setLoading(true)
    setNotice({ type: '', text: '' })
    try {
      const query = new URLSearchParams({ page: String(page), limit: '20' })
      if (isAdmin && filter) query.set('status', filter)
      const data = await api(`/api/tickets${isAdmin ? '/all' : ''}?${query}`)
      setTickets(data.tickets || [])
      setTotal(data.total || 0)
    } catch (error) {
      setNotice({ type: 'error', text: error.message })
    } finally {
      setLoading(false)
    }
  }, [filter, isAdmin, page])

  useEffect(() => { loadTickets() }, [loadTickets])

  const createTicket = async (event) => {
    event.preventDefault()
    setSaving(true)
    setNotice({ type: '', text: '' })
    try {
      const data = await api('/api/tickets', {
        method: 'POST',
        body: { subject, description, category, priority },
      })
      setSubject('')
      setDescription('')
      setNotice({ type: 'success', text: data.message })
      setPage(1)
      await loadTickets()
    } catch (error) {
      setNotice({ type: 'error', text: error.message })
    } finally {
      setSaving(false)
    }
  }

  const updateTicket = async (ticket) => {
    setSaving(true)
    setNotice({ type: '', text: '' })
    const reply = replies[ticket.id]?.trim()
    try {
      const data = await api(`/api/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: {
          status: ticket.status,
          priority: ticket.priority,
          assigned_admin_id: ticket.assigned_admin_id ?? null,
          ...(reply ? { admin_reply: reply } : {}),
        },
      })
      setReplies((current) => ({ ...current, [ticket.id]: '' }))
      setNotice({ type: 'success', text: reply && !data.emailSent
        ? 'Ticket updated. Email notification was not sent; check the email configuration.'
        : 'Ticket updated successfully.' })
      await loadTickets()
    } catch (error) {
      setNotice({ type: 'error', text: error.message })
    } finally {
      setSaving(false)
    }
  }

  const changeTicket = (id, field, value) => {
    setTickets((current) => current.map((ticket) => ticket.id === id ? { ...ticket, [field]: value } : ticket))
  }

  return (
    <div className="page">
      <Header />
      <main className="sk-container" style={{ maxWidth: 960, paddingTop: 32, paddingBottom: 48 }}>
        <h1>{isAdmin ? 'Support ticket inbox' : 'Contact support'}</h1>
        <p style={{ color: 'var(--sk-muted)' }}>
          {isAdmin ? 'Review, assign, reply to, and close customer support tickets.' : 'Create a private ticket and follow replies and status updates here.'}
        </p>
        {notice.text && <div className={`sk-alert ${notice.type}`} role="status">{notice.text}</div>}

        {!isAdmin && (
          <form className="sk-card" onSubmit={createTicket} style={{ margin: '20px 0' }}>
            <h2>Create a support ticket</h2>
            <div className="sk-field">
              <label htmlFor="support-subject">Subject</label>
              <input id="support-subject" className="sk-input" value={subject} onChange={(event) => setSubject(event.target.value)} minLength={3} maxLength={200} required />
            </div>
            <div className="sk-field">
              <label htmlFor="support-category">Category</label>
              <select id="support-category" className="sk-input" value={category} onChange={(event) => setCategory(event.target.value)}>
                {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div className="sk-field">
              <label htmlFor="support-priority">Priority</label>
              <select id="support-priority" className="sk-input" value={priority} onChange={(event) => setPriority(event.target.value)}>
                {priorities.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}
              </select>
            </div>
            <div className="sk-field">
              <label htmlFor="support-description">Describe the issue</label>
              <textarea id="support-description" className="sk-input" rows={5} value={description} onChange={(event) => setDescription(event.target.value)} minLength={10} maxLength={5000} required />
            </div>
            <button type="submit" className="sk-btn sk-btn-primary" disabled={saving}>{saving ? 'Submitting…' : 'Submit ticket'}</button>
          </form>
        )}

        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <h2>{isAdmin ? 'All tickets' : 'Your ticket history'}</h2>
            {isAdmin && (
              <div className="sk-field" style={{ margin: 0 }}>
                <label htmlFor="ticket-status-filter">Filter by status</label>
                <select id="ticket-status-filter" className="sk-input" value={filter} onChange={(event) => { setPage(1); setFilter(event.target.value) }}>
                  <option value="">All statuses</option>
                  {statuses.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}
                </select>
              </div>
            )}
          </div>
          {loading ? <p role="status">Loading tickets…</p> : tickets.length === 0
            ? <div className="sk-card"><p>{isAdmin ? 'No tickets match this filter.' : 'No support tickets yet.'}</p></div>
            : tickets.map((ticket) => (
              <article className="sk-card" key={ticket.id} style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <h3 style={{ margin: 0 }}>#{ticket.id} · {ticket.subject}</h3>
                    <p style={{ margin: '6px 0', color: 'var(--sk-muted)' }}>
                      {ticket.category.replaceAll('_', ' ')} · {ticket.priority} · {ticket.status}
                      {isAdmin && ` · ${ticket.user_name} (${ticket.user_email})`}
                    </p>
                  </div>
                  <small>Updated {ticket.updated_at}</small>
                </div>
                {isAdmin ? (
                  <>
                    <TicketDetails ticket={ticket} />
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                      <div className="sk-field">
                        <label htmlFor={`ticket-status-${ticket.id}`}>Status</label>
                        <select id={`ticket-status-${ticket.id}`} className="sk-input" value={ticket.status} onChange={(event) => changeTicket(ticket.id, 'status', event.target.value)}>
                          {statuses.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}
                        </select>
                      </div>
                      <div className="sk-field">
                        <label htmlFor={`ticket-priority-${ticket.id}`}>Priority</label>
                        <select id={`ticket-priority-${ticket.id}`} className="sk-input" value={ticket.priority} onChange={(event) => changeTicket(ticket.id, 'priority', event.target.value)}>
                          {priorities.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}
                        </select>
                      </div>
                      <div className="sk-field">
                        <label htmlFor={`ticket-assignee-${ticket.id}`}>Assignment</label>
                        <select id={`ticket-assignee-${ticket.id}`} className="sk-input" value={ticket.assigned_admin_id || ''} onChange={(event) => changeTicket(ticket.id, 'assigned_admin_id', event.target.value ? Number(event.target.value) : null)}>
                          <option value="">Unassigned</option>
                          {ticket.assigned_admin_id && ticket.assigned_admin_id !== user.id && (
                            <option value={ticket.assigned_admin_id}>{ticket.assignee_name || `Admin ${ticket.assigned_admin_id}`}</option>
                          )}
                          <option value={user.id}>Assign to me</option>
                        </select>
                      </div>
                    </div>
                    <div className="sk-field">
                      <label htmlFor={`ticket-reply-${ticket.id}`}>Reply to customer</label>
                      <textarea id={`ticket-reply-${ticket.id}`} className="sk-input" rows={3} maxLength={5000} value={replies[ticket.id] || ''} onChange={(event) => setReplies((current) => ({ ...current, [ticket.id]: event.target.value }))} />
                    </div>
                    <button type="button" className="sk-btn sk-btn-primary" disabled={saving} onClick={() => updateTicket(ticket)}>Save ticket</button>
                  </>
                ) : <TicketDetails ticket={ticket} />}
              </article>
            ))}
          {!loading && total > 20 && (
            <nav aria-label="Ticket pages" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'center', marginTop: 20 }}>
              <button type="button" className="sk-btn sk-btn-outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
              <span>Page {page} of {Math.ceil(total / 20)}</span>
              <button type="button" className="sk-btn sk-btn-outline" disabled={page >= Math.ceil(total / 20)} onClick={() => setPage((value) => value + 1)}>Next</button>
            </nav>
          )}
        </section>
      </main>
      <Footer />
    </div>
  )
}
