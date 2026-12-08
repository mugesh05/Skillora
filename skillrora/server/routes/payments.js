import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { verifyEscrowTransaction } from '../services/blockchainVerifier.js';

const router = Router();

/**
 * Verify escrow deposit transaction.
 * Body: { orderId, txHash, network, tokenAddress, amount }
 */
router.post('/payments/escrow/verify', requireAuth, requireRole('client'), async (req, res) => {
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
 * Body: { orderId }
 */
router.post('/payments/release', requireAuth, requireRole('client'), (req, res) => {
  const { orderId } = req.body || {};
  if (!orderId) return res.status(400).json({ error: 'orderId required' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  if (!['in_escrow', 'work_delivered'].includes(order.escrow_status)) {
    return res.status(400).json({ error: 'Escrow not in releasable state' });
  }
  // In a real implementation we would call the smart contract to release funds.
  // Here we simply mark as released.
  const now = new Date().toISOString();
  db.prepare('UPDATE orders SET escrow_status = ?, escrow_verified_at = ?, release_tx_hash = ? WHERE id = ?')
    .run('approved_released', now, 'manual-release-' + Date.now(), orderId);
  return res.json({ success: true, message: 'Funds released' });
});

export default router;
