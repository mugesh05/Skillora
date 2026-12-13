import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.post('/payments/escrow/verify', requireAuth, requireRole('client'), (_req, res) => {
  res.status(503).json({ error: 'Escrow verification is unavailable in this release. No payment state was changed.' });
});

router.post('/payments/release', requireAuth, requireRole('client'), (_req, res) => {
  res.status(503).json({ error: 'Escrow releases are unavailable in this release. No payment state was changed.' });
});

export default router;
