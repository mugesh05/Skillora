DROP INDEX IF EXISTS idx_orders_escrow_tx_hash;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_escrow_tx_hash
ON orders (escrow_tx_hash)
WHERE escrow_tx_hash IS NOT NULL AND escrow_tx_hash <> '';
