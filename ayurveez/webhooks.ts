import { signWebhookPayload, validateWebhookUrl } from './security.js';
import type { AyurveezDb, OrderRecord, WebhookDeliveryRecord } from './db.js';

export type WebhookEventType =
  | 'payment.paid'
  | 'payment.reviewing'
  | 'payment.rejected'
  | 'payment.expired'
  | 'payment.cod_placed'
  | 'webhook.test';

export function buildWebhookPayload(event: WebhookEventType, order: OrderRecord | null) {
  return {
    event,
    timestamp: new Date().toISOString(),
    payment: order
      ? {
          id: order.id,
          orderRef: order.orderRef,
          amountPaise: order.amountPaise,
          amountRupees: (order.amountPaise / 100).toFixed(2),
          currency: 'INR',
          status: order.status,
          method: order.method,
          utr: order.utr,
          title: order.title,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
          verificationSource: order.verificationSource,
          verifiedAt: order.verifiedAt,
          metadata: order.metadata
        }
      : {
          id: 'test_ping',
          orderRef: 'AYZ-TEST-PING',
          amountPaise: 100,
          amountRupees: '1.00',
          currency: 'INR',
          status: 'paid',
          method: 'UPI',
          utr: null
        }
  };
}

/**
 * Deliver a signed HMAC-SHA256 webhook event to the merchant's configured URL.
 * Uses strict URL/SSRF validation and records every attempt in SQLite.
 */
export async function dispatchWebhook(
  db: AyurveezDb,
  event: WebhookEventType,
  order: OrderRecord | null,
  overrideDeliveryId?: string
): Promise<WebhookDeliveryRecord | null> {
  const settings = db.getSettings();
  if (!settings.webhookUrl) return null;

  const check = validateWebhookUrl(settings.webhookUrl);
  const payload = buildWebhookPayload(event, order);
  const rawBody = JSON.stringify(payload);
  const deliveryId = overrideDeliveryId || `wh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const timestampMs = String(Date.now());
  const signature = signWebhookPayload(rawBody, settings.webhookSecret);

  if (!check.valid || !check.url) {
    return db.recordWebhookDelivery({
      id: deliveryId,
      orderId: order?.id ?? null,
      eventType: event,
      targetUrl: settings.webhookUrl,
      payloadJson: rawBody,
      signature,
      status: 'failed',
      httpStatus: null,
      responseSnippet: check.error || 'Blocked webhook URL'
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(check.url.href, {
      method: 'POST',
      signal: controller.signal,
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AyurveezPay-Webhook/1.0',
        'X-Ayurveez-Event': event,
        'X-Ayurveez-Delivery-Id': deliveryId,
        'X-Ayurveez-Timestamp': timestampMs,
        'X-Ayurveez-Signature': signature
      },
      body: rawBody
    });
    const text = (await res.text().catch(() => '')).slice(0, 400);
    return db.recordWebhookDelivery({
      id: deliveryId,
      orderId: order?.id ?? null,
      eventType: event,
      targetUrl: check.url.href,
      payloadJson: rawBody,
      signature,
      status: res.ok ? 'delivered' : 'failed',
      httpStatus: res.status,
      responseSnippet: text || `HTTP ${res.status}`
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return db.recordWebhookDelivery({
      id: deliveryId,
      orderId: order?.id ?? null,
      eventType: event,
      targetUrl: check.url.href,
      payloadJson: rawBody,
      signature,
      status: 'failed',
      httpStatus: null,
      responseSnippet: message.slice(0, 300)
    });
  } finally {
    clearTimeout(timeout);
  }
}
