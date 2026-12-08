// server/routes/offers.js
import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

/**
 * Create a custom offer for a gig.
 * Body: { gig_id, price, currency?, crypto_network?, message? }
 */
router.post('/', requireAuth, async (req, res) => {
  try {
    const { gig_id, price, currency = 'USDT', crypto_network = 'Polygon', message = '' } = req.body || {};
    const buyer_id = req.user.id;
    const numericPrice = Number(price);
    if (!gig_id || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ error: 'Valid gig_id and positive price are required' });
    }
    const gig = db.prepare('SELECT seller_id FROM gigs WHERE id = ?').get(gig_id);
    if (!gig) {
      return res.status(404).json({ error: 'Gig not found' });
    }
    if (gig.seller_id === buyer_id) {
      return res.status(400).json({ error: 'Cannot create an offer on your own gig' });
    }
    const insert = db.prepare(`INSERT INTO offers (gig_id, buyer_id, seller_id, message, price, currency, crypto_network, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`);
    const info = insert.run(gig_id, buyer_id, gig.seller_id, String(message || '').trim(), numericPrice, currency, crypto_network);
    const newOffer = db.prepare('SELECT * FROM offers WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ offer: newOffer });
  } catch (e) {
    console.error('Offer creation error:', e);
    res.status(500).json({ error: 'Failed to create offer' });
  }
});

export default router;
