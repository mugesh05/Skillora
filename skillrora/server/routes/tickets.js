// server/routes/tickets.js
import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Create a support ticket (buyer or freelancer)
router.post('/', requireAuth, (req, res) => {
  const { subject, description } = req.body || {};
  const user_id = req.user.id;
  if (!subject || !description) return res.status(400).json({ error: 'subject and description required' });
  const stmt = db.prepare('INSERT INTO tickets (user_id, subject, description) VALUES (?,?,?)');
  const info = stmt.run(user_id, String(subject).trim(), String(description).trim());
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ticket });
});

// List tickets for the authenticated user
router.get('/', requireAuth, (req, res) => {
  const tickets = req.user.role === 'admin'
    ? db.prepare('SELECT * FROM tickets ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ tickets });
});

// Admin can update status / reply
router.patch('/:id', requireAuth, requireRole('admin'), (req, res) => {
  const { id } = req.params;
  const { status, admin_reply } = req.body || {};
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  const stmt = db.prepare(`UPDATE tickets SET status = ?, admin_reply = ?, updated_at = datetime('now') WHERE id = ?`);
  stmt.run(status || ticket.status, admin_reply ?? ticket.admin_reply, id);
  res.json({ ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) });
});

export default router;
