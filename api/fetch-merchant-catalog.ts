import type { IncomingMessage, ServerResponse } from 'node:http';
import { verifyBearerIdToken } from './lib/firebaseAuth.js';
import {
  fetchPublicBusinessRecord,
  getWebhookSecret,
  resolveFallbackCatalogUrl,
  signWebhookPayload,
  validateMerchantWebhookUrl,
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

type NormalizedCategory = 'physical' | 'consultation' | 'service' | 'course' | 'subscription';

interface NormalizedCharge {
  label: string;
  type: 'fixed' | 'percent';
  value: number;
  amountPaise: number;
}

interface NormalizedCatalogItem {
  externalId: string;
  name: string;
  description: string;
  category: NormalizedCategory;
  originalAmountPaise: number;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  charges?: NormalizedCharge[];
  stockQuantity?: number;
  durationMonths?: number;
  allowCod: boolean;
  allowEmi: boolean;
  emiInstallments?: 2 | 3;
  active: boolean;
}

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

function normalizeCategory(raw: unknown, fallback: NormalizedCategory = 'service'): NormalizedCategory {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'physical' || s === 'product' || s === 'medicine' || s === 'kit') return 'physical';
  if (s === 'consultation' || s === 'consult' || s === 'doctor') return 'consultation';
  if (s === 'course' || s === 'training' || s === 'class' || s === 'batch') return 'course';
  if (s === 'subscription' || s === 'plan' || s === 'membership' || s === 'sub') return 'subscription';
  if (s === 'service' || s === 'workshop' || s === 'event') return 'service';
  return fallback;
}

function normalizeAmountPaise(raw: Record<string, unknown>): number | null {
  const p = Number(raw.originalAmountPaise ?? raw.amountPaise ?? raw.pricePaise);
  if (Number.isFinite(p) && p >= 100 && p <= 50_000_000) {
    return Math.round(p);
  }
  const r = Number(raw.price ?? raw.amount ?? raw.priceRupees ?? raw.amountRupees);
  if (Number.isFinite(r) && r >= 1 && r <= 500_000) {
    return Math.round(r * 100);
  }
  return null;
}

function extractRawItems(json: unknown): Array<{ item: Record<string, unknown>; hint: NormalizedCategory }> {
  if (Array.isArray(json)) {
    return json
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((item) => ({ item, hint: 'service' }));
  }
  if (!json || typeof json !== 'object') return [];
  const obj = json as Record<string, unknown>;
  const out: Array<{ item: Record<string, unknown>; hint: NormalizedCategory }> = [];
  const buckets: Array<{ key: string; hint: NormalizedCategory }> = [
    { key: 'items', hint: 'service' },
    { key: 'catalog', hint: 'service' },
    { key: 'products', hint: 'physical' },
    { key: 'courses', hint: 'course' },
    { key: 'subscriptions', hint: 'subscription' },
    { key: 'plans', hint: 'subscription' },
    { key: 'consultations', hint: 'consultation' },
    { key: 'services', hint: 'service' }
  ];
  for (const { key, hint } of buckets) {
    const val = obj[key];
    if (Array.isArray(val)) {
      for (const entry of val) {
        if (entry && typeof entry === 'object') {
          out.push({ item: entry as Record<string, unknown>, hint });
        }
      }
    }
  }
  return out;
}

function normalizeCharges(
  basePaise: number,
  raw: unknown
): { charges: NormalizedCharge[]; totalChargesPaise: number } {
  if (!Array.isArray(raw)) return { charges: [], totalChargesPaise: 0 };
  const charges: NormalizedCharge[] = [];
  let totalChargesPaise = 0;
  for (const entry of raw.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const label = String(obj.label ?? obj.name ?? '').trim().slice(0, 60);
    const type: 'fixed' | 'percent' =
      String(obj.type || '').toLowerCase() === 'percent' ? 'percent' : 'fixed';
    const rawVal = Number(obj.value ?? obj.rate ?? obj.amount);
    if (!label || !Number.isFinite(rawVal) || rawVal < 0) continue;
    const clamped = type === 'percent' ? Math.min(100, rawVal) : Math.min(500_000, rawVal);
    const computed =
      type === 'percent' ? Math.round((basePaise * clamped) / 100) : Math.round(clamped * 100);
    if (computed <= 0) continue;
    charges.push({
      label,
      type,
      value: Math.round(clamped * 100) / 100,
      amountPaise: computed
    });
    totalChargesPaise += computed;
  }
  return { charges, totalChargesPaise };
}

function normalizeCatalogItem(
  raw: Record<string, unknown>,
  hint: NormalizedCategory
): NormalizedCatalogItem | null {
  const name = String(raw.name ?? raw.title ?? '').trim().slice(0, 120);
  if (name.length < 2) return null;

  const parsedFinalOrBase = normalizeAmountPaise(raw);
  const rawBasePaise = Number(raw.baseAmountPaise ?? raw.mrpPaise);
  const hasExplicitBase = Number.isFinite(rawBasePaise) && rawBasePaise >= 100 && rawBasePaise <= 50_000_000;
  const baseAmountPaise = hasExplicitBase ? Math.round(rawBasePaise) : parsedFinalOrBase;
  if (!baseAmountPaise) return null;

  const { charges, totalChargesPaise } = normalizeCharges(baseAmountPaise, raw.charges);
  const finalAmountPaise =
    charges.length > 0 && totalChargesPaise > 0
      ? Math.min(50_000_000, baseAmountPaise + totalChargesPaise)
      : parsedFinalOrBase || baseAmountPaise;

  const rawId = String(raw.externalId ?? raw.id ?? raw.slug ?? raw.sku ?? '').trim();
  const safeSlugId = (rawId || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  if (!safeSlugId) return null;

  const category = normalizeCategory(raw.category ?? raw.type, hint);
  const rawDuration = Number(raw.durationMonths ?? raw.duration_months ?? raw.months);
  const durationMonths =
    Number.isFinite(rawDuration) && rawDuration >= 1
      ? Math.min(60, Math.round(rawDuration))
      : category === 'course' || category === 'subscription'
        ? 12
        : undefined;

  const rawStock = raw.stockQuantity ?? raw.stock ?? raw.quantity;
  const parsedStock =
    rawStock !== undefined && rawStock !== null && rawStock !== '' ? Number(rawStock) : NaN;
  const stockQuantity = Number.isFinite(parsedStock)
    ? Math.min(1_000_000, Math.max(0, Math.round(parsedStock)))
    : undefined;

  const allowCod = category === 'physical' ? Boolean(raw.allowCod ?? raw.codEnabled ?? raw.cod) : false;
  const allowEmi = category === 'physical' ? false : Boolean(raw.allowEmi ?? raw.emiEnabled ?? raw.emi);
  const rawInst = Number(raw.emiInstallments ?? raw.emiParts ?? raw.installments);
  const emiInstallments: 2 | 3 | undefined = allowEmi ? (rawInst === 2 ? 2 : 3) : undefined;

  return {
    externalId: safeSlugId,
    name,
    description: String(raw.description ?? raw.summary ?? '').trim().slice(0, 400),
    category,
    originalAmountPaise: finalAmountPaise,
    baseAmountPaise: charges.length > 0 && totalChargesPaise > 0 ? baseAmountPaise : undefined,
    totalChargesPaise: charges.length > 0 && totalChargesPaise > 0 ? totalChargesPaise : undefined,
    charges: charges.length > 0 ? charges : undefined,
    stockQuantity,
    durationMonths,
    allowCod,
    allowEmi,
    emiInstallments,
    active: raw.active === undefined ? true : Boolean(raw.active)
  };
}

export default async function handler(req: NodeReq, res: NodeRes) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  const authHeader = getHeader(req, 'authorization');
  try {
    const caller = await verifyBearerIdToken(authHeader);
    const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const isStaff = await verifyStaffByEmailFirestore(caller.email, rawToken);
    if (!isStaff) {
      sendJson(res, 403, { ok: false, error: 'Only authorized admins can fetch merchant catalogs.' });
      return;
    }
  } catch (err) {
    sendJson(res, 401, {
      ok: false,
      error: err instanceof Error ? err.message : 'Admin authentication required.'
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

  const businessId = String(body.businessId || '').trim();
  if (!businessId) {
    sendJson(res, 400, { ok: false, error: 'businessId is required.' });
    return;
  }

  const biz = await fetchPublicBusinessRecord(businessId);
  const overrideUrl = String(body.catalogUrl || '').trim();
  const targetUrl =
    overrideUrl ||
    biz?.catalogUrl ||
    resolveFallbackCatalogUrl(biz?.slug, biz?.webhookUrl);

  if (!targetUrl) {
    sendJson(res, 400, {
      ok: false,
      code: 'CATALOG_URL_MISSING',
      error:
        'No Merchant Catalog URL configured for this division. Add https://<merchant-site>/api/youpi/catalog in the division settings first.'
    });
    return;
  }

  const check = validateMerchantWebhookUrl(targetUrl);
  if (!check.ok || !check.url) {
    sendJson(res, 400, {
      ok: false,
      code: 'INVALID_CATALOG_URL',
      error: check.error || 'Catalog URL is not allowed.'
    });
    return;
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'AyurveezPay-CatalogSync/2.0',
    'X-Gateway-Action': 'fetch_catalog'
  };

  const secret = getWebhookSecret();
  if (secret) {
    const ts = String(Date.now());
    const signTarget = `GET:${new URL(check.url).pathname}:${ts}`;
    headers['X-Gateway-Timestamp'] = ts;
    headers['X-Gateway-Signature'] = signWebhookPayload(signTarget, secret);
  }

  try {
    const upstream = await fetch(check.url, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });

    if (!upstream.ok) {
      const snippet = (await upstream.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 180);
      sendJson(res, 502, {
        ok: false,
        httpStatus: upstream.status,
        targetUrl: check.url,
        error: `Merchant catalog endpoint responded with HTTP ${upstream.status}${snippet ? `: ${snippet}` : '.'}`
      });
      return;
    }

    const json = (await upstream.json()) as unknown;
    const rawEntries = extractRawItems(json);
    const items: NormalizedCatalogItem[] = [];
    const seen = new Set<string>();
    for (const entry of rawEntries) {
      const normalized = normalizeCatalogItem(entry.item, entry.hint);
      if (normalized && !seen.has(normalized.externalId)) {
        seen.add(normalized.externalId);
        items.push(normalized);
      }
      if (items.length >= 100) break;
    }

    sendJson(res, 200, {
      ok: true,
      targetUrl: check.url,
      businessId,
      count: items.length,
      items
    });
  } catch (err) {
    sendJson(res, 502, {
      ok: false,
      targetUrl: check.url,
      error:
        err instanceof Error
          ? `Could not fetch merchant catalog: ${err.message}`
          : 'Could not reach merchant catalog endpoint.'
    });
  }
}
