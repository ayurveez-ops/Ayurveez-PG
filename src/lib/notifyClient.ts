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
