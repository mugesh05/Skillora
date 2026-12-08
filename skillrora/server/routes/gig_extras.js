// server/routes/gig_extras.js
import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Create a gig extra (admin or gig owner)
router.post('/', requireAuth, (req, res) => {
  const { gig_id, title, description = '', price, currency = 'USDT', crypto_network = 'Polygon' } = req.body || {};
  const numericPrice = Number(price);
  if (!gig_id || !title || !Number.isFinite(numericPrice) || numericPrice <= 0) {
    return res.status(400).json({ error: 'gig_id, title, and a positive price are required' });
  }
  const gig = db.prepare('SELECT seller_id FROM gigs WHERE id = ?').get(gig_id);
  if (!gig) return res.status(404).json({ error: 'Gig not found' });
  if (req.user.role !== 'admin' && gig.seller_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the gig owner or an admin can add gig extras' });
  }
  const stmt = db.prepare(`INSERT INTO gig_extras (gig_id, title, description, price, currency, crypto_network)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const info = stmt.run(gig_id, String(title).trim(), String(description || '').trim(), numericPrice, currency, crypto_network);
  const extra = db.prepare('SELECT * FROM gig_extras WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ extra });
});

// List extras for a gig
router.get('/gig/:gigId', (req, res) => {
  const { gigId } = req.params;
  const extras = db.prepare('SELECT * FROM gig_extras WHERE gig_id = ?').all(gigId);
  res.json({ extras });
});

export default router;
