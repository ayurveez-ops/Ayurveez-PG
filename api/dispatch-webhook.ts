import type { IncomingMessage, ServerResponse } from 'node:http';
import { verifyBearerIdToken } from './lib/firebaseAuth.js';
import { checkRateLimit, claimIdempotencyKey } from './lib/redis.js';
import {
  fetchPublicBusinessRecord,
  fetchPublicCheckoutSnapshot,
  fetchPublicProductsList,
  getWebhookSecret,
  mapMethodAlias,
  mapStatusToGatewayEvent,
  postSignedWebhook,
  resolveFallbackWebhookUrl,
  verifyStaffByEmailFirestore
} from './lib/webhookSigner.js';

type NodeReq = IncomingMessage & {
  body?: Record<string, unknown>;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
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

function getHeader(req: NodeReq, name: string): string {
  const val = req.headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] || '' : val || '';
}

function formatRupeesPlain(paise: number): string {
  return (Math.max(0, paise) / 100).toFixed(2);
}

const ADMIN_ONLY_EVENTS = new Set([
  'SUCCESS',
  'VERIFIED',
  'REJECTED',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
  'CATALOG_UPDATED',
  'FULFILLMENT_UPDATED',
  'ORDER_SHIPPED',
  'WEBHOOK_TEST',
  'TEST'
]);

const CUSTOMER_ALLOWED_EVENTS = new Set([
  'PAYMENT_VERIFICATION_PENDING',
  'CANCELLED',
  'EXPIRED'
]);

export default async function handler(req: NodeReq, res: NodeRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, error: 'Invalid JSON request body.' });
    return;
  }

  const secret = getWebhookSecret();
  if (!secret) {
    sendJson(res, 503, {
      ok: false,
      code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      error: 'YOUPI_WEBHOOK_SECRET is not set in Vercel environment variables yet.'
    });
    return;
  }

  const rawEvent = String(body.event || body.status || '').toUpperCase().trim();
  const gatewayEvent = mapStatusToGatewayEvent(rawEvent);
  const accessToken = String(body.accessToken || '').trim();
  const isAdminEvent = ADMIN_ONLY_EVENTS.has(rawEvent) || ADMIN_ONLY_EVENTS.has(gatewayEvent);

  const authHeader = getHeader(req, 'authorization');
  let verifiedAdminEmail = '';
  let verifiedAdminUid = '';

  if (isAdminEvent) {
    try {
      const caller = await verifyBearerIdToken(authHeader);
      const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
      const allowedStaff = await verifyStaffByEmailFirestore(caller.email, rawToken);
      if (!allowedStaff) {
        sendJson(res, 403, { ok: false, error: 'Only authorized Finance or Super Admins may dispatch this event.' });
        return;
      }
      verifiedAdminEmail = caller.email;
      verifiedAdminUid = caller.uid;
    } catch (err) {
      sendJson(res, 401, {
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized.'
      });
      return;
    }
  } else if (!CUSTOMER_ALLOWED_EVENTS.has(gatewayEvent)) {
    sendJson(res, 400, { ok: false, error: `Unsupported webhook event: ${rawEvent || 'empty'}.` });
    return;
  }

  // Rate limit
  const rateKey = verifiedAdminUid
    ? `wh:admin:${verifiedAdminUid}`
    : `wh:cust:${getHeader(req, 'x-forwarded-for').split(',')[0].trim() || 'anon'}`;
  const rl = await checkRateLimit(rateKey, verifiedAdminUid ? 60 : 30, 300);
  if (!rl.allowed) {
    sendJson(res, 429, { ok: false, error: 'Too many webhook requests. Please wait a moment.' });
    return;
  }

  // Build authoritative payload for payment events from Firestore
  let businessId = String(body.businessId || '').trim();
  let businessName = String(body.businessName || '').trim().slice(0, 120);
  let targetUrlOverride = '';
  let payload: Record<string, unknown>;
  let orderIdForIdem = '';

  if (gatewayEvent === 'WEBHOOK_TEST') {
    if (!businessId) {
      sendJson(res, 400, { ok: false, error: 'businessId is required to send a test webhook.' });
      return;
    }
    const overrideCandidate = String(body.webhookUrl || '').trim();
    if (overrideCandidate) {
      targetUrlOverride = overrideCandidate;
    }
    const nowIso = new Date().toISOString();
    payload = {
      event: 'WEBHOOK_TEST',
      status: 'TEST',
      paymentId: `test_${Date.now()}`,
      orderId: `TEST-${Date.now()}`,
      orderNumber: `AYZ-TEST-${String(Date.now()).slice(-6)}`,
      businessId,
      businessName: businessName || 'Ayurveez Connect',
      productName: 'Webhook Connectivity Test',
      amount: '1.00',
      amountPaise: 100,
      originalAmountPaise: 100,
      currency: 'INR',
      method: 'UPI',
      paymentMethod: 'UPI_QR',
      utr: '000000000000',
      triggeredBy: verifiedAdminEmail,
      completedAt: nowIso,
      timestamp: nowIso,
      source: 'ayurveez-pg.vercel.app'
    };
  } else if (gatewayEvent === 'CATALOG_UPDATED') {
    if (!businessId) {
      sendJson(res, 400, { ok: false, error: 'businessId is required for CATALOG_UPDATED.' });
      return;
    }
    const products = await fetchPublicProductsList(businessId, { includeInactive: true });
    const nowIso = new Date().toISOString();
    payload = {
      event: 'CATALOG_UPDATED',
      status: 'CATALOG_UPDATED',
      businessId,
      businessName: businessName || '',
      changeType: String(body.changeType || 'updated').slice(0, 40),
      productCount: products.length,
      products: products.map((p) => {
        const outOfStock = !p.active || p.stockQuantity === 0;
        return {
          id: p.id,
          externalId: p.externalId || undefined,
          name: p.name,
          category: p.category,
          amount: formatRupeesPlain(p.originalAmountPaise),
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
          availabilityStatus: outOfStock ? 'OUT_OF_STOCK' : 'IN_STOCK'
        };
      }),
      triggeredBy: verifiedAdminEmail,
      timestamp: nowIso,
      source: 'ayurveez-pg.vercel.app'
    };
  } else {
    if (!accessToken) {
      sendJson(res, 400, { ok: false, error: 'accessToken is required to verify authoritative order state.' });
      return;
    }
    const snapshot = await fetchPublicCheckoutSnapshot(accessToken);
    if (!snapshot) {
      sendJson(res, 404, { ok: false, error: 'Order checkout snapshot not found.' });
      return;
    }

    // Never allow a customer-side call to emit a different status than what Firestore actually holds
    const authoritativeEvent = mapStatusToGatewayEvent(snapshot.status);
    if (!isAdminEvent && authoritativeEvent !== gatewayEvent) {
      sendJson(res, 409, {
        ok: false,
        error: 'Webhook event does not match current authoritative checkout status.'
      });
      return;
    }

    businessId = snapshot.businessId;
    businessName = snapshot.businessName;
    orderIdForIdem = snapshot.orderId;

    const finalEvent =
      gatewayEvent === 'FULFILLMENT_UPDATED' || gatewayEvent === 'ORDER_SHIPPED'
        ? gatewayEvent
        : authoritativeEvent;
    const effectiveUtr =
      (isAdminEvent ? String(body.bankUtr || '').trim() : '') || snapshot.customerUtr || '';
    const effectiveReason =
      snapshot.rejectionReason || (isAdminEvent ? String(body.reason || '').trim().slice(0, 400) : '');
    const nowIso = new Date().toISOString();
    const isFulfillmentPush = finalEvent === 'FULFILLMENT_UPDATED' || finalEvent === 'ORDER_SHIPPED';
    const effectiveFulfillment =
      (isAdminEvent ? String(body.fulfillmentStatus || '').trim().toUpperCase() : '') ||
      snapshot.fulfillmentStatus ||
      undefined;
    const effectiveCourier =
      (isAdminEvent ? String(body.courierName || '').trim().slice(0, 80) : '') ||
      snapshot.courierName ||
      undefined;
    const effectiveTrackNo =
      (isAdminEvent ? String(body.trackingNumber || '').trim().slice(0, 80) : '') ||
      snapshot.trackingNumber ||
      undefined;
    const effectiveTrackUrl =
      (isAdminEvent ? String(body.trackingUrl || '').trim().slice(0, 500) : '') ||
      snapshot.trackingUrl ||
      undefined;
    const effectiveExpected =
      (isAdminEvent ? String(body.expectedDelivery || '').trim().slice(0, 60) : '') ||
      snapshot.expectedDelivery ||
      (snapshot.productCategory === 'physical' ? '5–7 business days' : undefined);

    payload = {
      event: finalEvent,
      status: snapshot.status,
      paymentId: snapshot.orderId,
      orderId: snapshot.orderId,
      orderNumber: snapshot.orderNumber,
      businessId: snapshot.businessId,
      businessName: snapshot.businessName,
      productName: snapshot.productName,
      productCategory: snapshot.productCategory,
      amount: formatRupeesPlain(snapshot.payableAmountPaise),
      amountPaise: snapshot.payableAmountPaise,
      originalAmountPaise: snapshot.originalAmountPaise,
      discountPaise: snapshot.discountPaise,
      baseAmountPaise: snapshot.baseAmountPaise,
      totalChargesPaise: snapshot.totalChargesPaise,
      chargesSummary: snapshot.chargesSummary || undefined,
      currency: 'INR',
      method: mapMethodAlias(snapshot.paymentMethod),
      paymentMethod: snapshot.paymentMethod,
      utr: effectiveUtr,
      customerName: snapshot.customerName,
      customerWhatsappMasked: snapshot.customerWhatsappMasked,
      rejectionReason: effectiveReason,
      submittedAt: snapshot.submittedAt || undefined,
      verifiedAt: snapshot.verifiedAt || undefined,
      expectedDelivery: effectiveExpected,
      fulfillmentStatus: effectiveFulfillment,
      courierName: effectiveCourier,
      trackingNumber: effectiveTrackNo,
      trackingUrl: effectiveTrackUrl,
      shippingSummary:
        snapshot.shippingCity || snapshot.shippingState || snapshot.shippingPincode
          ? {
              city: snapshot.shippingCity || undefined,
              state: snapshot.shippingState || undefined,
              pincode: snapshot.shippingPincode || undefined
            }
          : undefined,
      isEmi: snapshot.isEmi || false,
      emiInstallmentNumber: snapshot.isEmi ? snapshot.emiInstallmentNumber : undefined,
      emiTotalInstallments: snapshot.isEmi ? snapshot.emiTotalInstallments : undefined,
      emiDurationMonths: snapshot.isEmi ? snapshot.emiDurationMonths : undefined,
      emiAccessMonths: snapshot.isEmi ? snapshot.emiAccessMonths : undefined,
      emiTotalAmountPaise: snapshot.isEmi ? snapshot.emiTotalAmountPaise : undefined,
      emiAccessUntil: snapshot.isEmi ? snapshot.emiAccessUntil || undefined : undefined,
      completedAt: snapshot.verifiedAt || snapshot.updatedAt || nowIso,
      timestamp: nowIso,
      source: 'ayurveez-pg.vercel.app'
    };

    // Only include full customer email/phone/delivery address on verified admin-authenticated events
    if (isAdminEvent) {
      const email = String(body.customerEmail || '').trim().slice(0, 160);
      const wa = String(body.customerWhatsapp || '').trim().slice(0, 20);
      if (email) payload.customerEmail = email;
      if (wa) payload.customerWhatsapp = wa;
      if (body.deliveryAddress && typeof body.deliveryAddress === 'object') {
        payload.deliveryAddress = body.deliveryAddress;
      }
    }

    // Deduplicate identical event deliveries per order within 10 minutes (skip dedup for fulfillment updates)
    const idemKey = isFulfillmentPush
      ? `wh:${orderIdForIdem}:${finalEvent}:${effectiveFulfillment || ''}:${effectiveTrackNo || ''}`
      : `wh:${orderIdForIdem}:${finalEvent}`;
    const idem = await claimIdempotencyKey(idemKey, 600);
    if (!idem.claimed && !Boolean(body.force)) {
      sendJson(res, 200, {
        ok: true,
        deduplicated: true,
        event: finalEvent,
        message: 'Webhook event already delivered for this order status.'
      });
      return;
    }
  }

  // Resolve target URL from Firestore division record or server env var fallback
  const bizRecord = businessId ? await fetchPublicBusinessRecord(businessId) : null;
  const resolvedTargetUrl =
    targetUrlOverride ||
    bizRecord?.webhookUrl ||
    resolveFallbackWebhookUrl(bizRecord?.slug || businessName);

  if (!resolvedTargetUrl) {
    sendJson(res, 200, {
      ok: true,
      skipped: true,
      reason: 'No webhookUrl configured for this business division.'
    });
    return;
  }

  const dispatchEvent = String(payload.event || gatewayEvent);
  const delivery = await postSignedWebhook({
    targetUrl: resolvedTargetUrl,
    event: dispatchEvent,
    payload,
    secret
  });

  if (!delivery.ok) {
    sendJson(res, 502, {
      ok: false,
      event: dispatchEvent,
      deliveryId: delivery.deliveryId,
      httpStatus: delivery.httpStatus,
      responseSnippet: delivery.responseSnippet,
      error: delivery.error || 'Webhook delivery failed.'
    });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    event: dispatchEvent,
    targetUrl: resolvedTargetUrl,
    deliveryId: delivery.deliveryId,
    httpStatus: delivery.httpStatus,
    responseSnippet: delivery.responseSnippet
  });
}
