import 'dotenv/config';
// Existing imports
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { authLimiter, apiLimiter, passwordResetLimiter } from './middleware/rateLimiter.js';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initDatabase, db, uploadsDir } from './db.js';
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
import filesRoutes from './routes/files.js';
import { isR2Configured } from './services/r2Storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

initDatabase();

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https://images.unsplash.com", "https://*.r2.cloudflarestorage.com"],
        connectSrc: ["'self'", "ws:", "wss:", "https://*.r2.cloudflarestorage.com"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '2mb' }));

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (!isR2Configured() && process.env.NODE_ENV !== 'production') {
  app.use('/uploads', express.static(uploadsDir));
}
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);

// Rate limiting
app.use('/api', apiLimiter);
app.use('/api/auth/forgot-password', passwordResetLimiter);
app.use('/api/auth/reset-password', passwordResetLimiter);
app.use('/api/auth', authLimiter, authRoutes);

// API routes
app.use('/api/files', filesRoutes);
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
  res.json({ status: 'ok', service: 'skillrora-api' });
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const staticPaths = ['/', '/explore', '/projects', '/talent'];
  const gigs = db.prepare("SELECT slug FROM gigs WHERE status = 'active'").all();
  const freelancers = db.prepare("SELECT id FROM users WHERE role = 'freelancer'").all();
  const projects = db.prepare("SELECT id FROM projects WHERE status = 'open'").all();

  const urls = [
    ...staticPaths.map((p) => `${baseUrl}${p}`),
    ...gigs.map((g) => `${baseUrl}/services/${encodeURIComponent(g.slug)}`),
    ...freelancers.map((f) => `${baseUrl}/freelancers/${f.id}`),
    ...projects.map((p) => `${baseUrl}/projects/${p.id}`),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u}</loc></url>`)
    .join('\n')}\n</urlset>`;
  res.type('application/xml').send(xml);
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
