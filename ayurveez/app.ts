import express from 'express';
import { buildEmbedSdkScript } from './embed-sdk.js';
import { generateUpiQrSvg } from './upi.js';
import { verifyBearerIdToken } from '../api/lib/firebaseAuth.js';
import { isSmtpConfigured, sendPaymentStatusEmail } from '../api/lib/mailer.js';
import { checkRateLimit, claimIdempotencyKey, isRedisConfigured } from '../api/lib/redis.js';

export interface AyurveezAppContext {
  app: express.Express;
  db: { expireStaleOrders: () => unknown[] };
  broadcastOrderUpdate: (order: unknown) => void;
}

/**
 * Standalone Ayurveez Pay Express app (shared by local/preview server.ts and Vercel api/index.ts).
 * All persistent accounting, orders, smart decimal reservations, and RBAC live in Cloud Firestore
 * enforced by firestore.rules. This server handles only secure server-side capabilities:
 * Firebase ID-token verified Gmail SMTP notifications, Upstash Redis rate limiting/idempotency,
 * vector UPI QR generation, and the embed SDK script.
 */
export function createAyurveezApp(): AyurveezAppContext {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---------- Health & Capabilities ----------
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'UP',
      service: 'ayurveez-pay',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      smtpConfigured: isSmtpConfigured(),
      redisConfigured: isRedisConfigured(),
      timestamp: new Date().toISOString()
    });
  });

  // ---------- Embed SDK ----------
  app.get('/ayurveez-pay.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildEmbedSdkScript());
  });

  app.get('/api/sdk.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildEmbedSdkScript());
  });

  // ---------- Server-side SVG QR Generation ----------
  app.get('/api/qr', async (req, res) => {
    const uri = String(req.query.uri || '').trim();
    const sizeParam = Number(req.query.size || 260);
    const size = Number.isFinite(sizeParam) ? Math.min(Math.max(Math.round(sizeParam), 160), 480) : 260;

    if (!uri.startsWith('upi://pay?') || uri.length > 600) {
      res.status(400).json({ error: 'Provide a valid upi://pay URI.' });
      return;
    }

    try {
      const svg = await generateUpiQrSvg(uri, size);
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch {
      res.status(500).json({ error: 'Failed to generate QR image.' });
    }
  });

  // ---------- Rate Limiting & Idempotency (Upstash Redis with memory fallback) ----------
  app.post('/api/rate-check', async (req, res) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp = (
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0] ||
      req.socket?.remoteAddress ||
      'unknown'
    )
      .trim()
      .slice(0, 64);

    const action = String(req.body?.action || 'checkout_create').replace(/[^a-z0-9_-]/gi, '').slice(0, 32);
    const maxReq = action === 'submit_paid' ? 12 : 20;
    const rl = await checkRateLimit(`${action}:${clientIp}`, maxReq, 60);

    if (!rl.allowed) {
      res.status(429).json({
        allowed: false,
        error: 'Too many requests. Please wait a moment and try again.',
        resetSeconds: rl.resetSeconds,
        backend: rl.backend
      });
      return;
    }

    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
    if (idempotencyKey) {
      const claim = await claimIdempotencyKey(`${action}:${idempotencyKey}`, 120);
      if (!claim.claimed) {
        res.status(409).json({
          allowed: false,
          duplicate: true,
          error: 'Duplicate request ignored. Your previous submission is already being processed.',
          backend: claim.backend
        });
        return;
      }
    }

    res.json({
      allowed: true,
      remaining: rl.remaining,
      redisConfigured: isRedisConfigured(),
      backend: rl.backend
    });
  });

  // ---------- Firebase ID-token Protected Gmail SMTP Status Email ----------
  app.post('/api/notify-email', async (req, res) => {
    let caller;
    try {
      caller = await verifyBearerIdToken(String(req.headers.authorization || ''));
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.'
      });
      return;
    }

    const rl = await checkRateLimit(`email:${caller.uid}`, 40, 300);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: 'Too many email requests. Please wait a few minutes before retrying.'
      });
      return;
    }

    const outcome = String(req.body?.outcome || '').toUpperCase();
    if (outcome !== 'VERIFIED' && outcome !== 'REJECTED' && outcome !== 'FAILED') {
      res.status(400).json({ ok: false, error: 'Outcome must be VERIFIED, REJECTED, or FAILED.' });
      return;
    }

    const to = String(req.body?.to || '').trim();
    const orderNumber = String(req.body?.orderNumber || '').trim().slice(0, 64);
    const payableAmountRupees = String(req.body?.payableAmountRupees || '').trim().slice(0, 24);
    const customerName = String(req.body?.customerName || 'Customer').trim().slice(0, 120);
    const businessName = String(req.body?.businessName || 'Ayurveez').trim().slice(0, 120);
    const verificationDate = String(req.body?.verificationDate || new Date().toLocaleDateString('en-IN'))
      .trim()
      .slice(0, 64);
    const reason = String(req.body?.reason || '').trim().slice(0, 400);
    const isRetry = Boolean(req.body?.retry);

    if (!to || !orderNumber || !payableAmountRupees) {
      res.status(400).json({
        ok: false,
        error: 'to, orderNumber, and payableAmountRupees are required.'
      });
      return;
    }

    if (!isRetry) {
      const idem = await claimIdempotencyKey(`mail:${orderNumber}:${outcome}`, 3600);
      if (!idem.claimed) {
        res.json({
          ok: true,
          deduplicated: true,
          message: 'Status email already queued for this order outcome.'
        });
        return;
      }
    }

    const result = await sendPaymentStatusEmail({
      to,
      customerName,
      businessName,
      orderNumber,
      payableAmountRupees,
      outcome,
      verificationDate,
      reason
    });

    if (!result.ok) {
      res.status(result.code === 'SMTP_NOT_CONFIGURED' ? 503 : 502).json({
        ok: false,
        code: result.code,
        error: result.error
      });
      return;
    }

    res.json({
      ok: true,
      status: 'sent',
      messageId: result.messageId
    });
  });

  // Catch-all for removed legacy unauthenticated admin endpoints
  app.use('/api/admin', (_req, res) => {
    res.status(410).json({
      error: 'Legacy SQLite admin endpoints are retired. Use authenticated Cloud Firestore access.'
    });
  });

  return {
    app,
    db: { expireStaleOrders: () => [] },
    broadcastOrderUpdate: () => {}
  };
}
