import { useEffect, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { formatDateTime, formatInrExact, statusDisplay } from '../format';
import type { AdminOrder, OrderStatus } from '../types';

interface TransactionsTabProps {
  authenticated: boolean;
  refreshToken: number;
  onSelectOrder: (orderId: string) => void;
  onRequireAuth: () => void;
}

const STATUS_FILTERS: Array<{ value: 'all' | OrderStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'reviewing', label: 'Reviewing' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Paid' },
  { value: 'cod', label: 'COD' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'expired', label: 'Expired' }
];

export function TransactionsTab({ authenticated, refreshToken, onSelectOrder, onRequireAuth }: TransactionsTabProps) {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [status, setStatus] = useState<'all' | OrderStatus>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authenticated) {
      setOrders([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ status, search: search.trim() });
    apiFetch<{ orders: AdminOrder[] }>(`/api/admin/orders?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setOrders(res.orders);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          onRequireAuth();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load transactions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated, status, search, refreshToken, onRequireAuth]);

  if (!authenticated) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">Unlock Transactions Ledger</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          Full customer details, unmasked UTRs, audit logs, and manual Verify/Reject controls require your admin passcode.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26]"
        >
          Unlock Console
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ref, UTR, customer, or item"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by order status">
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setStatus(filter.value)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                status === filter.value
                  ? 'bg-[#0F5132] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-[#B91C1C]" role="alert">
          {error}
        </p>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading && orders.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">Loading transactions...</div>
        ) : orders.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">No matching orders found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-[#F6F7F9] text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Order Ref</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">UTR</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => onSelectOrder(order.id)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-6 py-3.5 font-mono text-xs font-medium text-[#0F5132]">{order.orderRef}</td>
                    <td className="px-4 py-3.5 text-slate-800">{order.title}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">{order.customerName || order.customerEmail || 'Guest'}</td>
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatInrExact(order.amountPaise)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums">{order.utr || '—'}</td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${statusDisplay(order.status).textClass}`}>
                      {statusDisplay(order.status).label}
                    </td>
                    <td className="px-6 py-3.5 text-right text-xs text-slate-500 tabular-nums">
                      {formatDateTime(order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
