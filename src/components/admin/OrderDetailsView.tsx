import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Package,
  PackageCheck,
  Phone,
  Search,
  Send,
  Truck,
  X
} from 'lucide-react';
import {
  buildShippingTrackingWhatsappUrl,
  formatFullShippingAddress,
  formatPaiseCompact,
  formatTimestamp,
  fulfillmentStatusMeta,
  methodLabel,
  sanitizeTrackingUrl,
  statusMeta
} from '../../domain/money';
import type {
  BusinessDivision,
  FulfillmentStatus,
  PaymentOrder,
  PayMethod,
  StaffRole
} from '../../domain/types';
import { logNotification, updateOrderFulfillmentByAdmin } from '../../lib/firestoreStore';
import { dispatchFulfillmentWebhookEvent } from '../../lib/notifyClient';

interface OrderDetailsViewProps {
  orders: PaymentOrder[];
  businesses: BusinessDivision[];
  staffRole: StaffRole;
  onOrderUpdated: (order: PaymentOrder) => void;
  onOpenPaymentVerify: (order: PaymentOrder) => void;
}

const FULFILLMENT_OPTIONS: Array<{ value: FulfillmentStatus; label: string }> = [
  { value: 'PLACED', label: 'Order Placed' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'PACKED', label: 'Packed' },
  { value: 'SHIPPED', label: 'Shipped' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' }
];

export function OrderDetailsView({
  orders,
  businesses,
  staffRole,
  onOrderUpdated,
  onOpenPaymentVerify
}: OrderDetailsViewProps) {
  const canEdit = staffRole === 'super_admin' || staffRole === 'finance_admin';

  const [scope, setScope] = useState<'physical' | 'all'>('physical');
  const [search, setSearch] = useState('');
  const [bizFilter, setBizFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PayMethod>('all');
  const [fulfillFilter, setFulfillFilter] = useState<'all' | FulfillmentStatus>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [selectedOrder, setSelectedOrder] = useState<PaymentOrder | null>(null);
  const [draftStatus, setDraftStatus] = useState<FulfillmentStatus>('PLACED');
  const [draftCourier, setDraftCourier] = useState('');
  const [draftTrackingNo, setDraftTrackingNo] = useState('');
  const [draftTrackingUrl, setDraftTrackingUrl] = useState('');
  const [draftExpected, setDraftExpected] = useState('5–7 business days');
  const [draftNotes, setDraftNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalNotice, setModalNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const scopedOrders = useMemo(() => {
    if (scope === 'all') return orders;
    return orders.filter(
      (o) =>
        o.productCategory === 'physical' ||
        o.paymentMethod === 'COD' ||
        Boolean(o.shippingAddressLine) ||
        Boolean(o.shippingPincode)
    );
  }, [orders, scope]);

  const kpis = useMemo(() => {
    let toDispatch = 0;
    let inTransit = 0;
    let delivered = 0;
    let codCount = 0;
    for (const o of scopedOrders) {
      const f = o.fulfillmentStatus || 'PLACED';
      if (f === 'PLACED' || f === 'CONFIRMED' || f === 'PACKED') toDispatch++;
      if (f === 'SHIPPED' || f === 'OUT_FOR_DELIVERY') inTransit++;
      if (f === 'DELIVERED') delivered++;
      if (o.paymentMethod === 'COD') codCount++;
    }
    return {
      total: scopedOrders.length,
      toDispatch,
      inTransit,
      delivered,
      codCount
    };
  }, [scopedOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (bizFilter !== 'all' && o.businessId !== bizFilter) return false;
      if (methodFilter !== 'all' && o.paymentMethod !== methodFilter) return false;
      if (fulfillFilter !== 'all' && (o.fulfillmentStatus || 'PLACED') !== fulfillFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        (o.customerWhatsapp || '').includes(q) ||
        (o.shippingPincode || '').includes(q) ||
        (o.shippingCity || '').toLowerCase().includes(q) ||
        (o.trackingNumber || '').toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, search, bizFilter, methodFilter, fulfillFilter]);

  function openManageModal(order: PaymentOrder) {
    setSelectedOrder(order);
    setDraftStatus(order.fulfillmentStatus || 'PLACED');
    setDraftCourier(order.courierName || '');
    setDraftTrackingNo(order.trackingNumber || '');
    setDraftTrackingUrl(order.trackingUrl || '');
    setDraftExpected(order.expectedDelivery || '5–7 business days');
    setDraftNotes(order.shippingNotes || '');
    setModalError('');
    setModalNotice('');
  }

  function copyValue(key: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleSaveFulfillment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder || !canEdit) return;
    setModalError('');
    setModalNotice('');
    setSaving(true);
    try {
      const updated = await updateOrderFulfillmentByAdmin({
        order: selectedOrder,
        fulfillmentStatus: draftStatus,
        courierName: draftCourier,
        trackingNumber: draftTrackingNo,
        trackingUrl: draftTrackingUrl,
        expectedDelivery: draftExpected,
        shippingNotes: draftNotes
      });
      setSelectedOrder(updated);
      onOrderUpdated(updated);

      const wh = await dispatchFulfillmentWebhookEvent({ order: updated });
      if (wh.ok) {
        setModalNotice(
          wh.skipped
            ? 'Order shipping details saved.'
            : 'Order updated & synced live with merchant website!'
        );
      } else {
        setModalNotice('Order shipping details saved (merchant webhook sync skipped or pending).');
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save shipping update.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogWhatsappLaunch(order: PaymentOrder) {
    await logNotification({
      orderId: order.id,
      orderNumber: order.orderNumber,
      channel: 'whatsapp_manual',
      statusFor: `shipping_${(draftStatus || order.fulfillmentStatus || 'PLACED').toLowerCase()}`,
      recipient: order.shippingPhone || order.customerWhatsapp,
      deliveryState: 'opened_manual'
    });
  }

  const modalWhatsappUrl = selectedOrder
    ? buildShippingTrackingWhatsappUrl({
        customerWhatsapp: selectedOrder.shippingPhone || selectedOrder.customerWhatsapp,
        customerName: selectedOrder.shippingName || selectedOrder.customerName,
        orderNumber: selectedOrder.orderNumber,
        businessName: selectedOrder.businessName,
        productName: selectedOrder.productName,
        fulfillmentStatus: draftStatus,
        courierName: draftCourier,
        trackingNumber: draftTrackingNo,
        trackingUrl: draftTrackingUrl,
        expectedDelivery: draftExpected,
        isCod: selectedOrder.paymentMethod === 'COD',
        payableAmountPaise: selectedOrder.payableAmountPaise
      })
    : '';

  const safeDraftUrl = sanitizeTrackingUrl(draftTrackingUrl);

  return (
    <div className="space-y-4">
      {/* Compact KPI Strip — 3 columns on mobile, 4 on sm+ */}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-4">
          <div className="text-[10px] sm:text-xs font-medium text-slate-500 truncate">
            {scope === 'physical' ? 'Physical Orders' : 'All Orders'}
          </div>
          <div className="mt-1 font-display text-lg sm:text-2xl font-semibold tabular-nums text-slate-900">
            {kpis.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-4">
          <div className="text-[10px] sm:text-xs font-medium text-slate-500 truncate">To Dispatch</div>
          <div className="mt-1 font-display text-lg sm:text-2xl font-semibold tabular-nums text-amber-700">
            {kpis.toDispatch}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-4">
          <div className="text-[10px] sm:text-xs font-medium text-slate-500 truncate">Shipped</div>
          <div className="mt-1 font-display text-lg sm:text-2xl font-semibold tabular-nums text-violet-700">
            {kpis.inTransit}
          </div>
        </div>
        <div className="col-span-3 sm:col-span-1 bg-white border border-slate-200 rounded-xl px-3 py-2 sm:p-4 flex items-center justify-between sm:block">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500">Delivered</div>
          <div className="font-display text-lg sm:text-2xl font-semibold tabular-nums text-emerald-700">
            {kpis.delivered}
          </div>
        </div>
      </div>

      {/* Filters & View Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Order ID, name, phone, PIN, tracking…"
              className="w-full h-9 rounded-lg border border-slate-300 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setScope('physical')}
              className={`h-8 px-2.5 rounded-md text-[11px] font-semibold transition ${
                scope === 'physical' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              Physical
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`h-8 px-2.5 rounded-md text-[11px] font-semibold transition ${
                scope === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              All ({orders.length})
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`h-8 w-8 rounded-md inline-flex items-center justify-center ${
                viewMode === 'grid' ? 'bg-white text-[#1E3A8A] shadow-2xs' : 'text-slate-500'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`h-8 w-8 rounded-md inline-flex items-center justify-center ${
                viewMode === 'list' ? 'bg-white text-[#1E3A8A] shadow-2xs' : 'text-slate-500'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <select
            value={bizFilter}
            onChange={(e) => setBizFilter(e.target.value)}
            aria-label="Filter by business"
            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] sm:text-xs"
          >
            <option value="all">All Biz</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={fulfillFilter}
            onChange={(e) => setFulfillFilter(e.target.value as 'all' | FulfillmentStatus)}
            aria-label="Filter by shipping status"
            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] sm:text-xs"
          >
            <option value="all">All Status</option>
            {FULFILLMENT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as 'all' | PayMethod)}
            aria-label="Filter by payment method"
            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] sm:text-xs"
          >
            <option value="all">All Pay</option>
            <option value="COD">COD</option>
            <option value="UPI_QR">UPI QR</option>
            <option value="UPI_INTENT">UPI App</option>
            <option value="BANK_TRANSFER">Bank</option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Package className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No orders found</p>
          <p className="text-xs text-slate-500">
            {scope === 'physical'
              ? 'Physical product and COD orders with delivery addresses will appear here automatically.'
              : 'Try adjusting your search or filter selections.'}
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        /* ==================== COMPACT 3-COL MOBILE GRID ==================== */
        <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3">
          {filtered.map((o) => {
            const fm = fulfillmentStatusMeta(o.fulfillmentStatus);
            const hasTracking = Boolean(sanitizeTrackingUrl(o.trackingUrl) || o.trackingNumber);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => openManageModal(o)}
                className="text-left bg-white border border-slate-200 hover:border-[#1E3A8A]/40 hover:shadow-sm rounded-xl p-2 sm:p-3 flex flex-col justify-between gap-2 transition active:scale-[0.98]"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-block rounded border px-1 py-0.5 text-[9px] font-semibold leading-none truncate ${fm.bgClass} ${fm.textClass} ${fm.borderClass}`}
                    >
                      {fm.label}
                    </span>
                    {o.paymentMethod === 'COD' && (
                      <span className="shrink-0 text-[9px] font-bold text-amber-800">COD</span>
                    )}
                  </div>
                  <div className="font-mono text-[10px] font-bold text-slate-900 truncate">
                    #{o.orderNumber.split('-').pop()}
                  </div>
                  <div className="text-[11px] font-medium text-slate-800 line-clamp-2 leading-tight">
                    {o.productName}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">{o.customerName}</div>
                </div>

                <div className="pt-1.5 border-t border-slate-100 space-y-1">
                  <div className="font-mono text-xs font-bold text-slate-900 tabular-nums truncate">
                    {formatPaiseCompact(o.payableAmountPaise)}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[9px] text-slate-500">
                    <span className="truncate">{o.shippingCity || o.shippingPincode || '—'}</span>
                    {hasTracking && (
                      <Truck className="w-3 h-3 text-emerald-600 shrink-0" aria-label="Tracking added" />
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        /* ==================== LIST VIEW (Cards on Mobile, Table on Desktop) ==================== */
        <div className="space-y-2.5 md:space-y-0 md:bg-white md:border md:border-slate-200 md:rounded-xl md:overflow-hidden">
          {/* Mobile stacked cards */}
          <div className="space-y-2 md:hidden">
            {filtered.map((o) => {
              const fm = fulfillmentStatusMeta(o.fulfillmentStatus);
              return (
                <div
                  key={o.id}
                  onClick={() => openManageModal(o)}
                  className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-slate-900">{o.orderNumber}</div>
                      <div className="text-xs font-medium text-slate-800 truncate">{o.productName}</div>
                      <div className="text-[11px] text-slate-500">
                        {o.customerName} · {o.businessName}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                        {formatPaiseCompact(o.payableAmountPaise)}
                      </div>
                      <span
                        className={`mt-1 inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${fm.bgClass} ${fm.textClass} ${fm.borderClass}`}
                      >
                        {fm.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-500">
                    <span className="truncate inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {o.shippingCity
                        ? `${o.shippingCity}${o.shippingPincode ? ` - ${o.shippingPincode}` : ''}`
                        : 'No address'}
                    </span>
                    <span className="shrink-0 font-medium text-slate-700">
                      {o.paymentMethod === 'COD' ? 'COD' : methodLabel(o.paymentMethod)} ·{' '}
                      {o.expectedDelivery || '5–7 days'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Order ID</th>
                  <th className="py-2.5 px-4">Product / Business</th>
                  <th className="py-2.5 px-4">Customer &amp; City</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4">Expected</th>
                  <th className="py-2.5 px-4">Shipping Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((o) => {
                  const fm = fulfillmentStatusMeta(o.fulfillmentStatus);
                  const hasTrack = Boolean(sanitizeTrackingUrl(o.trackingUrl));
                  return (
                    <tr
                      key={o.id}
                      onClick={() => openManageModal(o)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        <div>{o.orderNumber}</div>
                        <div className="text-[10px] font-sans font-normal text-slate-500">
                          {formatTimestamp(o.createdAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-slate-900 max-w-[200px] truncate">
                          {o.productName}
                        </div>
                        <div className="text-slate-500">{o.businessName}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="text-slate-900 font-medium">{o.customerName}</div>
                        <div className="text-slate-500">
                          {o.shippingCity
                            ? `${o.shippingCity}${o.shippingState ? `, ${o.shippingState}` : ''}${o.shippingPincode ? ` - ${o.shippingPincode}` : ''}`
                            : 'Digital / No address'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">
                        <div className="font-bold text-slate-900 tabular-nums">
                          {formatPaiseCompact(o.payableAmountPaise)}
                        </div>
                        <div className="text-[10px] font-sans text-slate-500">
                          {methodLabel(o.paymentMethod)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {o.expectedDelivery || (o.productCategory === 'physical' ? '5–7 days' : '—')}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${fm.bgClass} ${fm.textClass} ${fm.borderClass}`}
                        >
                          {fm.label}
                        </span>
                        {hasTrack && (
                          <div className="text-[10px] text-emerald-700 mt-0.5">Tracking added</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openManageModal(o);
                          }}
                          className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-[#1E3A8A]"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== MANAGE ORDER & SHIPPING MODAL (Mobile Sheet Friendly) ==================== */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setSelectedOrder(null);
          }}
        >
          <div className="bg-white w-full sm:max-w-xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <PackageCheck className="w-4 h-4 text-[#0F5132] shrink-0" />
                  <span className="font-mono text-sm font-bold text-slate-900">
                    {selectedOrder.orderNumber}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600">
                    · {statusMeta(selectedOrder.status).label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {selectedOrder.productName} · {formatPaiseCompact(selectedOrder.payableAmountPaise)} (
                  {methodLabel(selectedOrder.paymentMethod)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close order details"
                className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Customer & Delivery Address */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#0F5132]" />
                    Customer &amp; Delivery Address
                  </span>
                  {selectedOrder.shippingAddressLine && (
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(
                          'addr',
                          `${selectedOrder.shippingName || selectedOrder.customerName}, ${formatFullShippingAddress(selectedOrder)}, Phone: ${selectedOrder.shippingPhone || selectedOrder.customerWhatsapp}`
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                    >
                      {copiedKey === 'addr' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-700">
                  <div>
                    <span className="text-slate-500">Recipient:</span>{' '}
                    <strong className="text-slate-900">
                      {selectedOrder.shippingName || selectedOrder.customerName}
                    </strong>
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-400" />
                    <span className="font-mono">
                      {selectedOrder.shippingPhone || selectedOrder.customerWhatsapp}
                    </span>
                  </div>
                </div>

                {selectedOrder.shippingAddressLine ? (
                  <p className="text-slate-800 leading-relaxed pt-1 border-t border-slate-200/70">
                    {formatFullShippingAddress(selectedOrder)}
                  </p>
                ) : (
                  <p className="text-slate-500 italic pt-1 border-t border-slate-200/70">
                    No shipping address recorded on this order.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-emerald-800 font-medium">
                    Expected Delivery: {selectedOrder.expectedDelivery || '5–7 business days'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenPaymentVerify(selectedOrder)}
                    className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                  >
                    Open Payment Verification →
                  </button>
                </div>
              </div>

              {/* Fulfillment & Tracking Form */}
              <form onSubmit={handleSaveFulfillment} className="space-y-3">
                {modalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {modalError}
                  </div>
                )}
                {modalNotice && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    {modalNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">Order / Shipping Status</label>
                    <select
                      disabled={!canEdit}
                      value={draftStatus}
                      onChange={(e) => setDraftStatus(e.target.value as FulfillmentStatus)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs disabled:bg-slate-50"
                    >
                      {FULFILLMENT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">Expected Delivery</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draftExpected}
                      onChange={(e) => setDraftExpected(e.target.value)}
                      placeholder="5–7 business days"
                      maxLength={60}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">Courier Partner</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draftCourier}
                      onChange={(e) => setDraftCourier(e.target.value)}
                      placeholder="e.g. Delhivery, India Post, BlueDart"
                      maxLength={80}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs disabled:bg-slate-50"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700">Tracking / AWB Number</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draftTrackingNo}
                      onChange={(e) => setDraftTrackingNo(e.target.value)}
                      placeholder="e.g. 123456789012"
                      maxLength={80}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Shipping Tracking Link (https://…)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      disabled={!canEdit}
                      value={draftTrackingUrl}
                      onChange={(e) => setDraftTrackingUrl(e.target.value)}
                      placeholder="https://www.delhivery.com/track/package/..."
                      maxLength={500}
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 font-mono text-xs disabled:bg-slate-50"
                    />
                    {safeDraftUrl && (
                      <a
                        href={safeDraftUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open tracking link"
                        className="h-9 w-9 shrink-0 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Internal Shipping Notes</label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Packaging note, pickup date, customer delivery instruction…"
                    maxLength={500}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs resize-none disabled:bg-slate-50"
                  />
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  {canEdit && (
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-10 flex-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {saving ? 'Saving & Syncing…' : 'Save Order Update'}
                    </button>
                  )}
                  <a
                    href={modalWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void handleLogWhatsappLaunch(selectedOrder)}
                    className="h-10 flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Send Tracking on WhatsApp
                  </a>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
