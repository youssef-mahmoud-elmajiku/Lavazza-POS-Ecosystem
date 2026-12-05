/**
 * Bon Lavazza - Enterprise Full-Stack Web Application Server
 * High concurrency, resilient caching, persistent orders, rate limiting, and roastery ops.
 */
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');
const http = require('http');

const config = require('./server/config.js');
const db = require('./server/database.js');
const hubStore = require('./server/hubStore.js');
const apiRoutes = require('./server/routes/api.js');
const hubRoutes = require('./server/routes/hub.js');
const { createLimiter } = require('./server/middleware/rateLimiter.js');

const app = express();
const server = http.createServer(app);

// 1. Initialize Persistent Orders & Multi-Branch Hub Databases
db.init();
hubStore.init();

// 2. Trust Reverse Proxy (Cloudflare, Nginx, Vercel, Railway, etc.)
app.set('trust proxy', 1);

// 3. Security & Compression Middlewares
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
app.use(cors());
app.use(compression({
  threshold: 1024, // Only compress responses > 1KB
  filter: (req, res) => {
    if (req.headers['x-no-compression'] || req.path === '/api/hub/stream') return false;
    return compression.filter(req, res);
  }
}));

// Body parser with size safety (1MB supports large offline sync batches)
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// 4. Global Anti-DDoS Rate Limiter
const generalLimiter = createLimiter(
  config.RATE_LIMITS.general.windowMs,
  config.RATE_LIMITS.general.max,
  'تم تجاوز معدل الطلبات المسموح به. يرجى الانتظار قليلاً.'
);
app.use('/api', generalLimiter);

// 5. API Endpoints (Storefront API + Unified Multi-Branch Hub API)
app.use('/api', hubRoutes);
app.use('/api', apiRoutes);

// 6. Static Asset Caching Architecture
// Product images & brand assets: 7 days immutable cache
app.use('/assets', express.static(path.join(__dirname, 'assets'), {
  maxAge: '7d',
  immutable: true,
  fallthrough: true
}));

// CSS & JavaScript: immediate revalidation with ETag so updates never serve stale client code
app.use('/css', express.static(path.join(__dirname, 'css'), {
  maxAge: 0,
  etag: true
}));

app.use('/js', express.static(path.join(__dirname, 'js'), {
  maxAge: 0,
  etag: true
}));

// Admin / Executive Manager & Finance portal routes
app.use('/admin', express.static(path.join(__dirname, 'admin'), {
  maxAge: 0,
  etag: true
}));
app.use('/manager', express.static(path.join(__dirname, 'admin'), {
  maxAge: 0,
  etag: true
}));
app.use('/finance', express.static(path.join(__dirname, 'admin'), {
  maxAge: 0,
  etag: true
}));

// Root static files (index.html, robots.txt, etc.)
app.use(express.static(path.join(__dirname), {
  maxAge: 0,
  etag: true,
  index: 'index.html'
}));

// 7. Fallback Routing (Single Page Navigation)
app.get(/^\/(admin|manager|finance)/, (req, res) => {
  res.sendFile(path.join(__dirname, 'admin', 'index.html'));
});

app.get('/order-tracker', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// 8. 404 Handler
app.use((req, res) => {
  if (req.accepts('html')) {
    res.status(404).sendFile(path.join(__dirname, 'index.html'));
    return;
  }
  if (req.accepts('json')) {
    res.status(404).json({ success: false, error: 'المسار المطلوب غير موجود (404)' });
    return;
  }
  res.status(404).type('txt').send('404: غير موجود');
});

// 9. Global Error Boundary
app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  res.status(err.status || 500).json({
    success: false,
    error: config.NODE_ENV === 'production' 
      ? 'عذراً، حدث خطأ غير متوقع في الخادم. تم تسجيل المشكلة.' 
      : err.message
  });
});

// 10. Start Server
server.listen(config.PORT, () => {
  console.log(`\n======================================================`);
  console.log(`☕ خادم بن لفازا المتكامل (Full-Stack Roastery) يعمل بنجاح!`);
  console.log(`🚀 الرابط الرئيسي للمتجر: http://localhost:${config.PORT}`);
  console.log(`🛡️ لوحة إدارة المحمصة:   http://localhost:${config.PORT}/admin`);
  console.log(`📊 فحص صحة النظام:        http://localhost:${config.PORT}/api/health`);
  console.log(`======================================================\n`);
});

// 11. Graceful Shutdown Handlers (Zero data-loss on restart)
function handleShutdown(signal) {
  console.log(`\n[Shutdown] Received ${signal}. Closing server gracefully...`);
  server.close(() => {
    console.log('[Shutdown] HTTP server closed cleanly. Database persisted.');
    process.exit(0);
  });

  // Force close after 5s if still hanging
  setTimeout(() => {
    console.error('[Shutdown] Forceful shutdown timeout reached.');
    process.exit(1);
  }, 5000);
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

// Prevent silent crashes on uncaught errors
process.on('uncaughtException', (err) => {
  console.error('[Fatal] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('[Fatal] Unhandled Promise Rejection at:', promise, 'reason:', reason);
});
