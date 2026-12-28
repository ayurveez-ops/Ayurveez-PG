import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  LayoutGrid,
  Link2,
  List,
  Minus,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X
} from 'lucide-react';
import {
  computeChargesBreakdown,
  computeEmiPlan,
  formatPaiseCompact,
  formatPaisePlain,
  parseRupeesToPaise,
  productCategoryLabel
} from '../../domain/money';
import type {
  BusinessDivision,
  ProductCategory,
  ProductItem
} from '../../domain/types';
import {
  deleteProductItem,
  saveProductItem,
  toggleProductActive as toggleProductActiveStore,
  updateProductStock,
  upsertSyncedProducts
} from '../../lib/firestoreStore';
import { resizeImageFileToDataUrl } from '../../lib/imageUtils';
import {
  dispatchCatalogUpdatedWebhook,
  fetchMerchantCatalogFromServer,
  normalizeProductImageUrl
} from '../../lib/notifyClient';

interface CatalogManagerSectionProps {
  businesses: BusinessDivision[];
  products: ProductItem[];
  canManage: boolean;
  onRefresh: () => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

interface DraftChargeRow {
  uid: string;
  label: string;
  type: 'fixed' | 'percent';
  value: string;
}

const PAGE_SIZE = 20;

const CHARGE_PRESETS: Array<{ label: string; type: 'fixed' | 'percent'; value: string }> = [
  { label: 'GST (18%)', type: 'percent', value: '18' },
  { label: 'GST (5%)', type: 'percent', value: '5' },
  { label: 'Platform Fee', type: 'fixed', value: '25' },
  { label: 'Gateway Fee (2%)', type: 'percent', value: '2' },
  { label: 'Shipping', type: 'fixed', value: '50' }
];

type StatusFilter = 'all' | 'active' | 'hidden' | 'low_stock' | 'out_of_stock';
type PaymentFilter = 'all' | 'cod' | 'emi' | 'upi' | 'bank';
type SortOption = 'updated_desc' | 'price_asc' | 'price_desc' | 'name_asc' | 'stock_asc';

function createChargeUid() {
  return `chg_${Math.random().toString(36).slice(2, 9)}`;
}

function formatShortDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

function ProductThumb({
  src,
  alt,
  size = 'sm',
  outOfStock = false
}: {
  src: string;
  alt: string;
  size?: 'sm' | 'grid';
  outOfStock?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (size === 'grid') {
    return (
      <div className="relative h-32 w-full rounded-lg border border-slate-200/80 bg-slate-50 overflow-hidden flex items-center justify-center">
        {src && !failed ? (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            onError={() => setFailed(true)}
            className={`h-full w-full object-cover ${outOfStock ? 'grayscale opacity-70' : ''}`}
          />
        ) : (
          <Package className="w-8 h-8 text-slate-300" />
        )}
        {outOfStock && (
          <span className="absolute inset-x-1.5 bottom-1.5 rounded bg-rose-600/95 px-1.5 py-0.5 text-center text-[9px] font-bold uppercase tracking-wide text-white shadow-xs">
            Out of Stock
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="h-11 w-11 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Package className="w-4 h-4 text-slate-300" />
      )}
    </div>
  );
}

export function CatalogManagerSection({
  businesses,
  products,
  canManage,
  onRefresh,
  onNotice,
  onError
}: CatalogManagerSectionProps) {
  // Merchant catalog sync state
  const [syncBizId, setSyncBizId] = useState(businesses[0]?.id || '');
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [showSyncBar, setShowSyncBar] = useState(false);

  // Toolbar: Search, Merchant Filter, Extra Filters, Sort, View Mode, Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBizId, setFilterBizId] = useState('all');
  const [filterCategory, setFilterCategory] = useState<'all' | ProductCategory>('all');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [filterPayment, setFilterPayment] = useState<PaymentFilter>('all');
  const [showExtraFilters, setShowExtraFilters] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('updated_desc');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [showAll, setShowAll] = useState(false);

  // Inline item states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [deletingProdId, setDeletingProdId] = useState<string | null>(null);
  const [stockBusyId, setStockBusyId] = useState<string | null>(null);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [stockDraft, setStockDraft] = useState('');

  // Add / Edit Item Modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodExternalId, setProdExternalId] = useState('');
  const [prodBizId, setProdBizId] = useState(businesses[0]?.id || '');
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodCategory, setProdCategory] = useState<ProductCategory>('physical');
  const [prodBaseAmount, setProdBaseAmount] = useState('');
  const [prodStockInput, setProdStockInput] = useState('');
  const [prodMfgDate, setProdMfgDate] = useState('');
  const [prodExpDate, setProdExpDate] = useState('');
  const [prodDurationMonths, setProdDurationMonths] = useState('12');
  const [prodAllowUpi, setProdAllowUpi] = useState(true);
  const [prodAllowBank, setProdAllowBank] = useState(true);
  const [prodAllowCod, setProdAllowCod] = useState(false);
  const [prodAllowEmi, setProdAllowEmi] = useState(false);
  const [prodEmiInstallments, setProdEmiInstallments] = useState<2 | 3>(3);
  const [prodActive, setProdActive] = useState(true);
  const [chargeRows, setChargeRows] = useState<DraftChargeRow[]>([]);
  const [savingProd, setSavingProd] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    if (!itemModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingProd) {
        setItemModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemModalOpen, savingProd]);

  const bizMap = useMemo(() => {
    const map = new Map<string, BusinessDivision>();
    for (const b of businesses) map.set(b.id, b);
    return map;
  }, [businesses]);

  const extraFilterCount =
    (filterCategory !== 'all' ? 1 : 0) +
    (filterStatus !== 'all' ? 1 : 0) +
    (filterPayment !== 'all' ? 1 : 0);

  const hasActiveFilters =
    searchQuery.trim() !== '' || filterBizId !== 'all' || extraFilterCount > 0;

  function resetFilters() {
    setSearchQuery('');
    setFilterBizId('all');
    setFilterCategory('all');
    setFilterStatus('all');
    setFilterPayment('all');
    setShowAll(false);
  }

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (filterBizId !== 'all' && p.businessId !== filterBizId) return false;
      if (filterCategory !== 'all' && p.category !== filterCategory) return false;
      if (filterStatus === 'active' && !p.active) return false;
      if (filterStatus === 'hidden' && p.active) return false;
      if (filterStatus === 'out_of_stock' && p.active && p.stockQuantity !== 0) return false;
      if (
        filterStatus === 'low_stock' &&
        (p.stockQuantity === undefined || p.stockQuantity <= 0 || p.stockQuantity > 5)
      ) {
        return false;
      }
      if (filterPayment === 'cod' && !(p.category === 'physical' && p.allowCod)) return false;
      if (filterPayment === 'emi' && !(p.category !== 'physical' && p.allowEmi)) return false;
      if (filterPayment === 'upi' && p.allowUpi === false) return false;
      if (filterPayment === 'bank' && p.allowBankTransfer === false) return false;
      if (q) {
        const bizName = bizMap.get(p.businessId)?.name || '';
        const haystack = `${p.name} ${p.description || ''} ${p.externalId || ''} ${bizName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'price_asc') return a.originalAmountPaise - b.originalAmountPaise;
      if (sortBy === 'price_desc') return b.originalAmountPaise - a.originalAmountPaise;
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'stock_asc') {
        const sa = a.stockQuantity ?? Number.MAX_SAFE_INTEGER;
        const sb = b.stockQuantity ?? Number.MAX_SAFE_INTEGER;
        if (sa !== sb) return sa - sb;
        return a.name.localeCompare(b.name);
      }
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
    return sorted;
  }, [products, searchQuery, filterBizId, filterCategory, filterStatus, filterPayment, sortBy, bizMap]);

  const visibleProducts = showAll ? filteredProducts : filteredProducts.slice(0, PAGE_SIZE);
  const hasMoreItems = filteredProducts.length > PAGE_SIZE;

  const stats = useMemo(() => {
    let active = 0;
    let hidden = 0;
    let lowOrOut = 0;
    for (const p of products) {
      if (p.active) active++;
      else hidden++;
      if (!p.active || (p.stockQuantity !== undefined && p.stockQuantity <= 5)) lowOrOut++;
    }
    return { active, hidden, lowOrOut };
  }, [products]);

  // Live price & charges calculation for Add/Edit modal
  const formBasePaise = parseRupeesToPaise(prodBaseAmount) || 0;
  const chargeCalc = useMemo(() => {
    const parsedRows = chargeRows
      .filter((r) => r.label.trim() && Number(r.value) > 0)
      .map((r) => ({
        label: r.label.trim(),
        type: r.type,
        value: Number(r.value)
      }));
    return computeChargesBreakdown(formBasePaise, parsedRows);
  }, [formBasePaise, chargeRows]);

  const formEmiPreview = useMemo(() => {
    if (prodCategory === 'physical' || !prodAllowEmi || chargeCalc.finalAmountPaise < 200) {
      return null;
    }
    return computeEmiPlan({
      totalPaise: chargeCalc.finalAmountPaise,
      installments: prodEmiInstallments,
      durationMonths: Number(prodDurationMonths) || 12
    });
  }, [prodCategory, prodAllowEmi, prodEmiInstallments, prodDurationMonths, chargeCalc.finalAmountPaise]);

  function openNewItemModal() {
    setEditingProdId(null);
    setProdExternalId('');
    setProdBizId(filterBizId !== 'all' ? filterBizId : businesses[0]?.id || '');
    setProdName('');
    setProdDesc('');
    setProdImageUrl('');
    setProdCategory('physical');
    setProdBaseAmount('');
    setProdStockInput('');
    setProdMfgDate('');
    setProdExpDate('');
    setProdDurationMonths('12');
    setProdAllowUpi(true);
    setProdAllowBank(true);
    setProdAllowCod(false);
    setProdAllowEmi(false);
    setProdEmiInstallments(3);
    setProdActive(true);
    setChargeRows([]);
    setModalError('');
    setItemModalOpen(true);
  }

  function openEditItemModal(p: ProductItem) {
    setEditingProdId(p.id);
    setProdExternalId(p.externalId || '');
    setProdBizId(p.businessId);
    setProdName(p.name);
    setProdDesc(p.description || '');
    setProdImageUrl(p.imageUrl || '');
    setProdCategory(p.category);
    const basePaise =
      p.baseAmountPaise !== undefined && p.totalChargesPaise && p.totalChargesPaise > 0
        ? p.baseAmountPaise
        : p.originalAmountPaise;
    setProdBaseAmount(formatPaisePlain(basePaise).replace(/\.00$/, ''));
    setProdStockInput(p.stockQuantity !== undefined ? String(p.stockQuantity) : '');
    setProdMfgDate(p.manufacturingDate || '');
    setProdExpDate(p.expiryDate || '');
    setProdDurationMonths(String(p.durationMonths || 12));
    setProdAllowUpi(p.allowUpi !== false);
    setProdAllowBank(p.allowBankTransfer !== false);
    setProdAllowCod(p.category === 'physical' ? Boolean(p.allowCod) : false);
    setProdAllowEmi(p.category !== 'physical' ? Boolean(p.allowEmi) : false);
    setProdEmiInstallments(p.emiInstallments === 2 ? 2 : 3);
    setProdActive(p.active);
    setChargeRows(
      (p.charges || []).map((c) => ({
        uid: createChargeUid(),
        label: c.label,
        type: c.type,
        value: String(c.value)
      }))
    );
    setModalError('');
    setItemModalOpen(true);
  }

  async function handleProductImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setModalError('');
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, { maxDim: 480, label: 'Product image' });
      setProdImageUrl(dataUrl);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to process image file.');
    }
  }

  function addChargeRow(preset?: { label: string; type: 'fixed' | 'percent'; value: string }) {
    if (chargeRows.length >= 10) {
      setModalError('Maximum 10 extra charge rows are allowed per item.');
      return;
    }
    setChargeRows((prev) => [
      ...prev,
      {
        uid: createChargeUid(),
        label: preset?.label || '',
        type: preset?.type || 'fixed',
        value: preset?.value || ''
      }
    ]);
  }

  function updateChargeRow(uid: string, patch: Partial<DraftChargeRow>) {
    setChargeRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  }

  function removeChargeRow(uid: string) {
    setChargeRows((prev) => prev.filter((r) => r.uid !== uid));
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    const targetBiz = prodBizId || businesses[0]?.id;
    if (!targetBiz) {
      setModalError('Register a business division first.');
      return;
    }
    if (!prodName.trim()) {
      setModalError('Enter a product or service title.');
      return;
    }
    const basePaise = parseRupeesToPaise(prodBaseAmount);
    if (!basePaise) {
      setModalError('Enter a valid price between ₹1 and ₹5,00,000.');
      return;
    }
    const isPhysical = prodCategory === 'physical';
    const effectiveCod = isPhysical ? prodAllowCod : false;
    const effectiveEmi = isPhysical ? false : prodAllowEmi;
    if (!prodAllowUpi && !prodAllowBank && !effectiveEmi && !effectiveCod) {
      setModalError('Select at least one payment option for this item.');
      return;
    }

    const rawImg = prodImageUrl.trim();
    const normalizedImg = rawImg ? normalizeProductImageUrl(rawImg) : '';
    if (rawImg && !normalizedImg) {
      setModalError('Enter a valid image link (Google Drive or https:// URL) or upload a PNG/JPG/WebP file.');
      return;
    }

    const cleanedCharges = chargeRows
      .filter((r) => r.label.trim() && Number(r.value) > 0)
      .map((r) => ({
        label: r.label.trim().slice(0, 60),
        type: r.type,
        value: Number(r.value)
      }));

    let parsedStock: number | null = null;
    if (prodStockInput.trim() !== '') {
      const n = Number(prodStockInput.trim());
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        setModalError('Stock quantity must be a whole number between 0 and 1,000,000 (or leave blank for unlimited).');
        return;
      }
      parsedStock = Math.round(n);
    }

    setModalError('');
    onError('');
    onNotice('');
    setSavingProd(true);
    const safeDuration =
      !isPhysical && Number(prodDurationMonths) >= 1
        ? Math.min(60, Math.round(Number(prodDurationMonths)))
        : undefined;

    try {
      await saveProductItem({
        id: editingProdId || undefined,
        businessId: targetBiz,
        externalId: prodExternalId || undefined,
        name: prodName,
        description: prodDesc,
        imageUrl: normalizedImg,
        category: prodCategory,
        originalAmountPaise: basePaise,
        baseAmountPaise: basePaise,
        charges: cleanedCharges,
        stockQuantity: parsedStock,
        manufacturingDate: isPhysical ? prodMfgDate : undefined,
        expiryDate: isPhysical ? prodExpDate : undefined,
        durationMonths: safeDuration,
        allowUpi: prodAllowUpi,
        allowBankTransfer: prodAllowBank,
        allowCod: effectiveCod,
        allowEmi: effectiveEmi,
        emiInstallments: prodEmiInstallments,
        active: prodActive
      });
      const bizObj = bizMap.get(targetBiz);
      void dispatchCatalogUpdatedWebhook({
        businessId: targetBiz,
        businessName: bizObj?.name || '',
        changeType: 'product_saved'
      });
      onNotice(
        editingProdId
          ? `Updated "${prodName.trim()}" in Checkout Catalog.`
          : `Added "${prodName.trim()}" to Checkout Catalog.`
      );
      setItemModalOpen(false);
      onRefresh();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save catalog item.');
    } finally {
      setSavingProd(false);
    }
  }

  async function handleFetchMerchantCatalog() {
    const targetId = syncBizId || businesses[0]?.id;
    const biz = businesses.find((b) => b.id === targetId);
    if (!biz) {
      onError('Select a business division to sync from.');
      return;
    }
    onError('');
    onNotice('');
    setSyncingCatalog(true);
    try {
      const res = await fetchMerchantCatalogFromServer({
        businessId: biz.id,
        catalogUrl: biz.catalogUrl
      });
      if (!res.ok) {
        onError(res.error || 'Could not fetch catalog from merchant website.');
        return;
      }
      const items = res.items || [];
      if (items.length === 0) {
        onNotice(`Connected to ${res.targetUrl || biz.name}, but no active catalog items were returned.`);
        return;
      }
      const summary = await upsertSyncedProducts(biz, items);
      onNotice(
        `Synced ${summary.total} item(s) from ${biz.name} (${summary.created} new, ${summary.updated} updated).`
      );
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Catalog sync failed.');
    } finally {
      setSyncingCatalog(false);
    }
  }

  async function handleQuickStockSave(product: ProductItem, nextStock: number | null) {
    setStockBusyId(product.id);
    onError('');
    try {
      await updateProductStock(product, nextStock);
      const bizObj = bizMap.get(product.businessId);
      void dispatchCatalogUpdatedWebhook({
        businessId: product.businessId,
        businessName: bizObj?.name || '',
        changeType: 'product_saved'
      });
      setEditingStockId(null);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update stock quantity.');
    } finally {
      setStockBusyId(null);
    }
  }

  async function handleToggleActive(product: ProductItem) {
    onError('');
    try {
      await toggleProductActiveStore(product, !product.active);
      const bizObj = bizMap.get(product.businessId);
      void dispatchCatalogUpdatedWebhook({
        businessId: product.businessId,
        businessName: bizObj?.name || '',
        changeType: 'product_saved'
      });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update visibility.');
    }
  }

  async function handleDeleteProduct(product: ProductItem) {
    onError('');
    onNotice('');
    setDeletingProdId(product.id);
    try {
      await deleteProductItem(product);
      const bizObj = bizMap.get(product.businessId);
      void dispatchCatalogUpdatedWebhook({
        businessId: product.businessId,
        businessName: bizObj?.name || '',
        changeType: 'product_deleted'
      });
      if (editingProdId === product.id) {
        setItemModalOpen(false);
      }
      setConfirmDeleteProdId(null);
      onNotice(`Deleted "${product.name}" from Checkout Catalog.`);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to delete item.');
    } finally {
      setDeletingProdId(null);
    }
  }

  function copyCheckoutLink(key: string, path: string) {
    const full = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(full).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId(null), 1800);
  }

  function renderStockControl(p: ProductItem) {
    const busy = stockBusyId === p.id;
    const isEditingThis = editingStockId === p.id;

    if (isEditingThis && canManage) {
      return (
        <div className="inline-flex items-center gap-1">
          <input
            type="number"
            min="0"
            max="1000000"
            value={stockDraft}
            onChange={(e) => setStockDraft(e.target.value)}
            placeholder="∞"
            aria-label={`Stock quantity for ${p.name}`}
            className="h-7 w-16 rounded-md border border-slate-300 bg-white px-1.5 text-xs font-mono tabular-nums"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const trimmed = stockDraft.trim();
              if (trimmed === '') {
                void handleQuickStockSave(p, null);
              } else {
                const n = Number(trimmed);
                if (Number.isFinite(n) && n >= 0) {
                  void handleQuickStockSave(p, Math.min(1_000_000, Math.round(n)));
                }
              }
            }}
            className="h-7 px-2 rounded-md bg-[#0F5132] text-white text-[11px] font-semibold disabled:opacity-60"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditingStockId(null)}
            aria-label="Cancel stock edit"
            className="h-7 w-7 rounded-md border border-slate-200 text-slate-500 inline-flex items-center justify-center hover:bg-slate-50"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      );
    }

    if (!p.active) {
      return (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
            Out of Stock
          </span>
          {canManage && p.stockQuantity !== undefined && (
            <button
              type="button"
              onClick={() => {
                setEditingStockId(p.id);
                setStockDraft(String(p.stockQuantity));
              }}
              title="Click to adjust stored stock quantity"
              className="text-[10px] font-mono text-slate-500 hover:text-slate-800 hover:underline"
            >
              ({p.stockQuantity})
            </button>
          )}
        </div>
      );
    }

    if (p.stockQuantity === undefined) {
      return (
        <div className="inline-flex items-center gap-1.5">
          <span className="text-[11px] text-slate-500">Unlimited</span>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingStockId(p.id);
                setStockDraft(p.category === 'physical' ? '10' : '');
              }}
              className="text-[10px] font-semibold text-[#1E3A8A] hover:underline"
            >
              Set
            </button>
          )}
        </div>
      );
    }

    const qty = p.stockQuantity;
    const toneClass =
      qty === 0
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : qty <= 5
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800';
    const labelText = qty === 0 ? 'Out' : `${qty}`;

    return (
      <div className="inline-flex items-center gap-1">
        {canManage && (
          <button
            type="button"
            disabled={busy || qty <= 0}
            onClick={() => handleQuickStockSave(p, Math.max(0, qty - 1))}
            aria-label={`Stock out for ${p.name}`}
            title="Stock out (−1)"
            className="h-6 w-6 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center disabled:opacity-35"
          >
            <Minus className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          disabled={!canManage}
          onClick={() => {
            setEditingStockId(p.id);
            setStockDraft(String(qty));
          }}
          title={canManage ? 'Click to set exact stock quantity' : undefined}
          className={`h-6 min-w-[38px] px-2 rounded border text-[11px] font-semibold font-mono tabular-nums ${toneClass}`}
        >
          {labelText}
        </button>
        {canManage && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleQuickStockSave(p, qty + 1)}
            aria-label={`Stock in for ${p.name}`}
            title="Stock in (+1)"
            className="h-6 w-6 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center disabled:opacity-35"
          >
            <Plus className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  }

  function renderPaymentTags(p: ProductItem) {
    const isPhysical = p.category === 'physical';
    return (
      <div className="flex flex-wrap gap-1">
        {p.allowUpi !== false && (
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
            UPI
          </span>
        )}
        {p.allowBankTransfer !== false && (
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
            Bank
          </span>
        )}
        {!isPhysical && p.allowEmi && (
          <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
            EMI {p.emiInstallments || 3}×
          </span>
        )}
        {isPhysical && p.allowCod && (
          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            COD
          </span>
        )}
      </div>
    );
  }

  function renderPriceCell(p: ProductItem, alignRight = false) {
    const hasCharges = Boolean(p.totalChargesPaise && p.totalChargesPaise > 0);
    const base = p.baseAmountPaise ?? p.originalAmountPaise;
    return (
      <div className={alignRight ? 'text-right' : 'text-left'}>
        <div className="font-mono text-xs font-bold tabular-nums text-slate-900">
          {formatPaiseCompact(p.originalAmountPaise)}
        </div>
        {hasCharges && (
          <div className="text-[10px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {formatPaiseCompact(base)} + {formatPaiseCompact(p.totalChargesPaise!)}
          </div>
        )}
      </div>
    );
  }

  const modalPreviewImg = normalizeProductImageUrl(prodImageUrl);
  const isDataUrlImage = prodImageUrl.trim().startsWith('data:image/');

  return (
    <section className="space-y-3.5">
      {/* Section Heading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1E3A8A]/10 text-[#1E3A8A]">
            <Package className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 leading-tight">
              Checkout Catalog &amp; Direct Payment Links
            </h2>
            <p className="text-[11px] text-slate-500">
              {products.length} total · {stats.active} in stock · {stats.hidden} hidden (Out of Stock)
              {stats.lowOrOut > 0 ? ` · ${stats.lowOrOut} low/out` : ''}
            </p>
          </div>
        </div>

        {canManage && businesses.length > 0 && (
          <button
            type="button"
            onClick={() => setShowSyncBar((v) => !v)}
            className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition ${
              showSyncBar
                ? 'border-[#1E3A8A]/40 bg-[#1E3A8A]/5 text-[#1E3A8A]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
            Sync from Merchant
          </button>
        )}
      </div>

      {/* Collapsible Merchant Sync Bar */}
      {showSyncBar && canManage && businesses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <span className="text-xs font-medium text-slate-600">Fetch catalog from:</span>
          <select
            value={syncBizId || businesses[0]?.id || ''}
            onChange={(e) => setSyncBizId(e.target.value)}
            aria-label="Select business to sync catalog from"
            className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800"
          >
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={syncingCatalog}
            onClick={handleFetchMerchantCatalog}
            className="h-8 px-3 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${syncingCatalog ? 'animate-spin' : ''}`} />
            {syncingCatalog ? 'Fetching…' : 'Fetch & Sync Now'}
          </button>
          <button
            type="button"
            onClick={() => setShowSyncBar(false)}
            className="ml-auto h-7 w-7 rounded-md text-slate-400 hover:text-slate-700 inline-flex items-center justify-center"
            aria-label="Close sync bar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Single Clean Toolbar Row */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2">
          {/* Search */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products, courses, subscriptions…"
              className="w-full h-9 rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/10"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Merchant-wise filter */}
            <select
              value={filterBizId}
              onChange={(e) => setFilterBizId(e.target.value)}
              aria-label="Filter by merchant business"
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 max-w-[180px]"
            >
              <option value="all">All Businesses</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            {/* Sort */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort catalog items"
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700"
            >
              <option value="updated_desc">Recent</option>
              <option value="price_asc">Price: Low → High</option>
              <option value="price_desc">Price: High → Low</option>
              <option value="name_asc">Name: A → Z</option>
              <option value="stock_asc">Stock: Low → High</option>
            </select>

            {/* Extra Filters Toggle */}
            <button
              type="button"
              onClick={() => setShowExtraFilters((v) => !v)}
              className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition ${
                showExtraFilters || extraFilterCount > 0
                  ? 'border-[#1E3A8A]/40 bg-[#1E3A8A]/5 text-[#1E3A8A]'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filter</span>
              {extraFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded bg-[#1E3A8A] px-1 text-[10px] font-bold text-white">
                  {extraFilterCount}
                </span>
              )}
            </button>

            {/* List / Grid Toggle */}
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                title="List view"
                className={`h-8 w-8 rounded-md inline-flex items-center justify-center transition ${
                  viewMode === 'list'
                    ? 'bg-white text-[#1E3A8A] shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                title="Grid view"
                className={`h-8 w-8 rounded-md inline-flex items-center justify-center transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-[#1E3A8A] shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

            {/* Add Item Button */}
            {canManage && businesses.length > 0 && (
              <button
                type="button"
                onClick={openNewItemModal}
                className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            )}
          </div>
        </div>

        {/* Optional expanded filter row */}
        {showExtraFilters && (
          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value as 'all' | ProductCategory)}
              aria-label="Filter by category"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700"
            >
              <option value="all">All Categories</option>
              <option value="physical">Physical Product</option>
              <option value="course">Course</option>
              <option value="subscription">Subscription</option>
              <option value="consultation">Consultation</option>
              <option value="service">Digital Service</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700"
            >
              <option value="all">All Status</option>
              <option value="active">Active Only</option>
              <option value="hidden">Hidden (Out of Stock)</option>
              <option value="low_stock">Low Stock (1–5)</option>
              <option value="out_of_stock">Out of Stock (0 / Hidden)</option>
            </select>
            <select
              value={filterPayment}
              onChange={(e) => setFilterPayment(e.target.value as PaymentFilter)}
              aria-label="Filter by payment option"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700"
            >
              <option value="all">All Payment Methods</option>
              <option value="upi">UPI / QR</option>
              <option value="bank">Bank Transfer</option>
              <option value="emi">EMI Enabled</option>
              <option value="cod">COD Enabled</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                Clear All
              </button>
            )}
            <span className="ml-auto text-[11px] text-slate-500 font-mono tabular-nums">
              {visibleProducts.length} of {filteredProducts.length}
            </span>
          </div>
        )}
      </div>

      {/* Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Package className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">
            {hasActiveFilters ? 'No items match your search or filters' : 'Your catalog is empty'}
          </p>
          <p className="text-xs text-slate-500">
            {hasActiveFilters
              ? 'Try clearing your search or switching business filters.'
              : 'Click Add Item to register your first product, course, or subscription.'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            )}
            {canManage && businesses.length > 0 && (
              <button
                type="button"
                onClick={openNewItemModal}
                className="h-8 px-3.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* ==================== LIST VIEW ==================== */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-4">Business &amp; Type</th>
                  <th className="py-2.5 px-4">Stock (In / Out)</th>
                  <th className="py-2.5 px-4">Payments</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleProducts.map((p) => {
                  const biz = bizMap.get(p.businessId);
                  const isPhysical = p.category === 'physical';
                  const thumbSrc = normalizeProductImageUrl(p.imageUrl);
                  const linkPath = `/checkout?business=${encodeURIComponent(biz?.slug || p.businessId)}&product=${encodeURIComponent(p.id)}`;
                  const mfgText = formatShortDate(p.manufacturingDate);
                  const expText = formatShortDate(p.expiryDate);

                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-slate-50/60 transition ${!p.active ? 'bg-slate-50/60 opacity-65' : ''}`}
                    >
                      <td className="py-3 px-4 min-w-[240px]">
                        <div className="flex items-start gap-3">
                          <ProductThumb src={thumbSrc} alt={p.name} size="sm" outOfStock={!p.active || p.stockQuantity === 0} />
                          <div className="min-w-0">
                            <div className="font-medium text-sm text-slate-900 flex flex-wrap items-center gap-1.5">
                              <a
                                href={linkPath}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Open payment page for ${p.name}`}
                                className="truncate max-w-[240px] hover:text-[#1E3A8A] hover:underline underline-offset-2 transition"
                              >
                                {p.name}
                              </a>
                              {!p.active && (
                                <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                  Out of Stock
                                </span>
                              )}
                            </div>
                            {p.description && (
                              <div className="text-[11px] text-slate-500 line-clamp-1">{p.description}</div>
                            )}
                            {isPhysical && (mfgText || expText) && (
                              <div className="mt-0.5 text-[10px] font-mono text-slate-500">
                                {mfgText ? `MFG ${mfgText}` : ''}
                                {mfgText && expText ? ' · ' : ''}
                                {expText ? `EXP ${expText}` : ''}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className="font-medium text-slate-800">{biz?.name || p.businessId}</div>
                        <div className="text-[11px] text-slate-500">
                          {productCategoryLabel(p.category)}
                          {!isPhysical && p.durationMonths ? ` · ${p.durationMonths} mo` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">{renderStockControl(p)}</td>

                      <td className="py-3 px-4 whitespace-nowrap">{renderPaymentTags(p)}</td>

                      <td className="py-3 px-4 whitespace-nowrap">{renderPriceCell(p, true)}</td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => copyCheckoutLink(`prod:${p.id}`, linkPath)}
                            title="Copy checkout link"
                            className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-[#1E3A8A] inline-flex items-center gap-1"
                          >
                            {copiedId === `prod:${p.id}` ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedId === `prod:${p.id}` ? 'Copied' : 'Link'}
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditItemModal(p)}
                                title={`Edit ${p.name}`}
                                aria-label={`Edit ${p.name}`}
                                className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(p)}
                                title={p.active ? 'Hide (mark Out of Stock)' : 'Show (mark In Stock)'}
                                aria-label={p.active ? `Hide ${p.name} and mark Out of Stock` : `Show ${p.name} on checkout`}
                                className={`h-7 w-7 rounded-md border inline-flex items-center justify-center ${
                                  p.active
                                    ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {p.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                              {confirmDeleteProdId === p.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={deletingProdId === p.id}
                                    onClick={() => handleDeleteProduct(p)}
                                    className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-60"
                                  >
                                    {deletingProdId === p.id ? '…' : 'Delete'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteProdId(null)}
                                    className="h-7 px-2 rounded-md border border-slate-200 text-slate-600 text-[11px]"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProdId(p.id)}
                                  title={`Delete ${p.name}`}
                                  aria-label={`Delete ${p.name}`}
                                  className="h-7 w-7 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ==================== GRID VIEW (3-Column Mobile Friendly) ==================== */
        <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3.5">
          {visibleProducts.map((p) => {
            const biz = bizMap.get(p.businessId);
            const isPhysical = p.category === 'physical';
            const thumbSrc = normalizeProductImageUrl(p.imageUrl);
            const linkPath = `/checkout?business=${encodeURIComponent(biz?.slug || p.businessId)}&product=${encodeURIComponent(p.id)}`;
            const mfgText = formatShortDate(p.manufacturingDate);
            const expText = formatShortDate(p.expiryDate);

            return (
              <article
                key={p.id}
                className={`bg-white border border-slate-200 rounded-xl p-2 sm:p-3 flex flex-col justify-between gap-2 sm:gap-2.5 transition hover:border-slate-300 hover:shadow-sm ${
                  !p.active ? 'opacity-65 bg-slate-50/70' : ''
                }`}
              >
                <div className="space-y-1.5 sm:space-y-2 min-w-0">
                  <ProductThumb src={thumbSrc} alt={p.name} size="grid" outOfStock={!p.active || p.stockQuantity === 0} />

                  <div className="space-y-0.5 sm:space-y-1 min-w-0">
                    <div className="hidden sm:flex items-center justify-between gap-1 text-[10px] text-slate-500">
                      <span className="truncate font-medium">{biz?.name || p.businessId}</span>
                      <span className="shrink-0">
                        {productCategoryLabel(p.category)}
                        {!isPhysical && p.durationMonths ? ` · ${p.durationMonths}m` : ''}
                      </span>
                    </div>
                    <h4 className="font-semibold text-[11px] sm:text-xs text-slate-900 leading-tight flex flex-wrap items-start gap-1">
                      <a
                        href={linkPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open payment page for ${p.name}`}
                        className="flex-1 min-w-0 line-clamp-2 hover:text-[#1E3A8A] hover:underline underline-offset-2 transition"
                      >
                        {p.name}
                      </a>
                      {!p.active && (
                        <span className="shrink-0 rounded border border-rose-200 bg-rose-50 px-1 py-0.5 text-[9px] font-bold text-rose-700">
                          Out of Stock
                        </span>
                      )}
                    </h4>
                    {p.description && (
                      <p className="hidden sm:block text-[10px] text-slate-500 line-clamp-2">{p.description}</p>
                    )}
                    {isPhysical && (mfgText || expText) && (
                      <div className="hidden sm:block text-[10px] font-mono text-slate-500">
                        {mfgText ? `MFG ${mfgText}` : ''}
                        {mfgText && expText ? ' · ' : ''}
                        {expText ? `EXP ${expText}` : ''}
                      </div>
                    )}
                  </div>

                  <div className="hidden sm:block">{renderPaymentTags(p)}</div>
                </div>

                <div className="pt-1.5 sm:pt-2 border-t border-slate-100 space-y-1.5 sm:space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    {renderPriceCell(p, false)}
                    <div className="scale-[0.88] origin-left sm:scale-100">
                      {renderStockControl(p)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => copyCheckoutLink(`prod:${p.id}`, linkPath)}
                      aria-label={`Copy link for ${p.name}`}
                      className="flex-1 h-7 rounded-md border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-[10px] sm:text-[11px] font-medium text-[#1E3A8A] inline-flex items-center justify-center gap-1 px-1"
                    >
                      {copiedId === `prod:${p.id}` ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span className="hidden sm:inline">{copiedId === `prod:${p.id}` ? 'Copied' : 'Copy Link'}</span>
                    </button>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditItemModal(p)}
                          title={`Edit ${p.name}`}
                          aria-label={`Edit ${p.name}`}
                          className="h-7 w-7 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center shrink-0"
                        >
                          <Pencil className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(p)}
                          title={p.active ? 'Hide (mark Out of Stock)' : 'Show (mark In Stock)'}
                          aria-label={p.active ? `Hide ${p.name} and mark Out of Stock` : `Show ${p.name}`}
                          className={`hidden sm:inline-flex h-7 w-7 rounded-md border items-center justify-center shrink-0 ${
                            p.active
                              ? 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {p.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        {confirmDeleteProdId === p.id ? (
                          <button
                            type="button"
                            disabled={deletingProdId === p.id}
                            onClick={() => handleDeleteProduct(p)}
                            className="h-7 px-2 rounded-md bg-rose-600 text-white text-[10px] font-semibold shrink-0"
                          >
                            OK
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProdId(p.id)}
                            title={`Delete ${p.name}`}
                            aria-label={`Delete ${p.name}`}
                            className="hidden sm:inline-flex h-7 w-7 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 20-Item Pagination Footer */}
      {hasMoreItems && (
        <div className="flex items-center justify-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="h-9 px-5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shadow-2xs transition"
          >
            {showAll
              ? `Show First ${PAGE_SIZE}`
              : `View All (${filteredProducts.length} Items)`}
          </button>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT CATALOG ITEM ==================== */}
      {itemModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="catalog-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingProd) {
              setItemModalOpen(false);
            }
          }}
        >
          <form
            onSubmit={handleSaveProduct}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            {/* Sticky Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-white shrink-0">
              <div>
                <h3 id="catalog-modal-title" className="font-display text-base font-semibold text-slate-900">
                  {editingProdId ? 'Edit Catalog Item' : 'Add Product / Service'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set pricing, optional extra charges, product photo, stock or duration, and allowed payment options.
                </p>
              </div>
              <button
                type="button"
                disabled={savingProd}
                onClick={() => setItemModalOpen(false)}
                aria-label="Close modal"
                className="h-8 w-8 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40">
              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  {modalError}
                </div>
              )}

              {/* 1. Core Item Details */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Business Division <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={prodBizId}
                      onChange={(e) => setProdBizId(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      {businesses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Item Type <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={prodCategory}
                      onChange={(e) => {
                        const next = e.target.value as ProductCategory;
                        setProdCategory(next);
                        if (next === 'physical') {
                          setProdAllowEmi(false);
                        } else {
                          setProdAllowCod(false);
                        }
                      }}
                      className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      <option value="physical">Physical Product</option>
                      <option value="course">Course</option>
                      <option value="subscription">Subscription</option>
                      <option value="consultation">Consultation</option>
                      <option value="service">Digital Service</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Product / Service Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder={
                      prodCategory === 'physical'
                        ? 'e.g. Triphala Wellness Pack'
                        : 'e.g. BAMS Annual Course Pass'
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs focus:border-[#1E3A8A] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/10"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-600">Description (Optional)</label>
                  <textarea
                    rows={2}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="Short description shown on checkout & catalog"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#1E3A8A] focus:outline-none"
                  />
                </div>

                {/* Product Image (Upload or Google Drive Link) */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                  <div className="flex items-start gap-3">
                    <div className="h-14 w-14 rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center shrink-0">
                      {modalPreviewImg ? (
                        <img src={modalPreviewImg} alt="Item preview" className="h-full w-full object-cover" />
                      ) : (
                        <Package className="w-5 h-5 text-slate-300" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-800">
                          Product Image <span className="text-slate-400 font-normal">(Optional)</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                            <ImagePlus className="w-3.5 h-3.5 text-[#1E3A8A]" />
                            Upload
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={handleProductImageUpload}
                              className="sr-only"
                            />
                          </label>
                          {prodImageUrl && (
                            <button
                              type="button"
                              onClick={() => setProdImageUrl('')}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="w-3 h-3" />
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="relative">
                        <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={isDataUrlImage ? '' : prodImageUrl}
                          onChange={(e) => setProdImageUrl(e.target.value)}
                          placeholder={
                            isDataUrlImage
                              ? 'Uploaded image ready (clear to paste a link instead)'
                              : 'Or paste Google Drive / HTTPS image link…'
                          }
                          disabled={isDataUrlImage}
                          className="w-full h-8 rounded-md border border-slate-300 bg-white pl-8 pr-2.5 text-[11px] disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Price & Extra Charges */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Base Price / MRP (₹) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={prodBaseAmount}
                      onChange={(e) => setProdBaseAmount(e.target.value)}
                      placeholder="e.g. 499 or 8000"
                      className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                    />
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Checkout Total</span>
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {formatPaiseCompact(chargeCalc.finalAmountPaise)}
                    </span>
                  </div>
                </div>

                {/* Extra Charges Builder */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Extra Charges <span className="font-normal text-slate-400">(GST, Gateway, Platform, Shipping)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => addChargeRow()}
                      className="h-7 px-2.5 rounded-md border border-[#1E3A8A]/30 bg-[#1E3A8A]/5 hover:bg-[#1E3A8A]/10 text-[11px] font-semibold text-[#1E3A8A] inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      Add Charge
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {CHARGE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => addChargeRow(preset)}
                        className="h-6 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-medium text-slate-700"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>

                  {chargeRows.length > 0 && (
                    <div className="space-y-2">
                      {chargeRows.map((row) => (
                        <div key={row.uid} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <input
                            type="text"
                            value={row.label}
                            onChange={(e) => updateChargeRow(row.uid, { label: e.target.value })}
                            placeholder="Charge label (e.g. GST 18%)"
                            className="flex-1 min-w-[140px] h-8 rounded-md border border-slate-300 px-2.5 text-xs"
                          />
                          <select
                            value={row.type}
                            onChange={(e) =>
                              updateChargeRow(row.uid, { type: e.target.value as 'fixed' | 'percent' })
                            }
                            aria-label="Charge calculation type"
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                          >
                            <option value="fixed">₹ Fixed</option>
                            <option value="percent">% Percent</option>
                          </select>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.value}
                            onChange={(e) => updateChargeRow(row.uid, { value: e.target.value })}
                            placeholder={row.type === 'percent' ? '18' : '25'}
                            className="w-20 h-8 rounded-md border border-slate-300 px-2 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => removeChargeRow(row.uid)}
                            aria-label="Remove charge row"
                            className="h-8 w-8 rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 inline-flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {chargeCalc.totalChargesPaise > 0 && (
                    <div className="text-[11px] text-slate-600 font-mono bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2">
                      MRP {formatPaiseCompact(formBasePaise)} + Charges{' '}
                      {formatPaiseCompact(chargeCalc.totalChargesPaise)} ={' '}
                      <strong className="text-slate-900">{formatPaiseCompact(chargeCalc.finalAmountPaise)}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Conditional: Physical Product Dates & Stock OR Service Duration */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                {prodCategory === 'physical' ? (
                  <>
                    <div className="text-xs font-semibold text-slate-800">Inventory &amp; Batch Dates</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600">
                          Stock Quantity <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          value={prodStockInput}
                          onChange={(e) => setProdStockInput(e.target.value)}
                          placeholder="Blank = unlimited"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600">
                          Manufacturing Date <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          type="date"
                          value={prodMfgDate}
                          onChange={(e) => setProdMfgDate(e.target.value)}
                          className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600">
                          Expiry Date <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          type="date"
                          value={prodExpDate}
                          onChange={(e) => setProdExpDate(e.target.value)}
                          className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-semibold text-slate-800">Access Duration &amp; Capacity</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600">
                          Duration (Months)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="60"
                          value={prodDurationMonths}
                          onChange={(e) => setProdDurationMonths(e.target.value)}
                          placeholder="e.g. 12"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-600">
                          Seats / Stock <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="1000000"
                          value={prodStockInput}
                          onChange={(e) => setProdStockInput(e.target.value)}
                          placeholder="Blank = unlimited"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* 4. Payment Options */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-800">Allowed Payment Options</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs cursor-pointer transition ${
                      prodAllowUpi
                        ? 'border-[#1E3A8A]/40 bg-[#1E3A8A]/5'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={prodAllowUpi}
                      onChange={(e) => setProdAllowUpi(e.target.checked)}
                      className="h-4 w-4 accent-[#1E3A8A]"
                    />
                    <span className="font-medium text-slate-800">UPI / QR &amp; Apps</span>
                  </label>

                  <label
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs cursor-pointer transition ${
                      prodAllowBank
                        ? 'border-[#1E3A8A]/40 bg-[#1E3A8A]/5'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={prodAllowBank}
                      onChange={(e) => setProdAllowBank(e.target.checked)}
                      className="h-4 w-4 accent-[#1E3A8A]"
                    />
                    <span className="font-medium text-slate-800">Bank Transfer</span>
                  </label>

                  {prodCategory === 'physical' ? (
                    <label
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs cursor-pointer transition ${
                        prodAllowCod
                          ? 'border-amber-300 bg-amber-50'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={prodAllowCod}
                        onChange={(e) => setProdAllowCod(e.target.checked)}
                        className="h-4 w-4 accent-amber-600"
                      />
                      <span className="font-medium text-slate-800">COD (Cash on Delivery)</span>
                    </label>
                  ) : (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                        prodAllowEmi
                          ? 'border-indigo-300 bg-indigo-50/70'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={prodAllowEmi}
                          onChange={(e) => setProdAllowEmi(e.target.checked)}
                          className="h-4 w-4 accent-indigo-600"
                        />
                        <span className="font-medium text-slate-800">EMI Option</span>
                      </label>
                      {prodAllowEmi && (
                        <select
                          value={prodEmiInstallments}
                          onChange={(e) => setProdEmiInstallments(Number(e.target.value) === 2 ? 2 : 3)}
                          aria-label="Number of EMI installments"
                          className="h-7 rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-700"
                        >
                          <option value={2}>2 Parts</option>
                          <option value={3}>3 Parts</option>
                        </select>
                      )}
                    </div>
                  )}
                </div>

                {formEmiPreview && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900">
                    <span className="font-semibold">EMI Schedule (never exceeds MRP): </span>
                    {formEmiPreview.schedule.map((s) => formatPaiseCompact(s.amountPaise)).join(', ')} (
                    {formEmiPreview.accessMonths} mo access each)
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={prodActive}
                  onChange={(e) => setProdActive(e.target.checked)}
                  className="h-4 w-4 accent-[#1E3A8A]"
                />
                Visible on checkout page
              </label>
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-5 py-3.5 bg-white shrink-0">
              <button
                type="button"
                disabled={savingProd}
                onClick={() => setItemModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProd}
                className="h-9 px-5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                {savingProd ? 'Saving…' : editingProdId ? 'Save Changes' : 'Save Item'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
