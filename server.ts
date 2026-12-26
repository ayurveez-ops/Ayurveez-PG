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
  // In middlewareMode with HMR/WebSocket disabled, Vite 8's built-in /@vite/client
  // still attempts wss://<host>:24678 and throws an uncaught WebSocket rejection.
  // Serve a compatible no-WS client preserving CSS style injection for Tailwind v4.
  app.get('/@vite/client', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(`
const sheetsMap = new Map();
export class ErrorOverlay extends HTMLElement {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {}
  };
}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (typeof url !== 'string' || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const hashIdx = url.indexOf('#');
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const queryIdx = withoutHash.indexOf('?');
  const search = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : '';
  return pathname + '?' + queryToInject + (search ? '&' + search : '') + hash;
}
`);
  });

  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false, ws: false },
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
