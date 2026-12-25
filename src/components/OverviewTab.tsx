import { useState, type FormEvent } from 'react';
import { ArrowRight, ExternalLink, Info } from 'lucide-react';
import { apiFetch } from '../api';
import { formatDateTime, formatInr, formatInrExact, statusDisplay } from '../format';
import type { MerchantPublic, OrderStatus, PaymentLink, PublicOrder, SummaryStats } from '../types';

interface RecentOrderRow {
  id: string;
  orderRef: string;
  title: string;
  amountPaise: number;
  status: OrderStatus;
  method: 'UPI' | 'COD';
  utr: string | null;
  createdAt: string;
}

interface OverviewTabProps {
  merchant: MerchantPublic;
  stats: SummaryStats;
  links: PaymentLink[];
  recentOrders: RecentOrderRow[];
  onOrderCreated: (order: PublicOrder) => void;
  onViewOrder: (orderId: string) => void;
  onNavigateTab: (tab: 'transactions' | 'links' | 'reconcile' | 'settings') => void;
}

export function OverviewTab({
  merchant,
  stats,
  links,
  recentOrders,
  onOrderCreated,
  onViewOrder,
  onNavigateTab
}: OverviewTabProps) {
  const [selectedLinkId, setSelectedLinkId] = useState<string>('custom');
  const [title, setTitle] = useState('Ayurveez Order');
  const [amount, setAmount] = useState('1');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateCheckout(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload =
        selectedLinkId !== 'custom'
          ? {
              linkId: selectedLinkId,
              customerName,
              customerEmail,
              customerPhone
            }
          : {
              title: title.trim() || 'Ayurveez Order',
              amount,
              customerName,
              customerEmail,
              customerPhone
            };
      const order = await apiFetch<PublicOrder>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      onOrderCreated(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create checkout session.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Grid (flat single-level elevation) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Collected</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatInr(stats.collectedPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Verified UPI settlements</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Paid Orders</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {stats.paidCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{stats.codCount} Cash on Delivery</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Awaiting UTR Review</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#B45309] tabular-nums">
            {stats.reviewingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Submitted by customers</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Active Checkouts</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {stats.pendingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{stats.totalOrders} total orders created</p>
        </div>
      </div>

      {/* Main Split: Quick Checkout + Setup Note */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Create Live Checkout</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Generate a single-use UPI QR code linked to <span className="font-mono text-xs text-slate-700">{merchant.upiId}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-[#0F5132] hover:underline"
            >
              Edit UPI ID
            </button>
          </div>

          <form onSubmit={handleCreateCheckout} className="mt-5 space-y-4">
            <div>
              <label htmlFor="checkout-preset" className="block text-xs font-medium text-slate-700">
                Select Product Link or Custom Amount
              </label>
              <select
                id="checkout-preset"
                value={selectedLinkId}
                onChange={(e) => setSelectedLinkId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
              >
                <option value="custom">Custom amount</option>
                {links.map((link) => (
                  <option key={link.id} value={link.id}>
                    {link.title} — {formatInrExact(link.amountPaise)}
                  </option>
                ))}
              </select>
            </div>

            {selectedLinkId === 'custom' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="checkout-title" className="block text-xs font-medium text-slate-700">
                    Order Description
                  </label>
                  <input
                    id="checkout-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Herbal Wellness Pack"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                  />
                </div>
                <div>
                  <label htmlFor="checkout-amount" className="block text-xs font-medium text-slate-700">
                    Amount (INR)
                  </label>
                  <input
                    id="checkout-amount"
                    type="number"
                    min="1"
                    max="500000"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="cust-name" className="block text-xs font-medium text-slate-700">
                  Customer Name (optional)
                </label>
                <input
                  id="cust-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Full name"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="cust-email" className="block text-xs font-medium text-slate-700">
                  Email (optional)
                </label>
                <input
                  id="cust-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="customer@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="cust-phone" className="block text-xs font-medium text-slate-700">
                  Phone (optional)
                </label>
                <input
                  id="cust-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B3E26] disabled:opacity-60"
            >
              {submitting ? 'Generating QR...' : 'Open Live Checkout'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </section>

        <aside className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2 text-slate-900">
              <Info className="h-4 w-4 shrink-0 text-[#0F5132]" />
              <h2 className="text-base font-semibold">How Real Collection Works</h2>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-slate-600">
              <li className="flex gap-3">
                <span className="font-mono text-xs font-semibold text-slate-400">01</span>
                <span>Replace the default UPI ID with your real bank/business VPA in Settings.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-xs font-semibold text-slate-400">02</span>
                <span>Customers scan the NPCI-standard QR and pay directly into your bank account with zero gateway fees.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-xs font-semibold text-slate-400">03</span>
                <span>Confirm orders via manual UTR review, CSV statement upload, or a live SMS/email forwarder hitting <span className="font-mono text-xs">/api/observers/ingest</span> on an always-on HTTPS host.</span>
              </li>
            </ol>
          </div>
          <div className="mt-5 flex flex-wrap gap-3 border-t border-slate-100 pt-4 text-xs font-medium">
            <button
              type="button"
              onClick={() => onNavigateTab('reconcile')}
              className="whitespace-nowrap shrink-0 text-[#0F5132] hover:underline"
            >
              Open Reconciliation
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('links')}
              className="whitespace-nowrap shrink-0 text-slate-600 hover:text-slate-900"
            >
              Manage Payment Links
            </button>
          </div>
        </aside>
      </div>

      {/* Recent Transactions */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">Recent Orders</h2>
          <button
            type="button"
            onClick={() => onNavigateTab('transactions')}
            className="whitespace-nowrap shrink-0 text-xs font-medium text-[#0F5132] hover:underline"
          >
            View All
          </button>
        </div>

        {recentOrders.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No orders yet. Create a live checkout above to generate your first UPI QR code.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-[#F6F7F9] text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Order</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">UTR</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3.5 font-mono text-xs font-medium text-slate-900">{order.orderRef}</td>
                    <td className="px-4 py-3.5 text-slate-700">{order.title}</td>
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatInrExact(order.amountPaise)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums">{order.utr || '—'}</td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${statusDisplay(order.status).textClass}`}>
                      {statusDisplay(order.status).label}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums">{formatDateTime(order.createdAt)}</td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => onViewOrder(order.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium text-[#0F5132] hover:underline"
                      >
                        Checkout
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
