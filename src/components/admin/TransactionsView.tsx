import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, Trash2 } from 'lucide-react';
import {
  downloadCsv,
  formatPaise,
  formatPaisePlain,
  formatTimestamp,
  methodLabel,
  statusMeta
} from '../../domain/money';
import type { BusinessDivision, LifecycleStatus, PaymentOrder, PayMethod, StaffRole } from '../../domain/types';
import { deleteOrderByAdmin } from '../../lib/firestoreStore';
import { StatusDotLabel } from '../BrandMark';

interface TransactionsViewProps {
  orders: PaymentOrder[];
  businesses: BusinessDivision[];
  staffRole?: StaffRole;
  initialBizFilter?: string;
  onOpenOrder: (order: PaymentOrder) => void;
  onOrderDeleted?: (orderId: string) => void;
}

export function TransactionsView({
  orders,
  businesses,
  staffRole,
  initialBizFilter,
  onOpenOrder,
  onOrderDeleted
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [bizFilter, setBizFilter] = useState(initialBizFilter || 'all');
  const [statusFilter, setStatusFilter] = useState<'all' | LifecycleStatus>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PayMethod>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Super Admin Delete by Full Order ID or Last 6 Digits
  const [deleteQuery, setDeleteQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState('');
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    if (initialBizFilter) {
      setBizFilter(initialBizFilter);
    }
  }, [initialBizFilter]);

  const deleteMatches = useMemo(() => {
    const q = deleteQuery.trim().toLowerCase();
    if (q.length < 6) return [];
    return orders.filter((o) => {
      const num = o.orderNumber.toLowerCase();
      const id = o.id.toLowerCase();
      return num === q || id === q || num.endsWith(q) || id.endsWith(q);
    });
  }, [orders, deleteQuery]);

  async function handleConfirmDelete(order: PaymentOrder) {
    setDeleteError('');
    setDeleteMessage('');
    setDeleting(true);
    try {
      await deleteOrderByAdmin(order);
      setConfirmDeleteId(null);
      setDeleteQuery('');
      setDeleteMessage(`Deleted transaction ${order.orderNumber} (${formatPaise(order.payableAmountPaise)}).`);
      onOrderDeleted?.(order.id);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete transaction.');
    } finally {
      setDeleting(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (bizFilter !== 'all' && o.businessId !== bizFilter) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (methodFilter !== 'all' && o.paymentMethod !== methodFilter) return false;
      const day = o.createdAt.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName} ${o.customerWhatsapp} ${o.customerEmail || ''} ${o.customerUtr || ''} ${o.adminBankUtr || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, search, bizFilter, statusFilter, methodFilter, dateFrom, dateTo]);

  function handleExportCsv() {
    const rows: Array<Array<unknown>> = [
      [
        'Order ID',
        'Business',
        'Product',
        'Customer Name',
        'WhatsApp',
        'Email',
        'Original INR',
        'Discount INR',
        'Payable INR',
        'Method',
        'Status',
        'Customer UTR',
        'Bank UTR',
        'Anomaly',
        'Created At',
        'Submitted At',
        'Verified At'
      ],
      ...filtered.map((o) => [
        o.orderNumber,
        o.businessName,
        o.productName,
        o.customerName,
        o.customerWhatsapp,
        o.customerEmail || '',
        formatPaisePlain(o.originalAmountPaise),
        formatPaisePlain(o.discountPaise),
        formatPaisePlain(o.payableAmountPaise),
        o.paymentMethod,
        o.status,
        o.customerUtr || '',
        o.adminBankUtr || '',
        o.creditAnomaly || 'none',
        o.createdAt,
        o.submittedAt || '',
        o.verifiedAt || ''
      ])
    ];
    downloadCsv(`ayurveez-pay-transactions-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  return (
    <div className="space-y-4">
      {/* Super Admin Delete Transaction Tool */}
      {staffRole === 'super_admin' && (
        <div className="bg-white border border-rose-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-700 flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5" />
                Delete Transaction (Super Admin Only)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Enter the full Order ID (e.g. AYZ-20261226-AB12CD) or its last 6 characters to preview and permanently remove a transaction.
              </p>
            </div>
            <input
              type="text"
              value={deleteQuery}
              onChange={(e) => {
                setDeleteQuery(e.target.value);
                setConfirmDeleteId(null);
                setDeleteError('');
                setDeleteMessage('');
              }}
              placeholder="Full Order ID or last 6 digits"
              className="h-9 sm:w-72 rounded-lg border border-rose-300 px-3 text-xs font-mono"
            />
          </div>

          {deleteError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {deleteError}
            </div>
          )}
          {deleteMessage && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {deleteMessage}
            </div>
          )}

          {deleteQuery.trim().length > 0 && deleteQuery.trim().length < 6 && (
            <p className="text-[11px] text-slate-500">Enter at least 6 characters to match an order.</p>
          )}

          {deleteQuery.trim().length >= 6 && deleteMatches.length === 0 && (
            <p className="text-xs text-slate-500">No transaction matched “{deleteQuery.trim()}”.</p>
          )}

          {deleteMatches.length > 0 && (
            <div className="space-y-2">
              {deleteMatches.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-900">
                      {m.orderNumber}{' '}
                      <span className="font-sans font-medium text-slate-600">
                        · {m.businessName} · {m.productName}
                      </span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {m.customerName} · {formatPaise(m.payableAmountPaise)} · {statusMeta(m.status).label}
                    </div>
                  </div>
                  {confirmDeleteId === m.id ? (
                    <div className="inline-flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => handleConfirmDelete(m)}
                        className="h-7 px-3 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-60"
                      >
                        {deleting ? 'Deleting…' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 px-2.5 rounded-md border border-slate-300 bg-white text-slate-700 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(m.id)}
                      className="h-7 px-3 rounded-md border border-rose-300 bg-white hover:bg-rose-100 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Order ID, customer name, WhatsApp, UTR…"
              className="w-full h-9 rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV ({filtered.length})
          </button>
        </div>

        <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
          <select
            value={bizFilter}
            onChange={(e) => setBizFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="all">All Businesses</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | LifecycleStatus)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="PAYMENT_VERIFICATION_PENDING">Verification Pending</option>
            <option value="VERIFIED">Verified</option>
            <option value="PAYMENT_PENDING">Payment Pending</option>
            <option value="REJECTED">Rejected</option>
            <option value="FAILED">Failed</option>
            <option value="EXPIRED">Expired</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="REFUND_PENDING">Refund Pending</option>
            <option value="REFUNDED">Refunded</option>
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as 'all' | PayMethod)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="all">All Methods</option>
            <option value="UPI_QR">UPI QR</option>
            <option value="UPI_INTENT">UPI App</option>
            <option value="BANK_TRANSFER">NEFT / IMPS / RTGS</option>
            <option value="COD">Cash on Delivery</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date from"
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date to"
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No transactions match the selected filters.
          </div>
        ) : (
          <>
            {/* Mobile compact transaction cards */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filtered.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onOpenOrder(o)}
                  className="w-full text-left px-3.5 py-3 flex items-start justify-between gap-2.5 active:bg-slate-50"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono text-xs font-bold text-slate-900 truncate">
                      {o.orderNumber}
                    </div>
                    <div className="text-xs font-medium text-slate-800 truncate">
                      {o.customerName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {o.businessName} · {methodLabel(o.paymentMethod)}
                    </div>
                    <div className="pt-0.5">
                      <StatusDotLabel {...statusMeta(o.status)} />
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <div className="font-mono text-xs font-bold tabular-nums text-slate-900">
                      {formatPaise(o.payableAmountPaise)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {formatTimestamp(o.createdAt)}
                    </div>
                    {(o.adminBankUtr || o.customerUtr) && (
                      <div className="font-mono text-[10px] text-slate-500 truncate max-w-[100px]">
                        UTR {o.adminBankUtr || o.customerUtr}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Order ID</th>
                    <th className="py-2.5 px-4">Business</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Method</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-4">UTR</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => onOpenOrder(o)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {o.orderNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {o.businessName}
                      </td>
                      <td className="py-3 px-4 text-slate-900 whitespace-nowrap">
                        <div>{o.customerName}</div>
                        {o.creditAnomaly && o.creditAnomaly !== 'none' && (
                          <div className="text-[11px] font-medium text-rose-700">
                            Anomaly: {o.creditAnomaly}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {methodLabel(o.paymentMethod)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatPaise(o.payableAmountPaise)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {o.adminBankUtr || o.customerUtr || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusDotLabel {...statusMeta(o.status)} />
                      </td>
                      <td className="py-3 px-4 text-right text-xs text-slate-500 whitespace-nowrap">
                        {formatTimestamp(o.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
