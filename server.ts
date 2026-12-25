import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createAyurveezApp } from './ayurveez/app.js';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const { app, db, broadcastOrderUpdate } = createAyurveezApp();

// Periodically expire stale pending orders and notify open SSE clients
const expiryInterval = setInterval(() => {
  try {
    const expired = db.expireStaleOrders();
    for (const order of expired) broadcastOrderUpdate(order);
  } catch {}
}, 5000);
expiryInterval.unref();

// ---------- Frontend Serving (Vite middleware in dev, dist/ in prod) ----------
const httpServer = http.createServer(app);

if (!isProduction) {
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'spa'
  });
  app.use(vite.middlewares);
} else {
  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send('Build output not found.');
    }
  });
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[Ayurveez Pay] Listening on http://0.0.0.0:${PORT}`);
});

const shutdown = () => {
  clearInterval(expiryInterval);
  httpServer.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
