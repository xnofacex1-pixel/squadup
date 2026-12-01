import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import cookieParser from 'cookie-parser';

import { initDb, flush, db, UPLOAD_DIR, backupDatabase } from './db.js';
import { attachUser, sessionUserFromToken, cleanupSessions } from './auth.js';
import { initRealtime } from './realtime.js';
import { HttpError, REGIONS, PLATFORMS, EXPERIENCE_LEVELS, REPORT_CATEGORIES, VR_HEADSETS, PLAY_STYLES, LANGUAGES, AVAILABILITY_SLOTS } from './lib.js';
import { seedDatabase, ensureGames } from './seed.js';
import { purgeTestData } from './cleanup.js';
import { mailConfigured } from './mailer.js';

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import friendRoutes from './routes/friends.js';
import squadRoutes from './routes/squads.js';
import messageRoutes from './routes/messages.js';
import communityRoutes from './routes/communities.js';
import notificationRoutes from './routes/notifications.js';
import adminRoutes from './routes/admin.js';
import supportRoutes from './routes/support.js';
import uploadRoutes from './routes/uploads.js';
import voiceRoutes from './routes/voice.js';
import gameRoutes from './routes/games.js';
import callRoutes from './routes/calls.js';
import reportRoutes from './routes/reports.js';
import securityRoutes from './routes/security.js';
import ownerRoutes from './routes/owner.js';
import { ensureOwner } from './roles.js';

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use(attachUser);

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

const catalogGames = () =>
  db
    .prepare('SELECT * FROM games ORDER BY sort ASC')
    .all()
    .map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      description: g.description,
      genre: g.genre,
      platforms: JSON.parse(g.platforms || '[]'),
      accent: g.accent,
      icon: g.icon,
    }));

app.get('/api/meta', (req, res) => {
  res.json({
    games: catalogGames(),
    regions: REGIONS,
    platforms: PLATFORMS,
    experienceLevels: EXPERIENCE_LEVELS,
    reportCategories: REPORT_CATEGORIES,
    vrHeadsets: VR_HEADSETS,
    playStyles: PLAY_STYLES,
    languages: LANGUAGES,
    availabilitySlots: AVAILABILITY_SLOTS,
    mailConfigured: mailConfigured(),
    version: 1,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/squads', squadRoutes);
app.use('/api/conversations', messageRoutes);
app.use('/api/communities', communityRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/games', gameRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/owner', ownerRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    maxAge: '7d',
    fallthrough: true,
    setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff'),
  })
);

const clientDist = path.join(process.cwd(), 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...err.extra });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is too large.' });
  if (err?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: 'Unexpected file upload.' });
  if (String(err?.message || '').includes('Only PNG')) return res.status(400).json({ error: err.message });
  console.error('[api] unhandled error', err);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

await initDb();
// Snapshot the database before seeding/cleanup touch anything, so a bad boot
// can always be rolled back from DATA_DIR/backups without losing accounts.
backupDatabase();
seedDatabase();
ensureGames();
purgeTestData();
ensureOwner();

const server = http.createServer(app);
initRealtime(server, { getUserFromToken: sessionUserFromToken });

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[squadup] listening on http://0.0.0.0:${PORT}`);
});

setInterval(() => flush(), 5000).unref?.();
setInterval(() => cleanupSessions(), 60 * 60 * 1000).unref?.();

const shutdown = () => {
  flush();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref?.();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
