import type { OrderStatus } from './types';

export function formatInr(paise: number): string {
  const rupees = (paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(rupees);
}

export function formatInrExact(paise: number): string {
  const rupees = (paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(rupees);
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function statusDisplay(status: OrderStatus): { label: string; textClass: string } {
  switch (status) {
    case 'paid':
      return { label: 'Paid', textClass: 'text-[#15803D]' };
    case 'reviewing':
      return { label: 'Reviewing UTR', textClass: 'text-[#B45309]' };
    case 'cod':
      return { label: 'Cash on Delivery', textClass: 'text-[#0F5132]' };
    case 'rejected':
      return { label: 'Rejected', textClass: 'text-[#B91C1C]' };
    case 'expired':
      return { label: 'Expired', textClass: 'text-[#64748B]' };
    default:
      return { label: 'Awaiting Payment', textClass: 'text-[#334155]' };
  }
}

export function verificationLabel(source: string | null): string {
  if (!source) return 'Not verified';
  if (source === 'manual_admin') return 'Verified manually';
  if (source === 'observer:sms' || source === 'auto:sms') return 'Matched bank SMS';
  if (source === 'observer:email' || source === 'auto:email') return 'Matched bank email';
  if (source === 'observer:csv' || source === 'auto:csv') return 'Matched CSV statement';
  if (source === 'observer:sandbox' || source === 'auto:sandbox') return 'Matched sandbox test';
  return source;
}
