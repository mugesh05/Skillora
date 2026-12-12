import 'dotenv/config';
// Existing imports
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { authLimiter } from './middleware/rateLimiter.js';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initDatabase, uploadsDir } from './db.js';
import { escrowMode } from './services/blockchainVerifier.js';
import authRoutes from './routes/auth.js';
import marketplaceRoutes from './routes/marketplace.js';
import projectRoutes from './routes/projects.js';
import workspaceRoutes from './routes/workspace.js';
import adminRoutes from './routes/admin.js';
import paymentsRoutes from './routes/payments.js';
import offersRoutes from './routes/offers.js';
import { attachSocketIO } from './socketHandler.js';
import ticketsRoutes from './routes/tickets.js';
import gigExtrasRoutes from './routes/gig_extras.js';
import milestonesRoutes from './routes/milestones.js';
import favoritesRoutes from './routes/favorites.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

if (process.env.NODE_ENV === 'production') {
  const missing = ['APP_URL', 'CORS_ORIGIN', 'SQLITE_PATH', 'UPLOADS_PATH', 'JWT_SECRET', 'ADMIN_PASSWORD']
    .filter((name) => !process.env[name]?.trim())
  if (missing.length) {
    throw new Error(`Missing required production configuration: ${missing.join(', ')}`)
  }
  if (escrowMode() !== 'disabled') {
    throw new Error('Production startup requires ESCROW_MODE=disabled until real escrow has been reviewed and independently tested.')
  }
}

initDatabase();

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '2mb' }));

app.use('/uploads', express.static(uploadsDir));
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);

// Rate limiting for authentication routes
app.use('/api/auth', authLimiter, authRoutes);

// Public API routes
app.use('/api', marketplaceRoutes);
app.use('/api', paymentsRoutes);
app.use('/api', projectRoutes);
app.use('/api', workspaceRoutes);
app.use('/api/offers', offersRoutes);
app.use('/api/tickets', ticketsRoutes);
app.use('/api/gig_extras', gigExtrasRoutes);
app.use('/api/milestones', milestonesRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'skillrora-api',
    escrowMode: escrowMode(),
    persistentStorageConfigured: Boolean(process.env.SQLITE_PATH && process.env.UPLOADS_PATH),
  });
});

// Catch‑all for undefined API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error.' });
});

const PORT = Number(process.env.PORT) || 5000;
const httpServer = attachSocketIO(app);
httpServer.listen(PORT, () => {
  console.log(`Skillrora server running on http://localhost:${PORT}`);
});
