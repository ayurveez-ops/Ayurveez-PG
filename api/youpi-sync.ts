import type { IncomingMessage, ServerResponse } from 'node:http';
import { checkRateLimit } from './lib/redis.js';
import {
  fetchPublicBusinessList,
  fetchPublicCheckoutSnapshot,
  fetchPublicProductsList,
  getWebhookSecret,
  mapMethodAlias,
  mapStatusToGatewayEvent,
  resolveFallbackWebhookUrl,
  verifyWebhookSignature
} from './lib/webhookSigner.js';

type NodeReq = IncomingMessage & {
  body?: unknown;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
};
type NodeRes = ServerResponse & {
  status?: (code: number) => NodeRes;
  json?: (data: unknown) => void;
};

export const config = {
  api: {
    bodyParser: false
  }
};

const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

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

function getHeader(req: NodeReq, name: string): string {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] || '' : val || '';
}

async function readRawBody(req: NodeReq): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length > 0) {
    return Buffer.concat(chunks).toString('utf8');
  }
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  return '';
}

/**
 * Signed server-to-server sync endpoint for connected merchant websites (e.g. ayurveez-connect.vercel.app).
 * Accessible at POST /api/youpi/sync (rewritten to /api/youpi-sync in vercel.json).
 * Requires HMAC-SHA256 signature computed over raw request body using YOUPI_WEBHOOK_SECRET.
 */
export default async function handler(req: NodeReq, res: NodeRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  const secret = getWebhookSecret();
  if (!secret) {
    sendJson(res, 503, {
      ok: false,
      code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      error: 'YOUPI_WEBHOOK_SECRET is not configured on ayurveez-pg.vercel.app.'
    });
    return;
  }

  const ip = getHeader(req, 'x-forwarded-for').split(',')[0].trim() || 'peer';
  const rl = await checkRateLimit(`sync:${ip}`, 120, 60);
  if (!rl.allowed) {
    sendJson(res, 429, { ok: false, error: 'Rate limit exceeded.' });
    return;
  }

  const rawBody = await readRawBody(req);
  const sigHeader =
    getHeader(req, 'x-gateway-signature') || getHeader(req, 'x-ayurveez-signature');

  if (!verifyWebhookSignature(rawBody, sigHeader, secret)) {
    sendJson(res, 401, { ok: false, error: 'Invalid HMAC-SHA256 signature.' });
    return;
  }

  const tsHeader = getHeader(req, 'x-gateway-timestamp');
  if (tsHeader) {
    const tsMs = Number(tsHeader);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_SKEW_MS) {
      sendJson(res, 401, { ok: false, error: 'Request timestamp outside allowed 5-minute window.' });
      return;
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = rawBody.trim() ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' });
    return;
  }

  const action = String(body.action || 'ping').trim().toLowerCase();
  if (action === 'ping') {
    sendJson(res, 200, {
      ok: true,
      service: 'ayurveez-pg',
      status: 'connected',
      syncedAt: new Date().toISOString()
    });
    return;
  }

  if (action === 'order_status') {
    const accessToken = String(body.accessToken || '').trim();
    if (!accessToken) {
      sendJson(res, 400, { ok: false, error: 'accessToken is required for order_status sync.' });
      return;
    }
    const snapshot = await fetchPublicCheckoutSnapshot(accessToken);
    if (!snapshot) {
      sendJson(res, 404, { ok: false, error: 'Checkout session not found.' });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      event: mapStatusToGatewayEvent(snapshot.status),
      status: snapshot.status,
      order: {
        paymentId: snapshot.orderId,
        orderId: snapshot.orderId,
        orderNumber: snapshot.orderNumber,
        businessId: snapshot.businessId,
        businessName: snapshot.businessName,
        productName: snapshot.productName,
        amount: (Math.max(0, snapshot.payableAmountPaise) / 100).toFixed(2),
        amountPaise: snapshot.payableAmountPaise,
        originalAmountPaise: snapshot.originalAmountPaise,
        baseAmountPaise: snapshot.baseAmountPaise,
        totalChargesPaise: snapshot.totalChargesPaise,
        chargesSummary: snapshot.chargesSummary || undefined,
        currency: 'INR',
        method: mapMethodAlias(snapshot.paymentMethod),
        paymentMethod: snapshot.paymentMethod,
        utr: snapshot.customerUtr,
        rejectionReason: snapshot.rejectionReason,
        isEmi: snapshot.isEmi || false,
        emiInstallmentNumber: snapshot.isEmi ? snapshot.emiInstallmentNumber : undefined,
        emiTotalInstallments: snapshot.isEmi ? snapshot.emiTotalInstallments : undefined,
        emiDurationMonths: snapshot.isEmi ? snapshot.emiDurationMonths : undefined,
        emiAccessMonths: snapshot.isEmi ? snapshot.emiAccessMonths : undefined,
        emiTotalAmountPaise: snapshot.isEmi ? snapshot.emiTotalAmountPaise : undefined,
        emiAccessUntil: snapshot.isEmi ? snapshot.emiAccessUntil || null : null,
        submittedAt: snapshot.submittedAt || null,
        verifiedAt: snapshot.verifiedAt || null,
        updatedAt: snapshot.updatedAt
      },
      syncedAt: new Date().toISOString()
    });
    return;
  }

  if (action === 'list_catalog') {
    const requestedBiz = String(body.businessId || body.businessSlug || '').trim().toLowerCase();
    const businesses = await fetchPublicBusinessList();
    const matchedBiz = requestedBiz
      ? businesses.find(
          (b) => b.id.toLowerCase() === requestedBiz || b.slug.toLowerCase() === requestedBiz
        )
      : undefined;
    const products = await fetchPublicProductsList(matchedBiz?.id, { includeInactive: true });
    sendJson(res, 200, {
      ok: true,
      businesses: matchedBiz
        ? [
            {
              id: matchedBiz.id,
              slug: matchedBiz.slug,
              name: matchedBiz.name,
              tagline: matchedBiz.tagline,
              brandColor: matchedBiz.brandColor,
              logoInitials: matchedBiz.logoInitials,
              active: matchedBiz.active,
              webhookConfigured: Boolean(
                matchedBiz.webhookUrl || resolveFallbackWebhookUrl(matchedBiz.slug)
              ),
              updatedAt: matchedBiz.updatedAt
            }
          ]
        : businesses.map((b) => ({
            id: b.id,
            slug: b.slug,
            name: b.name,
            tagline: b.tagline,
            brandColor: b.brandColor,
            logoInitials: b.logoInitials,
            active: b.active,
            webhookConfigured: Boolean(b.webhookUrl || resolveFallbackWebhookUrl(b.slug)),
            updatedAt: b.updatedAt
          })),
      products: products.map((p) => {
        const outOfStock = !p.active || p.stockQuantity === 0;
        return {
          id: p.id,
          businessId: p.businessId,
          externalId: p.externalId || undefined,
          name: p.name,
          description: p.description,
          category: p.category,
          amount: (Math.max(0, p.originalAmountPaise) / 100).toFixed(2),
          amountPaise: p.originalAmountPaise,
          baseAmountPaise: p.baseAmountPaise,
          totalChargesPaise: p.totalChargesPaise,
          charges: p.charges.length > 0 ? p.charges : undefined,
          stockQuantity: p.stockQuantity,
          durationMonths: p.durationMonths || undefined,
          allowCod: p.allowCod,
          allowEmi: p.allowEmi,
          emiInstallments: p.allowEmi ? p.emiInstallments || 3 : undefined,
          active: p.active,
          outOfStock,
          availabilityStatus: outOfStock ? 'OUT_OF_STOCK' : 'IN_STOCK',
          updatedAt: p.updatedAt
        };
      }),
      syncedAt: new Date().toISOString()
    });
    return;
  }

  sendJson(res, 400, { ok: false, error: `Unsupported sync action: ${action}.` });
}
