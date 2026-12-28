import { auth } from './firebase';
import { formatPaisePlain } from '../domain/money';
import type { PaymentOrder } from '../domain/types';
import { updateOrderEmailStatus } from './firestoreStore';

export interface NotifyEmailResult {
  ok: boolean;
  deduplicated?: boolean;
  messageId?: string;
  error?: string;
  code?: string;
}

/**
 * Calls POST /api/notify-email with the signed-in admin's Firebase ID token
 * to send a single Gmail SMTP status email via Nodemailer.
 * Updates Firestore `emailStatus` ('sent' | 'failed') without ever changing payment status.
 */
export async function dispatchStatusEmailForOrder(params: {
  order: PaymentOrder;
  outcome: 'VERIFIED' | 'REJECTED' | 'FAILED';
  reason?: string;
  retry?: boolean;
}): Promise<NotifyEmailResult> {
  const recipient = (params.order.customerEmail || '').trim();
  if (!recipient) {
    return { ok: false, code: 'NO_EMAIL', error: 'Customer did not provide an email address.' };
  }

  // Prevent duplicate sends for the exact same status unless explicitly retrying
  if (
    !params.retry &&
    params.order.emailStatus === 'sent' &&
    params.order.emailStatusFor === params.outcome
  ) {
    return { ok: true, deduplicated: true };
  }

  const user = auth.currentUser;
  if (!user) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in again to send emails.' };
  }

  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, code: 'TOKEN_ERROR', error: 'Unable to retrieve authentication token.' };
  }

  const verificationDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  try {
    const res = await fetch('/api/notify-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        to: recipient,
        customerName: params.order.customerName,
        businessName: params.order.businessName,
        orderNumber: params.order.orderNumber,
        payableAmountRupees: formatPaisePlain(params.order.payableAmountPaise),
        outcome: params.outcome,
        verificationDate,
        reason: params.reason || params.order.rejectionReason || '',
        retry: Boolean(params.retry)
      })
    });

    const data = (await res.json().catch(() => ({}))) as NotifyEmailResult;
    if (res.ok && data.ok) {
      await updateOrderEmailStatus({
        orderId: params.order.id,
        orderNumber: params.order.orderNumber,
        recipient,
        statusFor: params.outcome,
        state: 'sent',
        messageId: data.messageId
      });
      return { ok: true, messageId: data.messageId, deduplicated: data.deduplicated };
    }

    const errorMessage = data.error || `Email service returned HTTP ${res.status}.`;
    await updateOrderEmailStatus({
      orderId: params.order.id,
      orderNumber: params.order.orderNumber,
      recipient,
      statusFor: params.outcome,
      state: 'failed',
      errorMessage
    });
    return { ok: false, code: data.code, error: errorMessage };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Network error calling email API.';
    await updateOrderEmailStatus({
      orderId: params.order.id,
      orderNumber: params.order.orderNumber,
      recipient,
      statusFor: params.outcome,
      state: 'failed',
      errorMessage
    });
    return { ok: false, code: 'NETWORK_ERROR', error: errorMessage };
  }
}

/**
 * Calls POST /api/rate-check (Upstash Redis with in-memory fallback).
 * Fails open gracefully if preview proxy is momentarily unavailable, since
 * Firestore rules still protect data integrity.
 */
export async function checkCheckoutRateLimit(action: 'checkout_create' | 'submit_paid', idempotencyKey?: string) {
  try {
    const res = await fetch('/api/rate-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, idempotencyKey })
    });
    if (res.status === 429 || res.status === 409) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || 'Please wait a moment before trying again.');
    }
  } catch (err) {
    if (err instanceof Error && /wait a moment|duplicate|too many/i.test(err.message)) {
      throw err;
    }
  }
}

/** Safe URL validator allowing http:, https:, relative root paths, and raster image data URLs (no SVG). */
export function safeImageUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(val) && val.length <= 300_000) {
    return val;
  }
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

/**
 * Converts Google Drive sharing URLs into direct embeddable thumbnail URLs
 * while still validating uploaded data URLs and HTTPS image links.
 */
export function normalizeProductImageUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(val) && val.length <= 300_000) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com') {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
      const idParam = parsed.searchParams.get('id');
      const fileId = fileMatch?.[1] || (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam) ? idParam : '');
      if (fileId) {
        return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w600`;
      }
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface WebhookDispatchResult {
  ok: boolean;
  skipped?: boolean;
  deduplicated?: boolean;
  event?: string;
  targetUrl?: string;
  deliveryId?: string;
  httpStatus?: number;
  responseSnippet?: string;
  code?: string;
  error?: string;
}

/**
 * Triggers POST /api/dispatch-webhook for non-privileged customer lifecycle events
 * (PAYMENT_VERIFICATION_PENDING, CANCELLED, EXPIRED). The server reads authoritative
 * order state directly from Firestore `public_checkouts/{accessToken}`.
 */
export async function dispatchCustomerWebhookEvent(params: {
  accessToken: string;
  event: 'PAYMENT_VERIFICATION_PENDING' | 'CANCELLED' | 'EXPIRED';
}): Promise<void> {
  try {
    await fetch('/api/dispatch-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: params.accessToken,
        event: params.event
      }),
      keepalive: true
    });
  } catch {
    // Best-effort live sync; never block checkout UX
  }
}

/**
 * Triggers POST /api/dispatch-webhook with the signed-in admin's Firebase ID token
 * for authoritative status updates (VERIFIED/SUCCESS, REJECTED, FAILED, REFUNDED).
 */
export async function dispatchAdminWebhookEvent(params: {
  order: PaymentOrder;
  event: 'VERIFIED' | 'REJECTED' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
  bankUtr?: string;
  reason?: string;
}): Promise<WebhookDispatchResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in again to sync webhook.' };
  }
  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, code: 'TOKEN_ERROR', error: 'Unable to retrieve authentication token.' };
  }

  try {
    const res = await fetch('/api/dispatch-webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        accessToken: params.order.accessToken,
        businessId: params.order.businessId,
        businessName: params.order.businessName,
        event: params.event,
        bankUtr: params.bankUtr || params.order.adminBankUtr || params.order.customerUtr || '',
        reason: params.reason || params.order.rejectionReason || '',
        customerEmail: params.order.customerEmail || '',
        customerWhatsapp: params.order.customerWhatsapp || ''
      })
    });
    const data = (await res.json().catch(() => ({}))) as WebhookDispatchResult;
    if (res.ok && data.ok) {
      return data;
    }
    return {
      ok: false,
      code: data.code,
      httpStatus: data.httpStatus ?? res.status,
      error: data.error || `Webhook sync returned HTTP ${res.status}.`
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Unable to reach webhook dispatcher.'
    };
  }
}

export async function dispatchFulfillmentWebhookEvent(params: {
  order: PaymentOrder;
}): Promise<WebhookDispatchResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in again to sync shipping update.' };
  }
  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, code: 'TOKEN_ERROR', error: 'Unable to retrieve authentication token.' };
  }
  const event = params.order.fulfillmentStatus === 'SHIPPED' ? 'ORDER_SHIPPED' : 'FULFILLMENT_UPDATED';
  try {
    const res = await fetch('/api/dispatch-webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        accessToken: params.order.accessToken,
        businessId: params.order.businessId,
        businessName: params.order.businessName,
        event,
        force: true,
        fulfillmentStatus: params.order.fulfillmentStatus || 'PLACED',
        courierName: params.order.courierName || '',
        trackingNumber: params.order.trackingNumber || '',
        trackingUrl: params.order.trackingUrl || '',
        expectedDelivery: params.order.expectedDelivery || '5–7 business days',
        customerEmail: params.order.customerEmail || '',
        customerWhatsapp: params.order.customerWhatsapp || '',
        deliveryAddress: params.order.shippingAddressLine
          ? {
              name: params.order.shippingName || params.order.customerName,
              phone: params.order.shippingPhone || params.order.customerWhatsapp,
              addressLine: params.order.shippingAddressLine,
              landmark: params.order.shippingLandmark || '',
              pincode: params.order.shippingPincode || '',
              city: params.order.shippingCity || '',
              state: params.order.shippingState || ''
            }
          : undefined
      })
    });
    const data = (await res.json().catch(() => ({}))) as WebhookDispatchResult;
    if (res.ok && data.ok) return data;
    return {
      ok: false,
      code: data.code,
      httpStatus: data.httpStatus ?? res.status,
      error: data.error || `Shipping sync returned HTTP ${res.status}.`
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Unable to reach webhook dispatcher.'
    };
  }
}

/**
 * Sends a signed WEBHOOK_TEST ping from the Guide Setup page to verify
 * both URL connectivity and matching YOUPI_WEBHOOK_SECRET across deployments.
 */
export async function sendTestWebhook(params: {
  businessId: string;
  businessName: string;
  webhookUrl?: string;
}): Promise<WebhookDispatchResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in as admin to send a test webhook.' };
  }
  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, code: 'TOKEN_ERROR', error: 'Unable to retrieve authentication token.' };
  }

  try {
    const res = await fetch('/api/dispatch-webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        event: 'WEBHOOK_TEST',
        businessId: params.businessId,
        businessName: params.businessName,
        webhookUrl: params.webhookUrl?.trim() || undefined
      })
    });
    const data = (await res.json().catch(() => ({}))) as WebhookDispatchResult;
    if (res.ok && data.ok) return data;
    return {
      ok: false,
      code: data.code,
      httpStatus: data.httpStatus ?? res.status,
      responseSnippet: data.responseSnippet,
      error: data.error || `Webhook test failed (HTTP ${res.status}).`
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Network error calling /api/dispatch-webhook.'
    };
  }
}

/**
 * Best-effort notification when a division's details, theme, or catalog products change.
 * Connected merchant websites can refresh their synced catalog immediately on receipt.
 */
export async function dispatchCatalogUpdatedWebhook(params: {
  businessId: string;
  businessName: string;
  changeType: 'division_updated' | 'product_saved' | 'product_deleted';
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/dispatch-webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        event: 'CATALOG_UPDATED',
        businessId: params.businessId,
        businessName: params.businessName,
        changeType: params.changeType
      })
    });
  } catch {
    // Best-effort sync; never block catalog management UI
  }
}

export interface MerchantCatalogFetchResult {
  ok: boolean;
  targetUrl?: string;
  count?: number;
  items?: Array<{
    externalId: string;
    name: string;
    description: string;
    category: 'physical' | 'consultation' | 'service' | 'course' | 'subscription';
    originalAmountPaise: number;
    baseAmountPaise?: number;
    totalChargesPaise?: number;
    charges?: Array<{
      label: string;
      type: 'fixed' | 'percent';
      value: number;
      amountPaise: number;
    }>;
    stockQuantity?: number;
    durationMonths?: number;
    allowCod: boolean;
    allowEmi: boolean;
    emiInstallments?: 2 | 3;
    active: boolean;
  }>;
  code?: string;
  httpStatus?: number;
  error?: string;
}

export async function fetchMerchantCatalogFromServer(params: {
  businessId: string;
  catalogUrl?: string;
}): Promise<MerchantCatalogFetchResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in as admin to sync merchant catalog.' };
  }
  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    return { ok: false, code: 'TOKEN_ERROR', error: 'Unable to retrieve authentication token.' };
  }

  try {
    const res = await fetch('/api/fetch-merchant-catalog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({
        businessId: params.businessId,
        catalogUrl: params.catalogUrl?.trim() || undefined
      })
    });
    const data = (await res.json().catch(() => ({}))) as MerchantCatalogFetchResult;
    if (res.ok && data.ok) {
      return data;
    }
    return {
      ok: false,
      code: data.code,
      httpStatus: data.httpStatus ?? res.status,
      targetUrl: data.targetUrl,
      error: data.error || `Catalog sync returned HTTP ${res.status}.`
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Unable to reach /api/fetch-merchant-catalog.'
    };
  }
}

