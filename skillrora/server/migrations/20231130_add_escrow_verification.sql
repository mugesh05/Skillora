-- Migration: add escrow verification columns and unique index
-- Add columns to orders table for confirmations and verification timestamp
ALTER TABLE orders ADD COLUMN escrow_confirmations INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN escrow_verified_at TEXT;
-- Ensure transaction hash is unique to prevent replay attacks
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_escrow_tx_hash
ON orders (escrow_tx_hash)
WHERE escrow_tx_hash IS NOT NULL AND escrow_tx_hash <> '';
