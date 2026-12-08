-- Migration: add gig_extras table
CREATE TABLE IF NOT EXISTS gig_extras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gig_id INTEGER NOT NULL REFERENCES gigs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  price INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USDT',
  crypto_network TEXT NOT NULL DEFAULT 'Polygon',
  created_at TEXT DEFAULT (datetime('now'))
);