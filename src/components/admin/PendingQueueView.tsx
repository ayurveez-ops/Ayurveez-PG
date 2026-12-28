import React, { useMemo } from 'react';
import { Clock, Hourglass } from 'lucide-react';
import { formatPaise, formatTimestamp, methodLabel } from '../../domain/money';
import type { PaymentOrder } from '../../domain/types';

interface PendingQueueViewProps {
  orders: PaymentOrder[];
  onOpenOrder: (order: PaymentOrder) => void;
}

export function PendingQueueView({ orders, onOpenOrder }: PendingQueueViewProps) {
  const awaitingVerification = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING')
        .sort((a, b) => (a.submittedAt || a.createdAt).localeCompare(b.submittedAt || b.createdAt)),
    [orders]
  );

  const awaitingCustomer = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'PAYMENT_PENDING' || o.status === 'CREATED')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [orders]
  );

  return (
    <div className="space-y-6">
      {/* Primary Queue: Customer Clicked "I Have Paid" */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Awaiting Bank Verification ({awaitingVerification.length})
          </h2>
          <p className="text-xs text-slate-500">
            Sorted oldest-first. Customers have marked these as paid — confirm actual credit in the bank account before approving.
          </p>
        </div>

        {awaitingVerification.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <Clock className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-800">
              No submitted payments waiting for bank verification
            </p>
            <p className="mt-1 text-xs text-slate-500">
              When a customer clicks &ldquo;I Have Paid&rdquo;, their order appears here immediately.
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Mobile stacked cards */}
            <div className="divide-y divide-slate-100 md:hidden">
              {awaitingVerification.map((o) => {
                const ageHrs =
                  (Date.now() - new Date(o.submittedAt || o.createdAt).getTime()) / 3_600_000;
                const overdue = ageHrs >= 6;
                return (
                  <div
                    key={o.id}
                    className={`p-3.5 space-y-2 ${overdue ? 'bg-amber-50/40' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-slate-900">{o.orderNumber}</div>
                        <div className="text-xs font-medium text-slate-800 truncate">{o.customerName}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {o.businessName} · {methodLabel(o.paymentMethod)}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-bold tabular-nums text-[#1E3A8A]">
                          {formatPaise(o.payableAmountPaise)}
                        </div>
                        <div className={`text-[10px] font-medium mt-0.5 ${overdue ? 'text-rose-700' : 'text-slate-500'}`}>
                          {ageHrs < 1 ? `${Math.max(1, Math.round(ageHrs * 60))}m` : `${ageHrs.toFixed(1)}h`}
                          {overdue ? ' overdue' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                      <span className="font-mono text-[10px] text-slate-500 truncate">
                        {o.customerUtr ? `UTR: ${o.customerUtr}` : `+${o.customerWhatsapp}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenOrder(o)}
                        className="h-8 px-3.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold shrink-0"
                      >
                        Verify
                      </button>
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
                    <th className="py-2.5 px-4">Business</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Method</th>
                    <th className="py-2.5 px-4 text-right">Original</th>
                    <th className="py-2.5 px-4 text-right">Payable</th>
                    <th className="py-2.5 px-4">Customer UTR</th>
                    <th className="py-2.5 px-4">Age</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {awaitingVerification.map((o) => {
                    const ageHrs =
                      (Date.now() - new Date(o.submittedAt || o.createdAt).getTime()) / 3_600_000;
                    const overdue = ageHrs >= 6;
                    return (
                      <tr
                        key={o.id}
                        className={`hover:bg-slate-50/80 transition-colors ${overdue ? 'bg-amber-50/40' : ''}`}
                      >
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {o.orderNumber}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {o.businessName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-sm font-medium text-slate-900">{o.customerName}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            +{o.customerWhatsapp}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {methodLabel(o.paymentMethod)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                          {formatPaise(o.originalAmountPaise)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-bold tabular-nums text-[#1E3A8A] whitespace-nowrap">
                          {formatPaise(o.payableAmountPaise)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {o.customerUtr || '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${overdue ? 'text-rose-700' : 'text-slate-600'}`}
                            title={formatTimestamp(o.submittedAt || o.createdAt)}
                          >
                            {ageHrs < 1 ? `${Math.max(1, Math.round(ageHrs * 60))}m` : `${ageHrs.toFixed(1)}h`}
                            {overdue ? ' overdue' : ''}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenOrder(o)}
                            className="h-8 px-3 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold"
                          >
                            Verify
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
      </section>

      {/* Secondary Queue: Payment Initiated (Shown on Overview as well) */}
      <section className="space-y-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Hourglass className="w-4 h-4 text-indigo-600" />
            Payment Initiated — Awaiting Customer Submission ({awaitingCustomer.length})
          </h3>
          <p className="text-xs text-slate-500">
            Active checkout orders where a unique decimal amount is reserved, but the customer has not clicked &ldquo;I Have Paid&rdquo; yet. You can still inspect or verify them if bank credit already arrived.
          </p>
        </div>

        {awaitingCustomer.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
            No active initiated checkouts right now.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Mobile stacked cards */}
            <div className="divide-y divide-slate-100 md:hidden">
              {awaitingCustomer.map((o) => (
                <div key={o.id} className="p-3.5 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {o.orderNumber}
                    </div>
                    <div className="text-xs text-slate-800 truncate">{o.customerName}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {o.businessName} · {methodLabel(o.paymentMethod)}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="font-mono text-xs font-bold tabular-nums text-indigo-700">
                      {formatPaise(o.payableAmountPaise)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(o)}
                      className="h-7 px-3 rounded-lg border border-slate-200 bg-white text-slate-800 text-[11px] font-semibold"
                    >
                      Review
                    </button>
                  </div>
                </div>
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
                    <th className="py-2.5 px-4 text-right">Original</th>
                    <th className="py-2.5 px-4 text-right">Payable</th>
                    <th className="py-2.5 px-4">Created</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {awaitingCustomer.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {o.orderNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {o.businessName}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-sm font-medium text-slate-900">{o.customerName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          +{o.customerWhatsapp}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {methodLabel(o.paymentMethod)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {formatPaise(o.originalAmountPaise)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-bold tabular-nums text-indigo-700 whitespace-nowrap">
                        {formatPaise(o.payableAmountPaise)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatTimestamp(o.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenOrder(o)}
                          className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
