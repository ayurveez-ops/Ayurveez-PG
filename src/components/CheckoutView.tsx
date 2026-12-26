import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Truck,
  X
} from 'lucide-react';
import { apiFetch } from '../api';
import { formatInrExact, statusDisplay, verificationLabel } from '../format';
import type { PublicOrder } from '../types';

interface CheckoutViewProps {
  orderId: string;
  orderToken?: string;
  embed?: boolean;
  onClose?: () => void;
  onOrderUpdated?: () => void;
}

function isSafeHref(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function detectClientEnv() {
  if (typeof window === 'undefined') {
    return { isAndroid: false, isIos: false, isMobile: false, isInIframe: false };
  }
  const ua = window.navigator.userAgent || '';
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  return { isAndroid, isIos, isMobile: isAndroid || isIos, isInIframe };
}

function GPayMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path d="M21.8 12.2c0-.7-.1-1.3-.2-2H12v3.8h5.5c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3.1-4.3 3.1-7.3z" fill="#4285F4" />
      <path d="M12 22c2.7 0 5-.9 6.7-2.5l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.7 0-4.9-1.8-5.7-4.2H3v2.6C4.7 19.7 8.1 22 12 22z" fill="#34A853" />
      <path d="M6.3 13.8c-.2-.6-.3-1.2-.3-1.8s.1-1.2.3-1.8V7.6H3C2.4 8.9 2 10.4 2 12s.4 3.1 1 4.4l3.3-2.6z" fill="#FBBC05" />
      <path d="M12 6c1.5 0 2.8.5 3.9 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8.1 2 4.7 4.3 3 7.6l3.3 2.6C7.1 7.8 9.3 6 12 6z" fill="#EA4335" />
    </svg>
  );
}

function PhonePeMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#5F259F" />
      <path
        d="M14.3 10.8h-2.6V9.3c0-.4.3-.7.7-.7h1.9c.3 0 .5-.2.5-.5s-.2-.5-.5-.5h-1.9c-.9 0-1.7.8-1.7 1.7v1.5H9c-.3 0-.5.2-.5.5s.2.5.5.5h1.7v6.1c0 .3.2.5.5.5s.5-.2.5-.5v-6.1h2.6c1.6 0 2.9-1.3 2.9-2.9s-1.3-2.9-2.9-2.9h-.8c-.3 0-.5.2-.5.5s.2.5.5.5h.8c1 0 1.9.9 1.9 1.9s-.9 1.9-1.9 1.9z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function PaytmMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#002E6E" />
      <text x="12" y="15.5" textAnchor="middle" fill="#00BAF2" fontSize="7.2" fontWeight="800" fontFamily="sans-serif">
        Pay
      </text>
    </svg>
  );
}

function BhimMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#00796B" />
      <path d="M9.5 6.5l4.2 5.5-4.2 5.5h2.2l4.2-5.5-4.2-5.5H9.5z" fill="#FFFFFF" />
      <path d="M13 6.5l4.2 5.5-4.2 5.5h1.9l4.2-5.5L14.9 6.5H13z" fill="#F57C00" />
    </svg>
  );
}

function readLaunchedFlag(id: string): boolean {
  try {
    return window.sessionStorage.getItem(`ayz_launched_${id}`) === '1';
  } catch {
    return false;
  }
}

function writeLaunchedFlag(id: string) {
  try {
    window.sessionStorage.setItem(`ayz_launched_${id}`, '1');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function CheckoutView({ orderId, orderToken, embed = false, onClose, onOrderUpdated }: CheckoutViewProps) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [submittingCod, setSubmittingCod] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<'upi' | 'amount' | 'ref' | 'uri' | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [qrFailed, setQrFailed] = useState(false);
  const [qrRetryNonce, setQrRetryNonce] = useState(0);
  const [upiAppLaunched, setUpiAppLaunched] = useState<boolean>(() => readLaunchedFlag(orderId));
  const [returnedFromApp, setReturnedFromApp] = useState(false);
  const clientEnv = detectClientEnv();

  const activeToken = orderToken || order?.orderToken || '';

  const tokenQuery = useMemo(() => {
    return activeToken ? `?t=${encodeURIComponent(activeToken)}` : '';
  }, [activeToken]);

  const tokenHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (activeToken) headers['X-Order-Token'] = activeToken;
    return headers;
  }, [activeToken]);

  useEffect(() => {
    setUpiAppLaunched(readLaunchedFlag(orderId));
    setReturnedFromApp(false);
    setQrFailed(false);
  }, [orderId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const qs = orderToken ? `?t=${encodeURIComponent(orderToken)}` : '';
    const hdrs: Record<string, string> = orderToken ? { 'X-Order-Token': orderToken } : {};
    apiFetch<PublicOrder>(`/api/public/orders/${encodeURIComponent(orderId)}${qs}`, { headers: hdrs })
      .then((data) => {
        if (!active) return;
        setOrder(data);
        setQrFailed(false);
        setRemainingMs(new Date(data.expiresAt).getTime() - Date.now());
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load payment order.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderId, orderToken]);

  // Detect customer returning to the checkout page after switching to GPay / PhonePe / Paytm / BHIM
  useEffect(() => {
    function handleReturn() {
      if (document.visibilityState === 'visible' && readLaunchedFlag(orderId)) {
        setUpiAppLaunched(true);
        setReturnedFromApp(true);
      }
    }
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleReturn);
    };
  }, [orderId]);

  useEffect(() => {
    if (!order || order.status === 'paid' || order.status === 'cod' || order.status === 'rejected' || order.status === 'expired') {
      return;
    }
    const timer = window.setInterval(() => {
      const left = new Date(order.expiresAt).getTime() - Date.now();
      setRemainingMs(left);
      if (left <= 0) {
        apiFetch<PublicOrder>(`/api/public/orders/${encodeURIComponent(orderId)}${tokenQuery}`, { headers: tokenHeaders })
          .then((fresh) => {
            setOrder(fresh);
            onOrderUpdated?.();
          })
          .catch(() => {});
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order, orderId, tokenQuery, tokenHeaders, onOrderUpdated]);

  useEffect(() => {
    const es = new EventSource(`/api/public/orders/${encodeURIComponent(orderId)}/events${tokenQuery}`);
    const handleStatus = (event: MessageEvent) => {
      try {
        const update = JSON.parse(event.data) as {
          status: PublicOrder['status'];
          method: PublicOrder['method'];
          utr: string | null;
          verificationSource: string | null;
          verifiedAt?: string | null;
          utrSubmittedAt?: string | null;
        };
        setOrder((prev) => {
          if (!prev) return prev;
          const next: PublicOrder = {
            ...prev,
            status: update.status,
            method: update.method,
            utr: update.utr,
            verificationSource: update.verificationSource,
            verifiedAt: update.verifiedAt ?? prev.verifiedAt,
            utrSubmittedAt: update.utrSubmittedAt ?? prev.utrSubmittedAt
          };
          if (embed && window.parent !== window && ['paid', 'cod', 'rejected', 'expired'].includes(next.status)) {
            window.parent.postMessage(
              {
                type: 'ayurveez:payment:result',
                payload: {
                  orderId: next.id,
                  orderRef: next.orderRef,
                  status: next.status,
                  method: next.method,
                  utr: next.utr,
                  amountPaise: next.amountPaise,
                  amountRupees: next.amountRupees
                }
              },
              '*'
            );
          }
          return next;
        });
        onOrderUpdated?.();
      } catch {
        // Ignore malformed SSE frame
      }
    };
    es.addEventListener('status', handleStatus);
    return () => {
      es.removeEventListener('status', handleStatus);
      es.close();
    };
  }, [orderId, tokenQuery, embed, onOrderUpdated]);

  // Lightweight polling fallback for serverless hosts (e.g. Vercel) where SSE streams time out
  useEffect(() => {
    if (!order || (order.status !== 'pending' && order.status !== 'reviewing')) {
      return;
    }
    const poll = window.setInterval(() => {
      apiFetch<PublicOrder>(`/api/public/orders/${encodeURIComponent(orderId)}${tokenQuery}`, { headers: tokenHeaders })
        .then((fresh) => {
          setOrder((prev) => {
            if (!prev) return fresh;
            if (prev.status === fresh.status && prev.utr === fresh.utr) return prev;
            onOrderUpdated?.();
            return fresh;
          });
        })
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(poll);
  }, [order?.status, orderId, tokenQuery, tokenHeaders, onOrderUpdated]);

  function handleUpiLaunch() {
    writeLaunchedFlag(orderId);
    setUpiAppLaunched(true);
    setReturnedFromApp(false);
  }

  async function copyValue(key: 'upi' | 'amount' | 'ref' | 'uri', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  async function handleUtrSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const cleaned = utrInput.replace(/\D/g, '');
    if (cleaned.length !== 12) {
      setFeedback({ kind: 'error', text: 'Enter the exact 12-digit UPI UTR / Bank Reference number.' });
      return;
    }

    setSubmittingUtr(true);
    try {
      const res = await apiFetch<{ order: PublicOrder; autoMatched: boolean; message: string }>(
        `/api/public/orders/${encodeURIComponent(orderId)}/utr${tokenQuery}`,
        {
          method: 'POST',
          headers: tokenHeaders,
          body: JSON.stringify({ utr: cleaned })
        }
      );
      setOrder(res.order);
      setUtrInput('');
      setFeedback({ kind: 'success', text: res.message });
      onOrderUpdated?.();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to submit UTR.' });
    } finally {
      setSubmittingUtr(false);
    }
  }

  async function handleSelectCod() {
    setFeedback(null);
    setSubmittingCod(true);
    try {
      const res = await apiFetch<{ order: PublicOrder }>(
        `/api/public/orders/${encodeURIComponent(orderId)}/cod${tokenQuery}`,
        {
          method: 'POST',
          headers: tokenHeaders
        }
      );
      setOrder(res.order);
      setFeedback({ kind: 'success', text: 'Order confirmed with Cash on Delivery.' });
      onOrderUpdated?.();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to confirm Cash on Delivery.' });
    } finally {
      setSubmittingCod(false);
    }
  }

  function handleDismiss() {
    if (embed && window.parent !== window) {
      window.parent.postMessage({ type: 'ayurveez:checkout:close', orderId }, '*');
    }
    onClose?.();
  }

  const merchantInitials = (order?.merchant.businessName || 'A')
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const upiApps = order
    ? ([
        {
          id: 'gpay',
          label: 'GPay',
          href: clientEnv.isAndroid && order.intents.android ? order.intents.android.gpay : order.intents.gpay,
          mark: <GPayMark />
        },
        {
          id: 'phonepe',
          label: 'PhonePe',
          href: clientEnv.isAndroid && order.intents.android ? order.intents.android.phonepe : order.intents.phonepe,
          mark: <PhonePeMark />
        },
        {
          id: 'paytm',
          label: 'Paytm',
          href: clientEnv.isAndroid && order.intents.android ? order.intents.android.paytm : order.intents.paytm,
          mark: <PaytmMark />
        },
        {
          id: 'bhim',
          label: 'BHIM',
          href: clientEnv.isAndroid && order.intents.android ? order.intents.android.bhim : order.intents.bhim,
          mark: <BhimMark />
        }
      ] as const)
    : [];

  const allowCodForOrder = Boolean(order?.allowCod);
  const supportPhone = order?.merchant.supportPhone || '8271890090';
  const supportEmail = order?.merchant.supportEmail || 'ayurveez@gmail.com';
  const fallbackQrUrl = order
    ? `/api/public/orders/${encodeURIComponent(order.id)}/qr.svg${tokenQuery}${tokenQuery ? '&' : '?'}v=${qrRetryNonce}`
    : '';
  const qrSrc = order?.qrDataUrl || fallbackQrUrl;

  const bodyNode = loading ? (
    <div className="mx-auto w-full max-w-md bg-white p-10 text-center sm:rounded-2xl sm:border sm:border-slate-200 sm:shadow-xl">
      <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#0F5132]/20 border-t-[#0F5132]" />
      <p className="mt-3 text-sm font-medium text-slate-600">Loading secure checkout...</p>
    </div>
  ) : error || !order ? (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xl">
      <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
      <h2 className="mt-3 text-base font-semibold text-slate-900">Checkout Unavailable</h2>
      <p className="mt-1.5 text-sm text-slate-500">{error || 'This payment session could not be found.'}</p>
      {onClose ? (
        <button
          type="button"
          onClick={handleDismiss}
          className="mt-5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26]"
        >
          Back to Console
        </button>
      ) : (
        <a
          href="/"
          className="mt-5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26]"
        >
          <ArrowLeft className="h-4 w-4" />
          Return Home
        </a>
      )}
    </div>
  ) : (
    <div className="mx-auto flex min-h-dvh w-full max-w-[780px] flex-col overflow-hidden bg-white sm:min-h-0 sm:rounded-2xl sm:border sm:border-slate-200/90 sm:shadow-2xl md:grid md:max-h-[calc(100dvh-2rem)] md:grid-cols-[260px_1fr]">
      {/* Official Razorpay-style Header (Compact Full-Bleed Mobile Bar + Left Desktop Rail) */}
      <aside className="flex flex-col justify-between bg-[#0B291E] px-4 py-3.5 text-white sm:px-5 sm:py-4 md:p-6">
        <div>
          <div className="flex items-center justify-between gap-3 md:block">
            <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15 font-display text-sm font-bold text-white ring-1 ring-white/25 md:h-10 md:w-10 md:rounded-xl">
                {merchantInitials}
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold leading-tight text-white">
                  {order.merchant.businessName}
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-100/80">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-300 md:h-3.5 md:w-3.5" />
                  <span className="truncate">Verified Business</span>
                </p>
              </div>
            </div>

            {/* Mobile right-aligned amount + close button (Razorpay Checkout mobile signature) */}
            <div className="flex shrink-0 items-center gap-2 md:hidden">
              <div className="text-right">
                <p className="font-display text-lg font-semibold leading-none tracking-tight text-white tabular-nums">
                  {formatInrExact(order.amountPaise)}
                </p>
                {order.status === 'pending' && (
                  <p className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] font-medium text-emerald-200 tabular-nums">
                    <Clock className="h-2.5 w-2.5" />
                    {formatRemaining(remainingMs)}
                  </p>
                )}
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="rounded-lg p-1.5 text-emerald-100/80 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Close checkout"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>

          {/* Mobile compact order strip */}
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-emerald-100/80 md:hidden">
            <span className="truncate font-medium text-white/95">{order.title}</span>
            <span className="shrink-0 font-mono text-[10px] text-emerald-200/80">{order.orderRef}</span>
          </div>

          {/* Desktop Price Summary Card */}
          <div className="mt-6 hidden rounded-xl bg-white/10 p-4 ring-1 ring-white/15 md:block">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-emerald-100/75">
                Price Summary
              </span>
              <button
                type="button"
                onClick={() => copyValue('amount', order.amountRupees)}
                className="inline-flex items-center gap-1 text-[11px] text-emerald-200 hover:text-white"
              >
                {copiedKey === 'amount' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'amount' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-1 font-display text-[30px] font-semibold tracking-tight text-white tabular-nums">
              {formatInrExact(order.amountPaise)}
            </p>
            <p className="mt-1 truncate text-xs text-emerald-100/80">{order.title}</p>
          </div>

          {/* Desktop Order Metadata */}
          <dl className="mt-3 hidden space-y-2 border-t border-white/10 pt-3.5 text-xs md:block">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-emerald-100/65">Order Ref</dt>
              <dd className="font-mono text-[11px] text-white tabular-nums">{order.orderRef}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-emerald-100/65">Status</dt>
              <dd className="font-medium text-emerald-200">{statusDisplay(order.status).label}</dd>
            </div>
            {order.status === 'pending' && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-emerald-100/65">Expires In</dt>
                <dd className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-white tabular-nums">
                  <Clock className="h-3 w-3 text-emerald-300" />
                  {formatRemaining(remainingMs)}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* Desktop Trust Footer */}
        <div className="mt-4 hidden border-t border-white/10 pt-3.5 text-[11px] text-emerald-100/70 md:block">
          <p className="flex items-center gap-1.5 font-medium text-emerald-100/90">
            <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            Direct Bank-to-Bank UPI
          </p>
          <p className="mt-1 truncate text-emerald-100/70">{supportEmail}</p>
          <p className="mt-0.5 truncate font-mono text-[10px] text-emerald-100/55">+91 {supportPhone}</p>
        </div>
      </aside>

      {/* Right / Main Payment Options Panel */}
      <section className="flex min-w-0 flex-1 flex-col bg-white md:overflow-y-auto">
        {/* Panel Top Bar (no Full Page button anywhere) */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5 sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[13px] font-semibold text-slate-900 sm:text-sm">
              {order.status === 'pending' ? 'Payment Options' : 'Payment Status'}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {(() => {
              const safeUrl = isSafeHref(order.returnUrl);
              if (safeUrl && ['paid', 'cod', 'rejected', 'expired'].includes(order.status)) {
                return (
                  <a
                    href={safeUrl}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-[#0F5132] hover:bg-slate-50"
                  >
                    Return
                    <ExternalLink className="h-3 w-3" />
                  </a>
                );
              }
              return null;
            })()}
            {onClose && (
              <button
                type="button"
                onClick={handleDismiss}
                className="hidden rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 md:inline-flex"
                aria-label="Close checkout"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 px-4 py-3.5 sm:px-5 sm:py-4">
          {order.status === 'paid' && (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#15803D]" />
              <h3 className="mt-3 font-display text-xl font-semibold text-slate-900">Payment Verified</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                {verificationLabel(order.verificationSource)}. Reference:{' '}
                <span className="font-mono font-medium text-slate-800">{order.orderRef}</span>.
              </p>
              {order.utr && (
                <p className="mx-auto mt-3 inline-block rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-700 tabular-nums">
                  UTR: {order.utr}
                </p>
              )}
            </div>
          )}

          {order.status === 'cod' && (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#0F5132]" />
              <h3 className="mt-3 font-display text-xl font-semibold text-slate-900">Cash on Delivery Confirmed</h3>
              <p className="mt-1 text-sm text-slate-500">
                Pay <span className="font-medium text-slate-800 tabular-nums">{formatInrExact(order.amountPaise)}</span> in cash upon delivery.
              </p>
              <p className="mt-2 font-mono text-xs text-slate-500">Ref: {order.orderRef}</p>
            </div>
          )}

          {order.status === 'rejected' && (
            <div className="py-8 text-center">
              <AlertCircle className="mx-auto h-12 w-12 text-[#B91C1C]" />
              <h3 className="mt-3 font-display text-xl font-semibold text-slate-900">Payment Not Verified</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                We could not confirm this transfer in bank records. Contact {supportEmail} or +91 {supportPhone} with reference{' '}
                <span className="font-mono font-medium text-slate-800">{order.orderRef}</span>.
              </p>
            </div>
          )}

          {order.status === 'expired' && (
            <div className="py-8 text-center">
              <Clock className="mx-auto h-12 w-12 text-slate-400" />
              <h3 className="mt-3 font-display text-xl font-semibold text-slate-900">Checkout Window Expired</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                This session timed out before payment confirmation. Create a new checkout to continue.
              </p>
            </div>
          )}

          {order.status === 'reviewing' && (
            <div className="py-5 sm:py-6">
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4">
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Payment Verification Pending</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      We have received your UTR{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">{order.utr}</span>.
                      Your payment verification is pending and we will inform you within{' '}
                      <span className="font-semibold text-slate-900">3–6 hours</span> via your email or WhatsApp.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-[#0F5132]" />
                        {supportEmail}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <MessageCircle className="h-3.5 w-3.5 text-[#0F5132]" />
                        +91 {supportPhone}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-center font-mono text-[11px] text-slate-500">Ref: {order.orderRef}</p>
            </div>
          )}

          {order.status === 'pending' && order.merchant.allowUpi && (
            <div className="space-y-3">
              {/* Post-payment / return-from-UPI-app verification banner */}
              {(upiAppLaunched || returnedFromApp) && (
                <div
                  className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-3 text-slate-800"
                  role="status"
                >
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">
                        {returnedFromApp ? 'Welcome back — payment verification pending' : 'Payment verification pending'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-700">
                        If you completed the payment in your UPI app, we will verify it and inform you within{' '}
                        <span className="font-semibold text-slate-900">3–6 hours</span> via your email or WhatsApp. You can also enter your 12-digit UTR below for faster verification.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Recommended UPI QR Section (compact Razorpay-style row) */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:p-3.5">
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-3.5">
                  <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm sm:p-2">
                    {!qrFailed ? (
                      <img
                        src={qrSrc}
                        alt=""
                        aria-label="UPI payment QR code"
                        width={136}
                        height={136}
                        onError={() => setQrFailed(true)}
                        className="block h-[132px] w-[132px] object-contain sm:h-[136px] sm:w-[136px]"
                      />
                    ) : (
                      <div className="flex h-[132px] w-[132px] flex-col items-center justify-center gap-2 rounded bg-slate-50 p-2 text-center sm:h-[136px] sm:w-[136px]">
                        <p className="text-[11px] font-medium text-slate-600">QR unavailable</p>
                        <button
                          type="button"
                          onClick={() => {
                            setQrFailed(false);
                            setQrRetryNonce((n) => n + 1);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 w-full flex-1 text-center sm:text-left">
                    <p className="text-xs font-semibold text-slate-900">Scan with any UPI App</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      GPay, PhonePe, Paytm, or BHIM supported. Pay exact amount{' '}
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        {formatInrExact(order.amountPaise)}
                      </span>
                      .
                    </p>

                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                      <span className="min-w-0 truncate font-mono text-[11px] font-medium text-slate-800">
                        {order.merchant.upiId}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue('upi', order.merchant.upiId)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] font-semibold text-[#0F5132] hover:underline"
                      >
                        {copiedKey === 'upi' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'upi' ? 'Copied' : 'Copy'}
                      </button>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                      <button
                        type="button"
                        onClick={() => copyValue('uri', order.upiUri)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                      >
                        {copiedKey === 'uri' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'uri' ? 'UPI link copied' : 'Copy UPI link'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Direct UPI Apps Section */}
              <div className="space-y-2">
                <a
                  href={order.intents.generic}
                  onClick={handleUpiLaunch}
                  className="flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg bg-[#0F5132] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B3E26]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Smartphone className="h-4 w-4 shrink-0" />
                    Pay with Any UPI App
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 opacity-80" />
                </a>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {upiApps.map((app) => (
                    <a
                      key={app.id}
                      href={app.href}
                      onClick={handleUpiLaunch}
                      className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0F5132]/40 hover:bg-slate-50 active:bg-slate-100 sm:py-2"
                    >
                      {app.mark}
                      <span>{app.label}</span>
                    </a>
                  ))}
                </div>
              </div>

              {/* Inline UTR Verification Form */}
              <form onSubmit={handleUtrSubmit} className="rounded-xl border border-slate-200 bg-white p-3">
                <label htmlFor="utr-input" className="block text-xs font-semibold text-slate-900">
                  Already paid? Enter 12-digit UTR
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    id="utr-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="429812345678"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tracking-wide text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                  />
                  <button
                    type="submit"
                    disabled={submittingUtr}
                    className="whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                  >
                    {submittingUtr ? 'Checking...' : 'Verify UTR'}
                  </button>
                </div>
              </form>

              {/* Cash on Delivery — strictly shown only when enabled on THIS checkout */}
              {allowCodForOrder && (
                <button
                  type="button"
                  disabled={submittingCod}
                  onClick={handleSelectCod}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 sm:py-2"
                >
                  <span className="inline-flex items-center gap-2">
                    <Truck className="h-3.5 w-3.5 text-slate-500" />
                    {submittingCod ? 'Confirming Cash on Delivery...' : 'Cash on Delivery (pay at doorstep)'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                </button>
              )}
            </div>
          )}

          {order.status === 'pending' && !order.merchant.allowUpi && allowCodForOrder && (
            <div className="space-y-4 py-8 text-center">
              <p className="text-sm text-slate-600">UPI is currently disabled for this merchant. Place your order as Cash on Delivery.</p>
              <button
                type="button"
                disabled={submittingCod}
                onClick={handleSelectCod}
                className="w-full rounded-lg bg-[#0F5132] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
              >
                {submittingCod ? 'Confirming...' : 'Confirm Cash on Delivery'}
              </button>
            </div>
          )}

          {feedback && (
            <p
              className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                  : 'border-red-200 bg-red-50 text-[#B91C1C]'
              }`}
              role="alert"
            >
              {feedback.text}
            </p>
          )}
        </div>

        {/* Footer Security Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-[11px] text-slate-500 sm:px-5">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3 w-3 text-[#0F5132]" />
            Secured by <span className="font-semibold text-slate-700">Ayurveez Pay</span>
          </span>
          <span className="truncate font-mono text-[10px] text-slate-500 md:text-slate-400">
            <span className="md:hidden">+91 {supportPhone}</span>
            <span className="hidden md:inline">{order.orderRef}</span>
          </span>
        </div>
      </section>
    </div>
  );

  if (onClose) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-stretch justify-center overflow-y-auto bg-slate-950/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Ayurveez Pay Checkout"
      >
        <div className="w-full sm:my-auto">{bodyNode}</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-stretch justify-center bg-white p-0 sm:items-center sm:bg-[#F1F4F7] sm:p-4">
      <div className="w-full sm:my-auto">{bodyNode}</div>
    </div>
  );
}
