import type { IncomingMessage, ServerResponse } from 'node:http';
import { verifyBearerIdToken } from './lib/firebaseAuth.js';
import { sendPaymentStatusEmail } from './lib/mailer.js';
import { checkRateLimit, claimIdempotencyKey } from './lib/redis.js';

type NodeReq = IncomingMessage & { body?: Record<string, unknown>; method?: string; headers: Record<string, string | string[] | undefined> };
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
    sendJson(res, 405, { ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  let caller;
  try {
    const authHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;
    caller = await verifyBearerIdToken(authHeader);
  } catch (err) {
    sendJson(res, 401, {
      ok: false,
      error: err instanceof Error ? err.message : 'Unauthorized.'
    });
    return;
  }

  const rl = await checkRateLimit(`email:${caller.uid}`, 40, 300);
  if (!rl.allowed) {
    sendJson(res, 429, {
      ok: false,
      error: 'Too many email requests. Please wait a few minutes before retrying.'
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, error: 'Invalid JSON request body.' });
    return;
  }

  const outcome = String(body.outcome || '').toUpperCase();
  if (outcome !== 'VERIFIED' && outcome !== 'REJECTED' && outcome !== 'FAILED') {
    sendJson(res, 400, { ok: false, error: 'Outcome must be VERIFIED, REJECTED, or FAILED.' });
    return;
  }

  const to = String(body.to || '').trim();
  const orderNumber = String(body.orderNumber || '').trim().slice(0, 64);
  const payableAmountRupees = String(body.payableAmountRupees || '').trim().slice(0, 24);
  const customerName = String(body.customerName || 'Customer').trim().slice(0, 120);
  const businessName = String(body.businessName || 'Ayurveez').trim().slice(0, 120);
  const verificationDate = String(body.verificationDate || new Date().toLocaleDateString('en-IN')).trim().slice(0, 64);
  const reason = String(body.reason || '').trim().slice(0, 400);
  const isRetry = Boolean(body.retry);

  if (!to || !orderNumber || !payableAmountRupees) {
    sendJson(res, 400, {
      ok: false,
      error: 'to, orderNumber, and payableAmountRupees are required.'
    });
    return;
  }

  if (!isRetry) {
    const idem = await claimIdempotencyKey(`mail:${orderNumber}:${outcome}`, 3600);
    if (!idem.claimed) {
      sendJson(res, 200, {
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
    sendJson(res, result.code === 'SMTP_NOT_CONFIGURED' ? 503 : 502, {
      ok: false,
      code: result.code,
      error: result.error
    });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    status: 'sent',
    messageId: result.messageId
  });
}
