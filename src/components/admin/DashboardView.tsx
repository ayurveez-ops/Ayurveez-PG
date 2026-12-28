import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { ArrowRight, Clock } from 'lucide-react';
import { formatPaise, formatPaiseCompact, formatTimestamp, statusMeta } from '../../domain/money';
import type { BusinessDivision, PaymentOrder } from '../../domain/types';
import { StatusDotLabel } from '../BrandMark';

interface DashboardViewProps {
  orders: PaymentOrder[];
  businesses: BusinessDivision[];
  onOpenOrder: (order: PaymentOrder) => void;
  onGoToQueue: () => void;
  onGoToTransactions: () => void;
}

export function DashboardView({
  orders,
  businesses,
  onOpenOrder,
  onGoToQueue,
  onGoToTransactions
}: DashboardViewProps) {
  const stats = useMemo(() => {
    let verifiedPaise = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let rejectedCount = 0;
    let expiredCount = 0;

    for (const o of orders) {
      if (o.status === 'VERIFIED') verifiedPaise += o.payableAmountPaise;
      if (o.status === 'PAYMENT_VERIFICATION_PENDING') pendingCount++;
      if (o.status === 'FAILED') failedCount++;
      if (o.status === 'REJECTED') rejectedCount++;
      if (o.status === 'EXPIRED') expiredCount++;
    }
    return {
      totalOrders: orders.length,
      verifiedPaise,
      pendingCount,
      failedCount,
      rejectedCount,
      expiredCount
    };
  }, [orders]);

  const dailySeries = useMemo(() => {
    const map = new Map<string, number>();
    const today = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      map.set(key, 0);
    }
    for (const o of orders) {
      if (o.status !== 'VERIFIED') continue;
      const day = (o.verifiedAt || o.createdAt).slice(0, 10);
      if (map.has(day)) {
        map.set(day, (map.get(day) || 0) + o.payableAmountPaise / 100);
      }
    }
    return Array.from(map.entries()).map(([date, amount]) => ({
      date: new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      amount: Math.round(amount * 100) / 100
    }));
  }, [orders]);

  const divisionRevenue = useMemo(() => {
    const totals = new Map<string, { verifiedPaise: number; count: number; pending: number }>();
    for (const b of businesses) {
      totals.set(b.id, { verifiedPaise: 0, count: 0, pending: 0 });
    }
    for (const o of orders) {
      const cur = totals.get(o.businessId) || { verifiedPaise: 0, count: 0, pending: 0 };
      cur.count += 1;
      if (o.status === 'VERIFIED') cur.verifiedPaise += o.payableAmountPaise;
      if (o.status === 'PAYMENT_VERIFICATION_PENDING') cur.pending += 1;
      totals.set(o.businessId, cur);
    }
    return businesses.map((b) => ({
      business: b,
      ...(totals.get(b.id) || { verifiedPaise: 0, count: 0, pending: 0 })
    }));
  }, [orders, businesses]);

  const recentPending = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING')
        .sort((a, b) => (a.submittedAt || a.createdAt).localeCompare(b.submittedAt || b.createdAt))
        .slice(0, 6),
    [orders]
  );

  const kpis = [
    { label: 'Total Orders', value: String(stats.totalOrders), tone: 'text-slate-900' },
    {
      label: 'Total Verified Collections',
      value: formatPaiseCompact(stats.verifiedPaise),
      tone: 'text-emerald-700'
    },
    { label: 'Pending Verification', value: String(stats.pendingCount), tone: 'text-amber-700' },
    { label: 'Failed Payments', value: String(stats.failedCount), tone: 'text-rose-700' },
    { label: 'Rejected Payments', value: String(stats.rejectedCount), tone: 'text-rose-700' },
    { label: 'Expired Orders', value: String(stats.expiredCount), tone: 'text-slate-600' }
  ];

  return (
    <div className="space-y-6">
      {/* KPI Cards — 3 columns on mobile, 6 on xl */}
      <div className="grid grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-white border border-slate-200 rounded-xl p-2.5 sm:p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div className="text-[10px] sm:text-xs font-medium text-slate-500 leading-tight line-clamp-2">
              {k.label}
            </div>
            <div className={`mt-1.5 sm:mt-2 font-display text-base sm:text-2xl font-semibold tabular-nums truncate ${k.tone}`}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Pending Action Banner */}
      {stats.pendingCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{stats.pendingCount}</strong> payment
              {stats.pendingCount === 1 ? '' : 's'} waiting for manual central bank verification.
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToQueue}
            className="text-xs font-semibold text-amber-900 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            Review Pending Queue
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Charts + Business-wise Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Verified Collections (Last 14 Days)
              </h2>
              <p className="text-xs text-slate-500">Confirmed credits in the central bank account</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="ayzBlueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${v}`}
                />
                <Tooltip
                  formatter={(value: unknown) => [`₹${Number(value || 0).toFixed(2)}`, 'Verified']}
                  contentStyle={{
                    borderRadius: 10,
                    borderColor: '#E2E8F0',
                    fontSize: 12
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="amount"
                  stroke="#1E3A8A"
                  strokeWidth={2}
                  fill="url(#ayzBlueFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Business-wise Revenue
          </h2>
          <p className="text-xs text-slate-500 mb-4">Separate reporting across one bank account</p>
          <div className="space-y-4 flex-1">
            {divisionRevenue.map(({ business, verifiedPaise, count, pending }) => {
              const share =
                stats.verifiedPaise > 0
                  ? Math.round((verifiedPaise / stats.verifiedPaise) * 100)
                  : 0;
              return (
                <div key={business.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-6 rounded text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: business.brandColor }}
                      >
                        {business.logoInitials}
                      </span>
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {business.name}
                      </span>
                    </div>
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {formatPaiseCompact(verifiedPaise)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.max(share, verifiedPaise > 0 ? 4 : 0)}%`, backgroundColor: business.brandColor }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>{count} total orders</span>
                    <span>{pending > 0 ? `${pending} pending` : `${share}% share`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Recent Verification Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Latest Activity
            </h2>
            <p className="text-xs text-slate-500">Click any row to inspect or verify</p>
          </div>
          <button
            type="button"
            onClick={onGoToTransactions}
            className="text-xs font-semibold text-[#1E3A8A] hover:underline"
          >
            View All Transactions
          </button>
        </div>

        {(recentPending.length > 0 ? recentPending : orders.slice(0, 6)).length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No orders yet. Open the Customer Checkout page to place a live test payment.
          </div>
        ) : (
          <>
            {/* Mobile compact cards */}
            <div className="divide-y divide-slate-100 md:hidden">
              {(recentPending.length > 0 ? recentPending : orders.slice(0, 6)).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onOpenOrder(o)}
                  className="w-full text-left px-4 py-3 flex items-center justify-between gap-2.5 active:bg-slate-50"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {o.orderNumber}
                    </div>
                    <div className="text-xs text-slate-700 truncate">
                      {o.customerName} · {o.businessName}
                    </div>
                    <div className="pt-0.5">
                      <StatusDotLabel {...statusMeta(o.status)} />
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-bold tabular-nums text-slate-900">
                      {formatPaise(o.payableAmountPaise)}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {formatTimestamp(o.submittedAt || o.createdAt)}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-5">Order ID</th>
                    <th className="py-2.5 px-4">Business</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4 text-right">Payable</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-5 text-right">Submitted / Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(recentPending.length > 0 ? recentPending : orders.slice(0, 6)).map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => onOpenOrder(o)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {o.orderNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{o.businessName}</td>
                      <td className="py-3 px-4 text-slate-900 whitespace-nowrap">{o.customerName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatPaise(o.payableAmountPaise)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusDotLabel {...statusMeta(o.status)} />
                      </td>
                      <td className="py-3 px-5 text-right text-xs text-slate-500 whitespace-nowrap">
                        {formatTimestamp(o.submittedAt || o.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
