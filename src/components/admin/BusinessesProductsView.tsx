import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Globe,
  ImagePlus,
  Landmark,
  Link2,
  Mail,
  Pencil,
  Phone,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { formatPaiseCompact } from '../../domain/money';
import type {
  BusinessDivision,
  PaymentOrder,
  ProductItem,
  StaffRole
} from '../../domain/types';
import { saveBusinessDivision } from '../../lib/firestoreStore';
import { resizeImageFileToDataUrl } from '../../lib/imageUtils';
import { dispatchCatalogUpdatedWebhook, safeImageUrl } from '../../lib/notifyClient';
import { CatalogManagerSection } from './CatalogManagerSection';

interface BusinessesProductsViewProps {
  businesses: BusinessDivision[];
  products: ProductItem[];
  orders: PaymentOrder[];
  staffRole: StaffRole;
  onRefresh: () => void;
}

const THEME_PRESETS = [
  { label: 'Green', hex: '#0F5132' },
  { label: 'Blue', hex: '#1E3A8A' },
  { label: 'Pink', hex: '#BE185D' },
  { label: 'Indigo', hex: '#4338CA' },
  { label: 'Teal', hex: '#0F766E' },
  { label: 'Purple', hex: '#6D28D9' },
  { label: 'Amber', hex: '#B45309' },
  { label: 'Navy', hex: '#0F172A' }
];

export function BusinessesProductsView({
  businesses,
  products,
  orders,
  staffRole,
  onRefresh
}: BusinessesProductsViewProps) {
  const canManage = staffRole === 'super_admin';

  // Horizontal scroll state for single-row Business Division cards
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollArrows();
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => updateScrollArrows();
    el.addEventListener('scroll', onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateScrollArrows());
      ro.observe(el);
    }
    window.addEventListener('resize', updateScrollArrows);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollArrows);
      ro?.disconnect();
    };
  }, [businesses.length, updateScrollArrows]);

  function scrollDivisions(direction: 'left' | 'right') {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.max(300, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'left' ? -delta : delta,
      behavior: 'smooth'
    });
  }

  // Modal state for registering / editing a Business Division
  const [bizModalOpen, setBizModalOpen] = useState(false);
  const [editingBizId, setEditingBizId] = useState<string | null>(null);
  const [bizName, setBizName] = useState('');
  const [bizTagline, setBizTagline] = useState('');
  const [bizDesc, setBizDesc] = useState('');
  const [bizColor, setBizColor] = useState('#0F5132');
  const [bizInitials, setBizInitials] = useState('');
  const [bizLogoUrl, setBizLogoUrl] = useState('');
  const [bizEmail, setBizEmail] = useState('ayurveez@gmail.com');
  const [bizPhone, setBizPhone] = useState('8271890090');
  const [bizUpiId, setBizUpiId] = useState('');
  const [bizPayeeName, setBizPayeeName] = useState('');
  const [bizQrImageUrl, setBizQrImageUrl] = useState('');
  const [bizBankAccName, setBizBankAccName] = useState('');
  const [bizBankAccNo, setBizBankAccNo] = useState('');
  const [bizBankIfsc, setBizBankIfsc] = useState('');
  const [bizBankName, setBizBankName] = useState('');
  const [bizBankBranch, setBizBankBranch] = useState('');
  const [bizWebhookUrl, setBizWebhookUrl] = useState('');
  const [bizCatalogUrl, setBizCatalogUrl] = useState('');
  const [bizAllowUpi, setBizAllowUpi] = useState(true);
  const [bizAllowBank, setBizAllowBank] = useState(true);
  const [bizAllowEmi, setBizAllowEmi] = useState(false);
  const [bizAllowCod, setBizAllowCod] = useState(true);
  const [bizActive, setBizActive] = useState(true);
  const [savingBiz, setSavingBiz] = useState(false);
  const [modalError, setModalError] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Close modal on Escape key
  useEffect(() => {
    if (!bizModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingBiz) {
        setBizModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bizModalOpen, savingBiz]);

  const revenueByBiz = useMemo(() => {
    const map = new Map<string, { verified: number; count: number }>();
    for (const o of orders) {
      const cur = map.get(o.businessId) || { verified: 0, count: 0 };
      cur.count += 1;
      if (o.status === 'VERIFIED') cur.verified += o.payableAmountPaise;
      map.set(o.businessId, cur);
    }
    return map;
  }, [orders]);

  const productCountByBiz = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.businessId, (map.get(p.businessId) || 0) + 1);
    }
    return map;
  }, [products]);

  function openNewBusinessModal() {
    setEditingBizId(null);
    setBizName('');
    setBizTagline('');
    setBizDesc('');
    setBizColor('#0F5132');
    setBizInitials('');
    setBizLogoUrl('');
    setBizEmail('');
    setBizPhone('');
    setBizUpiId('');
    setBizPayeeName('');
    setBizQrImageUrl('');
    setBizBankAccName('');
    setBizBankAccNo('');
    setBizBankIfsc('');
    setBizBankName('');
    setBizBankBranch('');
    setBizWebhookUrl('');
    setBizCatalogUrl('');
    setBizAllowUpi(true);
    setBizAllowBank(true);
    setBizAllowEmi(false);
    setBizAllowCod(true);
    setBizActive(true);
    setModalError('');
    setBizModalOpen(true);
  }

  function openEditBusinessModal(b: BusinessDivision) {
    setEditingBizId(b.id);
    setBizName(b.name);
    setBizTagline(b.tagline || '');
    setBizDesc(b.description || '');
    setBizColor(b.brandColor);
    setBizInitials(b.logoInitials);
    setBizLogoUrl(b.logoUrl || '');
    setBizEmail(b.contactEmail || '');
    setBizPhone(b.contactPhone || '');
    setBizUpiId(b.upiId || '');
    setBizPayeeName(b.payeeName || '');
    setBizQrImageUrl(b.qrImageUrl || '');
    setBizBankAccName(b.bankAccountName || '');
    setBizBankAccNo(b.bankAccountNumber || '');
    setBizBankIfsc(b.bankIfsc || '');
    setBizBankName(b.bankName || '');
    setBizBankBranch(b.bankBranch || '');
    setBizWebhookUrl(b.webhookUrl || '');
    setBizCatalogUrl(b.catalogUrl || '');
    setBizAllowUpi(b.allowUpi !== false);
    setBizAllowBank(b.allowBankTransfer !== false);
    setBizAllowEmi(Boolean(b.allowEmi));
    setBizAllowCod(b.allowCod !== false);
    setBizActive(b.active);
    setModalError('');
    setBizModalOpen(true);
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setModalError('');
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, { maxDim: 160, label: 'Logo' });
      setBizLogoUrl(dataUrl);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to load logo image.');
    }
  }

  async function handleSaveDivision(e: React.FormEvent) {
    e.preventDefault();
    if (!bizName.trim()) {
      setModalError('Enter a business name.');
      return;
    }
    if (bizUpiId.trim() && !/^[a-zA-Z0-9._-]{2,60}@[a-zA-Z]{2,30}$/.test(bizUpiId.trim())) {
      setModalError('Enter a valid UPI ID (e.g. business@axl) or leave it blank to use the central UPI.');
      return;
    }
    if (bizQrImageUrl.trim() && !/^https?:\/\//i.test(bizQrImageUrl.trim())) {
      setModalError('Enter a valid http(s) URL for the custom QR image or leave it blank.');
      return;
    }
    if (bizWebhookUrl.trim() && !/^https:\/\/[^\s]+$/i.test(bizWebhookUrl.trim())) {
      setModalError('Enter a valid HTTPS webhook URL (e.g. https://yourstore.com/api/youpi/webhook) or leave blank.');
      return;
    }
    if (bizCatalogUrl.trim() && !/^https:\/\/[^\s]+$/i.test(bizCatalogUrl.trim())) {
      setModalError('Enter a valid HTTPS catalog URL (e.g. https://yourstore.com/api/youpi/catalog) or leave blank.');
      return;
    }
    if (!bizAllowUpi && !bizAllowBank && !bizAllowEmi && !bizAllowCod) {
      setModalError('Select at least one available payment option for this business.');
      return;
    }

    setModalError('');
    setError('');
    setNotice('');
    setSavingBiz(true);
    try {
      const savedBiz = await saveBusinessDivision({
        id: editingBizId || undefined,
        name: bizName,
        tagline: bizTagline,
        description: bizDesc,
        brandColor: bizColor,
        logoInitials:
          bizInitials.trim() ||
          bizName
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .slice(0, 2)
            .toUpperCase(),
        logoUrl: bizLogoUrl,
        contactEmail: bizEmail.trim() || 'ayurveez@gmail.com',
        contactPhone: bizPhone.trim() || '8271890090',
        upiId: bizUpiId,
        payeeName: bizPayeeName,
        qrImageUrl: bizQrImageUrl,
        bankAccountName: bizBankAccName,
        bankAccountNumber: bizBankAccNo,
        bankIfsc: bizBankIfsc,
        bankName: bizBankName,
        bankBranch: bizBankBranch,
        webhookUrl: bizWebhookUrl.trim(),
        catalogUrl: bizCatalogUrl.trim(),
        allowUpi: bizAllowUpi,
        allowBankTransfer: bizAllowBank,
        allowEmi: bizAllowEmi,
        allowCod: bizAllowCod,
        active: bizActive
      });
      void dispatchCatalogUpdatedWebhook({
        businessId: savedBiz.id,
        businessName: savedBiz.name,
        changeType: 'division_updated'
      });
      setNotice(
        editingBizId
          ? `Updated business division "${savedBiz.name}".`
          : `Registered new business "${savedBiz.name}".`
      );
      setBizModalOpen(false);
      onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save business division.');
    } finally {
      setSavingBiz(false);
    }
  }

  function copyCheckoutLink(key: string, path: string) {
    const full = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(full).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId(null), 1800);
  }

  const previewLogoSrc = safeImageUrl(bizLogoUrl);
  const showScrollControls = canScrollLeft || canScrollRight;

  return (
    <div className="space-y-8">
      {(error || notice) && (
        <div className="space-y-2">
          {error && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="text-rose-500 hover:text-rose-800">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {notice && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')} className="text-emerald-600 hover:text-emerald-900">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== SECTION 1: BUSINESS DIVISION ==================== */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1E3A8A]/10 text-[#1E3A8A]">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 leading-tight">
                Business Division
              </h2>
              <p className="text-[11px] text-slate-500">
                {businesses.length} registered {businesses.length === 1 ? 'business' : 'businesses'} · Scroll sideways to view all
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {showScrollControls && (
              <div className="inline-flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={() => scrollDivisions('left')}
                  disabled={!canScrollLeft}
                  aria-label="Scroll businesses left"
                  className="h-8 w-8 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:hover:bg-white inline-flex items-center justify-center shadow-2xs transition"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollDivisions('right')}
                  disabled={!canScrollRight}
                  aria-label="Scroll businesses right"
                  className="h-8 w-8 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:hover:bg-white inline-flex items-center justify-center shadow-2xs transition"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {canManage && (
              <button
                type="button"
                onClick={openNewBusinessModal}
                className="h-9 px-3.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add New Business
              </button>
            )}
          </div>
        </div>

        {businesses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
            <Building2 className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">No businesses registered yet</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Register any business or division to get its own checkout theme, UPI or bank details, and direct payment links.
            </p>
            {canManage && (
              <button
                type="button"
                onClick={openNewBusinessModal}
                className="mt-2 h-9 px-4 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Add New Business
              </button>
            )}
          </div>
        ) : (
          <div className="relative">
            <div
              ref={scrollerRef}
              className="flex gap-4 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {businesses.map((b) => {
                const rev = revenueByBiz.get(b.id) || { verified: 0, count: 0 };
                const itemCount = productCountByBiz.get(b.id) || 0;
                const cardLogo = safeImageUrl(b.logoUrl);
                return (
                  <article
                    key={b.id}
                    className={`w-[296px] sm:w-[316px] shrink-0 snap-start bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition hover:border-slate-300 hover:shadow-sm ${
                      !b.active ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="h-1 w-full" style={{ backgroundColor: b.brandColor || '#1E3A8A' }} />

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-10 h-10 rounded-lg text-white font-display font-bold text-sm flex items-center justify-center shrink-0 overflow-hidden border border-slate-200/80"
                              style={cardLogo ? { backgroundColor: '#FFFFFF' } : { backgroundColor: b.brandColor }}
                            >
                              {cardLogo ? (
                                <img src={cardLogo} alt={b.name} className="w-full h-full object-contain p-0.5" />
                              ) : (
                                b.logoInitials
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-900 truncate flex items-center gap-1.5">
                                <span className="truncate">{b.name}</span>
                                {!b.active && (
                                  <span className="text-[10px] font-semibold text-rose-600 shrink-0">Paused</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {b.tagline || `${itemCount} catalog ${itemCount === 1 ? 'item' : 'items'}`}
                              </div>
                            </div>
                          </div>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditBusinessModal(b)}
                              title={`Edit ${b.name}`}
                              aria-label={`Edit ${b.name}`}
                              className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-500 hover:text-slate-800 shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="space-y-1 text-[11px] text-slate-600">
                          <div className="flex items-center gap-1.5 truncate">
                            <QrCode className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-mono truncate text-slate-800">
                              {b.upiId || 'Central UPI default'}
                            </span>
                          </div>
                          {b.bankAccountNumber && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Landmark className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="font-mono truncate text-slate-700">
                                ••••{b.bankAccountNumber.slice(-4)} · {b.bankIfsc || 'Bank'}
                              </span>
                            </div>
                          )}
                          {(b.contactPhone || b.contactEmail) && (
                            <div className="flex items-center gap-1.5 truncate text-slate-500">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">
                                {b.contactPhone || b.contactEmail}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {b.allowUpi !== false && (
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              UPI / QR
                            </span>
                          )}
                          {b.allowBankTransfer !== false && (
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                              Bank
                            </span>
                          )}
                          {b.allowEmi && (
                            <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              EMI
                            </span>
                          )}
                          {b.allowCod !== false && (
                            <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              COD
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <div className="text-slate-400">Revenue</div>
                            <div className="font-mono font-bold tabular-nums text-slate-900 truncate">
                              {formatPaiseCompact(rev.verified)}
                            </div>
                          </div>
                          <div className="text-center">
                            <div className="text-slate-400">Orders</div>
                            <div className="font-mono font-semibold tabular-nums text-slate-800">
                              {rev.count}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-slate-400">Items</div>
                            <div className="font-mono font-semibold tabular-nums text-slate-800">
                              {itemCount}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => copyCheckoutLink(`biz:${b.id}`, `/checkout?business=${encodeURIComponent(b.slug)}`)}
                          className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-xs font-medium text-[#1E3A8A] inline-flex items-center justify-center gap-1.5 transition"
                        >
                          {copiedId === `biz:${b.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              Link Copied
                            </>
                          ) : (
                            <>
                              <Link2 className="w-3.5 h-3.5" />
                              Copy Checkout Link
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ==================== SECTION 2: CHECKOUT CATALOG ==================== */}
      <CatalogManagerSection
        businesses={businesses}
        products={products}
        canManage={canManage}
        onRefresh={onRefresh}
        onNotice={setNotice}
        onError={setError}
      />

      {/* ==================== MODAL: REGISTER / EDIT BUSINESS ==================== */}
      {bizModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="business-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingBiz) {
              setBizModalOpen(false);
            }
          }}
        >
          <form
            onSubmit={handleSaveDivision}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            {/* Sticky Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-white shrink-0">
              <div>
                <h3 id="business-modal-title" className="font-display text-base font-semibold text-slate-900">
                  {editingBizId ? 'Edit Business Division' : 'Register New Business'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure branding, receiving UPI/bank details, checkout payment options, and optional sync URLs.
                </p>
              </div>
              <button
                type="button"
                disabled={savingBiz}
                onClick={() => setBizModalOpen(false)}
                aria-label="Close modal"
                className="h-8 w-8 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40">
              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  {modalError}
                </div>
              )}

              {/* 1. Identity & Branding */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  Business Info &amp; Branding
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-3 space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Business Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={bizName}
                      onChange={(e) => setBizName(e.target.value)}
                      placeholder="e.g. Ayurveez Academy or Herbal Mart"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/10"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Initials</label>
                    <input
                      type="text"
                      value={bizInitials}
                      onChange={(e) => setBizInitials(e.target.value)}
                      placeholder="AA"
                      maxLength={4}
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs uppercase focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Tagline</label>
                    <input
                      type="text"
                      value={bizTagline}
                      onChange={(e) => setBizTagline(e.target.value)}
                      placeholder="Short tagline shown under business name"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Description (Optional)</label>
                    <input
                      type="text"
                      value={bizDesc}
                      onChange={(e) => setBizDesc(e.target.value)}
                      placeholder="Brief business summary"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs focus:border-[#1E3A8A] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Logo Upload */}
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
                  <div
                    className="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 text-white text-xs font-bold"
                    style={previewLogoSrc ? { backgroundColor: '#FFFFFF' } : { backgroundColor: bizColor }}
                  >
                    {previewLogoSrc ? (
                      <img src={previewLogoSrc} alt="Logo preview" className="w-full h-full object-contain p-0.5" />
                    ) : (
                      bizInitials.toUpperCase() ||
                      bizName
                        .split(/\s+/)
                        .map((w) => w[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase() ||
                      'LG'
                    )}
                  </div>
                  <div className="flex-1 min-w-[180px] space-y-1">
                    <div className="text-xs font-medium text-slate-800">Business Logo</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100">
                        <ImagePlus className="w-3.5 h-3.5 text-[#1E3A8A]" />
                        Upload Logo
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoFileChange}
                          className="sr-only"
                        />
                      </label>
                      {bizLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setBizLogoUrl('')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      )}
                      <span className="text-[11px] text-slate-500">PNG, JPG, WebP</span>
                    </div>
                  </div>
                </div>

                {/* Color Theme */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-600">Checkout Page Color Theme</span>
                    <span
                      className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold text-white"
                      style={{ backgroundColor: bizColor }}
                    >
                      {bizColor.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {THEME_PRESETS.map((theme) => {
                      const selected = bizColor.toLowerCase() === theme.hex.toLowerCase();
                      return (
                        <button
                          key={theme.hex}
                          type="button"
                          onClick={() => setBizColor(theme.hex)}
                          className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition ${
                            selected
                              ? 'border-slate-900 bg-white text-slate-900 ring-2 ring-slate-900/15'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-black/10 shrink-0"
                            style={{ backgroundColor: theme.hex }}
                          />
                          {theme.label}
                        </button>
                      );
                    })}
                    <label className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 cursor-pointer hover:border-slate-400">
                      <input
                        type="color"
                        value={bizColor}
                        onChange={(e) => setBizColor(e.target.value)}
                        aria-label="Custom checkout theme color"
                        className="h-3.5 w-3.5 rounded border-0 bg-transparent p-0 cursor-pointer"
                      />
                      Custom
                    </label>
                  </div>
                </div>
              </div>

              {/* 2. Contact Info */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  Contact Information
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Business Phone Number</label>
                    <input
                      type="text"
                      value={bizPhone}
                      onChange={(e) => setBizPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Business Email ID</label>
                    <input
                      type="email"
                      value={bizEmail}
                      onChange={(e) => setBizEmail(e.target.value)}
                      placeholder="e.g. billing@yourbusiness.com"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* 3. UPI & Bank Details */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    UPI &amp; Bank Details
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Leave blank if you want this business to use your central UPI / bank account from Settings.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">UPI ID</label>
                    <input
                      type="text"
                      value={bizUpiId}
                      onChange={(e) => setBizUpiId(e.target.value)}
                      placeholder="business@axl"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Payee Name</label>
                    <input
                      type="text"
                      value={bizPayeeName}
                      onChange={(e) => setBizPayeeName(e.target.value)}
                      placeholder="Display name in UPI app"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Custom QR Image URL (Optional)</label>
                    <input
                      type="url"
                      value={bizQrImageUrl}
                      onChange={(e) => setBizQrImageUrl(e.target.value)}
                      placeholder="https://…"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Account Holder Name</label>
                    <input
                      type="text"
                      value={bizBankAccName}
                      onChange={(e) => setBizBankAccName(e.target.value)}
                      placeholder="Account holder"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Account Number</label>
                    <input
                      type="text"
                      value={bizBankAccNo}
                      onChange={(e) => setBizBankAccNo(e.target.value)}
                      placeholder="Bank account number"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">IFSC Code</label>
                    <input
                      type="text"
                      value={bizBankIfsc}
                      onChange={(e) => setBizBankIfsc(e.target.value)}
                      placeholder="e.g. HDFC0001234"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600">Bank Name</label>
                    <input
                      type="text"
                      value={bizBankName}
                      onChange={(e) => setBizBankName(e.target.value)}
                      placeholder="e.g. HDFC Bank"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">Branch</label>
                    <input
                      type="text"
                      value={bizBankBranch}
                      onChange={(e) => setBizBankBranch(e.target.value)}
                      placeholder="Branch name"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Available Payment Options */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  Available Payment Options
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    {
                      checked: bizAllowUpi,
                      onChange: setBizAllowUpi,
                      title: 'UPI / QR & Apps',
                      sub: 'Dynamic QR & GPay, PhonePe, Paytm'
                    },
                    {
                      checked: bizAllowBank,
                      onChange: setBizAllowBank,
                      title: 'Bank Transfer',
                      sub: 'NEFT / IMPS / RTGS instructions'
                    },
                    {
                      checked: bizAllowEmi,
                      onChange: setBizAllowEmi,
                      title: 'EMI Option (2 or 3 Parts)',
                      sub: 'Courses, subscriptions & services only'
                    },
                    {
                      checked: bizAllowCod,
                      onChange: setBizAllowCod,
                      title: 'COD Option',
                      sub: 'Physical products with COD enabled'
                    }
                  ].map((opt) => (
                    <label
                      key={opt.title}
                      className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition ${
                        opt.checked
                          ? 'border-[#1E3A8A]/40 bg-[#1E3A8A]/5'
                          : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={opt.checked}
                        onChange={(e) => opt.onChange(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1E3A8A] shrink-0"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">{opt.title}</div>
                        <div className="text-[11px] text-slate-500">{opt.sub}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* 5. Live Sync & Catalog URLs (Optional) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  Live Webhook &amp; Merchant Catalog URL (Optional)
                </div>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Live Webhook URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={bizWebhookUrl}
                      onChange={(e) => setBizWebhookUrl(e.target.value)}
                      placeholder="https://yourstore.vercel.app/api/youpi/webhook"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Merchant Catalog URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={bizCatalogUrl}
                      onChange={(e) => setBizCatalogUrl(e.target.value)}
                      placeholder="https://yourstore.vercel.app/api/youpi/catalog"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                    <p className="text-[11px] text-slate-500">
                      Optional because pasting the setup prompt automatically creates the catalog page inside that merchant&apos;s admin portal.
                    </p>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={bizActive}
                  onChange={(e) => setBizActive(e.target.checked)}
                  className="h-4 w-4 accent-[#1E3A8A]"
                />
                Business active and visible on checkout
              </label>
            </div>

            {/* Sticky Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-5 py-3.5 bg-white shrink-0">
              <button
                type="button"
                disabled={savingBiz}
                onClick={() => setBizModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBiz}
                className="h-9 px-5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold disabled:opacity-60"
              >
                {savingBiz
                  ? 'Saving…'
                  : editingBizId
                    ? 'Save Business Changes'
                    : 'Register Business'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
