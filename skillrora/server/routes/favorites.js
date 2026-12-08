// server/routes/favorites.js
import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Toggle favorite (add if not exists, remove if exists)
router.post('/', requireAuth, (req, res) => {
  const { target_type = 'gig', target_id } = req.body || {};
  const user_id = req.user.id;
  if (!target_id) return res.status(400).json({ error: 'target_id required' });

  const exists = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND gig_id = ?')
    .get(user_id, Number(target_id));
  if (exists) {
    db.prepare('DELETE FROM favorites WHERE id = ?').run(exists.id);
    return res.json({ favorited: false });
  }
  const info = db.prepare('INSERT INTO favorites (user_id, gig_id, target_type, target_id) VALUES (?,?,?,?)')
    .run(user_id, Number(target_id), target_type, Number(target_id));
  res.json({ favorited: true, id: info.lastInsertRowid });
});

// List user's favorites
router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM favorites WHERE user_id = ?').all(req.user.id);
  res.json({ favorites: rows });
});

export default router;
