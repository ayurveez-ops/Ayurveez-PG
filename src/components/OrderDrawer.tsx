import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { formatDateTime, formatInrExact, statusDisplay, verificationLabel } from '../format';
import type { AdminOrder, AuditEvent, ObservationRecord, WebhookDelivery } from '../types';

interface OrderDrawerProps {
  orderId: string | null;
  onClose: () => void;
  onUpdated: () => void;
  onRequireAuth: () => void;
}

interface OrderDetailResponse {
  order: AdminOrder;
  upiUri: string;
  observations: ObservationRecord[];
  webhooks: WebhookDelivery[];
  audit: AuditEvent[];
}

export function OrderDrawer({ orderId, onClose, onUpdated, onRequireAuth }: OrderDrawerProps) {
  const [detail, setDetail] = useState<OrderDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'verify' | 'reject' | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  async function loadDetail(id: string) {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<OrderDetailResponse>(`/api/admin/orders/${encodeURIComponent(id)}`);
      setDetail(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load order details.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!orderId) {
      setDetail(null);
      return;
    }
    setNote('');
    loadDetail(orderId);
  }, [orderId]);

  if (!orderId) return null;

  async function handleAction(action: 'verify' | 'reject') {
    if (!orderId) return;
    setBusy(action);
    setError(null);
    try {
      const endpoint = `/api/admin/orders/${encodeURIComponent(orderId)}/${action}`;
      const body = action === 'verify' ? { note } : { reason: note };
      await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      setNote('');
      await loadDetail(orderId);
      onUpdated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function copyUri() {
    if (!detail?.upiUri) return;
    try {
      await navigator.clipboard.writeText(detail.upiUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]" role="dialog" aria-modal="true">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {detail ? detail.order.orderRef : 'Order Details'}
            </h2>
            {detail && (
              <p className={`text-xs font-semibold ${statusDisplay(detail.order.status).textClass}`}>
                {statusDisplay(detail.order.status).label} · {verificationLabel(detail.order.verificationSource)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {loading && !detail && <p className="text-sm text-slate-500">Loading order details...</p>}
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#B91C1C]" role="alert">
              {error}
            </p>
          )}

          {detail && (
            <>
              {/* Amount & Core Metadata */}
              <div className="rounded-xl border border-slate-200 bg-[#F6F7F9] p-4">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">{detail.order.title}</p>
                    <p className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
                      {formatInrExact(detail.order.amountPaise)}
                    </p>
                  </div>
                  <a
                    href={`/pay/${encodeURIComponent(detail.order.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Open Checkout
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-slate-200 pt-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Method</dt>
                    <dd className="font-medium text-slate-900">{detail.order.method}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">UTR / Reference</dt>
                    <dd className="font-mono font-medium text-slate-900 tabular-nums">{detail.order.utr || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Created</dt>
                    <dd className="text-slate-800">{formatDateTime(detail.order.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Verified</dt>
                    <dd className="text-slate-800">{formatDateTime(detail.order.verifiedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Customer</dt>
                    <dd className="text-slate-800">{detail.order.customerName || 'Guest'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Contact</dt>
                    <dd className="truncate text-slate-800">
                      {detail.order.customerEmail || detail.order.customerPhone || '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Manual Review Controls */}
              {['pending', 'reviewing', 'cod'].includes(detail.order.status) && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-semibold text-slate-900">Manual Reconciliation</h3>
                  <p className="text-xs text-slate-500">
                    Confirm only after verifying the incoming credit in your bank statement or UPI app.
                  </p>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional note or rejection reason"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                  />
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => handleAction('verify')}
                      className="flex-1 whitespace-nowrap rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
                    >
                      {busy === 'verify' ? 'Verifying...' : 'Verify Paid'}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => handleAction('reject')}
                      className="flex-1 whitespace-nowrap rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-[#B91C1C] hover:bg-red-50 disabled:opacity-60"
                    >
                      {busy === 'reject' ? 'Rejecting...' : 'Reject'}
                    </button>
                  </div>
                </div>
              )}

              {/* UPI Intent URI */}
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">UPI Deep Link</h3>
                  <button
                    type="button"
                    onClick={copyUri}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5132] hover:underline"
                  >
                    {copiedUri ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUri ? 'Copied' : 'Copy URI'}
                  </button>
                </div>
                <p className="mt-1.5 break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700">
                  {detail.upiUri}
                </p>
              </div>

              {/* Matched Bank Observations */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Bank Observations ({detail.observations.length})
                </h3>
                {detail.observations.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No bank alerts or CSV lines matched this order yet.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {detail.observations.map((obs) => (
                      <div key={obs.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 uppercase">{obs.source} · {obs.bankHint || 'Bank'}</span>
                          <span className="font-mono text-slate-600 tabular-nums">{formatInrExact(obs.amountPaise)}</span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-slate-600">UTR: {obs.utr || '—'}</p>
                        <p className="mt-1 text-[11px] text-slate-500 break-words">{obs.rawText}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Webhook Deliveries */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Webhook Deliveries ({detail.webhooks.length})
                </h3>
                {detail.webhooks.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No webhook events dispatched for this order.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {detail.webhooks.map((wh) => (
                      <div key={wh.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-slate-900">{wh.eventType}</span>
                          <span className={wh.status === 'delivered' ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                            {wh.status === 'delivered' ? `Delivered (${wh.httpStatus})` : 'Failed'}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-slate-500">{wh.responseSnippet || wh.targetUrl}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Timeline */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Audit Trail</h3>
                <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
                  {detail.audit.map((ev) => (
                    <li key={ev.id} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">{ev.action.replace(/_/g, ' ')}</span>
                        <span className="text-slate-400 tabular-nums">{formatDateTime(ev.createdAt)}</span>
                      </div>
                      {ev.detail && <p className="mt-0.5 text-slate-500">{ev.detail}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
