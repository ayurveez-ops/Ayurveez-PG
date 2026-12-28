/**
 * STANDALONE PAYMENT GATEWAY — Single-File Drop-In Component (React + TypeScript + Tailwind CSS)
 * -----------------------------------------------------------------------------------------------
 * Zero extra npm packages required (no lucide-react, no qrcode, no firebase imports).
 * Drop this single file anywhere in your React / Vite / Next.js project (e.g. src/pages/PaymentGateway.tsx)
 * and render <PaymentGateway /> inside your Admin Portal / Hamburger Menu or dedicated route.
 *
 * Includes in ONE file:
 *   1. Responsive Hamburger Menu & Sidebar Admin Portal
 *   2. Dashboard (KPI summary & quick actions)
 *   3. Pending Verification Queue (bank-credit confirmation checkbox, reject with reason, WhatsApp notify)
 *   4. Order Management (physical orders & COD, delivery address, courier/AWB/tracking link, WhatsApp tracking)
 *   5. Transactions Ledger (search, filters, formula-safe CSV export)
 *   6. Catalog Management & Direct Payment Links (charges, MFG/EXP, stock +/-, EMI/COD, List/Grid 3-col mobile,
 *      clickable product titles -> checkout, hidden = Out of Stock)
 *   7. Built-In Customer Checkout Page (2-step physical delivery w/ live pincode auto-fill, zero-dep real QR
 *      SVG for UPI, Bank Transfer, floored 2/3-part EMI, COD w/ confirm popup + animated tick + 30s redirect)
 *   8. Reports (method & status breakdown, printable summary, CSV export)
 *   9. Settings (business branding, UPI/bank details, payment toggles, JSON backup export/import)
 *
 * Persistence: Uses browser localStorage by default so it works immediately with zero setup.
 * To sync across devices/customers in production, pass `initialData` and `onStateChange` props wired to
 * your own backend / database (Firebase Firestore, Supabase, PostgreSQL, etc.) and verify payments server-side.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

/* ============================================================================
 * 1. TYPES & STORAGE CONTRACT
 * ============================================================================ */

export type PgCategory = 'physical' | 'course' | 'subscription' | 'consultation' | 'service';
export type PgPayMethod = 'UPI_QR' | 'BANK_TRANSFER' | 'COD';
export type PgOrderStatus =
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUNDED';
export type PgFulfillmentStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'PACKED'
  | 'SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface PgCharge {
  label: string;
  type: 'fixed' | 'percent';
  value: number;
  amountPaise: number;
}

export interface PgProduct {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  category: PgCategory;
  baseAmountPaise: number;
  charges: PgCharge[];
  totalChargesPaise: number;
  originalAmountPaise: number;
  stockQuantity?: number;
  manufacturingDate?: string;
  expiryDate?: string;
  durationMonths?: number;
  allowUpi: boolean;
  allowBankTransfer: boolean;
  allowEmi: boolean;
  emiInstallments: 2 | 3;
  allowCod: boolean;
  active: boolean;
  updatedAt: string;
}

export interface PgOrder {
  id: string;
  orderNumber: string;
  productId?: string;
  productName: string;
  productCategory: PgCategory;
  paymentMethod: PgPayMethod;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  chargesSummary?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerUtr?: string;
  status: PgOrderStatus;
  rejectionReason?: string;
  bankCreditConfirmed?: boolean;
  verifiedAt?: string;
  expiresAtMs: number;
  isEmi?: boolean;
  emiInstallmentNumber?: number;
  emiTotalInstallments?: 2 | 3;
  emiDurationMonths?: number;
  emiAccessMonths?: number;
  shippingAddressLine?: string;
  shippingLandmark?: string;
  shippingPincode?: string;
  shippingCity?: string;
  shippingState?: string;
  expectedDelivery?: string;
  fulfillmentStatus?: PgFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PgSettings {
  businessName: string;
  tagline: string;
  brandColor: string;
  logoUrl?: string;
  upiId: string;
  payeeName: string;
  customQrUrl?: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  bankBranch: string;
  supportWhatsapp: string;
  supportEmail: string;
  allowUpi: boolean;
  allowBankTransfer: boolean;
  allowEmi: boolean;
  allowCod: boolean;
  reservationMinutes: number;
}

export interface PgStoreData {
  settings: PgSettings;
  products: PgProduct[];
  orders: PgOrder[];
}

export interface PaymentGatewayProps {
  /** Override localStorage namespace if running multiple gateways on the same origin */
  storageKey?: string;
  /** Optional initial state loaded from your backend (Firestore / Supabase / API) */
  initialData?: Partial<PgStoreData>;
  /** Optional callback fired on every change so you can persist to your backend */
  onStateChange?: (data: PgStoreData) => void;
  /** Optional return URL after customer cancels or completes COD order */
  defaultReturnUrl?: string;
  /** Start directly in customer checkout view */
  initialMode?: 'admin' | 'checkout';
  /** Optional initial product id when starting in checkout mode */
  initialProductId?: string;
}

type AdminTab =
  | 'dashboard'
  | 'pending'
  | 'orders'
  | 'transactions'
  | 'catalog'
  | 'reports'
  | 'settings';

/* ============================================================================
 * 2. DEFAULTS, MONEY, EMI, VALIDATION & CSV HELPERS
 * ============================================================================ */

const DEFAULT_STORAGE_KEY = 'standalone_payment_gateway_v1';

const DEFAULT_SETTINGS: PgSettings = {
  businessName: 'My Store',
  tagline: 'Secure Zero-Fee UPI & Order Portal',
  brandColor: '#0F5132',
  logoUrl: '',
  upiId: 'merchant@upi',
  payeeName: 'My Store',
  customQrUrl: '',
  bankAccountName: 'My Store',
  bankAccountNumber: '',
  bankIfsc: '',
  bankName: '',
  bankBranch: '',
  supportWhatsapp: '919999999999',
  supportEmail: 'support@example.com',
  allowUpi: true,
  allowBankTransfer: true,
  allowEmi: true,
  allowCod: true,
  reservationMinutes: 30
};

const DEFAULT_PRODUCTS: PgProduct[] = [
  {
    id: 'prod_sample_box',
    name: 'Herbal Wellness Kit',
    description: 'Sample physical product with shipping fee, stock control, and COD enabled.',
    category: 'physical',
    baseAmountPaise: 99900,
    charges: [{ label: 'Shipping', type: 'fixed', value: 50, amountPaise: 5000 }],
    totalChargesPaise: 5000,
    originalAmountPaise: 104900,
    stockQuantity: 25,
    allowUpi: true,
    allowBankTransfer: true,
    allowEmi: false,
    emiInstallments: 3,
    allowCod: true,
    active: true,
    updatedAt: new Date().toISOString()
  },
  {
    id: 'prod_sample_course',
    name: 'Annual Membership Plan',
    description: '12-month subscription with 3-part EMI enabled (never exceeds MRP).',
    category: 'subscription',
    baseAmountPaise: 800000,
    charges: [],
    totalChargesPaise: 0,
    originalAmountPaise: 800000,
    durationMonths: 12,
    allowUpi: true,
    allowBankTransfer: true,
    allowEmi: true,
    emiInstallments: 3,
    allowCod: false,
    active: true,
    updatedAt: new Date().toISOString()
  }
];

function uid(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function makeOrderNumber(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `ORD-${y}${m}${day}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function fmtInr(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(safe / 100);
}

function fmtPlain(paise: number): string {
  return (Math.max(0, Math.round(paise)) / 100).toFixed(2);
}

function parseRupeesToPaise(val: string | number): number | null {
  const raw = String(val ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [rs, ps = ''] = raw.split('.');
  const total = Number(rs) * 100 + Number(ps.padEnd(2, '0'));
  if (!Number.isSafeInteger(total) || total < 100 || total > 50_000_000) return null;
  return total;
}

function cleanPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

function safeHttpUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  try {
    const u = new URL(val);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function safeImageUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 350_000) {
    return val;
  }
  const drive = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(val);
  if (drive) return `https://drive.google.com/thumbnail?id=${drive[1]}&sz=w600`;
  return safeHttpUrl(val);
}

function computeCharges(
  basePaise: number,
  rows: Array<{ label: string; type: 'fixed' | 'percent'; value: number }>
): { charges: PgCharge[]; totalChargesPaise: number; finalPaise: number; summary: string } {
  const charges: PgCharge[] = [];
  let total = 0;
  for (const r of rows.slice(0, 10)) {
    const label = r.label.trim().slice(0, 50);
    const val = Number(r.value);
    if (!label || !Number.isFinite(val) || val <= 0) continue;
    const type = r.type === 'percent' ? 'percent' : 'fixed';
    const amountPaise =
      type === 'percent' ? Math.round((basePaise * Math.min(100, val)) / 100) : Math.round(val * 100);
    if (amountPaise <= 0) continue;
    charges.push({ label, type, value: val, amountPaise });
    total += amountPaise;
  }
  const finalPaise = Math.min(50_000_000, basePaise + total);
  const summary = charges.map((c) => `${c.label} (${fmtInr(c.amountPaise)})`).join(' + ');
  return { charges, totalChargesPaise: total, finalPaise, summary };
}

/** Floored whole-rupee EMI schedule so total collected NEVER exceeds MRP */
function computeEmi(totalPaise: number, installments: 2 | 3, durationMonths = 12) {
  const safeParts: 2 | 3 = installments === 2 ? 2 : 3;
  const safeMonths = Math.max(1, Math.min(60, Math.round(durationMonths || 12)));
  const perPaise = Math.max(100, Math.floor(totalPaise / 100 / safeParts) * 100);
  const accessMonths = Math.round((safeMonths / safeParts) * 10) / 10;
  return {
    totalInstallments: safeParts,
    installmentPaise: perPaise,
    totalScheduledPaise: perPaise * safeParts,
    accessMonths,
    durationMonths: safeMonths
  };
}

function downloadCsv(filename: string, rows: Array<Array<unknown>>) {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function catLabel(cat: PgCategory): string {
  return cat === 'physical'
    ? 'Physical'
    : cat === 'course'
      ? 'Course'
      : cat === 'subscription'
        ? 'Subscription'
        : cat === 'consultation'
          ? 'Consultation'
          : 'Service';
}

function statusBadgeClass(st: PgOrderStatus): string {
  if (st === 'VERIFIED') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (st === 'PAYMENT_VERIFICATION_PENDING') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (st === 'PAYMENT_PENDING') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (st === 'REJECTED' || st === 'CANCELLED') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

/* ============================================================================
 * 3. ZERO-DEPENDENCY ISO/IEC 18004 QR CODE SVG GENERATOR (Byte mode, ECC M, V1-V10)
 * ============================================================================ */

const QR_VER_M: Array<[number, number, number, number, number, number, number, number[]]> = [
  [1, 26, 10, 1, 16, 0, 0, []],
  [2, 44, 16, 1, 28, 0, 0, [6, 18]],
  [3, 70, 26, 1, 44, 0, 0, [6, 22]],
  [4, 100, 18, 2, 32, 0, 0, [6, 26]],
  [5, 134, 24, 2, 43, 0, 0, [6, 30]],
  [6, 172, 16, 4, 27, 0, 0, [6, 34]],
  [7, 196, 18, 4, 31, 0, 0, [6, 22, 38]],
  [8, 242, 22, 2, 38, 2, 39, [6, 24, 42]],
  [9, 292, 22, 3, 36, 2, 37, [6, 26, 46]],
  [10, 346, 26, 4, 43, 1, 44, [6, 28, 50]]
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsEncode(data: Uint8Array, ecLen: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(gen.length + 1);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
    }
    gen = next;
  }
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const c = res[i];
    if (c) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], c);
  }
  return res.slice(data.length);
}

function bchFormat(fmt: number): number {
  let d = fmt << 10;
  for (let i = 4; i >= 0; i--) if ((d >> (i + 10)) & 1) d ^= 0x537 << i;
  return ((fmt << 10) | d) ^ 0x5412;
}

function bchVersion(ver: number): number {
  let d = ver << 12;
  for (let i = 5; i >= 0; i--) if ((d >> (i + 12)) & 1) d ^= 0x1f25 << i;
  return (ver << 12) | d;
}

function generateQrMatrix(text: string): { size: number; modules: Int8Array[] } | null {
  const bytes = new TextEncoder().encode(text);
  const cfg = QR_VER_M.find((v) => bytes.length + (v[0] <= 9 ? 2 : 3) <= v[3] * v[4] + v[5] * v[6]);
  if (!cfg) return null;
  const [ver, , ecLen, g1B, g1D, g2B, g2D, aligns] = cfg;
  const totalData = g1B * g1D + g2B * g2D;
  const bits: number[] = [];
  const push = (val: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const maxBits = totalData * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const cw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    cw.push(byte);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (cw.length < totalData) cw.push(pads[pi++ & 1]);

  const blocks: Uint8Array[] = [];
  const ecs: Uint8Array[] = [];
  let off = 0;
  for (let i = 0; i < g1B; i++) {
    const b = Uint8Array.from(cw.slice(off, off + g1D));
    off += g1D;
    blocks.push(b);
    ecs.push(rsEncode(b, ecLen));
  }
  for (let i = 0; i < g2B; i++) {
    const b = Uint8Array.from(cw.slice(off, off + g2D));
    off += g2D;
    blocks.push(b);
    ecs.push(rsEncode(b, ecLen));
  }
  const interleaved: number[] = [];
  const maxD = Math.max(g1D, g2D);
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) interleaved.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) interleaved.push(e[i]);
  const fbits: number[] = [];
  for (const c of interleaved) for (let i = 7; i >= 0; i--) fbits.push((c >> i) & 1);

  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const resv = Array.from({ length: size }, () => new Uint8Array(size));
  const setM = (r: number, c: number, v: number) => {
    mod[r][c] = v;
    resv[r][c] = 1;
  };
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const on =
          r >= 0 &&
          r <= 6 &&
          c >= 0 &&
          c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setM(rr, cc, on ? 1 : 0);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    setM(6, i, i % 2 === 0 ? 1 : 0);
    setM(i, 6, i % 2 === 0 ? 1 : 0);
  }
  setM(size - 8, 8, 1);
  if (aligns.length > 0) {
    const first = aligns[0];
    const last = aligns[aligns.length - 1];
    for (const ar of aligns) {
      for (const ac of aligns) {
        if ((ar === first && ac === first) || (ar === first && ac === last) || (ar === last && ac === first)) {
          continue;
        }
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            setM(ar + r, ac + c, Math.max(Math.abs(r), Math.abs(c)) === 2 || (r === 0 && c === 0) ? 1 : 0);
          }
        }
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      resv[8][i] = 1;
      resv[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    resv[8][size - 1 - i] = 1;
    resv[size - 1 - i][8] = 1;
  }
  if (ver >= 7) {
    const vb = bchVersion(ver);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setM(b, a, bit);
      setM(a, b, bit);
    }
  }
  let bi = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!resv[r][c]) mod[r][c] = bi < fbits.length ? fbits[bi++] : 0;
      }
    }
    upward = !upward;
  }
  const maskFn = (m: number, r: number, c: number) =>
    [
      (r + c) % 2 === 0,
      r % 2 === 0,
      c % 3 === 0,
      (r + c) % 3 === 0,
      (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      ((r * c) % 2) + ((r * c) % 3) === 0,
      (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ][m];
  const scoreGrid = (g: Int8Array[]) => {
    let p = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (g[r][c] === g[r][c - 1]) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      if (run >= 5) p += run - 2;
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (g[r][c] === g[r - 1][c]) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      if (run >= 5) p += run - 2;
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const s = g[r][c] + g[r][c + 1] + g[r + 1][c] + g[r + 1][c + 1];
        if (s === 0 || s === 4) p += 3;
      }
    }
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += g[r][c];
    return p + Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  };
  let best = mod;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const g = mod.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!resv[r][c] && maskFn(m, r, c)) g[r][c] ^= 1;
      }
    }
    const f = bchFormat((0b00 << 3) | m);
    for (let i = 0; i < 15; i++) {
      const bit = (f >> i) & 1;
      if (i < 6) g[i][8] = bit;
      else if (i < 8) g[i + 1][8] = bit;
      else g[size - 15 + i][8] = bit;
      if (i < 8) g[8][size - 1 - i] = bit;
      else if (i < 9) g[8][15 - i] = bit;
      else g[8][14 - i] = bit;
    }
    g[size - 8][8] = 1;
    const sc = scoreGrid(g);
    if (sc < bestScore) {
      bestScore = sc;
      best = g;
    }
  }
  return { size, modules: best };
}

function QrSvg({ value, size = 188 }: { value: string; size?: number }) {
  const qr = useMemo(() => generateQrMatrix(value), [value]);
  if (!qr) {
    return (
      <div className="flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs text-slate-500">
        UPI string too long for inline QR. Use UPI App button or upload a static QR image.
      </div>
    );
  }
  const quiet = 3;
  const total = qr.size + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c] === 1) rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="rounded-xl border border-slate-200 bg-white p-1"
      role="img"
      aria-label="UPI Payment QR Code"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      <path d={rects.join('')} fill="#0F172A" />
    </svg>
  );
}

/* Minimal inline SVG icons so this single file has zero icon library dependencies */
function Icon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  const p = { className, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, viewBox: '0 0 24 24' };
  switch (name) {
    case 'menu': return <svg {...p}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
    case 'x': return <svg {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>;
    case 'check': return <svg {...p}><path d="m20 6-11 11-5-5" /></svg>;
    case 'plus': return <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
    case 'minus': return <svg {...p}><path d="M5 12h14" /></svg>;
    case 'copy': return <svg {...p}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
    case 'trash': return <svg {...p}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>;
    case 'edit': return <svg {...p}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
    case 'eye': return <svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>;
    case 'eyeoff': return <svg {...p}><path d="M17.9 17.9A10.7 10.7 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2M2 2l20 20" /></svg>;
    case 'back': return <svg {...p}><path d="m15 18-6-6 6-6" /></svg>;
    case 'download': return <svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>;
    case 'grid': return <svg {...p}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>;
    case 'list': return <svg {...p}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>;
    case 'wa': return <svg {...p}><path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20l1.2-5.1A8.5 8.5 0 1 1 21 11.5Z" /></svg>;
    default: return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 8v4l2 2" /></svg>;
  }
}

/* ============================================================================
 * 4. MAIN COMPONENT
 * ============================================================================ */

export function PaymentGateway({
  storageKey = DEFAULT_STORAGE_KEY,
  initialData,
  onStateChange,
  defaultReturnUrl = '',
  initialMode,
  initialProductId
}: PaymentGatewayProps) {
  const loadInitial = (): PgStoreData => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PgStoreData>;
        return {
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}), ...(initialData?.settings || {}) },
          products: Array.isArray(parsed.products) ? parsed.products : initialData?.products || DEFAULT_PRODUCTS,
          orders: Array.isArray(parsed.orders) ? parsed.orders : initialData?.orders || []
        };
      }
    } catch {
      // Fall back to defaults
    }
    return {
      settings: { ...DEFAULT_SETTINGS, ...(initialData?.settings || {}) },
      products: initialData?.products || DEFAULT_PRODUCTS,
      orders: initialData?.orders || []
    };
  };

  const [store, setStore] = useState<PgStoreData>(loadInitial);
  const [mode, setMode] = useState<'admin' | 'checkout'>(() => {
    if (initialMode) return initialMode;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('pg_checkout') === '1') return 'checkout';
    }
    return 'admin';
  });
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [checkoutProductId, setCheckoutProductId] = useState<string>(() => {
    if (initialProductId) return initialProductId;
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('product') || '';
    }
    return '';
  });
  const [returnUrl, setReturnUrl] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('returnUrl');
      if (p) return safeHttpUrl(p);
    }
    return safeHttpUrl(defaultReturnUrl);
  });

  const notify = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const updateStore = useCallback(
    (updater: (prev: PgStoreData) => PgStoreData) => {
      setStore((prev) => {
        const next = updater(prev);
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Storage full or unavailable
        }
        onStateChange?.(next);
        return next;
      });
    },
    [storageKey, onStateChange]
  );

  const openProductCheckout = useCallback((productId: string) => {
    setCheckoutProductId(productId);
    setMode('checkout');
    setMobileMenuOpen(false);
  }, []);

  const copyText = useCallback(
    (text: string, label = 'Copied to clipboard') => {
      navigator.clipboard?.writeText(text).catch(() => {});
      notify(label);
    },
    [notify]
  );

  const pendingCount = useMemo(
    () => store.orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length,
    [store.orders]
  );
  const physicalOrderCount = useMemo(
    () => store.orders.filter((o) => o.productCategory === 'physical').length,
    [store.orders]
  );

  if (mode === 'checkout') {
    return (
      <CheckoutView
        store={store}
        productId={checkoutProductId}
        returnUrl={returnUrl}
        onCreateOrder={(order, decrementProdId) => {
          updateStore((prev) => ({
            ...prev,
            orders: [order, ...prev.orders],
            products: decrementProdId
              ? prev.products.map((p) =>
                  p.id === decrementProdId && p.stockQuantity !== undefined
                    ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - 1), updatedAt: new Date().toISOString() }
                    : p
                )
              : prev.products
          }));
        }}
        onUpdateOrder={(orderId, patch) => {
          updateStore((prev) => ({
            ...prev,
            orders: prev.orders.map((o) =>
              o.id === orderId ? { ...o, ...patch, updatedAt: new Date().toISOString() } : o
            )
          }));
        }}
        onBack={() => {
          if (returnUrl) {
            window.location.assign(returnUrl);
          } else {
            setMode('admin');
          }
        }}
        onExitToAdmin={() => setMode('admin')}
        onCopy={copyText}
      />
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'pending', label: 'Pending Verification', badge: pendingCount },
    { id: 'orders', label: 'Order Details', badge: physicalOrderCount },
    { id: 'transactions', label: 'Transactions' },
    { id: 'catalog', label: 'Catalog & Links' },
    { id: 'reports', label: 'Reports' },
    { id: 'settings', label: 'Settings' }
  ];

  const brand = store.settings.brandColor || '#0F5132';

  return (
    <div className="min-h-dvh bg-[#F4F6F9] text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 border-r border-slate-200 bg-white">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100">
          {safeImageUrl(store.settings.logoUrl) ? (
            <img
              src={safeImageUrl(store.settings.logoUrl)}
              alt={store.settings.businessName}
              className="h-9 w-9 rounded-lg object-cover border border-slate-200"
            />
          ) : (
            <div
              className="h-9 w-9 rounded-lg text-white font-bold text-sm flex items-center justify-center"
              style={{ backgroundColor: brand }}
            >
              {store.settings.businessName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">{store.settings.businessName}</div>
            <div className="text-[11px] text-slate-500 truncate">Payment Gateway</div>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                tab === item.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>{item.label}</span>
              {Boolean(item.badge && item.badge > 0) && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    tab === item.id ? 'bg-white text-slate-900' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => openProductCheckout(store.products.find((p) => p.active)?.id || '')}
            className="w-full h-9 rounded-lg text-white text-xs font-semibold hover:opacity-95"
            style={{ backgroundColor: brand }}
          >
            Open Customer Checkout
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar & Hamburger Drawer */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white border-b border-slate-200 px-3 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="h-9 w-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700"
          >
            <Icon name="menu" className="w-5 h-5" />
          </button>
          <span className="font-bold text-sm truncate">{store.settings.businessName}</span>
        </div>
        <button
          type="button"
          onClick={() => openProductCheckout(store.products.find((p) => p.active)?.id || '')}
          className="h-8 px-3 rounded-lg text-white text-xs font-semibold shrink-0"
          style={{ backgroundColor: brand }}
        >
          Checkout
        </button>
      </header>

      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[82vw] bg-white h-full shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
              <span className="font-bold text-sm">Payment Gateway Menu</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center"
              >
                <Icon name="x" className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                    tab === item.id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {Boolean(item.badge && item.badge > 0) && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 p-3.5 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
        {toast && (
          <div
            className={`fixed bottom-4 right-4 z-50 rounded-lg px-4 py-2.5 text-xs font-semibold shadow-lg border ${
              toast.kind === 'err'
                ? 'bg-rose-600 text-white border-rose-700'
                : 'bg-slate-900 text-white border-slate-800'
            }`}
          >
            {toast.text}
          </div>
        )}

        {tab === 'dashboard' && (
          <DashboardSection
            store={store}
            onNavigate={setTab}
            onOpenCheckout={() => openProductCheckout(store.products.find((p) => p.active)?.id || '')}
          />
        )}
        {tab === 'pending' && (
          <PendingSection
            orders={store.orders}
            settings={store.settings}
            onUpdateOrder={(id, patch) => {
              updateStore((prev) => ({
                ...prev,
                orders: prev.orders.map((o) =>
                  o.id === id ? { ...o, ...patch, updatedAt: new Date().toISOString() } : o
                )
              }));
              notify('Payment status updated');
            }}
          />
        )}
        {tab === 'orders' && (
          <OrderManagementSection
            orders={store.orders}
            settings={store.settings}
            onCopy={copyText}
            onUpdateOrder={(id, patch) => {
              updateStore((prev) => ({
                ...prev,
                orders: prev.orders.map((o) =>
                  o.id === id ? { ...o, ...patch, updatedAt: new Date().toISOString() } : o
                )
              }));
              notify('Order shipping updated');
            }}
          />
        )}
        {tab === 'transactions' && (
          <TransactionsSection orders={store.orders} />
        )}
        {tab === 'catalog' && (
          <CatalogSection
            products={store.products}
            settings={store.settings}
            onCopy={copyText}
            onOpenCheckout={openProductCheckout}
            onSaveProduct={(prod) => {
              updateStore((prev) => {
                const exists = prev.products.some((p) => p.id === prod.id);
                return {
                  ...prev,
                  products: exists
                    ? prev.products.map((p) => (p.id === prod.id ? prod : p))
                    : [prod, ...prev.products]
                };
              });
              notify('Catalog item saved');
            }}
            onDeleteProduct={(id) => {
              updateStore((prev) => ({
                ...prev,
                products: prev.products.filter((p) => p.id !== id)
              }));
              notify('Item deleted');
            }}
          />
        )}
        {tab === 'reports' && <ReportsSection orders={store.orders} settings={store.settings} />}
        {tab === 'settings' && (
          <SettingsSection
            store={store}
            onSaveSettings={(settings) => {
              updateStore((prev) => ({ ...prev, settings }));
              notify('Settings saved');
            }}
            onImport={(data) => {
              updateStore(() => data);
              notify('Backup imported');
            }}
            onNotify={notify}
          />
        )}
      </main>
    </div>
  );
}

/* ============================================================================
 * 5. DASHBOARD
 * ============================================================================ */

function DashboardSection({
  store,
  onNavigate,
  onOpenCheckout
}: {
  store: PgStoreData;
  onNavigate: (t: AdminTab) => void;
  onOpenCheckout: () => void;
}) {
  const verifiedPaise = store.orders
    .filter((o) => o.status === 'VERIFIED')
    .reduce((sum, o) => sum + o.payableAmountPaise, 0);
  const pendingCount = store.orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length;
  const physicalCount = store.orders.filter((o) => o.productCategory === 'physical').length;
  const outCount = store.products.filter((p) => !p.active || p.stockQuantity === 0).length;

  const kpis = [
    { label: 'Verified Revenue', value: fmtInr(verifiedPaise), sub: 'Confirmed bank credits', tone: 'text-emerald-700' },
    { label: 'Pending Verify', value: String(pendingCount), sub: 'Awaiting bank check', tone: 'text-amber-700' },
    { label: 'Physical Orders', value: String(physicalCount), sub: 'COD & prepaid parcels', tone: 'text-indigo-700' },
    { label: 'Catalog Items', value: String(store.products.length), sub: `${store.products.filter((p) => p.active).length} in stock`, tone: 'text-slate-900' },
    { label: 'Out of Stock', value: String(outCount), sub: 'Hidden or 0 stock', tone: 'text-rose-700' },
    { label: 'Total Txns', value: String(store.orders.length), sub: 'All statuses', tone: 'text-slate-900' }
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Payment Gateway Overview</h1>
          <p className="text-xs text-slate-500">
            Local-first mode — connect `initialData` &amp; `onStateChange` props to sync with your backend database.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCheckout}
          className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
        >
          Open Checkout Page
        </button>
      </div>

      <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-4">
            <div className="text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">{k.label}</div>
            <div className={`mt-1 text-base sm:text-xl font-bold font-mono tabular-nums ${k.tone}`}>{k.value}</div>
            <div className="hidden sm:block text-[10px] text-slate-400 mt-0.5">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <button type="button" onClick={() => onNavigate('pending')} className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300">
          <div className="text-sm font-semibold">Pending Verification ({pendingCount})</div>
          <p className="text-xs text-slate-500 mt-1">Verify exact bank credits &amp; send WhatsApp receipts.</p>
        </button>
        <button type="button" onClick={() => onNavigate('orders')} className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300">
          <div className="text-sm font-semibold">Order Management ({physicalCount})</div>
          <p className="text-xs text-slate-500 mt-1">Track shipping status, AWB numbers &amp; WhatsApp updates.</p>
        </button>
        <button type="button" onClick={() => onNavigate('catalog')} className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300">
          <div className="text-sm font-semibold">Catalog &amp; Payment Links ({store.products.length})</div>
          <p className="text-xs text-slate-500 mt-1">Manage prices, charges, stock, COD/EMI &amp; direct links.</p>
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. PENDING VERIFICATION QUEUE
 * ============================================================================ */

function PendingSection({
  orders,
  settings,
  onUpdateOrder
}: {
  orders: PgOrder[];
  settings: PgSettings;
  onUpdateOrder: (id: string, patch: Partial<PgOrder>) => void;
}) {
  const pending = orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING');
  const [confirming, setConfirming] = useState<PgOrder | null>(null);
  const [bankChecked, setBankChecked] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Pending Payment Verification</h1>
        <p className="text-xs text-slate-500">
          Verify each payment ONLY after confirming the exact amount in your bank statement or UPI app.
        </p>
      </div>

      {pending.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No payments waiting for verification right now.
        </div>
      ) : (
        <div className="grid gap-3">
          {pending.map((o) => {
            const waText = encodeURIComponent(
              `Namaste ${o.customerName},\nRegarding Order ${o.orderNumber} (${o.productName}) for ${fmtInr(o.payableAmountPaise)} — please share your payment reference if needed.`
            );
            return (
              <div key={o.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold">{o.orderNumber}</span>
                    <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      {o.paymentMethod === 'COD' ? 'COD Placed' : 'Pending Verification'}
                    </span>
                    {o.discountPaise > 0 && (
                      <span className="text-[10px] text-emerald-700 font-semibold">
                        −₹{(o.discountPaise / 100).toFixed(2)} decimal match
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold">{o.productName}</div>
                  <div className="text-xs text-slate-500">
                    {o.customerName} · {o.customerPhone}
                    {o.customerUtr ? ` · UTR: ${o.customerUtr}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="font-mono text-base font-bold mr-2">{fmtInr(o.payableAmountPaise)}</div>
                  <a
                    href={`https://wa.me/${cleanPhone(o.customerPhone)}?text=${waText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Icon name="wa" className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(o);
                      setBankChecked(false);
                      setRejectReason('');
                    }}
                    className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                  >
                    Review
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-bold text-base">Verify {confirming.orderNumber}</h3>
                <p className="text-xs text-slate-500">
                  {settings.businessName} · Expected credit: <strong className="font-mono text-slate-900">{fmtInr(confirming.payableAmountPaise)}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setConfirming(null)} className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center">
                <Icon name="x" className="w-4 h-4" />
              </button>
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <input
                type="checkbox"
                checked={bankChecked}
                onChange={(e) => setBankChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {confirming.paymentMethod === 'COD'
                  ? 'Cash payment was collected upon delivery.'
                  : `I checked my bank statement / UPI app and confirmed exact receipt of ${fmtInr(confirming.payableAmountPaise)}.`}
              </span>
            </label>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason..."
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => {
                  onUpdateOrder(confirming.id, {
                    status: 'REJECTED',
                    rejectionReason: rejectReason.trim() || 'Payment credit not found'
                  });
                  setConfirming(null);
                }}
                className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={!bankChecked}
                onClick={() => {
                  onUpdateOrder(confirming.id, {
                    status: 'VERIFIED',
                    bankCreditConfirmed: true,
                    verifiedAt: new Date().toISOString()
                  });
                  setConfirming(null);
                }}
                className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40"
              >
                Confirm Verified
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 7. ORDER MANAGEMENT (Physical Orders + Tracking + WhatsApp)
 * ============================================================================ */

function OrderManagementSection({
  orders,
  settings,
  onCopy,
  onUpdateOrder
}: {
  orders: PgOrder[];
  settings: PgSettings;
  onCopy: (text: string, msg?: string) => void;
  onUpdateOrder: (id: string, patch: Partial<PgOrder>) => void;
}) {
  const physical = orders.filter((o) => o.productCategory === 'physical');
  const [editing, setEditing] = useState<PgOrder | null>(null);
  const [fStatus, setFStatus] = useState<PgFulfillmentStatus>('PLACED');
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  const [trackUrl, setTrackUrl] = useState('');

  const openEditor = (o: PgOrder) => {
    setEditing(o);
    setFStatus(o.fulfillmentStatus || 'PLACED');
    setCourier(o.courierName || '');
    setAwb(o.trackingNumber || '');
    setTrackUrl(o.trackingUrl || '');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold">Order Details (Physical Products &amp; COD)</h1>
        <p className="text-xs text-slate-500">Manage delivery addresses, shipping status, AWB tracking, and WhatsApp updates.</p>
      </div>

      {physical.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No physical product orders placed yet.
        </div>
      ) : (
        <div className="grid gap-3">
          {physical.map((o) => {
            const address = [o.shippingAddressLine, o.shippingLandmark, o.shippingCity, o.shippingState, o.shippingPincode]
              .filter(Boolean)
              .join(', ');
            const safeTrack = safeHttpUrl(o.trackingUrl);
            const waMsg = encodeURIComponent(
              [
                `Namaste ${o.customerName},`,
                `Order update from *${settings.businessName}*`,
                `Order ID: ${o.orderNumber}`,
                `Product: ${o.productName}`,
                `Status: ${(o.fulfillmentStatus || 'PLACED').replace(/_/g, ' ')}`,
                o.courierName ? `Courier: ${o.courierName}` : '',
                o.trackingNumber ? `AWB: ${o.trackingNumber}` : '',
                safeTrack ? `Track: ${safeTrack}` : '',
                `Expected Delivery: ${o.expectedDelivery || '5–7 business days'}`
              ]
                .filter(Boolean)
                .join('\n')
            );
            return (
              <div key={o.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold">{o.orderNumber}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(o.status)}`}>
                        {o.paymentMethod === 'COD' ? 'COD' : o.status.replace(/_/g, ' ')}
                      </span>
                      <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {(o.fulfillmentStatus || 'PLACED').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="text-sm font-semibold mt-1">{o.productName}</div>
                  </div>
                  <div className="font-mono font-bold text-sm">{fmtInr(o.payableAmountPaise)}</div>
                </div>
                <div className="text-xs text-slate-600">
                  <strong>{o.customerName}</strong> ({o.customerPhone}) — {address || 'No address saved'}
                  {address && (
                    <button
                      type="button"
                      onClick={() => onCopy(address, 'Address copied')}
                      className="ml-2 text-[#1E3A8A] font-semibold hover:underline"
                    >
                      Copy
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditor(o)}
                    className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                  >
                    Update Shipping
                  </button>
                  <a
                    href={`https://wa.me/${cleanPhone(o.customerPhone)}?text=${waMsg}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Icon name="wa" className="w-3.5 h-3.5" />
                    Send Tracking on WhatsApp
                  </a>
                  {safeTrack && (
                    <a
                      href={safeTrack}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[#1E3A8A] hover:underline"
                    >
                      Open Tracking Link
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateOrder(editing.id, {
                fulfillmentStatus: fStatus,
                courierName: courier.trim(),
                trackingNumber: awb.trim(),
                trackingUrl: safeHttpUrl(trackUrl)
              });
              setEditing(null);
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xl"
          >
            <h3 className="font-bold text-base">Shipping — {editing.orderNumber}</h3>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value as PgFulfillmentStatus)} className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs">
              {['PLACED', 'CONFIRMED', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
            <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Courier partner (e.g. Delhivery, India Post)" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            <input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="AWB / Tracking number" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            <input value={trackUrl} onChange={(e) => setTrackUrl(e.target.value)} placeholder="https:// tracking URL" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 8. TRANSACTIONS LEDGER
 * ============================================================================ */

function TransactionsSection({ orders }: { orders: PgOrder[] }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (methodFilter !== 'all' && o.paymentMethod !== methodFilter) return false;
      if (q && !`${o.orderNumber} ${o.productName} ${o.customerName} ${o.customerPhone} ${o.customerUtr || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [orders, search, statusFilter, methodFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">Transactions</h1>
        <button
          type="button"
          onClick={() =>
            downloadCsv('transactions.csv', [
              ['Order Number', 'Date', 'Product', 'Customer', 'Phone', 'Method', 'Amount INR', 'Status', 'UTR'],
              ...filtered.map((o) => [
                o.orderNumber, o.createdAt, o.productName, o.customerName, o.customerPhone,
                o.paymentMethod, fmtPlain(o.payableAmountPaise), o.status, o.customerUtr || ''
              ])
            ])
          }
          className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Icon name="download" className="w-3.5 h-3.5" /> Export CSV
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order, name, phone, UTR..." className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs">
          <option value="all">All Statuses</option>
          <option value="VERIFIED">Verified</option>
          <option value="PAYMENT_VERIFICATION_PENDING">Pending Verification</option>
          <option value="PAYMENT_PENDING">Payment Pending</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs">
          <option value="all">All Methods</option>
          <option value="UPI_QR">UPI / QR</option>
          <option value="BANK_TRANSFER">Bank Transfer</option>
          <option value="COD">COD</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[640px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
            <tr>
              <th className="py-2.5 px-3">Order</th>
              <th className="py-2.5 px-3">Customer</th>
              <th className="py-2.5 px-3">Product</th>
              <th className="py-2.5 px-3">Method</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-500">No transactions found.</td></tr>
            ) : (
              filtered.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono font-semibold">{o.orderNumber}</td>
                  <td className="py-2.5 px-3">{o.customerName}<div className="text-[10px] text-slate-400">{o.customerPhone}</div></td>
                  <td className="py-2.5 px-3">{o.productName}</td>
                  <td className="py-2.5 px-3">{o.paymentMethod}</td>
                  <td className="py-2.5 px-3">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(o.status)}`}>
                      {o.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold">{fmtInr(o.payableAmountPaise)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * 9. CATALOG MANAGEMENT & DIRECT PAYMENT LINKS
 * ============================================================================ */

function CatalogSection({
  products,
  settings,
  onCopy,
  onOpenCheckout,
  onSaveProduct,
  onDeleteProduct
}: {
  products: PgProduct[];
  settings: PgSettings;
  onCopy: (text: string, label?: string) => void;
  onOpenCheckout: (productId: string) => void;
  onSaveProduct: (p: PgProduct) => void;
  onDeleteProduct: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'updated' | 'price_asc' | 'price_desc' | 'name'>('updated');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showAll, setShowAll] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [imgUrl, setImgUrl] = useState('');
  const [category, setCategory] = useState<PgCategory>('physical');
  const [baseRs, setBaseRs] = useState('');
  const [charges, setCharges] = useState<Array<{ label: string; type: 'fixed' | 'percent'; value: string }>>([]);
  const [stock, setStock] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [expDate, setExpDate] = useState('');
  const [duration, setDuration] = useState('12');
  const [allowUpi, setAllowUpi] = useState(true);
  const [allowBank, setAllowBank] = useState(true);
  const [allowEmi, setAllowEmi] = useState(false);
  const [emiParts, setEmiParts] = useState<2 | 3>(3);
  const [allowCod, setAllowCod] = useState(true);

  const openNew = () => {
    setEditId(null); setName(''); setDesc(''); setImgUrl(''); setCategory('physical');
    setBaseRs(''); setCharges([]); setStock('10'); setMfgDate(''); setExpDate(''); setDuration('12');
    setAllowUpi(settings.allowUpi); setAllowBank(settings.allowBankTransfer); setAllowEmi(false);
    setEmiParts(3); setAllowCod(settings.allowCod);
    setModalOpen(true);
  };

  const openEdit = (p: PgProduct) => {
    setEditId(p.id); setName(p.name); setDesc(p.description); setImgUrl(p.imageUrl || '');
    setCategory(p.category); setBaseRs(fmtPlain(p.baseAmountPaise));
    setCharges(p.charges.map((c) => ({ label: c.label, type: c.type, value: String(c.value) })));
    setStock(p.stockQuantity !== undefined ? String(p.stockQuantity) : '');
    setMfgDate(p.manufacturingDate || ''); setExpDate(p.expiryDate || '');
    setDuration(String(p.durationMonths || 12));
    setAllowUpi(p.allowUpi); setAllowBank(p.allowBankTransfer); setAllowEmi(p.allowEmi);
    setEmiParts(p.emiInstallments); setAllowCod(p.allowCod);
    setModalOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (q && !`${p.name} ${p.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.originalAmountPaise - b.originalAmountPaise;
      if (sortBy === 'price_desc') return b.originalAmountPaise - a.originalAmountPaise;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [products, search, catFilter, sortBy]);

  const visible = showAll ? filtered : filtered.slice(0, 20);
  const directLink = (id: string) =>
    `${window.location.origin}${window.location.pathname}?pg_checkout=1&product=${encodeURIComponent(id)}&returnUrl=${encodeURIComponent(window.location.href)}`;

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const basePaise = parseRupeesToPaise(baseRs);
    if (!name.trim() || !basePaise) return;
    const calc = computeCharges(
      basePaise,
      charges.map((c) => ({ label: c.label, type: c.type, value: Number(c.value) || 0 }))
    );
    const isPhys = category === 'physical';
    const parsedStock = stock.trim() !== '' ? Math.max(0, Math.round(Number(stock) || 0)) : undefined;
    onSaveProduct({
      id: editId || uid('prod'),
      name: name.trim(),
      description: desc.trim(),
      imageUrl: imgUrl.trim() || undefined,
      category,
      baseAmountPaise: basePaise,
      charges: calc.charges,
      totalChargesPaise: calc.totalChargesPaise,
      originalAmountPaise: calc.finalPaise,
      stockQuantity: isPhys ? parsedStock : undefined,
      manufacturingDate: isPhys ? mfgDate || undefined : undefined,
      expiryDate: isPhys ? expDate || undefined : undefined,
      durationMonths: !isPhys ? Math.max(1, Math.min(60, Number(duration) || 12)) : undefined,
      allowUpi,
      allowBankTransfer: allowBank,
      allowEmi: !isPhys && allowEmi,
      emiInstallments: emiParts,
      allowCod: isPhys && allowCod,
      active: editId ? products.find((p) => p.id === editId)?.active ?? true : true,
      updatedAt: new Date().toISOString()
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search catalog items..." className="flex-1 min-w-[160px] h-9 rounded-lg border border-slate-300 px-3 text-xs" />
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs">
          <option value="all">All Types</option>
          <option value="physical">Physical</option>
          <option value="course">Course</option>
          <option value="subscription">Subscription</option>
          <option value="consultation">Consultation</option>
          <option value="service">Service</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as 'updated' | 'price_asc' | 'price_desc' | 'name')} className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs">
          <option value="updated">Newest</option>
          <option value="price_asc">Price Low→High</option>
          <option value="price_desc">Price High→Low</option>
          <option value="name">Name A–Z</option>
        </select>
        <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-50">
          <button type="button" onClick={() => setViewMode('list')} aria-label="List view" className={`h-7 w-7 rounded flex items-center justify-center ${viewMode === 'list' ? 'bg-white shadow-xs' : 'text-slate-500'}`}><Icon name="list" className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => setViewMode('grid')} aria-label="Grid view" className={`h-7 w-7 rounded flex items-center justify-center ${viewMode === 'grid' ? 'bg-white shadow-xs' : 'text-slate-500'}`}><Icon name="grid" className="w-3.5 h-3.5" /></button>
        </div>
        <button type="button" onClick={openNew} className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1">
          <Icon name="plus" className="w-3.5 h-3.5" /> Add Item
        </button>
      </div>

      {viewMode === 'list' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Item (Click title to pay)</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Stock</th>
                <th className="py-2.5 px-3 text-right">Price</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((p) => {
                const isOut = !p.active || p.stockQuantity === 0;
                return (
                  <tr key={p.id} className={!p.active ? 'opacity-70 bg-slate-50/70' : ''}>
                    <td className="py-2.5 px-3">
                      <button type="button" onClick={() => onOpenCheckout(p.id)} className="font-semibold text-slate-900 hover:text-[#1E3A8A] hover:underline text-left">
                        {p.name}
                      </button>
                      {isOut && <span className="ml-2 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">Out of Stock</span>}
                    </td>
                    <td className="py-2.5 px-3">{catLabel(p.category)}</td>
                    <td className="py-2.5 px-3">
                      {!p.active ? (
                        <span className="text-rose-700 font-semibold text-[10px]">Out of Stock</span>
                      ) : p.stockQuantity === undefined ? (
                        'Unlimited'
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => onSaveProduct({ ...p, stockQuantity: Math.max(0, (p.stockQuantity || 0) - 1), updatedAt: new Date().toISOString() })} className="h-6 w-6 rounded border border-slate-200 flex items-center justify-center"><Icon name="minus" className="w-3 h-3" /></button>
                          <span className="min-w-[28px] text-center font-mono font-bold">{p.stockQuantity}</span>
                          <button type="button" onClick={() => onSaveProduct({ ...p, stockQuantity: (p.stockQuantity || 0) + 1, updatedAt: new Date().toISOString() })} className="h-6 w-6 rounded border border-slate-200 flex items-center justify-center"><Icon name="plus" className="w-3 h-3" /></button>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">{fmtInr(p.originalAmountPaise)}</td>
                    <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                      <button type="button" onClick={() => onCopy(directLink(p.id), 'Payment link copied')} className="h-7 px-2 rounded border border-slate-200 text-[11px] font-medium text-[#1E3A8A]">Link</button>
                      <button type="button" onClick={() => openEdit(p)} className="h-7 w-7 rounded border border-slate-200 inline-flex items-center justify-center"><Icon name="edit" className="w-3 h-3" /></button>
                      <button type="button" onClick={() => onSaveProduct({ ...p, active: !p.active, updatedAt: new Date().toISOString() })} title={p.active ? 'Hide (mark Out of Stock)' : 'Show (mark In Stock)'} className="h-7 w-7 rounded border border-slate-200 inline-flex items-center justify-center"><Icon name={p.active ? 'eyeoff' : 'eye'} className="w-3 h-3" /></button>
                      {confirmDelId === p.id ? (
                        <button type="button" onClick={() => { onDeleteProduct(p.id); setConfirmDelId(null); }} className="h-7 px-2 rounded bg-rose-600 text-white text-[10px] font-bold">Delete</button>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelId(p.id)} className="h-7 w-7 rounded border border-rose-200 bg-rose-50 text-rose-700 inline-flex items-center justify-center"><Icon name="trash" className="w-3 h-3" /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
          {visible.map((p) => {
            const img = safeImageUrl(p.imageUrl);
            const isOut = !p.active || p.stockQuantity === 0;
            return (
              <div key={p.id} className={`bg-white border border-slate-200 rounded-xl p-2 sm:p-3 flex flex-col justify-between gap-2 ${!p.active ? 'opacity-75' : ''}`}>
                <div className="space-y-1.5 min-w-0">
                  <div className="relative h-24 sm:h-32 rounded-lg bg-slate-100 overflow-hidden flex items-center justify-center">
                    {img ? <img src={img} alt={p.name} className={`h-full w-full object-cover ${isOut ? 'grayscale opacity-70' : ''}`} /> : <span className="text-[10px] text-slate-400">{catLabel(p.category)}</span>}
                    {isOut && <span className="absolute inset-x-1 bottom-1 rounded bg-rose-600 px-1 py-0.5 text-center text-[8px] sm:text-[9px] font-bold uppercase text-white">Out of Stock</span>}
                  </div>
                  <button type="button" onClick={() => onOpenCheckout(p.id)} className="text-left text-[11px] sm:text-xs font-semibold leading-tight line-clamp-2 hover:text-[#1E3A8A] hover:underline">
                    {p.name}
                  </button>
                  <div className="font-mono text-xs font-bold">{fmtInr(p.originalAmountPaise)}</div>
                </div>
                <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                  <button type="button" onClick={() => onCopy(directLink(p.id), 'Payment link copied')} className="flex-1 h-7 rounded border border-slate-200 text-[10px] font-medium text-[#1E3A8A]">Link</button>
                  <button type="button" onClick={() => openEdit(p)} className="h-7 w-7 rounded border border-slate-200 flex items-center justify-center"><Icon name="edit" className="w-3 h-3" /></button>
                  <button type="button" onClick={() => onSaveProduct({ ...p, active: !p.active, updatedAt: new Date().toISOString() })} className="hidden sm:flex h-7 w-7 rounded border border-slate-200 items-center justify-center"><Icon name={p.active ? 'eyeoff' : 'eye'} className="w-3 h-3" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {filtered.length > 20 && (
        <div className="text-center">
          <button type="button" onClick={() => setShowAll((v) => !v)} className="h-9 px-5 rounded-lg border border-slate-300 bg-white text-xs font-semibold">
            {showAll ? 'Show First 20' : `View All (${filtered.length})`}
          </button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3">
          <form onSubmit={handleSave} className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 space-y-3 shadow-2xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">{editId ? 'Edit Item' : 'Add Product / Service'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center"><Icon name="x" className="w-4 h-4" /></button>
            </div>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Product / Service title" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="Short description" className="w-full rounded-lg border border-slate-300 p-2.5 text-xs" />
            <input value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} placeholder="Image URL or Google Drive link (optional)" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <select value={category} onChange={(e) => setCategory(e.target.value as PgCategory)} className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs">
                <option value="physical">Physical Product</option>
                <option value="course">Course</option>
                <option value="subscription">Subscription</option>
                <option value="consultation">Consultation</option>
                <option value="service">Digital Service</option>
              </select>
              <input required type="number" step="0.01" min="1" value={baseRs} onChange={(e) => setBaseRs(e.target.value)} placeholder="Base Price / MRP (₹)" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5 bg-slate-50">
              <div className="flex justify-between items-center text-xs font-semibold">
                <span>Extra Charges (GST, Shipping, Fee)</span>
                <button type="button" onClick={() => setCharges((c) => [...c, { label: '', type: 'fixed', value: '' }])} className="text-[#1E3A8A] hover:underline">+ Add Charge</button>
              </div>
              {charges.map((c, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_78px_72px_28px] gap-1.5">
                  <input value={c.label} onChange={(e) => setCharges((r) => r.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))} placeholder="Label" className="h-8 rounded border border-slate-300 bg-white px-2 text-xs" />
                  <select value={c.type} onChange={(e) => setCharges((r) => r.map((x, i) => i === idx ? { ...x, type: e.target.value as 'fixed' | 'percent' } : x))} className="h-8 rounded border border-slate-300 bg-white px-1 text-xs">
                    <option value="fixed">₹ Fixed</option>
                    <option value="percent">% Pct</option>
                  </select>
                  <input type="number" step="0.01" value={c.value} onChange={(e) => setCharges((r) => r.map((x, i) => i === idx ? { ...x, value: e.target.value } : x))} placeholder="Val" className="h-8 rounded border border-slate-300 bg-white px-2 text-xs" />
                  <button type="button" onClick={() => setCharges((r) => r.filter((_, i) => i !== idx))} className="h-8 rounded border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-center"><Icon name="x" className="w-3 h-3" /></button>
                </div>
              ))}
            </div>

            {category === 'physical' ? (
              <div className="grid grid-cols-3 gap-2">
                <input type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="Stock Qty" className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs" />
                <input type="date" value={mfgDate} onChange={(e) => setMfgDate(e.target.value)} className="h-9 rounded-lg border border-slate-300 px-2 text-xs" title="MFG Date" />
                <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className="h-9 rounded-lg border border-slate-300 px-2 text-xs" title="EXP Date" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min="1" max="60" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="Duration (months)" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
                <select value={emiParts} onChange={(e) => setEmiParts(Number(e.target.value) === 2 ? 2 : 3)} className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs">
                  <option value={2}>2 EMI Parts</option>
                  <option value={3}>3 EMI Parts</option>
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-3 text-xs pt-1">
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={allowUpi} onChange={(e) => setAllowUpi(e.target.checked)} /> UPI / QR</label>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={allowBank} onChange={(e) => setAllowBank(e.target.checked)} /> Bank Transfer</label>
              {category === 'physical' ? (
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={allowCod} onChange={(e) => setAllowCod(e.target.checked)} /> COD</label>
              ) : (
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={allowEmi} onChange={(e) => setAllowEmi(e.target.checked)} /> EMI</label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold">Save Item</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 10. CUSTOMER CHECKOUT PAGE (2-Step Physical Delivery + Zero-Dep QR + EMI + COD)
 * ============================================================================ */

function CheckoutView({
  store,
  productId,
  returnUrl,
  onCreateOrder,
  onUpdateOrder,
  onBack,
  onExitToAdmin,
  onCopy
}: {
  store: PgStoreData;
  productId: string;
  returnUrl: string;
  onCreateOrder: (order: PgOrder, decrementProductId?: string) => void;
  onUpdateOrder: (orderId: string, patch: Partial<PgOrder>) => void;
  onBack: () => void;
  onExitToAdmin: () => void;
  onCopy: (text: string, label?: string) => void;
}) {
  const product = store.products.find((p) => p.id === productId) || store.products.find((p) => p.active) || null;
  const isOut = product ? !product.active || product.stockQuantity === 0 : false;
  const isPhysical = product?.category === 'physical';

  const [step, setStep] = useState<'delivery' | 'pay'>(isPhysical ? 'delivery' : 'pay');
  const [payView, setPayView] = useState<'upi' | 'bank' | 'emi' | 'cod'>('upi');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [pincode, setPincode] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [error, setError] = useState('');
  const [utr, setUtr] = useState('');
  const [codConfirmOpen, setCodConfirmOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PgOrder | null>(null);
  const [redirectSecs, setRedirectSecs] = useState<number | null>(null);
  const lastPinRef = useRef('');

  useEffect(() => {
    const clean = pincode.replace(/\D/g, '');
    if (clean.length !== 6 || clean === lastPinRef.current) return;
    lastPinRef.current = clean;
    setPinLoading(true);
    fetch(`https://api.postalpincode.in/pincode/${clean}`)
      .then((r) => r.json())
      .then((json: Array<{ Status?: string; PostOffice?: Array<{ District?: string; State?: string }> }>) => {
        const po = json?.[0]?.Status === 'Success' ? json[0].PostOffice?.[0] : null;
        if (po?.District) setCity(po.District);
        if (po?.State) setStateName(po.State);
      })
      .catch(() => {})
      .finally(() => setPinLoading(false));
  }, [pincode]);

  useEffect(() => {
    if (activeOrder?.paymentMethod !== 'COD' || redirectSecs === null) return;
    if (redirectSecs <= 0) {
      onBack();
      return;
    }
    const t = window.setTimeout(() => setRedirectSecs((s) => (s === null ? null : s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [activeOrder?.paymentMethod, redirectSecs, onBack]);

  if (!product) {
    return (
      <div className="min-h-dvh bg-[#F1F4F7] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 text-center max-w-sm border border-slate-200 space-y-3">
          <h2 className="font-bold text-base">No Catalog Item Selected</h2>
          <button type="button" onClick={onExitToAdmin} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold">Back to Portal</button>
        </div>
      </div>
    );
  }

  if (isOut && !activeOrder) {
    return (
      <div className="min-h-dvh bg-[#F1F4F7] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 text-center max-w-sm border border-slate-200 space-y-3">
          <span className="inline-block rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold uppercase text-rose-700">Out of Stock</span>
          <h2 className="font-bold text-lg">{product.name}</h2>
          <p className="text-xs text-slate-500">This item is currently unavailable for ordering.</p>
          <button type="button" onClick={onBack} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold">Go Back</button>
        </div>
      </div>
    );
  }

  const allowUpi = store.settings.allowUpi && product.allowUpi;
  const allowBank = store.settings.allowBankTransfer && product.allowBankTransfer;
  const allowEmi = store.settings.allowEmi && !isPhysical && product.allowEmi;
  const allowCod = store.settings.allowCod && isPhysical && product.allowCod;
  const emiPlan = allowEmi ? computeEmi(product.originalAmountPaise, product.emiInstallments, product.durationMonths) : null;
  const currentBasePaise = payView === 'emi' && emiPlan ? emiPlan.installmentPaise : product.originalAmountPaise;
  const discountPaise = payView === 'cod' ? 0 : Math.max(1, (Math.floor(Math.random() * 99) % 99) + 1);
  const payablePaise = activeOrder ? activeOrder.payableAmountPaise : Math.max(100, currentBasePaise - discountPaise);

  const upiUri = `upi://pay?pa=${encodeURIComponent(store.settings.upiId).replace(/%40/g, '@')}&pn=${encodeURIComponent(store.settings.payeeName.slice(0, 40))}&am=${fmtPlain(payablePaise)}&cu=INR&tn=${encodeURIComponent(activeOrder?.orderNumber || product.name.slice(0, 24))}`;

  const validateContact = () => {
    if (name.trim().length < 2) { setError('Enter your full name.'); return false; }
    if (!cleanPhone(phone)) { setError('Enter a valid 10-digit WhatsApp / phone number.'); return false; }
    if (isPhysical && (address.trim().length < 8 || pincode.replace(/\D/g, '').length !== 6 || !city.trim() || !stateName.trim())) {
      setError('Complete your delivery address, 6-digit pincode, city, and state.');
      return false;
    }
    setError('');
    return true;
  };

  const createSession = (method: PgPayMethod) => {
    if (!validateContact()) return null;
    const isEmiOrder = payView === 'emi' && Boolean(emiPlan) && method !== 'COD';
    const dPaise = method === 'COD' ? 0 : discountPaise;
    const ord: PgOrder = {
      id: uid('ord'),
      orderNumber: makeOrderNumber(),
      productId: product.id,
      productName: product.name,
      productCategory: product.category,
      paymentMethod: method,
      originalAmountPaise: currentBasePaise,
      discountPaise: dPaise,
      payableAmountPaise: Math.max(100, currentBasePaise - dPaise),
      baseAmountPaise: product.baseAmountPaise,
      totalChargesPaise: product.totalChargesPaise,
      chargesSummary: product.charges.map((c) => `${c.label} (${fmtInr(c.amountPaise)})`).join(' + ') || undefined,
      customerName: name.trim(),
      customerPhone: cleanPhone(phone),
      customerEmail: email.trim() || undefined,
      status: method === 'COD' ? 'PAYMENT_VERIFICATION_PENDING' : 'PAYMENT_PENDING',
      expiresAtMs: Date.now() + Math.max(5, store.settings.reservationMinutes) * 60_000,
      isEmi: isEmiOrder,
      emiInstallmentNumber: isEmiOrder ? 1 : undefined,
      emiTotalInstallments: isEmiOrder ? emiPlan?.totalInstallments : undefined,
      emiDurationMonths: isEmiOrder ? emiPlan?.durationMonths : undefined,
      emiAccessMonths: isEmiOrder ? emiPlan?.accessMonths : undefined,
      shippingAddressLine: isPhysical ? address.trim() : undefined,
      shippingLandmark: isPhysical && landmark.trim() ? landmark.trim() : undefined,
      shippingPincode: isPhysical ? pincode.replace(/\D/g, '') : undefined,
      shippingCity: isPhysical ? city.trim() : undefined,
      shippingState: isPhysical ? stateName.trim() : undefined,
      expectedDelivery: isPhysical ? '5–7 business days' : undefined,
      fulfillmentStatus: isPhysical ? 'PLACED' : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    onCreateOrder(ord, method === 'COD' && isPhysical ? product.id : undefined);
    setActiveOrder(ord);
    if (method === 'COD') setRedirectSecs(30);
    return ord;
  };

  if (activeOrder?.paymentMethod === 'COD' && activeOrder.status === 'PAYMENT_VERIFICATION_PENDING') {
    return (
      <div className="min-h-dvh bg-[#F1F4F7] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-7 text-center shadow-xl space-y-4">
          <div className="mx-auto h-16 w-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center animate-bounce">
            <Icon name="check" className="w-9 h-9" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Order Placed!</h2>
          <p className="text-xs text-slate-600">
            Order ID: <strong className="font-mono text-slate-900">{activeOrder.orderNumber}</strong>{' '}
            <button type="button" onClick={() => onCopy(activeOrder.orderNumber, 'Order ID copied')} className="text-[#1E3A8A] underline">Copy</button>
          </p>
          <p className="text-xs text-slate-500">
            Pay <strong>{fmtInr(activeOrder.payableAmountPaise)}</strong> on delivery. Expected delivery within <strong>5–7 business days</strong>.
          </p>
          {redirectSecs !== null && (
            <p className="text-[11px] text-slate-500">
              Redirecting in <strong>{redirectSecs}s</strong>...
            </p>
          )}
          <div className="flex gap-2 justify-center pt-2">
            <button type="button" onClick={onBack} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold">
              {returnUrl ? 'Back to Store' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F1F4F7] flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden grid md:grid-cols-[240px_1fr]">
        <aside className="p-5 text-white space-y-4" style={{ backgroundColor: store.settings.brandColor || '#0F5132' }}>
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs text-white/85 hover:text-white">
            <Icon name="back" className="w-3.5 h-3.5" /> Back
          </button>
          <div>
            <div className="font-bold text-base">{store.settings.businessName}</div>
            <div className="text-[11px] text-white/80">{store.settings.tagline}</div>
          </div>
          <div className="border-t border-white/20 pt-3 space-y-1">
            <div className="text-[11px] text-white/75">{product.name}</div>
            <div className="text-2xl font-bold font-mono">{fmtInr(payablePaise)}</div>
            {product.totalChargesPaise > 0 && (
              <div className="text-[10px] text-white/75">
                Base {fmtInr(product.baseAmountPaise)} + {fmtInr(product.totalChargesPaise)} charges
              </div>
            )}
          </div>
          {step === 'pay' && (
            <div className="space-y-1 pt-2">
              {allowUpi && <button type="button" onClick={() => setPayView('upi')} className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${payView === 'upi' ? 'bg-white text-slate-900' : 'bg-white/10 text-white'}`}>UPI / QR Code</button>}
              {allowBank && <button type="button" onClick={() => setPayView('bank')} className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${payView === 'bank' ? 'bg-white text-slate-900' : 'bg-white/10 text-white'}`}>Bank Transfer</button>}
              {allowEmi && emiPlan && <button type="button" onClick={() => setPayView('emi')} className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${payView === 'emi' ? 'bg-white text-slate-900' : 'bg-white/10 text-white'}`}>EMI ({emiPlan.totalInstallments}× {fmtInr(emiPlan.installmentPaise)})</button>}
              {allowCod && <button type="button" onClick={() => setPayView('cod')} className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${payView === 'cod' ? 'bg-white text-slate-900' : 'bg-white/10 text-white'}`}>Cash on Delivery</button>}
            </div>
          )}
        </aside>

        <section className="p-5 sm:p-6 space-y-4">
          {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">{error}</div>}

          {step === 'delivery' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (validateContact()) setStep('pay');
              }}
              className="space-y-3"
            >
              <h2 className="font-bold text-base">Step 1: Delivery Details</h2>
              <p className="text-xs text-slate-500">Required once for all physical product payment methods (UPI, Bank Transfer &amp; COD). Delivery in 5–7 business days.</p>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" className="h-10 rounded-lg border border-slate-300 px-3 text-xs" />
                <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile / WhatsApp (10 digits)" className="h-10 rounded-lg border border-slate-300 px-3 text-xs" />
              </div>
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" className="w-full h-10 rounded-lg border border-slate-300 px-3 text-xs" />
              <textarea required value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="House/Flat No., Street, Area" className="w-full rounded-lg border border-slate-300 p-2.5 text-xs" />
              <div className="grid grid-cols-2 gap-2.5">
                <input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Landmark (optional)" className="h-10 rounded-lg border border-slate-300 px-3 text-xs" />
                <input required maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} placeholder={pinLoading ? 'Looking up...' : '6-digit Pincode'} className="h-10 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="City / District" className="h-10 rounded-lg border border-slate-300 px-3 text-xs" />
                <input required value={stateName} onChange={(e) => setStateName(e.target.value)} placeholder="State" className="h-10 rounded-lg border border-slate-300 px-3 text-xs" />
              </div>
              <button type="submit" className="w-full h-10 rounded-lg bg-slate-900 text-white text-sm font-semibold">Continue to Payment Options</button>
            </form>
          ) : (
            <div className="space-y-4">
              {isPhysical && (
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <div className="truncate"><strong>{name}</strong> · {city}, {stateName} - {pincode}</div>
                  <button type="button" onClick={() => setStep('delivery')} className="text-[#1E3A8A] font-semibold shrink-0 ml-2">Edit</button>
                </div>
              )}
              {!isPhysical && !activeOrder && (
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp Number" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
                </div>
              )}

              {activeOrder?.status === 'PAYMENT_VERIFICATION_PENDING' ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center space-y-2">
                  <div className="font-bold text-emerald-800">Payment Submitted for Verification</div>
                  <div className="text-xs text-emerald-700 font-mono">Order ID: {activeOrder.orderNumber}</div>
                  <button type="button" onClick={onExitToAdmin} className="mt-2 h-8 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold">View in Portal</button>
                </div>
              ) : payView === 'cod' ? (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <div className="font-bold text-sm text-amber-900">Cash on Delivery</div>
                  <p className="text-xs text-amber-800">Pay <strong>{fmtInr(product.originalAmountPaise)}</strong> in cash when delivered (expected 5–7 business days).</p>
                  <button type="button" onClick={() => { if (validateContact()) setCodConfirmOpen(true); }} className="w-full h-10 rounded-lg bg-amber-600 text-white text-xs font-bold">
                    Place COD Order
                  </button>
                </div>
              ) : payView === 'bank' ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                    <div><strong>Account Name:</strong> {store.settings.bankAccountName || '—'}</div>
                    <div><strong>Account No.:</strong> {store.settings.bankAccountNumber || 'Configure in Settings'}</div>
                    <div><strong>IFSC:</strong> {store.settings.bankIfsc || '—'}</div>
                    <div><strong>Bank:</strong> {store.settings.bankName || '—'} {store.settings.bankBranch}</div>
                  </div>
                  <input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="12-digit UTR / Reference Number" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
                  <button
                    type="button"
                    onClick={() => {
                      const ord = activeOrder || createSession('BANK_TRANSFER');
                      if (ord) {
                        onUpdateOrder(ord.id, { status: 'PAYMENT_VERIFICATION_PENDING', customerUtr: utr.trim() });
                        setActiveOrder({ ...ord, status: 'PAYMENT_VERIFICATION_PENDING', customerUtr: utr.trim() });
                      }
                    }}
                    className="w-full h-10 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                  >
                    I Have Transferred {fmtInr(payablePaise)}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center space-y-3">
                  {payView === 'emi' && emiPlan && (
                    <div className="w-full rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-indigo-900 text-center">
                      Pay <strong>{fmtInr(emiPlan.installmentPaise)}</strong> × {emiPlan.totalInstallments} EMIs ({emiPlan.accessMonths} mo access each; total {fmtInr(emiPlan.totalScheduledPaise)} ≤ MRP).
                    </div>
                  )}
                  {safeImageUrl(store.settings.customQrUrl) ? (
                    <img src={safeImageUrl(store.settings.customQrUrl)} alt="UPI QR" className="h-44 w-44 rounded-xl border border-slate-200 object-contain bg-white" />
                  ) : (
                    <QrSvg value={upiUri} />
                  )}
                  <div className="text-[11px] text-slate-500">
                    UPI ID: <strong className="font-mono text-slate-900">{store.settings.upiId}</strong>{' '}
                    <button type="button" onClick={() => onCopy(store.settings.upiId, 'UPI ID copied')} className="text-[#1E3A8A] underline">Copy</button>
                  </div>
                  <a href={upiUri} className="w-full h-9 rounded-lg border border-slate-300 text-xs font-semibold flex items-center justify-center hover:bg-slate-50">
                    Open UPI App ({fmtInr(payablePaise)})
                  </a>
                  <input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="12-digit UTR (recommended)" className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
                  <button
                    type="button"
                    onClick={() => {
                      const ord = activeOrder || createSession('UPI_QR');
                      if (ord) {
                        onUpdateOrder(ord.id, { status: 'PAYMENT_VERIFICATION_PENDING', customerUtr: utr.trim() });
                        setActiveOrder({ ...ord, status: 'PAYMENT_VERIFICATION_PENDING', customerUtr: utr.trim() });
                      }
                    }}
                    className="w-full h-10 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                  >
                    I Have Paid {fmtInr(payablePaise)}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {codConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-3 shadow-2xl">
            <h3 className="font-bold text-base">Confirm COD Order</h3>
            <p className="text-xs text-slate-600">
              Place Cash on Delivery order for <strong>{product.name}</strong> ({fmtInr(product.originalAmountPaise)}) delivering to {city}, {stateName} - {pincode}?
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCodConfirmOpen(false)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  setCodConfirmOpen(false);
                  createSession('COD');
                }}
                className="h-9 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
              >
                Confirm &amp; Place Order
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 11. REPORTS
 * ============================================================================ */

function ReportsSection({ orders, settings }: { orders: PgOrder[]; settings: PgSettings }) {
  const verified = orders.filter((o) => o.status === 'VERIFIED');
  const totalVerified = verified.reduce((s, o) => s + o.payableAmountPaise, 0);
  const byMethod = (['UPI_QR', 'BANK_TRANSFER', 'COD'] as PgPayMethod[]).map((m) => ({
    method: m,
    count: verified.filter((o) => o.paymentMethod === m).length,
    total: verified.filter((o) => o.paymentMethod === m).reduce((s, o) => s + o.payableAmountPaise, 0)
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">Reports — {settings.businessName}</h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => window.print()} className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold">Print</button>
          <button
            type="button"
            onClick={() =>
              downloadCsv('revenue-report.csv', [
                ['Method', 'Verified Count', 'Verified INR'],
                ...byMethod.map((r) => [r.method, r.count, fmtPlain(r.total)])
              ])
            }
            className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold"
          >
            Export Summary CSV
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="text-xs text-slate-500">Total Verified Collections</div>
        <div className="text-3xl font-bold font-mono text-emerald-700">{fmtInr(totalVerified)}</div>
        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100">
          {byMethod.map((r) => (
            <div key={r.method} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div className="text-[10px] font-semibold text-slate-500">{r.method}</div>
              <div className="font-mono font-bold text-sm mt-1">{fmtInr(r.total)}</div>
              <div className="text-[10px] text-slate-400">{r.count} verified</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 12. SETTINGS & BACKUP
 * ============================================================================ */

function SettingsSection({
  store,
  onSaveSettings,
  onImport,
  onNotify
}: {
  store: PgStoreData;
  onSaveSettings: (s: PgSettings) => void;
  onImport: (data: PgStoreData) => void;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}) {
  const [draft, setDraft] = useState<PgSettings>(store.settings);
  const fileRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-lg font-bold">Gateway Settings</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveSettings(draft);
        }}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
      >
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={draft.businessName} onChange={(e) => setDraft({ ...draft, businessName: e.target.value })} placeholder="Business Name" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.tagline} onChange={(e) => setDraft({ ...draft, tagline: e.target.value })} placeholder="Tagline" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.upiId} onChange={(e) => setDraft({ ...draft, upiId: e.target.value })} placeholder="UPI ID (e.g. name@upi)" className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
          <input value={draft.payeeName} onChange={(e) => setDraft({ ...draft, payeeName: e.target.value })} placeholder="Payee Name" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.logoUrl || ''} onChange={(e) => setDraft({ ...draft, logoUrl: e.target.value })} placeholder="Logo URL (optional)" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.customQrUrl || ''} onChange={(e) => setDraft({ ...draft, customQrUrl: e.target.value })} placeholder="Custom QR Image URL (optional)" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.bankAccountName} onChange={(e) => setDraft({ ...draft, bankAccountName: e.target.value })} placeholder="Bank Account Name" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.bankAccountNumber} onChange={(e) => setDraft({ ...draft, bankAccountNumber: e.target.value })} placeholder="Bank Account Number" className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
          <input value={draft.bankIfsc} onChange={(e) => setDraft({ ...draft, bankIfsc: e.target.value.toUpperCase() })} placeholder="IFSC Code" className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono" />
          <input value={draft.bankName} onChange={(e) => setDraft({ ...draft, bankName: e.target.value })} placeholder="Bank Name" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input value={draft.supportWhatsapp} onChange={(e) => setDraft({ ...draft, supportWhatsapp: e.target.value })} placeholder="Support WhatsApp" className="h-9 rounded-lg border border-slate-300 px-3 text-xs" />
          <input type="color" value={draft.brandColor} onChange={(e) => setDraft({ ...draft, brandColor: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 p-1" />
        </div>
        <div className="flex flex-wrap gap-4 text-xs pt-2">
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={draft.allowUpi} onChange={(e) => setDraft({ ...draft, allowUpi: e.target.checked })} /> UPI / QR</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={draft.allowBankTransfer} onChange={(e) => setDraft({ ...draft, allowBankTransfer: e.target.checked })} /> Bank Transfer</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={draft.allowEmi} onChange={(e) => setDraft({ ...draft, allowEmi: e.target.checked })} /> EMI</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={draft.allowCod} onChange={(e) => setDraft({ ...draft, allowCod: e.target.checked })} /> COD (Physical)</label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'payment-gateway-backup.json';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold"
            >
              Export JSON
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-semibold">
              Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                file.text().then((txt) => {
                  try {
                    const parsed = JSON.parse(txt) as PgStoreData;
                    if (parsed?.settings && Array.isArray(parsed.products) && Array.isArray(parsed.orders)) {
                      onImport(parsed);
                    } else onNotify('Invalid backup file', 'err');
                  } catch {
                    onNotify('Could not parse JSON backup', 'err');
                  }
                });
              }}
            />
          </div>
          <button type="submit" className="h-9 px-5 rounded-lg bg-slate-900 text-white text-xs font-semibold">Save Settings</button>
        </div>
      </form>
    </div>
  );
}

export default PaymentGateway;
