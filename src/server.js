'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');

const {
  ROOT,
  APP_VERSION,
  ensureStorage,
  getSettings,
  isApiConfigured,
  imageBaseUrl,
  isAssistantConfigured,
} = require('./config');
const db = require('./database/db');
const { STYLES, CATEGORIES, MATERIALS, LIGHTING, BACKGROUNDS, COMPOSITIONS, ASPECT_RATIOS } = require('./services/styles');
const { isAvailable } = require('./services/backgroundRemoval');

const uploadRoutes = require('./routes/upload');
const generateRoutes = require('./routes/generate');
const projectRoutes = require('./routes/projects');
const imageRoutes = require('./routes/images');
const settingsRoutes = require('./routes/settings');

const app = express();
const PORT = Number(process.env.PORT || 3000);
// A host must listen on all interfaces; local desktop use stays on loopback.
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();

ensureStorage();
db.init();

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// Refuse cross-site writes: the origin must match this server's own host.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (['POST', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        return res.status(403).json({ error: 'Invalid origin.' });
      }
      const selfHost = (req.headers.host || '').toLowerCase();
      // Behind a tunnel or proxy the public host arrives in x-forwarded-host.
      const forwardedHost = (req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
      const local = ['localhost', '127.0.0.1', '::1'].includes(originHost.split(':')[0]);
      if (originHost !== selfHost && originHost !== forwardedHost && !local) {
        return res.status(403).json({ error: 'Cross-origin writes are blocked.' });
      }
    }
  }
  next();
});

// Admin gate: when ADMIN_PASSWORD is set, only the owner can change provider,
// keys, storage or defaults. Everyone else can still upload and generate.
function sameSecret(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

app.use('/api', (req, res, next) => {
  if (!ADMIN_PASSWORD || req.method === 'GET' || req.method === 'HEAD') return next();
  if (!req.path.startsWith('/settings')) return next();
  if (sameSecret(req.get('x-admin-password') || '', ADMIN_PASSWORD)) return next();
  res.status(401).json({
    error: 'Admin password required. Enter it on the Settings page to change these options.',
    adminRequired: true,
  });
});

app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: 0 }));

app.get('/api/health', async (req, res) => {
  const settings = getSettings();
  res.json({
    ok: true,
    version: APP_VERSION,
    model: settings.model,
    apiConfigured: isApiConfigured(),
    backgroundRemoval: await isAvailable(),
    maxUploadMb: settings.maxUploadMb,
  });
});

app.get('/api/styles', (req, res) => {
  res.json({
    styles: STYLES,
    categories: CATEGORIES,
    materials: MATERIALS,
    lighting: LIGHTING,
    backgrounds: BACKGROUNDS,
    compositions: COMPOSITIONS,
    aspectRatios: ASPECT_RATIOS,
  });
});

app.use('/api', uploadRoutes);
app.use('/api', generateRoutes);
app.use('/api', projectRoutes);
app.use('/api', imageRoutes);
app.use('/api', settingsRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: `Unknown API endpoint: ${req.method} ${req.originalUrl}` });
});

app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});

// Central error handler: never leaks stack traces or secrets to the browser.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || 500;
  let message = err.message || 'Something went wrong.';
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = `Image too large. The limit is ${getSettings().maxUploadMb} MB.`;
  }
  if (status >= 500) {
    console.error('[error]', err.stack || err.message);
    message = process.env.NODE_ENV === 'production' ? 'Internal error. Check the terminal window for details.' : message;
  }
  res.status(status).json({ error: message });
});

const server = app.listen(PORT, HOST, () => {
  const keyState = isApiConfigured() ? 'configured' : 'NOT configured (add it in Settings)';
  console.log('');
  console.log(`  ProductPilot AI v${APP_VERSION}`);
  console.log(`  Studio running at  http://localhost:${PORT}`);
  console.log(`  Bound to           ${HOST}:${PORT} (local only)`);
  console.log(`  Image provider     ${imageBaseUrl()}`);
  console.log(`  Image model        ${getSettings().model}`);
  console.log(`  Image key          ${keyState}`);
  console.log(
    `  Text AI            ${isAssistantConfigured() ? `${getSettings().assistantModel} @ ${getSettings().assistantBaseUrl}` : 'not configured (optional)'}`
  );
  console.log(`  Storage            ${getSettings().storageRoot}`);
  console.log('');
  console.log('  Keep this window open while you work. Press Ctrl+C to stop.');
  console.log('');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use. Close the other ProductPilot window or set PORT in .env.\n`);
    process.exit(1);
  }
  throw err;
});

async function shutdown() {
  console.log('\n  Stopping ProductPilot AI…');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
