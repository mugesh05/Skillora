import 'dotenv/config';
// Existing imports
import express from 'express';
import helmet from 'helmet';
import { apiLimiter, authLimiter } from './middleware/rateLimiter.js';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { databasePath, db, initDatabase, uploadsDir } from './db.js';
import { escrowMode } from './services/blockchainVerifier.js';
import { createDatabaseBackup } from './services/databaseBackup.js';
import filesRoutes from './routes/files.js';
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

initDatabase();

if (process.env.NODE_ENV === 'production') {
  try {
    await createDatabaseBackup({
      database: db,
      databasePath,
      bucket: process.env.R2_BACKUP_BUCKET_NAME,
    })
  } catch (error) {
    console.error('Required startup database backup failed; startup aborted.', error?.name || 'Error')
    throw new Error('Required startup database backup failed; check the server logs and R2 configuration.')
  }
}

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https:', 'ws:', 'wss:'],
        frameAncestors: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '2mb' }));

if (process.env.NODE_ENV === 'development') {
  app.use('/uploads', express.static(uploadsDir));
}
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'skillrora-api',
    escrowMode: escrowMode(),
    persistentStorageConfigured: Boolean(process.env.SQLITE_PATH && process.env.UPLOADS_PATH),
  });
});

app.use('/api', apiLimiter);

// Rate limiting for authentication routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/files', filesRoutes);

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
  const status = Number(err?.status) || 500;
  if (status >= 500) {
    console.error('[server] Unhandled error:', err?.name || 'Error');
    const message = process.env.NODE_ENV === 'production'
      ? 'Internal server error.'
      : (err?.message || 'Internal server error.');
    return res.status(status).json({ error: message });
  }
  return res.status(status).json({ error: err?.message || 'Request failed.' });
});

const PORT = Number(process.env.PORT) || 5000;
const httpServer = attachSocketIO(app);
httpServer.listen(PORT, () => {
  console.log(`Skillrora server running on http://localhost:${PORT}`);
  if (process.env.NODE_ENV === 'production') {
    setInterval(() => {
      createDatabaseBackup({
        database: db,
        databasePath,
        bucket: process.env.R2_BACKUP_BUCKET_NAME,
      }).then(() => {
        console.info('Scheduled SQLite backup completed.')
      }).catch((error) => {
        console.error('Scheduled SQLite backup failed.', error?.name || 'Error')
      })
    }, 24 * 60 * 60 * 1000).unref()
  }
});
