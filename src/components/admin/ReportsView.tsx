import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { Download } from 'lucide-react';
import { downloadCsv, formatPaise, formatPaisePlain } from '../../domain/money';
import type { BankCreditTx, BusinessDivision, PaymentOrder } from '../../domain/types';

interface ReportsViewProps {
  orders: PaymentOrder[];
  businesses: BusinessDivision[];
  bankTxs: BankCreditTx[];
}

export function ReportsView({ orders, businesses, bankTxs }: ReportsViewProps) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const chartSeries = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      if (o.status !== 'VERIFIED') continue;
      const d = new Date(o.verifiedAt || o.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      let bucket = d.toISOString().slice(0, 10);
      if (period === 'monthly') {
        bucket = d.toISOString().slice(0, 7);
      } else if (period === 'weekly') {
        const jan1 = new Date(d.getFullYear(), 0, 1);
        const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86_400_000 + jan1.getDay() + 1) / 7);
        bucket = `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
      }
      map.set(bucket, (map.get(bucket) || 0) + o.payableAmountPaise / 100);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-16)
      .map(([label, amount]) => ({ label, amount: Math.round(amount * 100) / 100 }));
  }, [orders, period]);

  const ageing = useMemo(() => {
    const buckets = { lt3: 0, h3to6: 0, h6to24: 0, gt24: 0 };
    const now = Date.now();
    for (const o of orders) {
      if (o.status !== 'PAYMENT_VERIFICATION_PENDING') continue;
      const hrs = (now - new Date(o.submittedAt || o.createdAt).getTime()) / 3_600_000;
      if (hrs < 3) buckets.lt3++;
      else if (hrs < 6) buckets.h3to6++;
      else if (hrs < 24) buckets.h6to24++;
      else buckets.gt24++;
    }
    return buckets;
  }, [orders]);

  const divisionSummary = useMemo(() => {
    return businesses.map((b) => {
      const list = orders.filter((o) => o.businessId === b.id);
      const verified = list.filter((o) => o.status === 'VERIFIED');
      const refundedOrders = list.filter((o) => o.status === 'REFUNDED' || o.status === 'REFUND_PENDING');
      const grossVerifiedPaise = [...verified, ...refundedOrders].reduce((s, o) => s + o.payableAmountPaise, 0);
      const refundedPaise = list.reduce(
        (s, o) =>
          o.status === 'REFUNDED' || o.status === 'REFUND_PENDING'
            ? s + (o.refundAmountPaise ?? o.payableAmountPaise)
            : s + (o.refundAmountPaise || 0),
        0
      );
      const netVerifiedPaise = Math.max(0, grossVerifiedPaise - refundedPaise);
      const discountsPaise = verified.reduce((s, o) => s + o.discountPaise, 0);
      const pendingVerif = list.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length;
      const initiated = list.filter((o) => o.status === 'PAYMENT_PENDING' || o.status === 'CREATED').length;
      const failed = list.filter((o) => o.status === 'FAILED').length;
      const rejected = list.filter((o) => o.status === 'REJECTED').length;
      const expired = list.filter((o) => o.status === 'EXPIRED').length;
      return {
        business: b,
        total: list.length,
        verifiedCount: verified.length,
        verifiedPaise: verified.reduce((s, o) => s + o.payableAmountPaise, 0),
        refundedCount: refundedOrders.length,
        refundedPaise,
        netVerifiedPaise,
        discountsPaise,
        pendingVerif,
        initiated,
        failed,
        rejected,
        expired
      };
    });
  }, [orders, businesses]);

  const bankSummary = useMemo(() => {
    const total = bankTxs.reduce((s, t) => s + t.amountPaise, 0);
    const reconciled = bankTxs.filter((t) => t.reconciled).reduce((s, t) => s + t.amountPaise, 0);
    const duplicates = bankTxs.filter((t) => t.anomaly === 'duplicate').length;
    return { count: bankTxs.length, total, reconciled, unmatched: total - reconciled, duplicates };
  }, [bankTxs]);

  function exportDivisionReport() {
    downloadCsv(`ayurveez-division-revenue-${new Date().toISOString().slice(0, 10)}.csv`, [
      [
        'Division',
        'Total Orders',
        'Verified Orders',
        'Verified INR',
        'Refunded INR',
        'Net Verified INR',
        'Smart Discounts INR',
        'Pending Verif.',
        'Initiated',
        'Failed',
        'Rejected',
        'Expired'
      ],
      ...divisionSummary.map((d) => [
        d.business.name,
        d.total,
        d.verifiedCount,
        formatPaisePlain(d.verifiedPaise),
        formatPaisePlain(d.refundedPaise),
        formatPaisePlain(d.netVerifiedPaise),
        formatPaisePlain(d.discountsPaise),
        d.pendingVerif,
        d.initiated,
        d.failed,
        d.rejected,
        d.expired
      ])
    ]);
  }

  return (
    <div className="space-y-6">
      {/* Collections Bar Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Verified Collections Trend
            </h2>
            <p className="text-xs text-slate-500">Grouped across all Ayurveez divisions</p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 h-7 rounded-md text-xs font-medium capitalize transition-colors ${
                  period === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="h-64 w-full">
          {chartSeries.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              Verify payments to populate collection charts.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v}`} />
                <Tooltip formatter={(value: unknown) => [`₹${Number(value || 0).toFixed(2)}`, 'Verified']} />
                <Bar dataKey="amount" fill="#1E3A8A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Pending Ageing & Bank Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 mb-3">
            Pending Verification Ageing
          </h3>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">Under 3 hours</div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-slate-900">{ageing.lt3}</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">3–6 hours</div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-amber-700">{ageing.h3to6}</div>
            </div>
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
              <div className="text-xs text-amber-800">6–24 hours</div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-amber-900">{ageing.h6to24}</div>
            </div>
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3">
              <div className="text-xs text-rose-700">Over 24 hours</div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-rose-800">{ageing.gt24}</div>
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 mb-3">
            Bank Reconciliation Summary
          </h3>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Imported Credits ({bankSummary.count})</span>
              <span className="font-mono font-semibold tabular-nums">{formatPaise(bankSummary.total)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Reconciled Credits</span>
              <span className="font-mono font-semibold tabular-nums text-emerald-700">{formatPaise(bankSummary.reconciled)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Unmatched Balance</span>
              <span className="font-mono font-semibold tabular-nums text-amber-700">{formatPaise(bankSummary.unmatched)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-100">
              <span className="text-slate-600">Flagged Duplicate UTRs</span>
              <span className="font-mono font-semibold tabular-nums text-rose-700">{bankSummary.duplicates}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Business-wise Revenue Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Division-wise Financial Report
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Calculated strictly in integer paise from actual payable amounts received, minus recorded refunds.
            </p>
          </div>
          <button
            type="button"
            onClick={exportDivisionReport}
            className="h-8 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2.5 px-4">Business</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th className="py-2.5 px-3 text-right">Verified</th>
                <th className="py-2.5 px-3 text-right">Verified Amount</th>
                <th className="py-2.5 px-3 text-right">Refunds</th>
                <th className="py-2.5 px-3 text-right">Net Verified</th>
                <th className="py-2.5 px-3 text-right">Discounts</th>
                <th className="py-2.5 px-3 text-right">Verif. Pend.</th>
                <th className="py-2.5 px-3 text-right">Initiated</th>
                <th className="py-2.5 px-3 text-right">Failed</th>
                <th className="py-2.5 px-3 text-right">Rejected</th>
                <th className="py-2.5 px-3 text-right">Expired</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {divisionSummary.map((row) => (
                <tr key={row.business.id}>
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{row.business.name}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{row.total}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{row.verifiedCount}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                    {formatPaise(row.verifiedPaise)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-rose-700">
                    {row.refundedPaise > 0 ? `−${formatPaise(row.refundedPaise)}` : '₹0.00'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-semibold text-emerald-700">
                    {formatPaise(row.netVerifiedPaise)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600">
                    −{formatPaise(row.discountsPaise)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-amber-700">{row.pendingVerif}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-indigo-700">{row.initiated}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-rose-600">{row.failed}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-rose-700">{row.rejected}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-500">{row.expired}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
