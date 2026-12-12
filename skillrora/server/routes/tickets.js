import express from 'express'
import rateLimit from 'express-rate-limit'
import { db, withTransaction } from '../db.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { sendEmail } from '../services/email.js'

const router = express.Router()
const categories = new Set(['payment', 'order', 'account', 'technical_issue', 'refund', 'other'])
const priorities = new Set(['low', 'normal', 'high', 'urgent'])
const statuses = new Set(['open', 'in_progress', 'resolved', 'closed'])
const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many tickets created. Please try again later.' },
})
const positiveInt = (value, fallback) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}
const ticketWithReplies = (ticket) => ({
  ...ticket,
  replies: db.prepare(`
    SELECT r.id, r.user_id, u.name AS author_name, u.role AS author_role, r.message, r.created_at
    FROM ticket_replies r JOIN users u ON u.id = r.user_id
    WHERE r.ticket_id = ? ORDER BY r.id
  `).all(ticket.id),
})

router.use(requireAuth)

router.post('/', createLimiter, async (req, res) => {
  const { subject, description, category = 'other', priority = 'normal' } = req.body || {}
  if (typeof subject !== 'string' || subject.trim().length < 3 || subject.trim().length > 200) {
    return res.status(400).json({ error: 'Subject must be between 3 and 200 characters.' })
  }
  if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 5000) {
    return res.status(400).json({ error: 'Description must be between 10 and 5000 characters.' })
  }
  if (!categories.has(category)) return res.status(400).json({ error: 'Invalid ticket category.' })
  if (!priorities.has(priority)) return res.status(400).json({ error: 'Invalid ticket priority.' })

  const info = db.prepare(`
    INSERT INTO tickets (user_id, subject, description, category, priority)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, subject.trim(), description.trim(), category, priority)
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(info.lastInsertRowid)
  const email = await sendEmail({
    to: req.user.email,
    subject: `Skillrora support ticket #${ticket.id} received`,
    text: `We received your support request: ${ticket.subject}. You can follow its status in your Skillrora support history.`,
  })
  res.status(201).json({
    ticket: ticketWithReplies(ticket),
    message: email.sent
      ? 'Your support ticket was created.'
      : email.configured
        ? 'Your ticket was created, but its email confirmation could not be sent.'
        : 'Your ticket was created. Email confirmations are not configured.',
    emailSent: email.sent,
  })
})

router.get('/', (req, res) => {
  const page = positiveInt(req.query.page, 1)
  const limit = Math.min(positiveInt(req.query.limit, 20), 50)
  const tickets = db.prepare(`
    SELECT * FROM tickets WHERE user_id = ?
    ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?
  `).all(req.user.id, limit, (page - 1) * limit)
  const total = db.prepare('SELECT COUNT(*) AS count FROM tickets WHERE user_id = ?').get(req.user.id).count
  res.json({ tickets: tickets.map(ticketWithReplies), page, limit, total })
})

router.get('/all', requireRole('admin'), (req, res) => {
  const page = positiveInt(req.query.page, 1)
  const limit = Math.min(positiveInt(req.query.limit, 20), 50)
  const filters = []
  const params = []
  for (const [field, allowed] of [['status', statuses], ['category', categories], ['priority', priorities]]) {
    const value = req.query[field]
    if (value) {
      if (!allowed.has(value)) return res.status(400).json({ error: `Invalid ticket ${field} filter.` })
      filters.push(`t.${field} = ?`)
      params.push(value)
    }
  }
  if (req.query.assigned_admin_id) {
    const assigned = Number(req.query.assigned_admin_id)
    if (!Number.isInteger(assigned) || assigned < 0) return res.status(400).json({ error: 'Invalid assignee filter.' })
    filters.push(assigned === 0 ? 't.assigned_admin_id IS NULL' : 't.assigned_admin_id = ?')
    if (assigned) params.push(assigned)
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
  const tickets = db.prepare(`
    SELECT t.*, u.name AS user_name, u.email AS user_email, a.name AS assignee_name
    FROM tickets t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN users a ON a.id = t.assigned_admin_id
    ${where}
    ORDER BY t.updated_at DESC, t.id DESC LIMIT ? OFFSET ?
  `).all(...params, limit, (page - 1) * limit)
  const total = db.prepare(`SELECT COUNT(*) AS count FROM tickets t ${where}`).get(...params).count
  res.json({ tickets: tickets.map(ticketWithReplies), page, limit, total })
})

router.get('/:id', (req, res) => {
  const id = positiveInt(req.params.id, 0)
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(id, req.user.id)
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' })
  res.json({ ticket: ticketWithReplies(ticket) })
})

router.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = positiveInt(req.params.id, 0)
  const { status, priority, assigned_admin_id: assigneeId, admin_reply: reply } = req.body || {}
  if (status !== undefined && !statuses.has(status)) return res.status(400).json({ error: 'Invalid status.' })
  if (priority !== undefined && !priorities.has(priority)) return res.status(400).json({ error: 'Invalid priority.' })
  if (assigneeId !== undefined && assigneeId !== null && !Number.isInteger(assigneeId)) {
    return res.status(400).json({ error: 'Assignee must be an admin user ID or null.' })
  }
  if (reply !== undefined && (typeof reply !== 'string' || reply.trim().length < 1 || reply.trim().length > 5000)) {
    return res.status(400).json({ error: 'Reply must be between 1 and 5000 characters.' })
  }
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' })
  if (assigneeId != null) {
    const assignee = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin'").get(assigneeId)
    if (!assignee) return res.status(400).json({ error: 'Assignee must be an admin user.' })
  }

  withTransaction(() => {
    db.prepare(`
      UPDATE tickets
      SET status = ?, priority = ?, assigned_admin_id = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(status ?? ticket.status, priority ?? ticket.priority, assigneeId === undefined ? ticket.assigned_admin_id : assigneeId, id)
    if (reply !== undefined) {
      db.prepare('INSERT INTO ticket_replies (ticket_id, user_id, message) VALUES (?, ?, ?)').run(id, req.user.id, reply.trim())
      db.prepare(`
        INSERT INTO notifications (user_id, type, title, body, link)
        VALUES (?, 'support', 'Support replied to your ticket', ?, '/support')
      `).run(ticket.user_id, `A support reply was added to ticket #${id}.`)
    }
  })
  const updated = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)
  let emailSent = false
  if (reply !== undefined) {
    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(ticket.user_id)
    const email = await sendEmail({
      to: user.email,
      subject: `Skillrora replied to support ticket #${id}`,
      text: `A support reply was added to "${ticket.subject}". Sign in to view the reply and your ticket history.`,
    })
    emailSent = email.sent
  }
  res.json({ ticket: ticketWithReplies(updated), emailSent })
})

export default router
