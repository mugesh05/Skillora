// server/routes/milestones.js
import express from 'express';
import { ethers } from 'ethers';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { verifyEscrowTransaction } from '../services/blockchainVerifier.js';
import { escrowMode } from '../services/blockchainVerifier.js';

const router = express.Router();

// Create a milestone for an order
router.post('/', requireAuth, (req, res) => {
  const { order_id, title, description = '', amount, currency = 'USDT', crypto_network = 'Polygon' } = req.body || {};
  const numericAmount = Number(amount);
  if (!order_id || !title || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ error: 'order_id, title, and a positive amount are required' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(order_id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.client_id !== req.user.id && order.freelancer_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Not authorized for this order' });
  }
  const stmt = db.prepare(`INSERT INTO milestones (order_id, title, description, amount, currency, crypto_network, status)
    VALUES (?,?,?,?,?,?,'pending')`);
  const info = stmt.run(order_id, String(title).trim(), String(description || '').trim(), numericAmount, currency, crypto_network);
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ milestone });
});

// Deposit escrow for a milestone (client provides txHash)
router.post('/:id/deposit', requireAuth, requireRole('client'), async (req, res) => {
  if (escrowMode() !== 'onchain') {
    return res.status(503).json({ error: 'On-chain escrow is disabled.' });
  }
  const { id } = req.params;
  const { txHash } = req.body || {};
  if (!txHash) return res.status(400).json({ error: 'txHash required' });
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(id);
  if (!milestone) return res.status(404).json({ error: 'Milestone not found' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(milestone.order_id);
  if (!order || order.client_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to fund this milestone' });
  }
  if (!process.env.ESCROW_ADDRESS) {
    return res.status(503).json({ error: 'Escrow contract not configured' });
  }
  try {
    const verification = await verifyEscrowTransaction({
      txHash,
      network: milestone.crypto_network,
      tokenAddress: process.env.TOKEN_ADDRESS || '',
      recipient: process.env.ESCROW_ADDRESS,
      amount: Number(milestone.amount),
    });
    db.prepare(`UPDATE milestones SET escrow_tx_hash = ?, escrow_confirmations = ?, status = ?, escrow_verified_at = datetime('now') WHERE id = ?`)
      .run(txHash, verification.confirmations || 0, 'deposited', id);
    res.json({ success: true, milestone: db.prepare('SELECT * FROM milestones WHERE id = ?').get(id) });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

// Release milestone escrow to freelancer (calls MilestoneEscrow contract)
router.post('/:id/release', requireAuth, requireRole('client'), async (req, res) => {
  if (escrowMode() !== 'onchain') {
    return res.status(503).json({ error: 'On-chain escrow release is disabled.' });
  }
  const { id } = req.params;
  const milestone = db.prepare('SELECT * FROM milestones WHERE id = ?').get(id);
  if (!milestone) return res.status(404).json({ error: 'Milestone not found' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(milestone.order_id);
  if (!order || order.client_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to release this milestone' });
  }
  if (milestone.status !== 'deposited') return res.status(400).json({ error: 'Milestone not deposited' });
  if (!process.env.ESCROW_ADDRESS || !process.env.PRIVATE_KEY) {
    return res.status(503).json({ error: 'Escrow contract not configured' });
  }
  const providerUrl = {
    Polygon: process.env.RPC_POLYGON_AMOY,
    Ethereum: process.env.RPC_ETHEREUM_SEPOLIA,
    Arbitrum: process.env.RPC_ARBITRUM_SEPOLIA,
  }[milestone.crypto_network || 'Polygon'];
  if (!providerUrl) {
    return res.status(503).json({ error: 'RPC URL not configured for network' });
  }
  try {
    const provider = new ethers.JsonRpcProvider(providerUrl);
    const signer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
    const contract = new ethers.Contract(process.env.ESCROW_ADDRESS, ['function release(uint256 _milestoneId) external'], signer);
    const tx = await contract.release(BigInt(req.body?.onChainMilestoneId || milestone.id));
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) {
      return res.status(400).json({ error: 'On-chain milestone release failed' });
    }
    db.prepare(`UPDATE milestones SET status = ?, escrow_tx_hash = ?, escrow_verified_at = datetime('now') WHERE id = ?`)
      .run('released', receipt.hash || receipt.transactionHash, id);
    res.json({ success: true, releaseTx: receipt.hash || receipt.transactionHash, milestone: db.prepare('SELECT * FROM milestones WHERE id = ?').get(id) });
  } catch (e) {
    console.error('Milestone release error:', e);
    res.status(400).json({ error: e.message || 'On-chain milestone release failed' });
  }
});

export default router;
