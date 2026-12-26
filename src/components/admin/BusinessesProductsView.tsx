import React, { useMemo, useState } from 'react';
import { Building2, Check, Copy, ImagePlus, Link2, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatPaiseCompact, parseRupeesToPaise } from '../../domain/money';
import type {
  BusinessDivision,
  PaymentOrder,
  ProductCategory,
  ProductItem,
  StaffRole
} from '../../domain/types';
import { deleteProductItem, saveBusinessDivision, saveProductItem } from '../../lib/firestoreStore';
import { safeImageUrl } from '../../lib/notifyClient';

interface BusinessesProductsViewProps {
  businesses: BusinessDivision[];
  products: ProductItem[];
  orders: PaymentOrder[];
  staffRole: StaffRole;
  onRefresh: () => void;
}

/** Compresses an uploaded raster image (PNG/JPEG/WebP) to a compact square-fit data URL <= 300KB */
async function resizeLogoFileToDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
    throw new Error('Upload a PNG, JPG, or WebP logo image (SVG is not allowed).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Logo file must be under 5 MB before compression.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });
    const maxDim = 160;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is unavailable in this browser.');
    ctx.drawImage(img, 0, 0, width, height);
    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 260_000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 290_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    }
    if (dataUrl.length > 295_000) {
      throw new Error('Logo image is too large even after compression. Use a simpler logo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function BusinessesProductsView({
  businesses,
  products,
  orders,
  staffRole,
  onRefresh
}: BusinessesProductsViewProps) {
  const canManage = staffRole === 'super_admin';

  // New/Edit Business Division form
  const [editingBizId, setEditingBizId] = useState<string | null>(null);
  const [bizName, setBizName] = useState('');
  const [bizTagline, setBizTagline] = useState('');
  const [bizDesc, setBizDesc] = useState('');
  const [bizColor, setBizColor] = useState('#1E3A8A');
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
  const [bizActive, setBizActive] = useState(true);
  const [savingBiz, setSavingBiz] = useState(false);

  // New Product form
  const [prodBizId, setProdBizId] = useState(businesses[0]?.id || '');
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodCategory, setProdCategory] = useState<ProductCategory>('service');
  const [prodAmount, setProdAmount] = useState('499');
  const [prodAllowCod, setProdAllowCod] = useState(false);
  const [savingProd, setSavingProd] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [deletingProdId, setDeletingProdId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleDeleteProduct(product: ProductItem) {
    setError('');
    setNotice('');
    setDeletingProdId(product.id);
    try {
      await deleteProductItem(product);
      setConfirmDeleteProdId(null);
      setNotice(`Deleted "${product.name}" from Checkout Catalog.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete product.');
    } finally {
      setDeletingProdId(null);
    }
  }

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

  function startEditDivision(b: BusinessDivision) {
    setEditingBizId(b.id);
    setBizName(b.name);
    setBizTagline(b.tagline || '');
    setBizDesc(b.description || '');
    setBizColor(b.brandColor);
    setBizInitials(b.logoInitials);
    setBizLogoUrl(b.logoUrl || '');
    setBizEmail(b.contactEmail || 'ayurveez@gmail.com');
    setBizPhone(b.contactPhone || '8271890090');
    setBizUpiId(b.upiId || '');
    setBizPayeeName(b.payeeName || '');
    setBizQrImageUrl(b.qrImageUrl || '');
    setBizBankAccName(b.bankAccountName || '');
    setBizBankAccNo(b.bankAccountNumber || '');
    setBizBankIfsc(b.bankIfsc || '');
    setBizBankName(b.bankName || '');
    setBizBankBranch(b.bankBranch || '');
    setBizWebhookUrl(b.webhookUrl || '');
    setBizActive(b.active);
    setError('');
    setNotice('');
  }

  function resetDivisionForm() {
    setEditingBizId(null);
    setBizName('');
    setBizTagline('');
    setBizDesc('');
    setBizColor('#1E3A8A');
    setBizInitials('');
    setBizLogoUrl('');
    setBizEmail('ayurveez@gmail.com');
    setBizPhone('8271890090');
    setBizUpiId('');
    setBizPayeeName('');
    setBizQrImageUrl('');
    setBizBankAccName('');
    setBizBankAccNo('');
    setBizBankIfsc('');
    setBizBankName('');
    setBizBankBranch('');
    setBizWebhookUrl('');
    setBizActive(true);
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file);
      setBizLogoUrl(dataUrl);
      setNotice('Brand logo ready. Click Save Division to apply it to checkout.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load logo image.');
    }
  }

  async function handleSaveDivision(e: React.FormEvent) {
    e.preventDefault();
    if (!bizName.trim()) return;
    if (bizUpiId.trim() && !/^[a-zA-Z0-9._-]{2,60}@[a-zA-Z]{2,30}$/.test(bizUpiId.trim())) {
      setError('Enter a valid division UPI ID (e.g. thersk@axl) or leave it blank to use the central UPI ID.');
      return;
    }
    if (bizWebhookUrl.trim() && !/^https:\/\/[^\s]+$/i.test(bizWebhookUrl.trim())) {
      setError('Enter a valid HTTPS webhook URL (e.g. https://ayurveez-connect.vercel.app/api/youpi/webhook) or leave blank.');
      return;
    }
    setError('');
    setNotice('');
    setSavingBiz(true);
    try {
      await saveBusinessDivision({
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
        contactEmail: bizEmail,
        contactPhone: bizPhone,
        upiId: bizUpiId,
        payeeName: bizPayeeName,
        qrImageUrl: bizQrImageUrl,
        bankAccountName: bizBankAccName,
        bankAccountNumber: bizBankAccNo,
        bankIfsc: bizBankIfsc,
        bankName: bizBankName,
        bankBranch: bizBankBranch,
        webhookUrl: bizWebhookUrl.trim(),
        active: bizActive
      });
      setNotice(editingBizId ? 'Business division updated.' : 'Business division created.');
      resetDivisionForm();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save division.');
    } finally {
      setSavingBiz(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    const targetBiz = prodBizId || businesses[0]?.id;
    if (!targetBiz) {
      setError('Create a business division first.');
      return;
    }
    const amountPaise = parseRupeesToPaise(prodAmount);
    if (!amountPaise) {
      setError('Enter a valid product price.');
      return;
    }
    setError('');
    setNotice('');
    setSavingProd(true);
    try {
      await saveProductItem({
        businessId: targetBiz,
        name: prodName,
        description: prodDesc,
        category: prodCategory,
        originalAmountPaise: amountPaise,
        allowCod: prodCategory === 'physical' ? prodAllowCod : false
      });
      setProdName('');
      setProdDesc('');
      setProdAllowCod(false);
      setNotice('Product / service added to checkout catalog.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSavingProd(false);
    }
  }

  async function toggleCod(product: ProductItem) {
    if (product.category !== 'physical') return;
    try {
      await saveProductItem({
        id: product.id,
        businessId: product.businessId,
        name: product.name,
        description: product.description,
        category: product.category,
        originalAmountPaise: product.originalAmountPaise,
        allowCod: !product.allowCod,
        active: product.active
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle COD.');
    }
  }

  async function toggleProductActive(product: ProductItem) {
    try {
      await saveProductItem({
        id: product.id,
        businessId: product.businessId,
        name: product.name,
        description: product.description,
        category: product.category,
        originalAmountPaise: product.originalAmountPaise,
        allowCod: product.allowCod,
        active: !product.active
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update product status.');
    }
  }

  function copyCheckoutLink(key: string, path: string) {
    const full = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(full).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId(null), 1800);
  }

  const previewLogoSrc = safeImageUrl(bizLogoUrl);

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Business Divisions Grid */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#1E3A8A]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Ayurveez Business Divisions ({businesses.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {businesses.map((b) => {
            const rev = revenueByBiz.get(b.id) || { verified: 0, count: 0 };
            const cardLogo = safeImageUrl(b.logoUrl);
            return (
              <div
                key={b.id}
                className={`bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 ${
                  !b.active ? 'opacity-60' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-lg text-white font-display font-bold text-sm flex items-center justify-center shrink-0 overflow-hidden border border-slate-200/70"
                        style={cardLogo ? { backgroundColor: '#FFFFFF' } : { backgroundColor: b.brandColor }}
                      >
                        {cardLogo ? (
                          <img src={cardLogo} alt={b.name} className="w-full h-full object-contain p-0.5" />
                        ) : (
                          b.logoInitials
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {b.name} {!b.active && <span className="text-[11px] text-rose-600">(Paused)</span>}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{b.tagline || b.slug}</div>
                      </div>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => startEditDivision(b)}
                        title="Edit division, logo & bank/UPI account"
                        className="h-7 w-7 rounded-md border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-500 shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {b.description && (
                    <p className="mt-3 text-xs text-slate-600 leading-relaxed">{b.description}</p>
                  )}
                  <div className="mt-2.5 text-[11px] text-slate-500 space-y-0.5">
                    <div>
                      UPI:{' '}
                      <span className="font-mono text-slate-800">
                        {b.upiId || 'Central default'}
                      </span>
                    </div>
                    {b.bankAccountNumber && (
                      <div>
                        Bank:{' '}
                        <span className="font-mono text-slate-800">
                          ••••{b.bankAccountNumber.slice(-4)} ({b.bankIfsc || 'IFSC'})
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-slate-500">Verified Revenue</div>
                      <div className="font-mono font-bold tabular-nums text-slate-900">
                        {formatPaiseCompact(rev.verified)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-500">Orders</div>
                      <div className="font-mono font-semibold tabular-nums text-slate-900">
                        {rev.count}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyCheckoutLink(`biz:${b.id}`, `/checkout?business=${encodeURIComponent(b.slug)}`)}
                    className="w-full h-8 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-[#1E3A8A] inline-flex items-center justify-center gap-1.5"
                  >
                    {copiedId === `biz:${b.id}` ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Division Link Copied
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        Copy Division Checkout Link
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {canManage && (
          <form
            onSubmit={handleSaveDivision}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                {editingBizId ? (
                  <>
                    <Pencil className="w-4 h-4 text-[#1E3A8A]" />
                    Edit Business Division
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-[#1E3A8A]" />
                    Add New Business Division
                  </>
                )}
              </h3>
              {editingBizId && (
                <button
                  type="button"
                  onClick={resetDivisionForm}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Cancel edit
                </button>
              )}
            </div>

            {/* Brand identity + Checkout Color Theme */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <input
                type="text"
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                placeholder="Division name (e.g. Ayurveez Academy)"
                className="sm:col-span-2 h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                type="text"
                value={bizInitials}
                onChange={(e) => setBizInitials(e.target.value)}
                placeholder="Initials (e.g. AA)"
                maxLength={4}
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs uppercase"
              />
            </div>

            {/* Checkout Page Color Theme Presets */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Checkout Page Color Theme
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Applies to this merchant&apos;s checkout header rail, confirmation button, and accents.
                  </div>
                </div>
                <span
                  className="inline-flex items-center rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs"
                  style={{ backgroundColor: bizColor }}
                >
                  Preview: {bizColor.toUpperCase()}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { label: 'Green', hex: '#0F5132' },
                  { label: 'Blue', hex: '#1E3A8A' },
                  { label: 'Pink', hex: '#BE185D' },
                  { label: 'Indigo', hex: '#4338CA' },
                  { label: 'Teal', hex: '#0F766E' },
                  { label: 'Purple', hex: '#6D28D9' },
                  { label: 'Amber', hex: '#B45309' },
                  { label: 'Navy', hex: '#0F172A' }
                ].map((theme) => {
                  const selected = bizColor.toLowerCase() === theme.hex.toLowerCase();
                  return (
                    <button
                      key={theme.hex}
                      type="button"
                      onClick={() => setBizColor(theme.hex)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all ${
                        selected
                          ? 'border-slate-900 bg-white text-slate-900 ring-2 ring-slate-900/15'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/10 shrink-0"
                        style={{ backgroundColor: theme.hex }}
                      />
                      <span>{theme.label}</span>
                    </button>
                  );
                })}
                <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 cursor-pointer hover:border-slate-400">
                  <input
                    type="color"
                    value={bizColor}
                    onChange={(e) => setBizColor(e.target.value)}
                    aria-label="Custom checkout theme color"
                    className="h-4 w-4 rounded border-0 bg-transparent p-0 cursor-pointer"
                  />
                  <span>Custom</span>
                </label>
              </div>
            </div>

            {/* Logo Uploader */}
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div
                className="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 text-white text-xs font-bold"
                style={previewLogoSrc ? { backgroundColor: '#FFFFFF' } : { backgroundColor: bizColor }}
              >
                {previewLogoSrc ? (
                  <img src={previewLogoSrc} alt="Logo preview" className="w-full h-full object-contain p-0.5" />
                ) : (
                  bizInitials || 'LG'
                )}
              </div>
              <div className="flex-1 min-w-[200px] space-y-1">
                <div className="text-xs font-semibold text-slate-800">Brand Logo (shown on checkout header)</div>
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
                  <span className="text-[11px] text-slate-500">PNG, JPG, or WebP (auto-resized to 160px)</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={bizTagline}
                onChange={(e) => setBizTagline(e.target.value)}
                placeholder="Short tagline"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                type="email"
                value={bizEmail}
                onChange={(e) => setBizEmail(e.target.value)}
                placeholder="Contact email"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                type="text"
                value={bizPhone}
                onChange={(e) => setBizPhone(e.target.value)}
                placeholder="Contact phone"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <input
                type="text"
                value={bizDesc}
                onChange={(e) => setBizDesc(e.target.value)}
                placeholder="Division description (optional)"
                className="sm:col-span-2 h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bizActive}
                  onChange={(e) => setBizActive(e.target.checked)}
                  className="h-4 w-4 accent-[#1E3A8A]"
                />
                Division active on checkout
              </label>
            </div>

            {/* Per-Division UPI & Bank Account Override */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Division UPI &amp; Bank Account Details (Optional Override)
                </div>
                <p className="text-[11px] text-slate-500">
                  Use separate receiving UPI ID or bank account for this division (e.g. Ayurveez BAMS vs Ayurveez Connect). Leave blank to use the central Ayurveez account from Settings.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={bizUpiId}
                  onChange={(e) => setBizUpiId(e.target.value)}
                  placeholder="Division UPI ID (e.g. bams@axl)"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                />
                <input
                  type="text"
                  value={bizPayeeName}
                  onChange={(e) => setBizPayeeName(e.target.value)}
                  placeholder="Payee Name (optional)"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <input
                  type="url"
                  value={bizQrImageUrl}
                  onChange={(e) => setBizQrImageUrl(e.target.value)}
                  placeholder="Custom QR Image URL (optional)"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="text"
                  value={bizBankAccName}
                  onChange={(e) => setBizBankAccName(e.target.value)}
                  placeholder="Account Holder Name"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <input
                  type="text"
                  value={bizBankAccNo}
                  onChange={(e) => setBizBankAccNo(e.target.value)}
                  placeholder="Bank Account Number"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                />
                <input
                  type="text"
                  value={bizBankIfsc}
                  onChange={(e) => setBizBankIfsc(e.target.value)}
                  placeholder="IFSC Code"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono uppercase"
                />
                <input
                  type="text"
                  value={bizBankName}
                  onChange={(e) => setBizBankName(e.target.value)}
                  placeholder="Bank Name"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <input
                  type="text"
                  value={bizBankBranch}
                  onChange={(e) => setBizBankBranch(e.target.value)}
                  placeholder="Branch"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Live Webhook URL (Optional — for two-way sync)
                </label>
                <input
                  type="url"
                  value={bizWebhookUrl}
                  onChange={(e) => setBizWebhookUrl(e.target.value)}
                  placeholder="https://ayurveez-connect.vercel.app/api/youpi/webhook"
                  className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                />
                <p className="text-[11px] text-slate-500">
                  Signed payment events (Pending, Verified/Success, Rejected, Cancelled, Refunded) are posted here with HMAC-SHA256 using <span className="font-mono text-slate-700">YOUPI_WEBHOOK_SECRET</span> from Vercel env vars. Never enter secrets here.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingBiz}
              className="h-9 px-4 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold disabled:opacity-60"
            >
              {savingBiz
                ? 'Saving…'
                : editingBizId
                  ? 'Save Division Changes'
                  : 'Create Business Division'}
            </button>
          </form>
        )}
      </section>

      {/* Products & COD Rules */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-[#1E3A8A]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Checkout Catalog &amp; Direct Payment Links ({products.length})
          </h2>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Product / Service</th>
                  <th className="py-2.5 px-4">Division</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Original Price</th>
                  <th className="py-2.5 px-4 text-right">Cash on Delivery</th>
                  <th className="py-2.5 px-4 text-right">Link / Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const biz = businesses.find((b) => b.id === p.businessId);
                  const isPhysical = p.category === 'physical';
                  const linkPath = `/checkout?business=${encodeURIComponent(biz?.slug || p.businessId)}&product=${encodeURIComponent(p.id)}`;
                  return (
                    <tr key={p.id} className={!p.active ? 'opacity-55' : ''}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        {p.description && (
                          <div className="text-xs text-slate-500">{p.description}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {biz?.name || p.businessId}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-700 whitespace-nowrap">
                        {p.category}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatPaiseCompact(p.originalAmountPaise)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isPhysical ? (
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => toggleCod(p)}
                            className={`h-7 px-2.5 rounded-md text-xs font-semibold border transition-colors ${
                              p.allowCod
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-slate-50 text-slate-500'
                            }`}
                          >
                            {p.allowCod ? 'COD Enabled' : 'COD Off'}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Online only</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => copyCheckoutLink(`prod:${p.id}`, linkPath)}
                          className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-medium text-[#1E3A8A] inline-flex items-center gap-1"
                        >
                          {copiedId === `prod:${p.id}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedId === `prod:${p.id}` ? 'Copied' : 'Link'}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => toggleProductActive(p)}
                            className={`h-7 px-2.5 rounded-md border text-xs font-medium ${
                              p.active
                                ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {p.active ? 'Hide' : 'Enable'}
                          </button>
                        )}
                        {canManage &&
                          (confirmDeleteProdId === p.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingProdId === p.id}
                                onClick={() => handleDeleteProduct(p)}
                                className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
                              >
                                {deletingProdId === p.id ? 'Deleting…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProdId(null)}
                                className="h-7 px-2 rounded-md border border-slate-200 text-slate-600 text-xs"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProdId(p.id)}
                              title={`Delete ${p.name}`}
                              aria-label={`Delete ${p.name}`}
                              className="h-7 w-7 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center justify-center align-middle"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {canManage && (
          <form
            onSubmit={handleSaveProduct}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Add Product / Service</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={prodBizId || businesses[0]?.id || ''}
                onChange={(e) => setProdBizId(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="Item / consultation name"
                className="sm:col-span-2 h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={prodAmount}
                onChange={(e) => setProdAmount(e.target.value)}
                placeholder="Price (INR)"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <select
                value={prodCategory}
                onChange={(e) => {
                  const next = e.target.value as ProductCategory;
                  setProdCategory(next);
                  if (next !== 'physical') setProdAllowCod(false);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="service">Digital Service / Course (No COD)</option>
                <option value="consultation">Doctor Consultation (No COD)</option>
                <option value="physical">Physical Product (COD Optional)</option>
              </select>
              <input
                type="text"
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                placeholder="Short description"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <label
                className={`flex items-center gap-2 text-xs ${
                  prodCategory === 'physical' ? 'text-slate-800 cursor-pointer' : 'text-slate-400 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={prodCategory !== 'physical'}
                  checked={prodCategory === 'physical' && prodAllowCod}
                  onChange={(e) => setProdAllowCod(e.target.checked)}
                  className="h-4 w-4 accent-[#1E3A8A]"
                />
                Enable Cash on Delivery
              </label>
            </div>
            <button
              type="submit"
              disabled={savingProd}
              className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              {savingProd ? 'Adding…' : 'Add to Catalog'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
