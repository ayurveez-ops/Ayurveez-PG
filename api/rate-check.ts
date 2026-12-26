import type { IncomingMessage, ServerResponse } from 'node:http';
import { checkRateLimit, claimIdempotencyKey, isRedisConfigured } from './lib/redis.js';

type NodeReq = IncomingMessage & {
  body?: Record<string, unknown>;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
};
type NodeRes = ServerResponse & {
  status?: (code: number) => NodeRes;
  json?: (data: unknown) => void;
};

function sendJson(res: NodeRes, status: number, body: unknown) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const target = res.status(status);
    if (typeof target?.json === 'function') {
      target.json(body);
      return;
    }
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: NodeReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

export default async function handler(req: NodeReq, res: NodeRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    sendJson(res, 405, { allowed: false, error: 'Method not allowed.' });
    return;
  }

  let body: Record<string, unknown> = {};
  try {
    body = await readJsonBody(req);
  } catch {
    body = {};
  }

  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (
    (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0] ||
    req.socket?.remoteAddress ||
    'unknown'
  )
    .trim()
    .slice(0, 64);

  const action = String(body.action || 'checkout_create').replace(/[^a-z0-9_-]/gi, '').slice(0, 32);
  const maxReq = action === 'submit_paid' ? 12 : 20;
  const rl = await checkRateLimit(`${action}:${clientIp}`, maxReq, 60);

  if (!rl.allowed) {
    sendJson(res, 429, {
      allowed: false,
      error: 'Too many requests. Please wait a moment and try again.',
      resetSeconds: rl.resetSeconds,
      backend: rl.backend
    });
    return;
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (idempotencyKey) {
    const claim = await claimIdempotencyKey(`${action}:${idempotencyKey}`, 120);
    if (!claim.claimed) {
      sendJson(res, 409, {
        allowed: false,
        duplicate: true,
        error: 'Duplicate request ignored. Your previous submission is already being processed.',
        backend: claim.backend
      });
      return;
    }
  }

  sendJson(res, 200, {
    allowed: true,
    remaining: rl.remaining,
    redisConfigured: isRedisConfigured(),
    backend: rl.backend
  });
}
