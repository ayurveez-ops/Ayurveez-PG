import type { FulfillmentStatus, LifecycleStatus, PayMethod } from './types';

export function formatPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const rupees = safe / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(rupees);
}

export function formatPaisePlain(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return (safe / 100).toFixed(2);
}

export function formatPaiseCompact(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const hasFraction = safe % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2
  }).format(safe / 100);
}

export function parseRupeesToPaise(input: string | number): number | null {
  const raw = String(input ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [rs, ps = ''] = raw.split('.');
  const total = Number(rs) * 100 + Number(ps.padEnd(2, '0'));
  if (!Number.isSafeInteger(total) || total < 100 || total > 50_000_000) return null;
  return total;
}

export function normalizeWhatsappDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return '';
}

export function isValidWhatsappNumber(raw: string): boolean {
  const digits = normalizeWhatsappDigits(raw);
  return digits.length >= 10 && digits.length <= 15;
}

export function maskWhatsapp(digits: string): string {
  const clean = String(digits || '').replace(/\D/g, '');
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

export function buildUpiPaymentUri(input: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  orderNumber: string;
  note?: string;
}): string {
  const entries: Array<[string, string]> = [
    ['pa', input.upiId.trim()],
    ['pn', input.payeeName.trim().slice(0, 50)],
    ['am', formatPaisePlain(input.amountPaise)],
    ['cu', 'INR'],
    ['tn', `${input.orderNumber} ${input.note || ''}`.trim().slice(0, 50)],
    ['tr', input.orderNumber.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35)]
  ];
  const query = entries
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%40/g, '@')}`)
    .join('&');
  return `upi://pay?${query}`;
}

export function buildAppIntentLinks(upiUri: string) {
  const query = upiUri.includes('?') ? upiUri.split('?')[1] : '';
  return {
    generic: upiUri,
    android: {
      gpay: `intent://pay?${query}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`,
      phonepe: `intent://pay?${query}#Intent;scheme=upi;package=com.phonepe.app;end`,
      paytm: `intent://pay?${query}#Intent;scheme=upi;package=net.one97.paytm;end`,
      bhim: `intent://pay?${query}#Intent;scheme=upi;package=in.org.npci.upiapp;end`
    },
    ios: {
      gpay: `tez://upi/pay?${query}`,
      phonepe: `phonepe://pay?${query}`,
      paytm: `paytmmp://pay?${query}`,
      bhim: `bhim://upi/pay?${query}`
    }
  };
}

export function buildSupportWhatsappUrl(params: {
  supportWhatsapp?: string;
  orderNumber: string;
  payableAmountPaise: number;
  paymentDateIso: string;
  productName?: string;
  businessName?: string;
}): string {
  const phone = normalizeWhatsappDigits(params.supportWhatsapp || '918271890090') || '918271890090';
  const dateStr = new Date(params.paymentDateIso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
  const lines = [
    'Namaste Ayurveez Pay Support Team,',
    '',
    'I recently completed my payment and would kindly like to check the verification status.',
    '',
    '*Payment Details*',
    ...(params.businessName ? [`Division: ${params.businessName}`] : []),
    ...(params.productName ? [`Product / Service: ${params.productName}`] : []),
    `Order ID: ${params.orderNumber}`,
    `Amount Paid: ₹${formatPaisePlain(params.payableAmountPaise)}`,
    `Payment Date: ${dateStr}`,
    '',
    'Thank you for your help and support!',
    'Warm regards.'
  ];
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildAdminCustomerWhatsappUrl(params: {
  customerWhatsapp: string;
  customerName: string;
  orderNumber: string;
  payableAmountPaise: number;
  businessName: string;
  productName?: string;
  outcome: 'VERIFIED' | 'REJECTED' | 'FAILED';
  reason?: string;
}): string {
  const phone = normalizeWhatsappDigits(params.customerWhatsapp);
  const amount = formatPaisePlain(params.payableAmountPaise);
  const productLine = params.productName ? `Product / Service: ${params.productName}` : null;

  const lines =
    params.outcome === 'VERIFIED'
      ? [
          `Namaste ${params.customerName},`,
          '',
          `We are happy to confirm that your payment has been *verified successfully* by ${params.businessName}.`,
          '',
          '*Payment Receipt Summary*',
          ...(productLine ? [productLine] : []),
          `Order ID: ${params.orderNumber}`,
          `Amount Verified: ₹${amount}`,
          'Status: Payment Verified ✓',
          '',
          'Thank you for choosing Ayurveez! Please reply to this message if you need any further assistance.',
          '',
          'Warm regards,',
          `*Team ${params.businessName}* (Ayurveez Pay)`
        ]
      : [
          `Namaste ${params.customerName},`,
          '',
          `We could not verify your recent payment for *${params.businessName}* at this moment.`,
          '',
          '*Order Details*',
          ...(productLine ? [productLine] : []),
          `Order ID: ${params.orderNumber}`,
          `Amount: ₹${amount}`,
          `Reason: ${params.reason || 'Bank credit not found in our statement'}`,
          '',
          'If the amount was debited from your bank account, please reply here with your payment details or UTR reference so our team can assist you right away.',
          '',
          'Warm regards,',
          `*Team ${params.businessName}* (Ayurveez Pay)`
        ];

  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function statusMeta(status: LifecycleStatus): {
  label: string;
  textClass: string;
  dotColor: string;
  description: string;
} {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'Verified',
        textClass: 'text-emerald-700',
        dotColor: '#059669',
        description: 'Actual bank credit confirmed by authorized admin.'
      };
    case 'PAYMENT_VERIFICATION_PENDING':
      return {
        label: 'Verification Pending',
        textClass: 'text-amber-700',
        dotColor: '#D97706',
        description: 'Customer marked paid. Awaiting manual bank verification.'
      };
    case 'PAYMENT_PENDING':
      return {
        label: 'Payment Pending',
        textClass: 'text-indigo-700',
        dotColor: '#4F46E5',
        description: 'Unique payable amount reserved for customer payment.'
      };
    case 'CREATED':
      return {
        label: 'Created',
        textClass: 'text-slate-600',
        dotColor: '#64748B',
        description: 'Order created, awaiting customer payment attempt.'
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        textClass: 'text-rose-700',
        dotColor: '#E11D48',
        description: 'Admin rejected payment after checking bank records.'
      };
    case 'FAILED':
      return {
        label: 'Failed',
        textClass: 'text-rose-700',
        dotColor: '#DC2626',
        description: 'Payment attempt failed or UPI app launch aborted.'
      };
    case 'EXPIRED':
      return {
        label: 'Expired',
        textClass: 'text-slate-500',
        dotColor: '#94A3B8',
        description: '30-minute reservation expired. Amount cools down for 72 hours.'
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        textClass: 'text-slate-600',
        dotColor: '#64748B',
        description: 'Customer cancelled checkout before submitting payment.'
      };
    case 'REFUND_PENDING':
      return {
        label: 'Refund Pending',
        textClass: 'text-violet-700',
        dotColor: '#7C3AED',
        description: 'Manual refund initiated and awaiting bank payout confirmation.'
      };
    case 'REFUNDED':
      return {
        label: 'Refunded',
        textClass: 'text-sky-700',
        dotColor: '#0284C7',
        description: 'Manual refund confirmed complete.'
      };
  }
}

export function methodLabel(method: PayMethod): string {
  switch (method) {
    case 'UPI_QR':
      return 'UPI QR';
    case 'UPI_INTENT':
      return 'UPI App';
    case 'BANK_TRANSFER':
      return 'NEFT / IMPS / RTGS';
    case 'COD':
      return 'Cash on Delivery';
  }
}

export function formatTimestamp(isoOrMs: string | number | undefined): string {
  if (!isoOrMs) return '—';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function generateOpaqueToken(bytes = 24): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateOrderId(): string {
  return `ord_${generateOpaqueToken(12)}`;
}

export function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = generateOpaqueToken(3).toUpperCase();
  return `AYZ-${y}${m}${d}-${suffix}`;
}

/** Formula-injection-safe CSV escaping */
export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(filename: string, rows: Array<Array<unknown>>) {
  const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Matches firestore.rules staffDocIdForEmail(): 'staff_' + email.toLowerCase().replace(/[^a-z0-9]/g, '_') */
export function emailToStaffDocId(email: string): string {
  return `staff_${String(email || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')}`;
}

export interface EmiScheduleStep {
  installmentNumber: number;
  amountPaise: number;
  accessMonths: number;
}

export interface EmiPlan {
  totalAmountPaise: number;
  totalInstallments: 2 | 3;
  installmentNumber: number;
  installmentPaise: number;
  baseInstallmentPaise: number;
  lastInstallmentPaise: number;
  remainingAfterThisPaise: number;
  durationMonths: number;
  accessMonths: number;
  schedule: EmiScheduleStep[];
  summaryLabel: string;
}

/**
 * Computes a 2 or 3 part EMI plan floored to whole rupees per installment so the
 * sum NEVER exceeds the MRP / total price.
 * Example: ₹8,000 over 12 months in 3 EMIs -> ₹2,666, ₹2,666, ₹2,666 (4 months access each; total ₹7,998 ≤ ₹8,000).
 */
export function computeEmiPlan(params: {
  totalPaise: number;
  installments: number;
  durationMonths?: number;
  installmentNumber?: number;
}): EmiPlan | null {
  const totalPaise = Math.round(Number(params.totalPaise) || 0);
  if (totalPaise < 200) return null;
  const totalInstallments: 2 | 3 = Number(params.installments) === 2 ? 2 : 3;
  const durationMonths =
    params.durationMonths && Number.isFinite(params.durationMonths) && params.durationMonths > 0
      ? Math.min(60, Math.max(1, Math.round(params.durationMonths)))
      : 12;

  const baseRupees = Math.floor(totalPaise / 100 / totalInstallments);
  const baseInstallmentPaise = Math.max(100, baseRupees * 100);
  const lastInstallmentPaise = baseInstallmentPaise;
  const accessMonths = Math.round((durationMonths / totalInstallments) * 10) / 10;

  const schedule: EmiScheduleStep[] = Array.from({ length: totalInstallments }, (_, i) => ({
    installmentNumber: i + 1,
    amountPaise: baseInstallmentPaise,
    accessMonths
  }));

  const rawNum = Math.round(Number(params.installmentNumber) || 1);
  const installmentNumber = Math.min(totalInstallments, Math.max(1, rawNum));
  const installmentPaise = schedule[installmentNumber - 1].amountPaise;
  const remainingAfterThisPaise = schedule
    .slice(installmentNumber)
    .reduce((acc, s) => acc + s.amountPaise, 0);

  const monthText = Number.isInteger(accessMonths) ? `${accessMonths}` : accessMonths.toFixed(1);
  return {
    totalAmountPaise: totalPaise,
    totalInstallments,
    installmentNumber,
    installmentPaise,
    baseInstallmentPaise,
    lastInstallmentPaise,
    remainingAfterThisPaise,
    durationMonths,
    accessMonths,
    schedule,
    summaryLabel: `${formatPaiseCompact(baseInstallmentPaise)} × ${totalInstallments} EMIs · ${monthText} mo access each`
  };
}

export function computeChargesBreakdown(
  baseAmountPaise: number,
  rawCharges: Array<{ label: string; type: 'fixed' | 'percent'; value: number }>
): {
  charges: Array<{ label: string; type: 'fixed' | 'percent'; value: number; amountPaise: number }>;
  totalChargesPaise: number;
  finalAmountPaise: number;
  summaryText: string;
} {
  const safeBase = Math.max(0, Math.round(Number(baseAmountPaise) || 0));
  const charges: Array<{ label: string; type: 'fixed' | 'percent'; value: number; amountPaise: number }> = [];
  let totalChargesPaise = 0;

  for (const row of rawCharges.slice(0, 10)) {
    const label = String(row.label || '').trim().slice(0, 60);
    const value = Number(row.value);
    if (!label || !Number.isFinite(value) || value < 0) continue;
    const type: 'fixed' | 'percent' = row.type === 'percent' ? 'percent' : 'fixed';
    const clampedValue = type === 'percent' ? Math.min(100, value) : Math.min(500_000, value);
    const amountPaise =
      type === 'percent'
        ? Math.round((safeBase * clampedValue) / 100)
        : Math.round(clampedValue * 100);
    if (amountPaise <= 0) continue;
    charges.push({
      label,
      type,
      value: Math.round(clampedValue * 100) / 100,
      amountPaise
    });
    totalChargesPaise += amountPaise;
  }

  const finalAmountPaise = Math.min(50_000_000, safeBase + totalChargesPaise);
  const summaryText = charges
    .map((c) => `${c.label} (${formatPaiseCompact(c.amountPaise)})`)
    .join(' + ')
    .slice(0, 300);

  return {
    charges,
    totalChargesPaise,
    finalAmountPaise,
    summaryText
  };
}

export function computeAccessUntilIso(startIso: string, accessMonths: number): string {
  const base = new Date(startIso);
  if (Number.isNaN(base.getTime())) return '';
  const safeMonths = Math.max(0.5, Number(accessMonths) || 1);
  const wholeMonths = Math.floor(safeMonths);
  const extraDays = Math.round((safeMonths - wholeMonths) * 30);
  const next = new Date(base.getTime());
  next.setMonth(next.getMonth() + wholeMonths);
  if (extraDays > 0) {
    next.setDate(next.getDate() + extraDays);
  }
  return next.toISOString();
}

export function productCategoryLabel(category: string): string {
  switch (category) {
    case 'physical':
      return 'Physical Product';
    case 'consultation':
      return 'Consultation';
    case 'course':
      return 'Course';
    case 'subscription':
      return 'Subscription';
    default:
      return 'Service';
  }
}

export function sanitizeTrackingUrl(raw: string | undefined): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
    return '';
  } catch {
    return '';
  }
}

export function fulfillmentStatusMeta(status?: FulfillmentStatus): {
  label: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  dotColor: string;
} {
  switch (status) {
    case 'CONFIRMED':
      return {
        label: 'Confirmed',
        textClass: 'text-sky-800',
        bgClass: 'bg-sky-50',
        borderClass: 'border-sky-200',
        dotColor: '#0284C7'
      };
    case 'PACKED':
      return {
        label: 'Packed',
        textClass: 'text-indigo-800',
        bgClass: 'bg-indigo-50',
        borderClass: 'border-indigo-200',
        dotColor: '#4F46E5'
      };
    case 'SHIPPED':
      return {
        label: 'Shipped',
        textClass: 'text-violet-800',
        bgClass: 'bg-violet-50',
        borderClass: 'border-violet-200',
        dotColor: '#7C3AED'
      };
    case 'OUT_FOR_DELIVERY':
      return {
        label: 'Out for Delivery',
        textClass: 'text-amber-800',
        bgClass: 'bg-amber-50',
        borderClass: 'border-amber-200',
        dotColor: '#D97706'
      };
    case 'DELIVERED':
      return {
        label: 'Delivered',
        textClass: 'text-emerald-800',
        bgClass: 'bg-emerald-50',
        borderClass: 'border-emerald-200',
        dotColor: '#059669'
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        textClass: 'text-rose-800',
        bgClass: 'bg-rose-50',
        borderClass: 'border-rose-200',
        dotColor: '#E11D48'
      };
    case 'PLACED':
    default:
      return {
        label: 'Order Placed',
        textClass: 'text-slate-700',
        bgClass: 'bg-slate-100',
        borderClass: 'border-slate-200',
        dotColor: '#475569'
      };
  }
}

export function formatFullShippingAddress(order: {
  shippingAddressLine?: string;
  shippingLandmark?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingPincode?: string;
}): string {
  const parts = [
    order.shippingAddressLine?.trim(),
    order.shippingLandmark?.trim() ? `Landmark: ${order.shippingLandmark.trim()}` : '',
    [order.shippingCity?.trim(), order.shippingState?.trim()].filter(Boolean).join(', '),
    order.shippingPincode?.trim() ? `PIN: ${order.shippingPincode.trim()}` : ''
  ].filter(Boolean);
  return parts.join(', ');
}

export function buildShippingTrackingWhatsappUrl(params: {
  customerWhatsapp: string;
  customerName: string;
  orderNumber: string;
  businessName: string;
  productName: string;
  fulfillmentStatus: FulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  expectedDelivery?: string;
  isCod?: boolean;
  payableAmountPaise?: number;
}): string {
  const phone = normalizeWhatsappDigits(params.customerWhatsapp);
  const meta = fulfillmentStatusMeta(params.fulfillmentStatus);
  const safeUrl = sanitizeTrackingUrl(params.trackingUrl);
  const lines = [
    `Namaste ${params.customerName},`,
    '',
    `Here is the latest shipping update for your order from *${params.businessName}*:`,
    '',
    '*Order Details*',
    `Order ID: ${params.orderNumber}`,
    `Product: ${params.productName}`,
    `Order Status: ${meta.label}`,
    ...(params.isCod && params.payableAmountPaise
      ? [`Payment Mode: Cash on Delivery (₹${formatPaisePlain(params.payableAmountPaise)} payable on delivery)`]
      : []),
    ...(params.courierName?.trim() ? [`Courier Partner: ${params.courierName.trim()}`] : []),
    ...(params.trackingNumber?.trim() ? [`Tracking / AWB No.: ${params.trackingNumber.trim()}`] : []),
    ...(safeUrl ? [`Track Your Shipment: ${safeUrl}`] : []),
    `Expected Delivery: ${params.expectedDelivery?.trim() || 'Within 5 to 7 business days'}`,
    '',
    'Thank you for ordering with us! Reply here if you need any assistance.',
    '',
    'Warm regards,',
    `*Team ${params.businessName}*`
  ];
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}



