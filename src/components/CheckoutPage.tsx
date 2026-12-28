import React, { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Truck,
  XCircle
} from 'lucide-react';
import {
  buildAppIntentLinks,
  buildSupportWhatsappUrl,
  buildUpiPaymentUri,
  computeEmiPlan,
  formatPaise,
  formatPaiseCompact,
  formatTimestamp,
  isValidWhatsappNumber,
  methodLabel,
  parseRupeesToPaise,
  statusMeta
} from '../domain/money';
import type {
  BusinessDivision,
  GlobalPaymentSettings,
  PayMethod,
  ProductCategory,
  ProductItem,
  PublicCheckoutDoc
} from '../domain/types';
import { downloadReceiptPng } from '../lib/receiptImage';
import {
  AllSlotsOccupiedError,
  createSmartDecimalOrder,
  fetchActiveBusinesses,
  fetchActiveProducts,
  fetchGlobalSettings,
  fetchProductById,
  fetchPublicCheckout,
  logPaymentAttemptEvent,
  submitCustomerPaymentPending,
  transitionCustomerCheckoutStatus
} from '../lib/firestoreStore';
import {
  checkCheckoutRateLimit,
  dispatchCustomerWebhookEvent,
  normalizeProductImageUrl,
  safeImageUrl
} from '../lib/notifyClient';

interface CheckoutPageProps {
  accessToken?: string | null;
  onNavigateHome: () => void;
  onNavigateToToken: (token: string) => void;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function useCountdown(expiresAtMs?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!expiresAtMs) return { remainingMs: 0, label: '30:00', expired: false };
  const remainingMs = Math.max(0, expiresAtMs - now);
  return { remainingMs, label: formatRemaining(remainingMs), expired: remainingMs <= 0 };
}

function detectClientEnv() {
  if (typeof window === 'undefined') {
    return { isAndroid: false, isIos: false, isMobile: false };
  }
  const ua = window.navigator.userAgent || '';
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  return { isAndroid, isIos, isMobile: isAndroid || isIos };
}

function resolvePaymentDetails(
  business: BusinessDivision | null,
  settings: GlobalPaymentSettings | null
) {
  const rawPhone =
    business?.contactPhone?.trim() || settings?.supportWhatsapp?.trim() || '8271890090';
  const cleanPhone = rawPhone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1') || '8271890090';
  return {
    upiId: business?.upiId?.trim() || settings?.centralUpiId?.trim() || 'thersk@axl',
    payeeName:
      business?.payeeName?.trim() ||
      business?.name?.trim() ||
      settings?.centralPayeeName?.trim() ||
      'Ayurveez',
    qrImageUrl: business?.qrImageUrl?.trim() || settings?.qrImageUrl?.trim() || '',
    bankAccountName:
      business?.bankAccountName?.trim() || settings?.bankAccountName?.trim() || '',
    bankAccountNumber:
      business?.bankAccountNumber?.trim() || settings?.bankAccountNumber?.trim() || '',
    bankIfsc: business?.bankIfsc?.trim() || settings?.bankIfsc?.trim() || '',
    bankName: business?.bankName?.trim() || settings?.bankName?.trim() || '',
    bankBranch: business?.bankBranch?.trim() || settings?.bankBranch?.trim() || '',
    supportEmail:
      business?.contactEmail?.trim() || settings?.supportEmail?.trim() || 'ayurveez@gmail.com',
    supportPhone: cleanPhone
  };
}

function getInitials(name: string, fallback = 'AP'): string {
  const parts = (name || '').split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

// ---------- Sleek Inline UPI Brand App Icons ----------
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
      <path d="M8.5 6.5l4.2 5.5-4.2 5.5h2.2l4.2-5.5-4.2-5.5H8.5z" fill="#FFFFFF" />
      <path d="M12 6.5l4.2 5.5-4.2 5.5h1.9l4.2-5.5-4.2-5.5H12z" fill="#F57C00" />
    </svg>
  );
}

function BharatPeMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#00A69C" />
      <path d="M7.5 6.5h6.2c2.2 0 3.8 1.2 3.8 3.2 0 1.3-.7 2.3-1.9 2.7 1.4.4 2.3 1.5 2.3 3 0 2.1-1.7 3.4-4.1 3.4H7.5v-12.3zm3 5h2.8c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1h-2.8v2.2zm0 4.5h3c1 0 1.6-.5 1.6-1.2s-.6-1.2-1.6-1.2h-3v2.4z" fill="#FFFFFF" />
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
    // Ignore storage issues
  }
}

const RETURN_URL_STORAGE_KEY = 'ayz_checkout_return_url';

function isEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isNonMerchantReferrerHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'aistudio.google.com' ||
    host.endsWith('.aistudio.google.com') ||
    host === 'ai.studio' ||
    host.endsWith('.ai.studio') ||
    host === 'accounts.google.com' ||
    host === 'google.com' ||
    host === 'www.google.com' ||
    host === 'mail.google.com' ||
    host.endsWith('.googleusercontent.com')
  );
}

function isOpenedInternally(): boolean {
  try {
    return Boolean(
      window.history.state &&
        typeof window.history.state === 'object' &&
        (window.history.state as { internalCheckout?: boolean }).internalCheckout
    );
  } catch {
    return false;
  }
}

function sanitizeReturnUrl(raw?: string | null): string {
  const val = (raw || '').trim();
  if (!val) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function getSafeExternalMerchantReferrer(): string {
  if (isEmbeddedFrame() || isOpenedInternally() || !document.referrer) {
    return '';
  }
  try {
    const refUrl = new URL(document.referrer);
    if (refUrl.protocol !== 'https:' && refUrl.protocol !== 'http:') {
      return '';
    }
    if (refUrl.origin === window.location.origin) {
      return '';
    }
    if (isNonMerchantReferrerHost(refUrl.hostname)) {
      return '';
    }
    return refUrl.toString();
  } catch {
    return '';
  }
}

function readStoredReturnUrl(): string {
  try {
    const safe = sanitizeReturnUrl(window.sessionStorage.getItem(RETURN_URL_STORAGE_KEY));
    if (!safe) return '';
    const parsed = new URL(safe);
    if (isNonMerchantReferrerHost(parsed.hostname)) {
      window.sessionStorage.removeItem(RETURN_URL_STORAGE_KEY);
      return '';
    }
    return safe;
  } catch {
    return '';
  }
}

function storeReturnUrl(url: string) {
  const safe = sanitizeReturnUrl(url);
  if (!safe) return;
  try {
    window.sessionStorage.setItem(RETURN_URL_STORAGE_KEY, safe);
  } catch {
    // Ignore storage issues
  }
}

function clearStoredReturnUrl() {
  try {
    window.sessionStorage.removeItem(RETURN_URL_STORAGE_KEY);
  } catch {
    // Ignore storage issues
  }
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : '0F5132';
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function darkenHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

function buildCheckoutTheme(rawHex: string) {
  const primary = /^#[0-9a-fA-F]{6}$/.test(rawHex) ? rawHex : '#0F5132';
  const [r, g, b] = parseHexToRgb(primary);
  const isBlueish = b > r + 25 && b >= g;
  return {
    primary,
    railBg: darkenHex(primary, 0.56),
    softBg: `rgba(${r}, ${g}, ${b}, 0.08)`,
    softBorder: `rgba(${r}, ${g}, ${b}, 0.25)`,
    upiButtonBg: isBlueish ? '#0F172A' : '#1D4ED8'
  };
}

export function CheckoutPage({
  accessToken,
  onNavigateHome,
  onNavigateToToken
}: CheckoutPageProps) {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<GlobalPaymentSettings | null>(null);
  const [businesses, setBusinesses] = useState<BusinessDivision[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [checkout, setCheckout] = useState<PublicCheckoutDoc | null>(null);
  const [activeToken, setActiveToken] = useState<string>(accessToken || '');
  const [loadError, setLoadError] = useState('');
  const [outOfStockProduct, setOutOfStockProduct] = useState<ProductItem | null>(null);

  // Selection state when directly on /checkout
  const [selectedBizId, setSelectedBizId] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [customTitle, setCustomTitle] = useState('Ayurveez Payment');
  const [customAmount, setCustomAmount] = useState('499');

  // Inline customer fields directly on the checkout card
  const [customerName, setCustomerName] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  // Payment interaction state
  const [paymentView, setPaymentView] = useState<'upi' | 'bank' | 'emi' | 'cod'>('upi');
  const [emiPayRail, setEmiPayRail] = useState<'upi' | 'bank'>('upi');
  const [emiParamConfig, setEmiParamConfig] = useState<{
    enabled: boolean;
    installments: 2 | 3;
    durationMonths: number;
    installmentNumber: number;
  }>({ enabled: false, installments: 3, durationMonths: 12, installmentNumber: 1 });
  const [utrInput, setUtrInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  const [qrRetryNonce, setQrRetryNonce] = useState(0);
  const [upiAppLaunched, setUpiAppLaunched] = useState(false);
  const [returnedFromApp, setReturnedFromApp] = useState(false);

  // Delivery address state (collected before payment for ALL physical product orders)
  const [shippingName, setShippingName] = useState('');
  const [shippingPhone, setShippingPhone] = useState('');
  const [shippingAddressLine, setShippingAddressLine] = useState('');
  const [shippingLandmark, setShippingLandmark] = useState('');
  const [shippingPincode, setShippingPincode] = useState('');
  const [shippingCity, setShippingCity] = useState('');
  const [shippingState, setShippingState] = useState('');
  const [deliveryConfirmed, setDeliveryConfirmed] = useState(false);
  const [codConfirmOpen, setCodConfirmOpen] = useState(false);
  const [pinLookupLoading, setPinLookupLoading] = useState(false);
  const [pinLookupNote, setPinLookupNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [placedAddressSnapshot, setPlacedAddressSnapshot] = useState('');
  const [codRedirectSecs, setCodRedirectSecs] = useState<number | null>(null);
  const [codRedirectPaused, setCodRedirectPaused] = useState(false);
  const lastLookedUpPinRef = useRef('');

  const expiryTriggeredRef = useRef<string | null>(null);
  const clientEnv = detectClientEnv();
  const countdown = useCountdown(checkout?.expiresAtMs);

  // Sync external accessToken prop
  useEffect(() => {
    setActiveToken(accessToken || '');
  }, [accessToken]);

  // Initial load of catalog, settings, and (if tokenized) public checkout
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setLoadError('');
      try {
        const [s, bizList] = await Promise.all([
          fetchGlobalSettings(),
          fetchActiveBusinesses()
        ]);
        if (!active) return;
        setSettings(s);
        setBusinesses(bizList);

        if (accessToken) {
          const docData = await fetchPublicCheckout(accessToken);
          if (!active) return;
          if (!docData) {
            setLoadError('This payment session could not be found. It may have expired or the link is invalid.');
            setCheckout(null);
          } else {
            setCheckout(docData);
            setActiveToken(accessToken);
            setSelectedBizId(docData.businessId);
            setCustomerName(docData.customerName || '');
            setUtrInput(docData.customerUtr || '');
            setUpiAppLaunched(readLaunchedFlag(docData.orderId));
            if (docData.isEmi) {
              setPaymentView('emi');
              setEmiPayRail(docData.paymentMethod === 'BANK_TRANSFER' ? 'bank' : 'upi');
            } else if (docData.paymentMethod === 'COD') {
              setPaymentView('cod');
            } else {
              setPaymentView(docData.paymentMethod === 'BANK_TRANSFER' ? 'bank' : 'upi');
            }
          }
        } else {
          const prodList = await fetchActiveProducts();
          if (!active) return;
          setProducts(prodList);
          setCheckout(null);

          const params = new URLSearchParams(window.location.search);
          const paramBiz = params.get('business');
          const paramProd = params.get('product');
          const paramAmt = params.get('amount');
          const paramTitle = params.get('title');
          const paramName = params.get('name');
          const paramWa = params.get('whatsapp') || params.get('phone');
          const paramEmail = params.get('email');
          const paramAddress = params.get('address') || params.get('addressLine');
          const paramLandmark = params.get('landmark');
          const paramPincode = (params.get('pincode') || params.get('pin') || '').replace(/\D/g, '').slice(0, 6);
          const paramCity = params.get('city');
          const paramState = params.get('state');
          const paramSkipDelivery = params.get('skipDelivery') === '1' || params.get('skipDelivery') === 'true';
          const paramReturnUrl =
            params.get('returnUrl') || params.get('redirect') || params.get('backUrl');
          const paramEmi = params.get('emi');
          const paramEmiParts = Number(params.get('emiInstallments') || params.get('emiParts'));
          const paramDuration = Number(params.get('durationMonths') || params.get('months'));
          const paramEmiNumber = Number(params.get('emiNumber') || params.get('installmentNumber'));
          const emiRequested = paramEmi === '1' || paramEmi === 'true';
          setEmiParamConfig({
            enabled: emiRequested,
            installments: paramEmiParts === 2 ? 2 : 3,
            durationMonths:
              Number.isFinite(paramDuration) && paramDuration >= 1
                ? Math.min(60, Math.round(paramDuration))
                : 12,
            installmentNumber:
              Number.isFinite(paramEmiNumber) && paramEmiNumber >= 1
                ? Math.min(3, Math.round(paramEmiNumber))
                : 1
          });
          if (emiRequested) {
            setPaymentView('emi');
          }

          // Save return destination (explicit URL param takes priority, else real external merchant referrer)
          const explicitReturn = sanitizeReturnUrl(paramReturnUrl);
          if (explicitReturn) {
            storeReturnUrl(explicitReturn);
          } else {
            const safeReferrer = getSafeExternalMerchantReferrer();
            if (safeReferrer) {
              storeReturnUrl(safeReferrer);
            } else {
              clearStoredReturnUrl();
            }
          }

          if (paramName) {
            const n = paramName.slice(0, 120);
            setCustomerName(n);
            setShippingName(n);
          }
          if (paramWa) {
            const w = paramWa.slice(0, 20);
            setCustomerWhatsapp(w);
            setShippingPhone(w);
          }
          if (paramEmail) setCustomerEmail(paramEmail.slice(0, 160));
          if (paramAddress) setShippingAddressLine(paramAddress.slice(0, 400));
          if (paramLandmark) setShippingLandmark(paramLandmark.slice(0, 160));
          if (paramPincode) setShippingPincode(paramPincode);
          if (paramCity) setShippingCity(paramCity.slice(0, 80));
          if (paramState) setShippingState(paramState.slice(0, 80));

          if (
            paramSkipDelivery &&
            paramName && paramName.trim().length >= 2 &&
            paramWa && isValidWhatsappNumber(paramWa) &&
            paramAddress && paramAddress.trim().length >= 8 &&
            paramPincode.length === 6 &&
            paramCity && paramCity.trim().length >= 2 &&
            paramState && paramState.trim().length >= 2
          ) {
            setDeliveryConfirmed(true);
          }

          if (bizList.length > 0) {
            const matchedBiz =
              bizList.find((b) => b.id === paramBiz || b.slug === paramBiz) || bizList[0];
            setSelectedBizId(matchedBiz.id);

            let matchedProd = paramProd
              ? prodList.find((p) => p.id === paramProd && p.businessId === matchedBiz.id)
              : null;
            if (!matchedProd && paramProd) {
              const directProd = await fetchProductById(paramProd);
              if (!active) return;
              if (directProd && (!directProd.active || directProd.stockQuantity === 0)) {
                setOutOfStockProduct(directProd);
                return;
              }
              if (directProd && directProd.businessId === matchedBiz.id) {
                matchedProd = directProd;
              }
            }
            if (matchedProd && (!matchedProd.active || matchedProd.stockQuantity === 0)) {
              setOutOfStockProduct(matchedProd);
              return;
            }
            setOutOfStockProduct(null);
            if (matchedProd) {
              setSelectedProdId(matchedProd.id);
            } else if (paramAmt) {
              setSelectedProdId('');
              setCustomAmount(paramAmt);
              if (paramTitle) setCustomTitle(paramTitle.slice(0, 120));
            } else {
              const firstProd = prodList.find((p) => p.businessId === matchedBiz.id);
              if (firstProd) setSelectedProdId(firstProd.id);
            }
          }
        }
      } catch {
        if (!active) return;
        setLoadError('Unable to load checkout details. Please check your connection and try again.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [accessToken]);

  // Detect return from UPI apps (GPay / PhonePe / Paytm / BHIM / BharatPe)
  useEffect(() => {
    const targetId = checkout?.orderId;
    if (!targetId || checkout?.status !== 'PAYMENT_PENDING') return;
    function handleReturn() {
      if (document.visibilityState === 'visible' && readLaunchedFlag(targetId!)) {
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
  }, [checkout?.orderId, checkout?.status]);

  // Guarded auto-expiry when 30-minute window ends
  useEffect(() => {
    if (!checkout || !activeToken) return;
    if (
      checkout.status === 'PAYMENT_PENDING' &&
      countdown.expired &&
      checkout.expiresAtMs <= Date.now() &&
      expiryTriggeredRef.current !== checkout.orderId
    ) {
      expiryTriggeredRef.current = checkout.orderId;
      transitionCustomerCheckoutStatus({
        accessToken: activeToken,
        orderId: checkout.orderId,
        nextStatus: 'EXPIRED'
      })
        .then(() => {
          setCheckout((prev) => (prev ? { ...prev, status: 'EXPIRED' } : prev));
        })
        .catch(() => {
          expiryTriggeredRef.current = null;
        });
    }
  }, [checkout, activeToken, countdown.expired]);

  const bizProducts = useMemo(
    () => products.filter((p) => p.businessId === selectedBizId),
    [products, selectedBizId]
  );

  const activeBusiness = useMemo(() => {
    const targetId = checkout?.businessId || selectedBizId;
    return businesses.find((b) => b.id === targetId) || null;
  }, [businesses, checkout?.businessId, selectedBizId]);

  const selectedProduct = useMemo(
    () => bizProducts.find((p) => p.id === selectedProdId) || null,
    [bizProducts, selectedProdId]
  );

  const paymentDetails = useMemo(
    () => resolvePaymentDetails(activeBusiness, settings),
    [activeBusiness, settings]
  );

  // Determine full base amount (before EMI split or smart-decimal matching discount)
  const fullOriginalPaise = useMemo(() => {
    if (checkout) {
      return checkout.isEmi && checkout.emiTotalAmountPaise
        ? checkout.emiTotalAmountPaise
        : checkout.originalAmountPaise;
    }
    if (selectedProduct) return selectedProduct.originalAmountPaise;
    return parseRupeesToPaise(customAmount) || 49900;
  }, [checkout, selectedProduct, customAmount]);

  const isPhysicalProduct = useMemo(() => {
    return checkout
      ? checkout.productCategory === 'physical'
      : selectedProduct?.category === 'physical';
  }, [checkout, selectedProduct?.category]);

  const needsDeliveryStep = Boolean(isPhysicalProduct && !checkout && !deliveryConfirmed);

  // Strict COD rule: division must allow COD AND product must be physical with allowCod enabled
  const allowCodForOrder = useMemo(() => {
    const bizAllowsCod = activeBusiness?.allowCod !== false;
    if (!bizAllowsCod) return false;
    return checkout
      ? checkout.allowCod && checkout.productCategory === 'physical'
      : Boolean(selectedProduct && selectedProduct.category === 'physical' && selectedProduct.allowCod);
  }, [activeBusiness?.allowCod, checkout, selectedProduct]);

  // Strict EMI rule: non-physical course/subscription/service with EMI enabled by admin on division + product (or explicit EMI URL param)
  const emiPlan = useMemo(() => {
    if (checkout) {
      if (!checkout.isEmi || !checkout.emiTotalAmountPaise || !checkout.emiTotalInstallments) {
        return null;
      }
      return computeEmiPlan({
        totalPaise: checkout.emiTotalAmountPaise,
        installments: checkout.emiTotalInstallments,
        durationMonths: checkout.emiDurationMonths || 12,
        installmentNumber: checkout.emiInstallmentNumber || 1
      });
    }
    const bizAllowsEmi = Boolean(activeBusiness?.allowEmi);
    if (!bizAllowsEmi) return null;
    const isPhysical = selectedProduct?.category === 'physical';
    if (isPhysical) return null;
    const prodAllowsEmi = Boolean(selectedProduct?.allowEmi);
    if (!prodAllowsEmi && !emiParamConfig.enabled) return null;
    const installments = selectedProduct?.emiInstallments || emiParamConfig.installments || 3;
    const durationMonths = selectedProduct?.durationMonths || emiParamConfig.durationMonths || 12;
    return computeEmiPlan({
      totalPaise: fullOriginalPaise,
      installments,
      durationMonths,
      installmentNumber: emiParamConfig.installmentNumber || 1
    });
  }, [checkout, activeBusiness?.allowEmi, selectedProduct, emiParamConfig, fullOriginalPaise]);

  const availableOptions = useMemo<Array<'upi' | 'bank' | 'emi' | 'cod'>>(() => {
    if (checkout) {
      if (checkout.isEmi) return ['emi'];
      if (checkout.paymentMethod === 'COD') return ['cod'];
      const opts: Array<'upi' | 'bank' | 'emi' | 'cod'> = [];
      if (activeBusiness?.allowUpi !== false) opts.push('upi');
      if (activeBusiness?.allowBankTransfer !== false) opts.push('bank');
      if (allowCodForOrder) opts.push('cod');
      return opts.length > 0 ? opts : ['upi'];
    }
    const opts: Array<'upi' | 'bank' | 'emi' | 'cod'> = [];
    const prodAllowsUpi = selectedProduct ? selectedProduct.allowUpi !== false : true;
    const prodAllowsBank = selectedProduct ? selectedProduct.allowBankTransfer !== false : true;
    if (activeBusiness?.allowUpi !== false && prodAllowsUpi) opts.push('upi');
    if (activeBusiness?.allowBankTransfer !== false && prodAllowsBank) opts.push('bank');
    if (emiPlan) opts.push('emi');
    if (allowCodForOrder) opts.push('cod');
    return opts.length > 0 ? opts : ['upi'];
  }, [
    checkout,
    activeBusiness?.allowUpi,
    activeBusiness?.allowBankTransfer,
    selectedProduct,
    emiPlan,
    allowCodForOrder
  ]);

  // Keep selected paymentView valid when division/product/options change
  useEffect(() => {
    if (!availableOptions.includes(paymentView)) {
      setPaymentView(availableOptions[0]);
    }
  }, [availableOptions, paymentView]);

  const isEmiSelected = paymentView === 'emi' && Boolean(emiPlan);
  const activePaymentRail: 'upi' | 'bank' = isEmiSelected
    ? emiPayRail
    : paymentView === 'bank'
      ? 'bank'
      : 'upi';

  const displayPayablePaise = useMemo(() => {
    if (checkout) return checkout.payableAmountPaise;
    if (isEmiSelected && emiPlan) return emiPlan.installmentPaise;
    return fullOriginalPaise;
  }, [checkout, isEmiSelected, emiPlan, fullOriginalPaise]);

  const displayTitle = checkout
    ? checkout.productName
    : selectedProduct
      ? selectedProduct.name
      : customTitle.trim() || 'Ayurveez Payment';
  const displayBizName = checkout?.businessName || activeBusiness?.name || 'AYURVEEZ PAY';
  const displayBrandColor = activeBusiness?.brandColor || checkout?.brandColor || '#0F5132';
  const theme = useMemo(() => buildCheckoutTheme(displayBrandColor), [displayBrandColor]);
  const displayLogoUrl = safeImageUrl(activeBusiness?.logoUrl);
  const displayProductImageUrl = !checkout
    ? normalizeProductImageUrl(selectedProduct?.imageUrl)
    : '';
  const displayInitials =
    activeBusiness?.logoInitials || getInitials(displayBizName, 'AP');

  const upiUri = useMemo(() => {
    return buildUpiPaymentUri({
      upiId: paymentDetails.upiId,
      payeeName: paymentDetails.payeeName,
      amountPaise: displayPayablePaise,
      orderNumber: checkout?.orderNumber || 'PREVIEW',
      note: isEmiSelected && emiPlan
        ? `${displayTitle} EMI ${emiPlan.installmentNumber}/${emiPlan.totalInstallments}`
        : displayTitle
    });
  }, [
    paymentDetails.upiId,
    paymentDetails.payeeName,
    displayPayablePaise,
    checkout?.orderNumber,
    displayTitle,
    isEmiSelected,
    emiPlan
  ]);

  // Crisp inline QR PNG data URL — never falls back to raw text
  useEffect(() => {
    let cancelled = false;
    setQrFailed(false);
    if (!upiUri) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiUri, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(`/api/qr?uri=${encodeURIComponent(upiUri)}&size=280&v=${qrRetryNonce}`);
      });
    return () => {
      cancelled = true;
    };
  }, [upiUri, qrRetryNonce]);

  const customQrUrl = safeImageUrl(paymentDetails.qrImageUrl);
  const finalQrSrc = customQrUrl || qrDataUrl;

  const appIntents = useMemo(() => buildAppIntentLinks(upiUri), [upiUri]);
  const bharatPeHref = useMemo(() => {
    const query = upiUri.includes('?') ? upiUri.split('?')[1] : '';
    return clientEnv.isAndroid
      ? `intent://pay?${query}#Intent;scheme=upi;package=com.bharatpe.app;end`
      : upiUri;
  }, [upiUri, clientEnv.isAndroid]);

  function copyValue(key: string, value: string) {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  function validateDeliveryAddress() {
    const cleanShipName = shippingName.trim();
    const cleanShipPhone = shippingPhone.trim();
    const cleanEmail = customerEmail.trim();
    const cleanAddress = shippingAddressLine.trim();
    const cleanLandmark = shippingLandmark.trim();
    const cleanPin = shippingPincode.replace(/\D/g, '');
    const cleanCity = shippingCity.trim();
    const cleanState = shippingState.trim();

    if (cleanShipName.length < 2) {
      setFeedback({ kind: 'error', text: 'Enter the recipient full name for delivery.' });
      return null;
    }
    if (!isValidWhatsappNumber(cleanShipPhone)) {
      setFeedback({ kind: 'error', text: 'Enter a valid 10-digit mobile / WhatsApp number for delivery updates.' });
      return null;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFeedback({ kind: 'error', text: 'Enter a valid email address or leave email blank.' });
      return null;
    }
    if (cleanAddress.length < 8) {
      setFeedback({ kind: 'error', text: 'Enter your complete house/flat number, street, and area.' });
      return null;
    }
    if (cleanPin.length !== 6) {
      setFeedback({ kind: 'error', text: 'Enter a valid 6-digit delivery pincode.' });
      return null;
    }
    if (cleanCity.length < 2) {
      setFeedback({ kind: 'error', text: 'Enter your delivery city or district.' });
      return null;
    }
    if (cleanState.length < 2) {
      setFeedback({ kind: 'error', text: 'Enter your delivery state.' });
      return null;
    }
    return {
      shippingName: cleanShipName,
      shippingPhone: cleanShipPhone,
      customerEmail: cleanEmail,
      shippingAddressLine: cleanAddress,
      shippingLandmark: cleanLandmark,
      shippingPincode: cleanPin,
      shippingCity: cleanCity,
      shippingState: cleanState
    };
  }

  function handleContinueFromDelivery(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const valid = validateDeliveryAddress();
    if (!valid) return;
    setCustomerName(valid.shippingName);
    setCustomerWhatsapp(valid.shippingPhone);
    setDeliveryConfirmed(true);
  }

  function validateInlineContact(): { name: string; whatsapp: string; email: string } | null {
    if (isPhysicalProduct && !checkout) {
      const addr = validateDeliveryAddress();
      if (!addr) {
        setDeliveryConfirmed(false);
        return null;
      }
      return {
        name: addr.shippingName,
        whatsapp: addr.shippingPhone,
        email: addr.customerEmail
      };
    }
    const cleanName = (customerName || checkout?.customerName || '').trim();
    if (cleanName.length < 2) {
      setFeedback({ kind: 'error', text: 'Enter your full name to proceed.' });
      return null;
    }
    // If order already exists and customer didn't edit whatsapp field, allow submitting directly
    if (!checkout || customerWhatsapp.trim()) {
      if (!isValidWhatsappNumber(customerWhatsapp)) {
        setFeedback({ kind: 'error', text: 'Enter a valid 10-digit WhatsApp number for payment updates.' });
        return null;
      }
    }
    const cleanEmail = customerEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFeedback({ kind: 'error', text: 'Enter a valid email address or leave email blank.' });
      return null;
    }
    return { name: cleanName, whatsapp: customerWhatsapp.trim(), email: cleanEmail };
  }

  async function ensureOrderReserved(
    preferredMethod: PayMethod
  ): Promise<{ doc: PublicCheckoutDoc; token: string } | null> {
    if (checkout && activeToken) {
      return { doc: checkout, token: activeToken };
    }
    const contact = validateInlineContact();
    if (!contact) return null;
    let deliveryPayload:
      | {
          shippingName: string;
          shippingPhone: string;
          shippingAddressLine: string;
          shippingLandmark?: string;
          shippingPincode: string;
          shippingCity: string;
          shippingState: string;
        }
      | undefined;
    if (isPhysicalProduct) {
      const validAddr = validateDeliveryAddress();
      if (!validAddr) {
        setDeliveryConfirmed(false);
        return null;
      }
      deliveryPayload = {
        shippingName: validAddr.shippingName,
        shippingPhone: validAddr.shippingPhone,
        shippingAddressLine: validAddr.shippingAddressLine,
        shippingLandmark: validAddr.shippingLandmark || undefined,
        shippingPincode: validAddr.shippingPincode,
        shippingCity: validAddr.shippingCity,
        shippingState: validAddr.shippingState
      };
    }
    if (!activeBusiness) {
      setFeedback({ kind: 'error', text: 'No active business division is configured yet.' });
      return null;
    }
    const basePaise = selectedProduct
      ? selectedProduct.originalAmountPaise
      : parseRupeesToPaise(customAmount);
    if (!basePaise) {
      setFeedback({ kind: 'error', text: 'Enter a valid payment amount between ₹1 and ₹5,00,000.' });
      return null;
    }
    const useEmi = preferredMethod !== 'COD' && isEmiSelected && Boolean(emiPlan);
    const originalPaise = useEmi && emiPlan ? emiPlan.installmentPaise : basePaise;
    const productCategory: ProductCategory = selectedProduct ? selectedProduct.category : 'service';
    const hasCharges = Boolean(
      selectedProduct?.totalChargesPaise && selectedProduct.totalChargesPaise > 0
    );
    const chargesSummary = hasCharges && selectedProduct?.charges?.length
      ? selectedProduct.charges
          .map((c) => `${c.label} (${formatPaiseCompact(c.amountPaise)})`)
          .join(' + ')
          .slice(0, 300)
      : undefined;
    const allowCod = Boolean(
      activeBusiness?.allowCod !== false &&
        selectedProduct &&
        productCategory === 'physical' &&
        selectedProduct.allowCod
    );
    const safeMethod: PayMethod = preferredMethod === 'COD' && !allowCod ? 'UPI_QR' : preferredMethod;

    await checkCheckoutRateLimit('checkout_create');
    const created = await createSmartDecimalOrder({
      business: activeBusiness,
      productId: selectedProduct?.id,
      productName: selectedProduct ? selectedProduct.name : customTitle.trim() || 'Ayurveez Payment',
      productCategory,
      originalAmountPaise: originalPaise,
      baseAmountPaise: hasCharges ? selectedProduct?.baseAmountPaise : undefined,
      totalChargesPaise: hasCharges ? selectedProduct?.totalChargesPaise : undefined,
      chargesSummary,
      allowCod,
      paymentMethod: safeMethod,
      customerName: contact.name,
      customerWhatsapp: contact.whatsapp,
      customerEmail: contact.email || undefined,
      deliveryAddress: deliveryPayload,
      expectedDelivery: productCategory === 'physical' ? '5–7 business days' : undefined,
      isEmi: useEmi,
      emiInstallmentNumber: useEmi && emiPlan ? emiPlan.installmentNumber : undefined,
      emiTotalInstallments: useEmi && emiPlan ? emiPlan.totalInstallments : undefined,
      emiDurationMonths: useEmi && emiPlan ? emiPlan.durationMonths : undefined,
      emiAccessMonths: useEmi && emiPlan ? emiPlan.accessMonths : undefined,
      emiTotalAmountPaise: useEmi && emiPlan ? emiPlan.totalAmountPaise : undefined
    });
    setCheckout(created.publicCheckout);
    setActiveToken(created.accessToken);
    // Seamlessly update URL to the unique order reference without leaving the card
    if (window.location.pathname !== `/pay/${created.accessToken}`) {
      window.history.replaceState({}, '', `/pay/${created.accessToken}`);
    }
    return { doc: created.publicCheckout, token: created.accessToken };
  }

  async function handleLaunchUpiApp(appId: string, label: string, buildHref: (uri: string) => string) {
    setFeedback(null);
    setBusyAction(appId);
    try {
      const reserved = await ensureOrderReserved('UPI_INTENT');
      if (!reserved) return;
      const lockedUri = buildUpiPaymentUri({
        upiId: paymentDetails.upiId,
        payeeName: paymentDetails.payeeName,
        amountPaise: reserved.doc.payableAmountPaise,
        orderNumber: reserved.doc.orderNumber,
        note: reserved.doc.productName
      });
      writeLaunchedFlag(reserved.doc.orderId);
      setUpiAppLaunched(true);
      setReturnedFromApp(false);
      logPaymentAttemptEvent({
        orderId: reserved.doc.orderId,
        accessToken: reserved.token,
        method: 'UPI_INTENT',
        event: `upi_app_launch_${appId}`,
        note: `Customer tapped ${label} UPI link.`
      });
      window.location.href = buildHref(lockedUri);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : `Unable to open ${label}.`
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleIHavePaid(e?: FormEvent) {
    e?.preventDefault();
    setFeedback(null);
    const contact = validateInlineContact();
    if (!contact) return;
    setBusyAction('submit');
    try {
      const method: PayMethod =
        activePaymentRail === 'bank'
          ? 'BANK_TRANSFER'
          : upiAppLaunched
            ? 'UPI_INTENT'
            : 'UPI_QR';
      const reserved = await ensureOrderReserved(method);
      if (!reserved) return;
      await checkCheckoutRateLimit('submit_paid', `${reserved.doc.orderId}:paid`);
      const updated = await submitCustomerPaymentPending({
        accessToken: reserved.token,
        orderId: reserved.doc.orderId,
        payableAmountPaise: reserved.doc.payableAmountPaise,
        method,
        customerUtr: utrInput,
        customerName: contact.name,
        customerWhatsapp: contact.whatsapp || undefined,
        customerEmail: contact.email || undefined
      });
      setCheckout(updated);
      setReturnedFromApp(false);
      void dispatchCustomerWebhookEvent({
        accessToken: reserved.token,
        event: 'PAYMENT_VERIFICATION_PENDING'
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit payment confirmation. Please try again.'
      });
    } finally {
      setBusyAction(null);
    }
  }

  // Live 6-digit Indian pincode lookup (auto-fills City/District & State)
  useEffect(() => {
    const cleanPin = shippingPincode.replace(/\D/g, '');
    if (cleanPin.length !== 6) {
      lastLookedUpPinRef.current = '';
      if (pinLookupNote) setPinLookupNote(null);
      return;
    }
    if (lastLookedUpPinRef.current === cleanPin) return;
    lastLookedUpPinRef.current = cleanPin;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5500);
    setPinLookupLoading(true);
    setPinLookupNote(null);

    fetch(`https://api.postalpincode.in/pincode/${cleanPin}`, {
      signal: controller.signal
    })
      .then((res) => res.json())
      .then((json: unknown) => {
        const first = Array.isArray(json) ? (json[0] as { Status?: string; PostOffice?: Array<{ Name?: string; District?: string; Block?: string; Division?: string; State?: string }> }) : null;
        if (first?.Status === 'Success' && Array.isArray(first.PostOffice) && first.PostOffice.length > 0) {
          const po = first.PostOffice[0];
          const detectedCity = (po.District || po.Block || po.Division || '').trim();
          const detectedState = (po.State || '').trim();
          if (detectedCity) setShippingCity(detectedCity);
          if (detectedState) setShippingState(detectedState);
          setPinLookupNote({
            kind: 'ok',
            text: `${po.Name ? `${po.Name}, ` : ''}${detectedCity}${detectedState ? `, ${detectedState}` : ''}`
          });
        } else {
          setPinLookupNote({
            kind: 'err',
            text: 'Pincode not found automatically. Please enter City & State below.'
          });
        }
      })
      .catch(() => {
        setPinLookupNote({
          kind: 'err',
          text: 'Could not auto-fetch city/state. Please enter them manually.'
        });
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        setPinLookupLoading(false);
      });

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [shippingPincode]);

  // 30-second auto-redirect timer after COD order is placed
  useEffect(() => {
    const isCodPlaced =
      checkout?.paymentMethod === 'COD' && checkout?.status === 'PAYMENT_VERIFICATION_PENDING';
    if (!isCodPlaced || codRedirectSecs === null || codRedirectPaused) return;
    if (codRedirectSecs <= 0) {
      navigateBackAfterCancel();
      return;
    }
    const timer = window.setTimeout(() => {
      setCodRedirectSecs((s) => (s === null ? null : Math.max(0, s - 1)));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [checkout?.paymentMethod, checkout?.status, codRedirectSecs, codRedirectPaused]);

  function handleRequestCodConfirm() {
    setFeedback(null);
    if (!allowCodForOrder) return;
    const valid = validateDeliveryAddress();
    if (!valid) {
      setDeliveryConfirmed(false);
      return;
    }
    setCodConfirmOpen(true);
  }

  async function handleSelectCod() {
    setFeedback(null);
    if (!allowCodForOrder) return;
    const valid = validateDeliveryAddress();
    if (!valid) {
      setCodConfirmOpen(false);
      setDeliveryConfirmed(false);
      return;
    }
    if (!activeBusiness) {
      setCodConfirmOpen(false);
      setFeedback({ kind: 'error', text: 'No active business division is configured yet.' });
      return;
    }
    const basePaise = selectedProduct
      ? selectedProduct.originalAmountPaise
      : parseRupeesToPaise(customAmount);
    if (!basePaise) {
      setCodConfirmOpen(false);
      setFeedback({ kind: 'error', text: 'Enter a valid payment amount between ₹1 and ₹5,00,000.' });
      return;
    }
    const hasCharges = Boolean(
      selectedProduct?.totalChargesPaise && selectedProduct.totalChargesPaise > 0
    );
    const chargesSummary =
      hasCharges && selectedProduct?.charges?.length
        ? selectedProduct.charges
            .map((c) => `${c.label} (${formatPaiseCompact(c.amountPaise)})`)
            .join(' + ')
            .slice(0, 300)
        : undefined;

    setBusyAction('cod');
    try {
      // If user previously tapped an online UPI app before switching to COD, cancel that pending reservation cleanly
      if (checkout && activeToken && checkout.status === 'PAYMENT_PENDING' && checkout.paymentMethod !== 'COD') {
        try {
          await transitionCustomerCheckoutStatus({
            accessToken: activeToken,
            orderId: checkout.orderId,
            nextStatus: 'CANCELLED'
          });
        } catch {
          // Non-blocking cleanup
        }
      }
      await checkCheckoutRateLimit('checkout_create');
      const created = await createSmartDecimalOrder({
        business: activeBusiness,
        productId: selectedProduct?.id,
        productName: selectedProduct ? selectedProduct.name : customTitle.trim() || 'Ayurveez Order',
        productCategory: 'physical',
        originalAmountPaise: basePaise,
        baseAmountPaise: hasCharges ? selectedProduct?.baseAmountPaise : undefined,
        totalChargesPaise: hasCharges ? selectedProduct?.totalChargesPaise : undefined,
        chargesSummary,
        allowCod: true,
        paymentMethod: 'COD',
        customerName: valid.shippingName,
        customerWhatsapp: valid.shippingPhone,
        customerEmail: valid.customerEmail || undefined,
        expectedDelivery: '5–7 business days',
        deliveryAddress: {
          shippingName: valid.shippingName,
          shippingPhone: valid.shippingPhone,
          shippingAddressLine: valid.shippingAddressLine,
          shippingLandmark: valid.shippingLandmark || undefined,
          shippingPincode: valid.shippingPincode,
          shippingCity: valid.shippingCity,
          shippingState: valid.shippingState
        }
      });
      setPlacedAddressSnapshot(
        [
          valid.shippingName,
          valid.shippingAddressLine,
          valid.shippingLandmark ? `Landmark: ${valid.shippingLandmark}` : '',
          `${valid.shippingCity}, ${valid.shippingState} - ${valid.shippingPincode}`,
          `Phone: ${valid.shippingPhone}`
        ]
          .filter(Boolean)
          .join(', ')
      );
      setCodConfirmOpen(false);
      setCheckout(created.publicCheckout);
      setActiveToken(created.accessToken);
      setCodRedirectPaused(false);
      setCodRedirectSecs(30);
      if (window.location.pathname !== `/pay/${created.accessToken}`) {
        window.history.replaceState({}, '', `/pay/${created.accessToken}`);
      }
      void dispatchCustomerWebhookEvent({
        accessToken: created.accessToken,
        event: 'PAYMENT_VERIFICATION_PENDING'
      });
    } catch (err) {
      setCodConfirmOpen(false);
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to place Cash on Delivery order.'
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelCheckout() {
    if (!checkout || !activeToken || busyAction) return;
    setBusyAction('cancel');
    try {
      await transitionCustomerCheckoutStatus({
        accessToken: activeToken,
        orderId: checkout.orderId,
        nextStatus: 'CANCELLED'
      });
      setCheckout((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
      void dispatchCustomerWebhookEvent({
        accessToken: activeToken,
        event: 'CANCELLED'
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to cancel checkout.' });
    } finally {
      setBusyAction(null);
    }
  }

  function navigateToReturnTarget(targetUrl: string): boolean {
    const safe = sanitizeReturnUrl(targetUrl);
    if (!safe) return false;
    try {
      const parsed = new URL(safe);
      if (isNonMerchantReferrerHost(parsed.hostname)) {
        return false;
      }
      if (parsed.origin === window.location.origin) {
        if (parsed.pathname === '/' || parsed.pathname === '') {
          onNavigateHome();
          return true;
        }
        window.location.assign(`${parsed.pathname}${parsed.search}${parsed.hash}`);
        return true;
      }
      // In an embedded preview iframe, assigning an external URL to the iframe can be
      // blocked by X-Frame-Options/CSP and display a blank page. Try top navigation only
      // for explicit user-initiated redirects; otherwise fall back to homepage.
      if (isEmbeddedFrame()) {
        try {
          if (window.top) {
            window.top.location.assign(safe);
            return true;
          }
        } catch {
          return false;
        }
        return false;
      }
      window.location.assign(safe);
      return true;
    } catch {
      return false;
    }
  }

  function navigateBackAfterCancel() {
    // 1. Check explicit returnUrl/redirect query param on current URL
    const params = new URLSearchParams(window.location.search);
    const paramReturn = sanitizeReturnUrl(
      params.get('returnUrl') || params.get('redirect') || params.get('backUrl')
    );
    if (paramReturn) {
      clearStoredReturnUrl();
      if (navigateToReturnTarget(paramReturn)) return;
    }

    // 2. Check stored return URL (saved on initial /checkout load before replaceState)
    const storedReturn = readStoredReturnUrl();
    if (storedReturn) {
      clearStoredReturnUrl();
      if (navigateToReturnTarget(storedReturn)) return;
    }

    // 3. Check live external merchant referrer (strictly skipped inside iframes / internal visits)
    const safeReferrer = getSafeExternalMerchantReferrer();
    if (safeReferrer && navigateToReturnTarget(safeReferrer)) {
      return;
    }

    // 4. Default: return cleanly to Ayurveez Pay homepage
    onNavigateHome();
  }

  function handleBackButtonClick() {
    if (isActivePaymentState) {
      setCancelConfirmOpen(true);
    } else {
      navigateBackAfterCancel();
    }
  }

  async function handleConfirmCancelAndBack() {
    if (checkout && activeToken && (checkout.status === 'PAYMENT_PENDING' || checkout.status === 'CREATED')) {
      setBusyAction('cancel');
      try {
        await transitionCustomerCheckoutStatus({
          accessToken: activeToken,
          orderId: checkout.orderId,
          nextStatus: 'CANCELLED'
        });
        setCheckout((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
        void dispatchCustomerWebhookEvent({
          accessToken: activeToken,
          event: 'CANCELLED'
        });
      } catch (err) {
        setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to cancel checkout.' });
        setBusyAction(null);
        setCancelConfirmOpen(false);
        return;
      } finally {
        setBusyAction(null);
      }
    }
    setCancelConfirmOpen(false);
    navigateBackAfterCancel();
  }

  const submittedElapsedHours = checkout?.submittedAt
    ? (Date.now() - new Date(checkout.submittedAt).getTime()) / 3_600_000
    : 0;
  const overdueSixHours = submittedElapsedHours >= 6;

  const supportWhatsappUrl = checkout
    ? buildSupportWhatsappUrl({
        supportWhatsapp: settings?.supportWhatsapp || paymentDetails.supportPhone,
        orderNumber: checkout.orderNumber,
        payableAmountPaise: checkout.payableAmountPaise,
        paymentDateIso: checkout.submittedAt || checkout.createdAt,
        productName: checkout.productName,
        businessName: checkout.businessName
      })
    : `https://wa.me/91${paymentDetails.supportPhone}`;

  const upiApps = [
    {
      id: 'gpay',
      label: 'GPay',
      mark: <GPayMark />,
      buildHref: (uri: string) =>
        clientEnv.isAndroid
          ? buildAppIntentLinks(uri).android.gpay
          : buildAppIntentLinks(uri).ios.gpay
    },
    {
      id: 'phonepe',
      label: 'PhonePe',
      mark: <PhonePeMark />,
      buildHref: (uri: string) =>
        clientEnv.isAndroid
          ? buildAppIntentLinks(uri).android.phonepe
          : buildAppIntentLinks(uri).ios.phonepe
    },
    {
      id: 'paytm',
      label: 'Paytm',
      mark: <PaytmMark />,
      buildHref: (uri: string) =>
        clientEnv.isAndroid
          ? buildAppIntentLinks(uri).android.paytm
          : buildAppIntentLinks(uri).ios.paytm
    },
    {
      id: 'bhim',
      label: 'BHIM',
      mark: <BhimMark />,
      buildHref: (uri: string) =>
        clientEnv.isAndroid
          ? buildAppIntentLinks(uri).android.bhim
          : buildAppIntentLinks(uri).ios.bhim
    },
    {
      id: 'bharatpe',
      label: 'BharatPe',
      mark: <BharatPeMark />,
      buildHref: (uri: string) => {
        const q = uri.includes('?') ? uri.split('?')[1] : '';
        return clientEnv.isAndroid
          ? `intent://pay?${q}#Intent;scheme=upi;package=com.bharatpe.app;end`
          : uri;
      }
    }
  ];

  const isActivePaymentState =
    !checkout || checkout.status === 'PAYMENT_PENDING' || checkout.status === 'CREATED';

  const hasBankDetails = Boolean(paymentDetails.bankAccountNumber && paymentDetails.bankIfsc);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F1F4F7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xl">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#0F5132]/20 border-t-[#0F5132]" />
          <p className="mt-3 text-sm font-medium text-slate-600">Loading secure checkout…</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F1F4F7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xl">
          <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Checkout Unavailable</h2>
          <p className="mt-1.5 text-sm text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={() => onNavigateToToken('')}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26]"
          >
            <ArrowLeft className="h-4 w-4" />
            Open New Checkout
          </button>
        </div>
      </div>
    );
  }

  if (outOfStockProduct) {
    const outImg = normalizeProductImageUrl(outOfStockProduct.imageUrl);
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F1F4F7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xl">
          {outImg ? (
            <img
              src={outImg}
              alt={outOfStockProduct.name}
              className="mx-auto h-24 w-24 rounded-xl border border-slate-200 object-cover grayscale opacity-75"
            />
          ) : (
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <Package className="h-7 w-7" />
            </div>
          )}
          <span className="mt-4 inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-rose-700">
            Out of Stock
          </span>
          <h2 className="mt-2.5 font-display text-lg font-bold text-slate-900">
            {outOfStockProduct.name}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            This item is currently unavailable for ordering. Please check back later or return to the store.
          </p>
          <button
            type="button"
            onClick={navigateBackAfterCancel}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3E26]"
          >
            <ArrowLeft className="h-4 w-4" />
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-stretch justify-center bg-white p-0 sm:items-center sm:bg-[#F1F4F7] sm:p-4">
      <div className="print-surface mx-auto flex min-h-dvh w-full max-w-[880px] flex-col overflow-hidden bg-white sm:min-h-0 sm:rounded-2xl sm:border sm:border-slate-200/90 sm:shadow-2xl md:grid md:max-h-[calc(100dvh-2rem)] md:grid-cols-[285px_1fr]">
        {/* Official Sleek Checkout Sidebar Rail (Compact Mobile Bar + Left Desktop Rail) */}
        <aside
          className="no-print flex flex-col justify-between px-4 py-3.5 text-white sm:px-5 sm:py-4 md:p-6"
          style={{ backgroundColor: theme.railBg }}
        >
          <div>
            <div className="flex items-center justify-between gap-3 md:block">
              <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/15 font-display text-sm font-bold text-white ring-1 ring-white/25"
                  style={displayLogoUrl ? { backgroundColor: '#FFFFFF' } : { backgroundColor: displayBrandColor }}
                >
                  {displayLogoUrl ? (
                    <img
                      src={displayLogoUrl}
                      alt={displayBizName}
                      className="h-full w-full object-contain p-0.5"
                    />
                  ) : (
                    displayInitials
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-semibold leading-tight text-white">
                    {displayBizName}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-100/80">
                    <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-300 md:h-3.5 md:w-3.5" />
                    <span className="truncate">Ayurveez Pay Verified</span>
                  </p>
                </div>
              </div>

              {/* Mobile right-aligned amount + countdown */}
              <div className="flex shrink-0 items-center gap-2 md:hidden">
                <div className="text-right">
                  <p className="font-display text-lg font-semibold leading-none tracking-tight text-white tabular-nums">
                    {formatPaise(displayPayablePaise)}
                  </p>
                  {checkout && checkout.status === 'PAYMENT_PENDING' && (
                    <p className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] font-medium text-emerald-200 tabular-nums">
                      <Clock className="h-2.5 w-2.5" />
                      {countdown.label}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile compact order strip (permanent merchant & product/service text) */}
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-emerald-100/80 md:hidden">
              <span className="truncate font-medium text-white/95">
                {displayTitle}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-emerald-200/80">
                {checkout ? checkout.orderNumber : paymentDetails.upiId}
              </span>
            </div>

            {/* Desktop Price Summary Card (permanent merchant & product/service name — no dropdown or custom amount) */}
            <div className="mt-5 hidden rounded-xl bg-white/10 p-4 ring-1 ring-white/15 md:block">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-emerald-100/75">
                  Paying For
                </span>
              </div>
              <div className="mt-1.5 flex items-start gap-2.5">
                {displayProductImageUrl && (
                  <img
                    src={displayProductImageUrl}
                    alt={displayTitle}
                    className="h-10 w-10 rounded-lg object-cover ring-1 ring-white/25 bg-white/10 shrink-0"
                  />
                )}
                <p className="text-sm font-semibold leading-snug text-white break-words">
                  {displayTitle}
                </p>
              </div>
              <p className="mt-2.5 font-display text-[30px] font-semibold leading-none tracking-tight text-white tabular-nums">
                {formatPaise(displayPayablePaise)}
              </p>
              <p className="mt-1.5 truncate text-[11px] text-emerald-100/75">
                Merchant: <span className="font-semibold text-white">{displayBizName}</span>
              </p>

              {isEmiSelected && emiPlan && (
                <div className="mt-2 rounded-lg bg-white/12 px-2.5 py-1.5 text-[11px] text-white/95">
                  <div className="font-semibold">
                    EMI {emiPlan.installmentNumber} of {emiPlan.totalInstallments} · {emiPlan.accessMonths} mo access
                  </div>
                  <div className="text-[10px] text-emerald-100/80">
                    Total price {formatPaiseCompact(emiPlan.totalAmountPaise)} ({emiPlan.durationMonths} months)
                  </div>
                </div>
              )}

              {(() => {
                const railBase = checkout
                  ? checkout.baseAmountPaise
                  : selectedProduct?.baseAmountPaise;
                const railCharges = checkout
                  ? checkout.totalChargesPaise
                  : selectedProduct?.totalChargesPaise;
                const railSummary = checkout
                  ? checkout.chargesSummary
                  : selectedProduct?.charges
                      ?.map((c) => `${c.label} (${formatPaiseCompact(c.amountPaise)})`)
                      .join(' + ');
                if (!railCharges || railCharges <= 0 || !railBase) return null;
                return (
                  <div className="mt-2.5 space-y-1 border-t border-white/10 pt-2 text-[11px]">
                    <div className="flex justify-between text-emerald-100/80">
                      <span>Base MRP</span>
                      <span className="font-mono tabular-nums">{formatPaiseCompact(railBase)}</span>
                    </div>
                    <div className="flex justify-between text-amber-200/95">
                      <span>Extra Charges</span>
                      <span className="font-mono tabular-nums">+{formatPaiseCompact(railCharges)}</span>
                    </div>
                    {railSummary && (
                      <div className="text-[10px] leading-snug text-white/70">{railSummary}</div>
                    )}
                  </div>
                );
              })()}

              {checkout && checkout.discountPaise > 0 && (
                <div className="mt-2.5 space-y-1 border-t border-white/10 pt-2 text-[11px]">
                  <div className="flex justify-between text-emerald-100/75">
                    <span>{checkout.isEmi ? 'EMI Original' : 'Original'}</span>
                    <span className="font-mono tabular-nums">{formatPaise(checkout.originalAmountPaise)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-300">
                    <span>Matching Discount</span>
                    <span className="font-mono tabular-nums">−{formatPaise(checkout.discountPaise)}</span>
                  </div>
                </div>
              )}
              {!checkout && (
                <p className="mt-2.5 border-t border-white/10 pt-2 text-[11px] leading-snug text-emerald-200/90">
                  {paymentView === 'cod'
                    ? 'Pay in cash when your physical order arrives at your doorstep.'
                    : 'A small unique discount (−₹0.01 to −₹0.99) applies automatically to match your bank credit.'}
                </p>
              )}
            </div>

            {/* LEFT-SIDE PAYMENT OPTIONS SELECTOR (Desktop vertical list + Mobile horizontal tabs) */}
            {isActivePaymentState && needsDeliveryStep && (
              <div className="mt-3 md:mt-4 rounded-xl bg-white/10 border border-white/15 p-3 text-xs text-white">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200">
                  Step 1 of 2
                </div>
                <div className="mt-0.5 font-semibold">Add Delivery Details</div>
                <p className="mt-1 text-[11px] leading-snug text-white/75">
                  Expected delivery within <strong>5 to 7 business days</strong>. Next you will choose UPI, Bank Transfer{allowCodForOrder ? ' or Cash on Delivery' : ''}.
                </p>
              </div>
            )}
            {isActivePaymentState && !needsDeliveryStep && (
              <div className="mt-3 md:mt-4">
                <p className="mb-1.5 hidden text-[10px] font-semibold uppercase tracking-wider text-white/60 md:block">
                  {isPhysicalProduct ? 'Step 2 of 2 · Payment Options' : 'Payment Options'}
                </p>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5 md:flex-col md:gap-1.5 md:overflow-visible md:pb-0">
                  {availableOptions.map((opt) => {
                    const active = paymentView === opt;
                    const meta =
                      opt === 'upi'
                        ? {
                            label: 'UPI / QR',
                            sub: 'GPay, PhonePe, Paytm',
                            icon: <QrCode className="h-4 w-4 shrink-0" />
                          }
                        : opt === 'bank'
                          ? {
                              label: 'Bank Transfer',
                              sub: 'NEFT / IMPS / RTGS',
                              icon: <Building2 className="h-4 w-4 shrink-0" />
                            }
                          : opt === 'emi'
                            ? {
                                label: emiPlan ? `EMI (${emiPlan.totalInstallments} Parts)` : 'Pay in EMI',
                                sub: emiPlan
                                  ? `${formatPaiseCompact(emiPlan.installmentPaise)} · ${emiPlan.accessMonths} mo access`
                                  : 'Split installment plan',
                                icon: <CalendarClock className="h-4 w-4 shrink-0" />
                              }
                            : {
                                label: 'Cash on Delivery',
                                sub: 'Pay at doorstep',
                                icon: <Truck className="h-4 w-4 shrink-0" />
                              };
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setPaymentView(opt)}
                        className={`flex shrink-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all md:w-full ${
                          active
                            ? 'border-white bg-white text-slate-900 shadow-sm'
                            : 'border-white/15 bg-white/8 text-white hover:bg-white/15'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className={active ? 'text-slate-900' : 'text-emerald-200'}>
                            {meta.icon}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold leading-tight">
                              {meta.label}
                            </span>
                            <span
                              className={`hidden truncate text-[10px] leading-tight md:block ${
                                active ? 'text-slate-500' : 'text-white/65'
                              }`}
                            >
                              {meta.sub}
                            </span>
                          </span>
                        </span>
                        <ChevronRight
                          className={`hidden h-3.5 w-3.5 shrink-0 md:block ${
                            active ? 'text-slate-900' : 'text-white/40'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop Order Metadata */}
            <dl className="mt-3 hidden space-y-1.5 border-t border-white/10 pt-3 text-xs md:block">
              {checkout && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-emerald-100/65">Order Ref</dt>
                  <dd className="font-mono text-[11px] text-white tabular-nums">{checkout.orderNumber}</dd>
                </div>
              )}
              {checkout && checkout.status === 'PAYMENT_PENDING' && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-emerald-100/65">Expires In</dt>
                  <dd className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-white tabular-nums">
                    <Clock className="h-3 w-3 text-emerald-300" />
                    {countdown.label}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* Desktop Trust Footer */}
          <div className="mt-3 hidden border-t border-white/10 pt-3 text-[11px] text-emerald-100/70 md:block">
            <p className="flex items-center gap-1.5 font-medium text-emerald-100/90">
              <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
              Direct Bank-to-Bank Checkout
            </p>
            <p className="mt-0.5 truncate text-emerald-100/70">{paymentDetails.supportEmail}</p>
          </div>
        </aside>

        {/* Right / Main Payment Options Panel */}
        <section className="flex min-w-0 flex-1 flex-col bg-white md:overflow-y-auto">
          {/* Panel Top Bar with Back Arrow */}
          <div className="no-print flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5 sm:px-5 sm:py-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={handleBackButtonClick}
                aria-label="Go back"
                title="Back"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <h2 className="truncate text-[13px] font-semibold text-slate-900 sm:text-sm">
                {!isActivePaymentState
                  ? checkout?.paymentMethod === 'COD' && checkout?.status === 'PAYMENT_VERIFICATION_PENDING'
                    ? 'Order Confirmed'
                    : 'Payment Status'
                  : needsDeliveryStep
                    ? 'Delivery Details'
                    : paymentView === 'upi'
                      ? 'Pay via UPI / QR'
                      : paymentView === 'bank'
                        ? 'Bank Transfer (NEFT / IMPS / RTGS)'
                        : paymentView === 'emi'
                          ? `Pay via EMI (${emiPlan?.totalInstallments || 3} Installments)`
                          : 'Cash on Delivery'}
              </h2>
            </div>
            {isActivePaymentState && (
              <span className="hidden shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums sm:inline">
                {formatPaise(displayPayablePaise)}
              </span>
            )}
          </div>

          <div className="flex-1 px-4 py-3.5 sm:px-5 sm:py-4">
            {/* ---------- VERIFIED RECEIPT ---------- */}
            {checkout?.status === 'VERIFIED' && (
              <div className="space-y-4 py-3">
                <div className="text-center">
                  <CheckCircle2 className="mx-auto h-11 w-11 text-[#15803D]" />
                  <h3 className="mt-2.5 font-display text-xl font-semibold text-slate-900">Payment Verified</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Confirmed against bank records · Ref{' '}
                    <span className="font-mono font-semibold text-slate-800">{checkout.orderNumber}</span>
                  </p>
                </div>
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 mb-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                      Paid For
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">
                      {checkout.productName}
                    </div>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Business</span>
                    <span className="font-medium text-slate-900">{checkout.businessName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Customer</span>
                    <span className="text-slate-900">{checkout.customerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Payment Method</span>
                    <span className="text-slate-800">{methodLabel(checkout.paymentMethod)}</span>
                  </div>
                  {checkout.totalChargesPaise && checkout.totalChargesPaise > 0 && checkout.baseAmountPaise && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Base MRP</span>
                        <span className="font-mono text-slate-800 tabular-nums">
                          {formatPaiseCompact(checkout.baseAmountPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          Charges{checkout.chargesSummary ? ` (${checkout.chargesSummary})` : ''}
                        </span>
                        <span className="font-mono text-slate-800 tabular-nums">
                          +{formatPaiseCompact(checkout.totalChargesPaise)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Amount Verified</span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      {formatPaise(checkout.payableAmountPaise)}
                    </span>
                  </div>
                  {checkout.isEmi && checkout.emiTotalInstallments && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">EMI Installment</span>
                        <span className="font-semibold text-indigo-700">
                          {checkout.emiInstallmentNumber || 1} of {checkout.emiTotalInstallments} (Total{' '}
                          {formatPaiseCompact(checkout.emiTotalAmountPaise || checkout.originalAmountPaise)})
                        </span>
                      </div>
                      {checkout.emiAccessUntil && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Access Valid Until</span>
                          <span className="font-semibold text-slate-900">
                            {new Date(checkout.emiAccessUntil).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric'
                            })}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Verified On</span>
                    <span className="text-slate-800">{formatTimestamp(checkout.verifiedAt)}</span>
                  </div>
                </div>
                <div className="no-print flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadReceiptPng({
                        orderNumber: checkout.orderNumber,
                        businessName: checkout.businessName,
                        productName: checkout.productName,
                        customerName: checkout.customerName,
                        paymentMethod: checkout.paymentMethod,
                        originalAmountPaise: checkout.originalAmountPaise,
                        discountPaise: checkout.discountPaise,
                        payableAmountPaise: checkout.payableAmountPaise,
                        verifiedAt: checkout.verifiedAt,
                        bankUtr: checkout.customerUtr
                      })
                    }
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F5132] text-xs font-semibold text-white hover:bg-[#0B3E26]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToToken('')}
                    className="h-9 flex-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    New Payment
                  </button>
                </div>
              </div>
            )}

            {/* ---------- COD ORDER PLACED CONFIRMATION (Animated Tick + 30s Auto-Redirect) ---------- */}
            {checkout?.status === 'PAYMENT_VERIFICATION_PENDING' && checkout.paymentMethod === 'COD' && (
              <div className="space-y-4 py-3 text-center">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-50 ring-1 ring-emerald-200 order-tick-pop">
                  <svg
                    viewBox="0 0 52 52"
                    className="h-14 w-14 text-emerald-600"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      cx="26"
                      cy="26"
                      r="24"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      className="order-tick-circle"
                    />
                    <path
                      d="M15 27.5L22.5 34.5L37.5 18.5"
                      stroke="currentColor"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="order-tick-check"
                    />
                  </svg>
                </div>

                <div>
                  <h3 className="font-display text-xl font-bold text-slate-900">
                    Order Placed Successfully!
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Thank you, <strong>{checkout.customerName}</strong>. Your Cash on Delivery order is confirmed and saved.
                  </p>
                </div>

                {/* Order ID + Key Summary */}
                <div className="mx-auto max-w-md space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Order ID
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900">
                        {checkout.orderNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('codOrderId', checkout.orderNumber)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'codOrderId' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Product</span>
                    <span className="font-semibold text-slate-900 text-right">{checkout.productName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Payable on Delivery</span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      {formatPaise(checkout.payableAmountPaise)} (COD)
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 text-emerald-900">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      Expected Delivery
                    </span>
                    <span className="font-semibold">
                      {checkout.expectedDelivery || 'Within 5 to 7 business days'}
                    </span>
                  </div>
                  {(placedAddressSnapshot || checkout.shippingCity || checkout.shippingPincode) && (
                    <div className="pt-1 text-[11px] text-slate-700">
                      <div className="flex items-center gap-1 font-semibold text-slate-800">
                        <MapPin className="h-3.5 w-3.5 text-slate-500" />
                        Delivery Address
                      </div>
                      <p className="mt-0.5 leading-relaxed text-slate-600">
                        {placedAddressSnapshot ||
                          [checkout.shippingCity, checkout.shippingState, checkout.shippingPincode]
                            .filter(Boolean)
                            .join(', ')}
                      </p>
                    </div>
                  )}
                </div>

                {/* 30-Second Auto-Redirect Countdown Bar */}
                {codRedirectSecs !== null && (
                  <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700">
                        {codRedirectPaused
                          ? 'Auto-redirect paused'
                          : `Redirecting back in ${codRedirectSecs}s…`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCodRedirectPaused((v) => !v)}
                        className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                      >
                        {codRedirectPaused ? 'Resume timer' : 'Stay on page'}
                      </button>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all duration-1000 ease-linear"
                        style={{ width: `${Math.max(0, Math.min(100, (codRedirectSecs / 30) * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mx-auto flex max-w-md flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={navigateBackAfterCancel}
                    style={{ backgroundColor: theme.primary }}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white hover:opacity-92"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to {checkout.businessName}
                  </button>
                  <a
                    href={supportWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <MessageCircle className="h-4 w-4 text-emerald-600" />
                    WhatsApp Support
                  </a>
                </div>
              </div>
            )}

            {/* ---------- PAYMENT VERIFICATION PENDING (Online Payments) ---------- */}
            {checkout?.status === 'PAYMENT_VERIFICATION_PENDING' && checkout.paymentMethod !== 'COD' && (
              <div className="space-y-4 py-3">
                <div className="rounded-xl border border-amber-200 bg-amber-50/85 p-4">
                  <div className="flex items-start gap-3">
                    <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
                    <div className="space-y-2">
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        Payment Verification Pending
                      </h3>
                      <p className="text-xs leading-relaxed text-slate-700">
                        Your payment has been submitted successfully. Our team is verifying your
                        payment against our bank records.
                      </p>
                      <p className="text-xs font-semibold text-slate-900">
                        Expected verification time: 3–6 hours.
                      </p>
                      <p className="text-xs leading-relaxed text-slate-700">
                        We will notify you through your registered email or WhatsApp once your
                        payment is verified. Thank you for choosing Ayurveez Pay.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Order ID</span>
                    <span className="font-mono font-semibold text-slate-900">{checkout.orderNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Customer</span>
                    <span className="font-medium text-slate-900">{checkout.customerName}</span>
                  </div>
                  {checkout.totalChargesPaise && checkout.totalChargesPaise > 0 && checkout.baseAmountPaise && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Base MRP</span>
                        <span className="font-mono text-slate-800 tabular-nums">
                          {formatPaiseCompact(checkout.baseAmountPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          Charges{checkout.chargesSummary ? ` (${checkout.chargesSummary})` : ''}
                        </span>
                        <span className="font-mono text-slate-800 tabular-nums">
                          +{formatPaiseCompact(checkout.totalChargesPaise)}
                        </span>
                      </div>
                    </>
                  )}
                  {checkout.discountPaise > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Smart Matching Discount</span>
                      <span className="font-mono text-emerald-700 tabular-nums">
                        −{formatPaise(checkout.discountPaise)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="font-semibold text-slate-900">Final Payable Amount</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatPaise(checkout.payableAmountPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Method</span>
                    <span className="text-slate-800">
                      {checkout.isEmi && checkout.emiTotalInstallments
                        ? `${methodLabel(checkout.paymentMethod)} · EMI ${checkout.emiInstallmentNumber || 1}/${checkout.emiTotalInstallments}`
                        : methodLabel(checkout.paymentMethod)}
                    </span>
                  </div>
                  {checkout.isEmi && checkout.emiAccessMonths && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Access Unlocks</span>
                      <span className="font-medium text-indigo-700">
                        {checkout.emiAccessMonths} months after verification
                      </span>
                    </div>
                  )}
                  {checkout.customerUtr && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Submitted UTR</span>
                      <span className="font-mono text-slate-800">{checkout.customerUtr}</span>
                    </div>
                  )}
                  {checkout.productCategory === 'physical' && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Expected Delivery</span>
                      <span className="font-semibold text-emerald-700">
                        {checkout.expectedDelivery || '5–7 business days'}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Submitted At</span>
                    <span className="text-slate-800">{formatTimestamp(checkout.submittedAt || checkout.updatedAt)}</span>
                  </div>
                </div>

                {overdueSixHours && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Pending over 6 hours? Tap below to message our support team on WhatsApp for priority verification.
                  </p>
                )}

                <a
                  href={supportWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex h-10 w-full items-center justify-center gap-2 rounded-lg text-xs font-semibold text-white transition-colors ${
                    overdueSixHours
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-[#0F172A] hover:bg-slate-800'
                  }`}
                >
                  <MessageCircle className="h-4 w-4" />
                  Contact WhatsApp Support (+91 {paymentDetails.supportPhone})
                </a>
                <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3 w-3 text-[#0F5132]" />
                    {paymentDetails.supportEmail}
                  </span>
                </div>
              </div>
            )}

            {/* ---------- REJECTED / FAILED / EXPIRED / CANCELLED / REFUND ---------- */}
            {checkout &&
              !isActivePaymentState &&
              checkout.status !== 'PAYMENT_VERIFICATION_PENDING' &&
              checkout.status !== 'VERIFIED' && (
                <div className="space-y-4 py-6 text-center">
                  <XCircle className="mx-auto h-11 w-11 text-[#B91C1C]" />
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      {statusMeta(checkout.status).label}
                    </h3>
                    <p className="mx-auto mt-1 max-w-sm text-xs text-slate-600">
                      {checkout.rejectionReason || statusMeta(checkout.status).description}
                    </p>
                    <p className="mt-2 font-mono text-[11px] text-slate-500">Ref: {checkout.orderNumber}</p>
                  </div>
                  <div className="flex gap-2">
                    <a
                      href={supportWhatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp Support
                    </a>
                    <button
                      type="button"
                      onClick={() => onNavigateToToken('')}
                      className="h-9 flex-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Start New Order
                    </button>
                  </div>
                </div>
              )}

            {/* ---------- ACTIVE SLEEK CHECKOUT ---------- */}
            {isActivePaymentState && needsDeliveryStep && (
              <form
                onSubmit={handleContinueFromDelivery}
                className="space-y-3.5 text-xs"
              >
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <Truck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" />
                  <div>
                    <p className="font-semibold text-slate-900">
                      Enter delivery details before payment
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-700">
                      These details will be used for all payment methods (UPI, Bank Transfer
                      {allowCodForOrder ? ', and Cash on Delivery' : ''}).{' '}
                      <span className="font-semibold text-emerald-800">
                        Expected delivery within 5 to 7 business days.
                      </span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                    <MapPin className="h-3.5 w-3.5 text-[#0F5132]" />
                    Shipping &amp; Contact Details
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                        placeholder="Recipient full name"
                        maxLength={120}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        Mobile / WhatsApp Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={shippingPhone}
                        onChange={(e) => setShippingPhone(e.target.value)}
                        placeholder="10-digit mobile number"
                        maxLength={20}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-700">
                      Email Address (Optional)
                    </label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="For order receipt & tracking updates"
                      maxLength={160}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-700">
                      House / Flat No., Building &amp; Street Address *
                    </label>
                    <textarea
                      required
                      rows={2}
                      value={shippingAddressLine}
                      onChange={(e) => setShippingAddressLine(e.target.value)}
                      placeholder="e.g. Flat 204, Green Residency, MG Road, Near City Mall"
                      maxLength={400}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15 resize-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-700">
                      Landmark (Optional)
                    </label>
                    <input
                      type="text"
                      value={shippingLandmark}
                      onChange={(e) => setShippingLandmark(e.target.value)}
                      placeholder="Opposite hospital, temple, or bus stand"
                      maxLength={160}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        Pincode (Auto-fill) *
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={6}
                          value={shippingPincode}
                          onChange={(e) =>
                            setShippingPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="6-digit PIN"
                          className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 pr-8 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                        {pinLookupLoading && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#0F5132]/20 border-t-[#0F5132]" />
                        )}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        City / District *
                      </label>
                      <input
                        type="text"
                        required
                        value={shippingCity}
                        onChange={(e) => setShippingCity(e.target.value)}
                        placeholder="Auto-filled from PIN"
                        maxLength={80}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700">
                        State *
                      </label>
                      <input
                        type="text"
                        required
                        value={shippingState}
                        onChange={(e) => setShippingState(e.target.value)}
                        placeholder="Auto-filled from PIN"
                        maxLength={80}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                      />
                    </div>
                  </div>

                  {pinLookupNote && (
                    <p
                      className={`text-[11px] font-medium ${
                        pinLookupNote.kind === 'ok' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {pinLookupNote.kind === 'ok' ? `✓ ${pinLookupNote.text}` : pinLookupNote.text}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  style={{ backgroundColor: theme.primary }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 active:scale-[0.99]"
                >
                  <span>Continue to Payment ({formatPaise(fullOriginalPaise)})</span>
                  <ChevronRight className="h-4 w-4 shrink-0" />
                </button>
              </form>
            )}

            {isActivePaymentState && !needsDeliveryStep && (
              <div className="space-y-3">
                {/* Post-payment / return-from-UPI-app banner */}
                {(upiAppLaunched || returnedFromApp) && (
                  <div
                    className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-slate-800"
                    role="status"
                  >
                    <div className="flex items-start gap-2.5">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">
                          {returnedFromApp
                            ? 'Welcome back — payment verification pending'
                            : 'Payment verification pending'}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-700">
                          Returning from a UPI app does not confirm payment. Once paid, tap{' '}
                          <strong>I Have Paid</strong> below — we verify within{' '}
                          <strong>3–6 hours</strong> via email or WhatsApp.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Physical Product: Saved Delivery Summary (NO duplicate Name / Phone / Email inputs!) */}
                {isPhysicalProduct ? (
                  <div className="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-900">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F5132]" />
                        <span>Delivering to {shippingName || checkout?.customerName}</span>
                        {shippingPhone && (
                          <span className="font-mono font-normal text-slate-600">· {shippingPhone}</span>
                        )}
                      </div>
                      <p className="text-[11px] leading-snug text-slate-600 truncate">
                        {[
                          shippingAddressLine,
                          shippingLandmark ? `Near ${shippingLandmark}` : '',
                          shippingCity,
                          shippingState,
                          shippingPincode
                        ]
                          .filter(Boolean)
                          .join(', ') ||
                          [checkout?.shippingCity, checkout?.shippingState, checkout?.shippingPincode]
                            .filter(Boolean)
                            .join(', ')}
                      </p>
                      <p className="text-[10px] font-medium text-emerald-700">
                        Expected delivery within 5 to 7 business days
                      </p>
                    </div>
                    {!checkout && (
                      <button
                        type="button"
                        onClick={() => {
                          setFeedback(null);
                          setDeliveryConfirmed(false);
                        }}
                        className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-slate-100"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                ) : (
                  /* Non-physical orders: Inline Customer Details (Name, WhatsApp required, Email optional) */
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full Name *"
                      aria-label="Full Name"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                    />
                    <input
                      type="tel"
                      required={!checkout}
                      value={customerWhatsapp}
                      onChange={(e) => setCustomerWhatsapp(e.target.value)}
                      placeholder={
                        checkout?.customerWhatsappMasked
                          ? `WhatsApp (${checkout.customerWhatsappMasked})`
                          : 'WhatsApp Number *'
                      }
                      aria-label="WhatsApp Number"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                    />
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="Email (optional)"
                      aria-label="Email address (optional)"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                    />
                  </div>
                )}

                {/* EMI Installment Breakdown Banner (when EMI is selected on the left rail) */}
                {isEmiSelected && emiPlan && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/75 p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-indigo-950">
                          Pay {formatPaiseCompact(emiPlan.installmentPaise)} now — EMI{' '}
                          {emiPlan.installmentNumber} of {emiPlan.totalInstallments}
                        </p>
                        <p className="mt-0.5 text-[11px] text-indigo-800">
                          Unlocks <strong>{emiPlan.accessMonths} months</strong> access out of{' '}
                          {emiPlan.durationMonths} months total ({formatPaiseCompact(emiPlan.totalAmountPaise)}).
                          Installments are floored to whole rupees so total never exceeds MRP.
                          After {emiPlan.accessMonths} months, access pauses until you pay the next EMI.
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md border border-indigo-200 bg-white px-2 py-1 font-mono text-[11px] font-bold text-indigo-800 tabular-nums">
                        {formatPaiseCompact(emiPlan.installmentPaise)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {emiPlan.schedule.map((step) => {
                        const isCurrent = step.installmentNumber === emiPlan.installmentNumber;
                        return (
                          <div
                            key={step.installmentNumber}
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                              isCurrent
                                ? 'border-indigo-500 bg-white font-semibold text-indigo-950'
                                : 'border-indigo-100 bg-white/60 text-indigo-700'
                            }`}
                          >
                            <div>EMI {step.installmentNumber}{isCurrent ? ' (Now)' : ''}</div>
                            <div className="font-mono tabular-nums">
                              {formatPaiseCompact(step.amountPaise)} · {step.accessMonths} mo
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] font-medium text-indigo-900">Pay this EMI using:</span>
                      <button
                        type="button"
                        onClick={() => setEmiPayRail('upi')}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          emiPayRail === 'upi'
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100'
                        }`}
                      >
                        UPI / QR
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmiPayRail('bank')}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          emiPayRail === 'bank'
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100'
                        }`}
                      >
                        Bank Transfer
                      </button>
                    </div>
                  </div>
                )}

                {paymentView === 'cod' ? (
                  /* ---------- STREAMLINED CASH ON DELIVERY CARD (No duplicate form — opens Confirm Purchase popup) ---------- */
                  <div className="space-y-3.5 rounded-xl border border-amber-200 bg-amber-50/55 p-4 text-xs">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                        <Truck className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Cash on Delivery
                        </h3>
                        <p className="text-[11px] leading-relaxed text-slate-700">
                          No advance payment needed. Pay{' '}
                          <strong className="font-mono text-slate-900 tabular-nums">
                            {formatPaise(fullOriginalPaise)}
                          </strong>{' '}
                          in cash when your order arrives at your doorstep.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Order Item</span>
                        <span className="font-semibold text-slate-900 text-right">{displayTitle}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Payable on Delivery</span>
                        <span className="font-mono font-bold text-emerald-700 tabular-nums">
                          {formatPaise(fullOriginalPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Expected Delivery</span>
                        <span className="font-semibold text-emerald-800">5 to 7 business days</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction !== null || !allowCodForOrder}
                      onClick={handleRequestCodConfirm}
                      style={{ backgroundColor: theme.primary }}
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 active:scale-[0.99] disabled:opacity-60"
                    >
                      <Truck className="h-4 w-4 shrink-0" />
                      <span>
                        {busyAction === 'cod'
                          ? 'Placing COD Order…'
                          : `Place COD Order (${formatPaise(fullOriginalPaise)})`}
                      </span>
                    </button>
                  </div>
                ) : (
                  <>
                    {activePaymentRail === 'upi' ? (
                      <>
                        {/* Crisp UPI QR Code Box (Horizontal Razorpay-style row) */}
                        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3">
                          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-3.5">
                            <div className="relative shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm">
                              {finalQrSrc && !qrFailed ? (
                                <img
                                  src={finalQrSrc}
                                  alt="UPI payment QR code"
                                  width={132}
                                  height={132}
                                  onError={() => setQrFailed(true)}
                                  className={`block h-[132px] w-[132px] object-contain transition ${
                                    !checkout ? 'opacity-90' : ''
                                  }`}
                                />
                              ) : (
                                <div className="flex h-[132px] w-[132px] flex-col items-center justify-center gap-2 rounded bg-slate-50 p-2 text-center">
                                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0F5132]/20 border-t-[#0F5132]" />
                                  {qrFailed && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQrFailed(false);
                                        setQrRetryNonce((n) => n + 1);
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700"
                                    >
                                      <RefreshCw className="h-2.5 w-2.5" />
                                      Retry
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="min-w-0 w-full flex-1 text-center sm:text-left">
                              <div className="flex items-center justify-center gap-2 sm:justify-start">
                                <p className="text-xs font-semibold text-slate-900">Scan with any UPI App</p>
                                {checkout && checkout.discountPaise > 0 && (
                                  <span className="font-mono text-[10px] font-semibold text-emerald-700">
                                    Saved ₹{(checkout.discountPaise / 100).toFixed(2)}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                                Pay exact amount{' '}
                                <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                  {formatPaise(displayPayablePaise)}
                                </span>
                                .
                              </p>

                              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                                <span className="min-w-0 truncate font-mono text-[11px] font-medium text-slate-800">
                                  {paymentDetails.upiId}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copyValue('upi', paymentDetails.upiId)}
                                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-[#0F5132] hover:underline"
                                >
                                  {copiedKey === 'upi' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  {copiedKey === 'upi' ? 'Copied' : 'Copy'}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Direct UPI Apps Grid: GPay, PhonePe, Paytm, BHIM, BharatPe */}
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              handleLaunchUpiApp('any', 'UPI App', (uri) => uri)
                            }
                            style={{ backgroundColor: theme.upiButtonBg }}
                            className="flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 active:scale-[0.99] disabled:opacity-60"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Smartphone className="h-4 w-4 shrink-0" />
                              {busyAction === 'any'
                                ? 'Opening UPI app…'
                                : `Pay ${formatPaise(displayPayablePaise)} with Any UPI App`}
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 opacity-85" />
                          </button>

                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                            {upiApps.map((app) => (
                              <button
                                key={app.id}
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleLaunchUpiApp(app.id, app.label, app.buildHref)}
                                className="flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0F5132]/40 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 sm:py-2"
                              >
                                {app.mark}
                                <span>{app.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : (
                      /* ---------- NEFT / IMPS / RTGS Bank Transfer ---------- */
                      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 text-xs">
                        {hasBankDetails ? (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-900">NEFT / IMPS / RTGS Transfer</span>
                              <span className="font-mono font-bold text-[#0F5132] tabular-nums">
                                {formatPaise(displayPayablePaise)}
                              </span>
                            </div>
                            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Account Name</span>
                                <span className="font-medium text-slate-900">{paymentDetails.bankAccountName || displayBizName}</span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">Account Number</span>
                                <button
                                  type="button"
                                  onClick={() => copyValue('acc', paymentDetails.bankAccountNumber)}
                                  className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-[#0F5132]"
                                >
                                  {paymentDetails.bankAccountNumber}
                                  {copiedKey === 'acc' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400" />}
                                </button>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-500">IFSC Code</span>
                                <button
                                  type="button"
                                  onClick={() => copyValue('ifsc', paymentDetails.bankIfsc)}
                                  className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-[#0F5132]"
                                >
                                  {paymentDetails.bankIfsc}
                                  {copiedKey === 'ifsc' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400" />}
                                </button>
                              </div>
                              {(paymentDetails.bankName || paymentDetails.bankBranch) && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-500">Bank / Branch</span>
                                  <span className="text-right text-slate-800">
                                    {[paymentDetails.bankName, paymentDetails.bankBranch].filter(Boolean).join(' · ')}
                                  </span>
                                </div>
                              )}
                            </div>
                          </>
                        ) : (
                          <p className="py-4 text-center text-slate-500">
                            Bank account details are not configured for this division yet. Please pay via UPI / QR.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Prominent "I Have Paid" + Optional UTR Confirmation Card */}
                    <form
                      onSubmit={handleIHavePaid}
                      style={{ backgroundColor: theme.softBg, borderColor: theme.softBorder }}
                      className="rounded-xl border-2 p-3.5 shadow-xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="utr-input"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: theme.primary }} />
                          Already paid? Confirm your payment
                        </label>
                        <span className="text-[10px] font-medium text-slate-600">UTR optional</span>
                      </div>
                      <input
                        id="utr-input"
                        type="text"
                        maxLength={40}
                        value={utrInput}
                        onChange={(e) => setUtrInput(e.target.value.replace(/\s+/g, '').toUpperCase().slice(0, 40))}
                        placeholder="Enter 12-digit Bank UTR / Ref No. (optional)"
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs tracking-wide text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                      />
                      <button
                        type="submit"
                        disabled={busyAction !== null}
                        style={{ backgroundColor: theme.primary }}
                        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 active:scale-[0.99] disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          {busyAction === 'submit'
                            ? 'Submitting Confirmation…'
                            : isEmiSelected && emiPlan
                              ? `I Have Paid EMI ${emiPlan.installmentNumber} — Submit for Verification`
                              : 'I Have Paid — Submit for Verification'}
                        </span>
                      </button>
                    </form>
                  </>
                )}

                {checkout && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleCancelCheckout}
                      className="text-[11px] text-slate-400 hover:text-rose-600"
                    >
                      Cancel this session
                    </button>
                  </div>
                )}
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

          {/* Footer Trust & Protection Message */}
          <div className="no-print flex flex-wrap items-center justify-center gap-2 border-t border-emerald-100 bg-gradient-to-r from-emerald-50/90 via-white to-emerald-50/90 px-4 py-3 text-center sm:justify-between sm:px-5 sm:text-left">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0B3E26]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F5132]" />
              <span>
                Your payment is <span className="text-[#0F5132] underline decoration-emerald-400/70 underline-offset-2">100% safe &amp; protected</span> by Ayurveez Payment
              </span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-slate-500">
              <Lock className="h-3 w-3 text-emerald-700" />
              <span className="md:hidden">+91 {paymentDetails.supportPhone}</span>
              <span className="hidden md:inline">
                {checkout ? checkout.orderNumber : 'Direct Bank Transfer'}
              </span>
            </span>
          </div>
        </section>
      </div>

      {/* Cancel Transaction Confirmation Popup (Official Gateway Style) */}
      {cancelConfirmOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-tx-title"
        >
          <div className="w-full max-w-[360px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="px-6 pt-6 pb-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-8 ring-amber-50/60">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h3 id="cancel-tx-title" className="mt-4 font-display text-lg font-semibold text-slate-900">
                Cancel this payment?
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                If you go back now, this payment session will be cancelled. Already paid via UPI or Bank? Tap{' '}
                <strong className="text-slate-800">Continue Payment</strong> and click{' '}
                <strong className="text-[#0F5132]">I Have Paid</strong>.
              </p>
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-left text-xs">
                <span className="truncate font-medium text-slate-700">{displayTitle}</span>
                <span className="shrink-0 font-mono font-bold text-slate-900 tabular-nums">
                  {formatPaise(displayPayablePaise)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
              <button
                type="button"
                disabled={busyAction === 'cancel'}
                onClick={() => setCancelConfirmOpen(false)}
                style={{ backgroundColor: theme.primary }}
                className="flex h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 disabled:opacity-60"
              >
                Continue Payment
              </button>
              <button
                type="button"
                disabled={busyAction === 'cancel'}
                onClick={handleConfirmCancelAndBack}
                className="flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
              >
                {busyAction === 'cancel' ? 'Cancelling Payment…' : 'Yes, Cancel & Go Back'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm COD Purchase Popup */}
      {codConfirmOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-cod-title"
        >
          <div className="w-full max-w-[380px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="px-6 pt-6 pb-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-[#0F5132] ring-8 ring-emerald-50/70">
                <Truck className="h-6 w-6" />
              </div>
              <h3 id="confirm-cod-title" className="mt-4 font-display text-lg font-semibold text-slate-900">
                Confirm your COD order?
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Please confirm you would like to purchase this order with Cash on Delivery.
              </p>

              <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-slate-900">{displayTitle}</span>
                  <span className="shrink-0 font-mono font-bold text-emerald-700 tabular-nums">
                    {formatPaise(fullOriginalPaise)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 leading-snug">
                  <strong>Deliver to:</strong>{' '}
                  {[shippingName, shippingAddressLine, shippingCity, shippingState, shippingPincode]
                    .filter(Boolean)
                    .join(', ')}
                </div>
                <div className="text-[11px] font-medium text-emerald-800">
                  Expected delivery within 5 to 7 business days
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
              <button
                type="button"
                disabled={busyAction === 'cod'}
                onClick={handleSelectCod}
                style={{ backgroundColor: theme.primary }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-92 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{busyAction === 'cod' ? 'Placing Order…' : 'Confirm & Place Order'}</span>
              </button>
              <button
                type="button"
                disabled={busyAction === 'cod'}
                onClick={() => setCodConfirmOpen(false)}
                className="flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
