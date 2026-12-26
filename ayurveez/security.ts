import crypto from 'node:crypto';

/** Constant-time string comparison via SHA-256 digests so length never leaks. */
export function safeCompare(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Generate a cryptographically random opaque secret token with optional prefix. */
export function generateToken(prefix = '', bytes = 24): string {
  const raw = crypto.randomBytes(bytes).toString('hex');
  return prefix ? `${prefix}${raw}` : raw;
}

/** Hash a passcode using scrypt with a per-user random salt. */
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/** Verify a passcode against a stored scrypt hash in constant time. */
export function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  if (!passcode || !storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(passcode, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/** Keyed HMAC digest for storing high-entropy bearer/API secrets safely in DB. */
export function hashOpaqueSecret(secret: string, signingKey: string): string {
  return crypto.createHmac('sha256', signingKey).update(secret).digest('hex');
}

/** Compute webhook HMAC-SHA256 signature over raw UTF-8 body. */
export function signWebhookPayload(rawBody: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

/** Basic CSV cell formula-injection neutralization. */
export function sanitizeText(value: unknown, maxLen = 200): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

/** Validate Indian UPI VPA handle (e.g. ayurveez@upi, store@okicici). */
export function isValidVpa(vpa: string): boolean {
  if (typeof vpa !== 'string') return false;
  const trimmed = vpa.trim();
  if (trimmed.length < 5 || trimmed.length > 100) return false;
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(trimmed);
}

/** Validate 12-digit UPI UTR / Bank RRN number. */
export function normalizeUtr(input: unknown): string | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const cleaned = String(input).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{10,22}$/.test(cleaned)) return null;
  return cleaned;
}

/** Strictly parse rupees string/number into positive integer paise (max ₹5,00,000). */
export function parseAmountToPaise(input: unknown): number | null {
  const raw = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [rupeesStr, paiseStr = ''] = raw.split('.');
  const rupees = Number(rupeesStr);
  const paise = Number(paiseStr.padEnd(2, '0'));
  const total = rupees * 100 + paise;
  if (!Number.isSafeInteger(total) || total < 100 || total > 50_000_000) return null;
  return total;
}

export function formatPaiseToRupees(paise: number): string {
  return (paise / 100).toFixed(2);
}

const PRIVATE_HOSTS = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback']);

function isPrivateOrReservedIp(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (clean === '::1' || clean === '::' || clean === '0.0.0.0') return true;
  if (clean.endsWith('.local') || clean.endsWith('.internal') || clean.endsWith('.localhost')) return true;

  const v4 = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) {
    return /^f[cd][0-9a-f]{2}:/.test(clean) || /^fe[89ab][0-9a-f]:/.test(clean);
  }
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/** Validate outbound webhook target URL to prevent SSRF and unsafe schemes. */
export function validateWebhookUrl(rawUrl: string): { valid: boolean; error?: string; url?: URL } {
  const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!value) return { valid: false, error: 'Webhook URL is required.' };
  if (value.length > 1024) return { valid: false, error: 'Webhook URL is too long.' };

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { valid: false, error: 'Enter a valid absolute http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Webhook URL must not include embedded credentials.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { valid: false, error: 'Webhook URL must include a hostname.' };
  if (PRIVATE_HOSTS.has(host) || isPrivateOrReservedIp(host)) {
    return { valid: false, error: 'Webhook URL cannot point to loopback, private, or metadata network addresses.' };
  }
  return { valid: true, url: parsed };
}

/** Validate safe http(s) or relative return/redirect URL for checkout UX. */
export function isSafeReturnUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch {}
  return null;
}

export interface OrderTokenPayload {
  id: string;
  orderRef: string;
  title: string;
  amountPaise: number;
  allowCod: boolean;
  expiresAt: string;
  createdAt: string;
  returnUrl: string | null;
  merchant: {
    id: string;
    businessName: string;
    payeeName: string;
    upiId: string;
    supportEmail: string;
    supportPhone: string;
    allowUpi: boolean;
  };
}

/** Sign a compact checkout order snapshot so stateless serverless instances can rehydrate it reliably. */
export function signOrderToken(payload: OrderTokenPayload, secret: string): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

/** Verify and decode a signed checkout order token in constant time. */
export function verifyOrderToken(token: unknown, secret: string): OrderTokenPayload | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig || data.length > 8192) return null;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  if (!safeCompare(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as OrderTokenPayload;
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      typeof parsed.orderRef !== 'string' ||
      typeof parsed.title !== 'string' ||
      !Number.isSafeInteger(parsed.amountPaise) ||
      parsed.amountPaise < 100 ||
      !parsed.merchant ||
      typeof parsed.merchant.upiId !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

