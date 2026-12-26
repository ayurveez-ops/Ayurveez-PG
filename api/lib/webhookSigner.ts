import crypto from 'node:crypto';
import net from 'node:net';

const DEFAULT_PROJECT_ID = 'predictive-buffer-13zd3';
const DEFAULT_DATABASE_ID = 'ai-studio-youpipg-06683a68-9d54-4290-8653-e6991fea3d27';

const BUILTIN_ALLOWED_HOSTS = new Set([
  'ayurveez.vercel.app',
  'ayurveez-connect.vercel.app',
  'ayurveez-bams.vercel.app',
  'ayurveez-healthcare.vercel.app',
  'ayurveez-pg.vercel.app',
  'ayurveez.in',
  'www.ayurveez.in'
]);

export function getWebhookSecret(): string {
  return (
    process.env.YOUPI_WEBHOOK_SECRET ||
    process.env.WEBHOOK_SECRET ||
    ''
  ).trim();
}

export function getFirestoreProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GCLOUD_PROJECT ||
    DEFAULT_PROJECT_ID
  ).trim();
}

export function getFirestoreDatabaseId(): string {
  return (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.FIRESTORE_DATABASE_ID ||
    DEFAULT_DATABASE_ID
  ).trim();
}

function getAllowedHosts(): Set<string> {
  const allowed = new Set(BUILTIN_ALLOWED_HOSTS);
  const envList = (process.env.AYURVEEZ_ALLOWED_WEBHOOK_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  for (const h of envList) {
    allowed.add(h.replace(/^https?:\/\//, '').split('/')[0]);
  }
  const connectDefault = (process.env.AYURVEEZ_CONNECT_WEBHOOK_URL || '').trim();
  if (connectDefault) {
    try {
      allowed.add(new URL(connectDefault).hostname.toLowerCase());
    } catch {
      // Ignore malformed env var
    }
  }
  const generalDefault = (process.env.DEFAULT_WEBHOOK_URL || '').trim();
  if (generalDefault) {
    try {
      allowed.add(new URL(generalDefault).hostname.toLowerCase());
    } catch {
      // Ignore malformed env var
    }
  }
  return allowed;
}

function isPrivateOrReservedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === 'ip6-localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    if (
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    ) {
      return true;
    }
  }
  if (ipType === 6) {
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return true;
    }
  }
  return false;
}

function isHostAllowlisted(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const allowed = getAllowedHosts();
  if (allowed.has(host)) return true;
  for (const entry of allowed) {
    if (entry.startsWith('*.') && host.endsWith(entry.slice(1)) && host !== entry.slice(2)) {
      return true;
    }
  }
  return host.endsWith('.ayurveez.in');
}

export function validateMerchantWebhookUrl(rawUrl: string): { ok: boolean; url?: string; error?: string } {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Webhook URL is empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, error: 'Webhook URL is not a valid URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URL must not include embedded credentials.' };
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    return { ok: false, error: 'Webhook URL host is not allowed.' };
  }
  if (!isHostAllowlisted(parsed.hostname)) {
    return {
      ok: false,
      error: `Host "${parsed.hostname}" is not in the allowed merchant webhook hosts. Add it to AYURVEEZ_ALLOWED_WEBHOOK_HOSTS on Vercel.`
    };
  }
  return { ok: true, url: parsed.toString() };
}

export function signWebhookPayload(rawBody: string, secret: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(Buffer.from(rawBody, 'utf8'))
    .digest('hex');
  return `sha256=${digest}`;
}

export function verifyWebhookSignature(rawBody: string, providedHeader: string, secret: string): boolean {
  if (!secret || !providedHeader) return false;
  const expected = signWebhookPayload(rawBody, secret);
  const a = Buffer.from(providedHeader.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

type FirestoreField = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
};

function strVal(fields: Record<string, FirestoreField> | undefined, key: string): string {
  const f = fields?.[key];
  return typeof f?.stringValue === 'string' ? f.stringValue : '';
}

function intVal(fields: Record<string, FirestoreField> | undefined, key: string): number {
  const f = fields?.[key];
  if (typeof f?.integerValue === 'string') return Number(f.integerValue) || 0;
  if (typeof f?.doubleValue === 'number') return Math.round(f.doubleValue);
  return 0;
}

function boolVal(fields: Record<string, FirestoreField> | undefined, key: string): boolean {
  return Boolean(fields?.[key]?.booleanValue);
}

function isValidFirestoreDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{2,128}$/.test(id);
}

async function fetchPublicFirestoreDoc(
  collection: 'businesses' | 'public_checkouts',
  docId: string
): Promise<Record<string, FirestoreField> | null> {
  if (!isValidFirestoreDocId(docId)) return null;
  const projectId = getFirestoreProjectId();
  const dbId = getFirestoreDatabaseId();
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${collection}/${encodeURIComponent(docId)}`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, FirestoreField> };
  return json.fields || null;
}

export async function fetchPublicBusinessRecord(businessId: string): Promise<{
  id: string;
  slug: string;
  name: string;
  webhookUrl: string;
} | null> {
  const fields = await fetchPublicFirestoreDoc('businesses', businessId);
  if (!fields) return null;
  return {
    id: strVal(fields, 'id') || businessId,
    slug: strVal(fields, 'slug'),
    name: strVal(fields, 'name'),
    webhookUrl: strVal(fields, 'webhookUrl')
  };
}

export interface AuthoritativeCheckoutSnapshot {
  orderId: string;
  orderNumber: string;
  businessId: string;
  businessName: string;
  productName: string;
  productCategory: string;
  paymentMethod: string;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  customerName: string;
  customerWhatsappMasked: string;
  customerUtr: string;
  status: string;
  rejectionReason: string;
  submittedAt: string;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
}

export async function fetchPublicCheckoutSnapshot(
  accessToken: string
): Promise<AuthoritativeCheckoutSnapshot | null> {
  if (!/^[a-zA-Z0-9_-]{24,128}$/.test(accessToken)) return null;
  const fields = await fetchPublicFirestoreDoc('public_checkouts', accessToken);
  if (!fields) return null;
  return {
    orderId: strVal(fields, 'orderId'),
    orderNumber: strVal(fields, 'orderNumber'),
    businessId: strVal(fields, 'businessId'),
    businessName: strVal(fields, 'businessName'),
    productName: strVal(fields, 'productName'),
    productCategory: strVal(fields, 'productCategory'),
    paymentMethod: strVal(fields, 'paymentMethod'),
    originalAmountPaise: intVal(fields, 'originalAmountPaise'),
    discountPaise: intVal(fields, 'discountPaise'),
    payableAmountPaise: intVal(fields, 'payableAmountPaise'),
    customerName: strVal(fields, 'customerName'),
    customerWhatsappMasked: strVal(fields, 'customerWhatsappMasked'),
    customerUtr: strVal(fields, 'customerUtr'),
    status: strVal(fields, 'status'),
    rejectionReason: strVal(fields, 'rejectionReason'),
    submittedAt: strVal(fields, 'submittedAt'),
    verifiedAt: strVal(fields, 'verifiedAt'),
    createdAt: strVal(fields, 'createdAt'),
    updatedAt: strVal(fields, 'updatedAt')
  };
}

export async function verifyStaffByEmailFirestore(email: string, idToken: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (normalized === 'ayurveez@gmail.com') return true;
  const staffDocId = 'staff_' + normalized.replace(/[^a-z0-9]/g, '_');
  const projectId = getFirestoreProjectId();
  const dbId = getFirestoreDatabaseId();
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(staffDocId)}`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { fields?: Record<string, FirestoreField> };
    const role = strVal(json.fields, 'role');
    const active = boolVal(json.fields, 'active');
    return active && (role === 'super_admin' || role === 'finance_admin');
  } catch {
    return false;
  }
}

export function resolveFallbackWebhookUrl(businessSlug?: string): string {
  const slug = (businessSlug || '').toLowerCase();
  if (slug.includes('connect') && process.env.AYURVEEZ_CONNECT_WEBHOOK_URL) {
    return process.env.AYURVEEZ_CONNECT_WEBHOOK_URL.trim();
  }
  return (process.env.DEFAULT_WEBHOOK_URL || '').trim();
}

export function mapStatusToGatewayEvent(status: string): string {
  const st = status.toUpperCase();
  if (st === 'VERIFIED') return 'SUCCESS';
  if (st === 'PAYMENT_VERIFICATION_PENDING') return 'PAYMENT_VERIFICATION_PENDING';
  if (st === 'REJECTED') return 'REJECTED';
  if (st === 'FAILED') return 'FAILED';
  if (st === 'CANCELLED') return 'CANCELLED';
  if (st === 'EXPIRED') return 'EXPIRED';
  if (st === 'REFUND_PENDING') return 'REFUND_PENDING';
  if (st === 'REFUNDED') return 'REFUNDED';
  if (st === 'WEBHOOK_TEST' || st === 'TEST') return 'WEBHOOK_TEST';
  return st || 'PAYMENT_UPDATED';
}

export function mapMethodAlias(paymentMethod: string): string {
  const m = paymentMethod.toUpperCase();
  if (m === 'COD') return 'COD';
  if (m === 'BANK_TRANSFER') return 'BANK_TRANSFER';
  return 'UPI';
}

export async function postSignedWebhook(params: {
  targetUrl: string;
  event: string;
  payload: Record<string, unknown>;
  secret: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  deliveryId: string;
  responseSnippet: string;
  error?: string;
}> {
  const check = validateMerchantWebhookUrl(params.targetUrl);
  if (!check.ok || !check.url) {
    return {
      ok: false,
      httpStatus: 0,
      deliveryId: '',
      responseSnippet: '',
      error: check.error || 'Invalid webhook URL.'
    };
  }

  const deliveryId = crypto.randomUUID();
  const timestampMs = String(Date.now());
  const rawBody = JSON.stringify(params.payload);
  const signature = signWebhookPayload(rawBody, params.secret);

  try {
    const res = await fetch(check.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AyurveezPay-Webhook/2.0',
        'X-Gateway-Event': params.event,
        'X-Gateway-Signature': signature,
        'X-Gateway-Delivery-Id': deliveryId,
        'X-Gateway-Timestamp': timestampMs,
        'X-Ayurveez-Event': params.event,
        'X-Ayurveez-Signature': signature
      },
      body: rawBody,
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });

    const text = await res.text().catch(() => '');
    const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 220);
    return {
      ok: res.ok,
      httpStatus: res.status,
      deliveryId,
      responseSnippet: snippet,
      error: res.ok ? undefined : `Endpoint responded with HTTP ${res.status}.`
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      deliveryId,
      responseSnippet: '',
      error: err instanceof Error ? err.message : 'Unable to reach webhook endpoint.'
    };
  }
}
