// server/routes/milestones.js
import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Create a milestone for an order
router.post('/', requireAuth, requireRole('client'), (req, res) => {
  const { order_id, title, description = '', amount, currency = 'USDT', crypto_network = 'Polygon' } = req.body || {};
  const numericAmount = Number(amount);
  if (!order_id || !title || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ error: 'order_id, title, and a positive amount are required' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(order_id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the order client can create milestones.' });
  }
  const stmt = db.prepare(`INSERT INTO milestones (order_id, title, description, amount, currency, crypto_network, status)
    VALUES (?,?,?,?,?,?,'pending')`);
  const info = stmt.run(order_id, String(title).trim(), String(description || '').trim(), numericAmount, currency, crypto_network);
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ milestone });
});

router.get('/order/:orderId', requireAuth, (req, res) => {
  const orderId = Number(req.params.orderId)
  if (!Number.isInteger(orderId) || orderId < 1) {
    return res.status(400).json({ error: 'Invalid order ID.' })
  }
  const order = db.prepare('SELECT id, client_id, freelancer_id FROM orders WHERE id = ?').get(orderId)
  if (!order) return res.status(404).json({ error: 'Order not found.' })
  if (order.client_id !== req.user.id && order.freelancer_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Not authorized for this order.' })
  }
  const milestones = db.prepare('SELECT * FROM milestones WHERE order_id = ? ORDER BY id').all(orderId)
  res.json({ milestones })
})

router.post('/:id/deposit', requireAuth, requireRole('client'), (_req, res) => {
  res.status(503).json({ error: 'Milestone escrow deposits are unavailable in this release. Do not send funds.' });
});

router.post('/:id/release', requireAuth, requireRole('client'), (_req, res) => {
  res.status(503).json({ error: 'Milestone escrow releases are unavailable in this release. No payment state was changed.' });
});

export default router;
