import type { LifecycleStatus, PayMethod } from './types';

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

