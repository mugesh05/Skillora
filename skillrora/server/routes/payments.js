import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { verifyEscrowTransaction } from '../services/blockchainVerifier.js';
import { escrowMode } from '../services/blockchainVerifier.js';

const router = Router();

/**
 * Verify escrow deposit transaction.
 * Body: { orderId, txHash, network, tokenAddress, amount }
 */
router.post('/payments/escrow/verify', requireAuth, requireRole('client'), async (req, res) => {
  if (escrowMode() !== 'onchain') {
    return res.status(503).json({ error: 'On-chain escrow is disabled until the production escrow implementation is reviewed and tested.' });
  }
  const { orderId, txHash, network, tokenAddress, amount } = req.body || {};
  if (!orderId || !txHash || !network || !tokenAddress || !amount) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  // Fetch order
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  // Disabled state: missing env vars
  if (!process.env.ESCROW_ADDRESS) {
    return res.status(503).json({ error: 'Escrow service not configured' });
  }
  try {
    const verification = await verifyEscrowTransaction({
      txHash,
      network,
      tokenAddress,
      recipient: process.env.ESCROW_ADDRESS,
      amount: Number(amount),
    });
    // Update order atomically
    const now = new Date().toISOString();
    const stmt = db.prepare(`UPDATE orders SET escrow_status = 'in_escrow', escrow_tx_hash = ?, escrow_confirmations = ?, escrow_verified_at = ?, client_wallet = ?, freelancer_wallet = ? WHERE id = ?`);
    stmt.run(
      txHash,
      verification.confirmations,
      now,
      order.client_wallet || req.user.wallet_address,
      order.freelancer_wallet,
      orderId
    );
    return res.json({ success: true, verification });
  } catch (e) {
    console.error('Escrow verification error', e);
    return res.status(400).json({ error: e.message });
  }
});

/**
 * Release escrow funds to freelancer after buyer approval.
 * Requires verified on-chain release via /api/orders/:id/escrow/release.
 */
router.post('/payments/release', requireAuth, requireRole('client'), (_req, res) => {
  return res.status(400).json({
    error: 'Direct placeholder release is disabled. Use POST /api/orders/:id/escrow/release with a configured escrow contract.',
  });
});

export default router;
