import { useEffect, useState } from 'react';
import { Check, Copy, Lock, RefreshCw, Send } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { formatDateTime } from '../format';
import type { WebhookDelivery } from '../types';

interface WebhooksTabProps {
  authenticated: boolean;
  refreshToken: number;
  webhookConfigured: boolean;
  onRequireAuth: () => void;
  onGoToSettings: () => void;
}

export function WebhooksTab({
  authenticated,
  refreshToken,
  webhookConfigured,
  onRequireAuth,
  onGoToSettings
}: WebhooksTabProps) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [copied, setCopied] = useState<'embed' | 'verify' | null>(null);
  const [testing, setTesting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pay.yourdomain.com';

  const embedSnippet = `<script src="${origin}/ayurveez-pay.js"></script>
<script>
  window.AyurveezPay.open({
    orderId: 'ORDER_ID_FROM_SERVER',
    onSuccess: (result) => console.log('Paid:', result),
    onClose: () => console.log('Checkout closed')
  });
</script>`;

  const verifySnippet = `import crypto from 'node:crypto';
import express from 'express';

app.post('/api/ayurveez-webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.headers['x-ayurveez-signature'] || '';
  const expected = 'sha256=' + crypto
    .createHmac('sha256', process.env.WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');

  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = JSON.parse(req.body.toString('utf8'));
  if (event.event === 'payment.paid' && event.data?.method === 'UPI') {
    // Mark order paid in your database (idempotent on orderId)
  }
  res.json({ received: true });
});`;

  function loadDeliveries() {
    if (!authenticated) return;
    apiFetch<{ deliveries: WebhookDelivery[] }>('/api/admin/webhooks')
      .then((res) => setDeliveries(res.deliveries))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onRequireAuth();
      });
  }

  useEffect(() => {
    loadDeliveries();
  }, [authenticated, refreshToken]);

  async function copyText(kind: 'embed' | 'verify', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  async function handleTestWebhook() {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setMessage(null);
    setTesting(true);
    try {
      const res = await apiFetch<{ delivery: WebhookDelivery }>('/api/admin/webhooks/test', { method: 'POST' });
      setMessage({
        kind: res.delivery.status === 'delivered' ? 'success' : 'error',
        text:
          res.delivery.status === 'delivered'
            ? `Test webhook delivered (HTTP ${res.delivery.httpStatus}).`
            : `Delivery failed: ${res.delivery.responseSnippet || 'Target unreachable'}`
      });
      loadDeliveries();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to send test webhook.' });
    } finally {
      setTesting(false);
    }
  }

  async function handleRetry(id: string) {
    setRetryingId(id);
    setMessage(null);
    try {
      const res = await apiFetch<{ delivery: WebhookDelivery }>(`/api/admin/webhooks/${encodeURIComponent(id)}/retry`, {
        method: 'POST'
      });
      setMessage({
        kind: res.delivery.status === 'delivered' ? 'success' : 'error',
        text:
          res.delivery.status === 'delivered'
            ? `Retry delivered (HTTP ${res.delivery.httpStatus}).`
            : `Retry failed: ${res.delivery.responseSnippet || 'Target unreachable'}`
      });
      loadDeliveries();
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Retry failed.' });
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">1-Line Website Embed SDK</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Drop <span className="font-mono text-xs">/ayurveez-pay.js</span> into your storefront to launch checkout in a modal iframe.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('embed', embedSnippet)}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied === 'embed' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'embed' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
            <code>{embedSnippet}</code>
          </pre>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Verify HMAC-SHA256 Webhook</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Always verify the raw request body signature on your backend before marking an order fulfilled.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('verify', verifySnippet)}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied === 'verify' ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'verify' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
            <code>{verifySnippet}</code>
          </pre>
        </section>
      </div>

      {/* Webhook Delivery History */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Webhook Delivery Log</h2>
            <p className="text-xs text-slate-500">
              {webhookConfigured ? 'Webhook endpoint configured in Settings.' : 'No webhook endpoint URL configured yet.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!webhookConfigured && (
              <button
                type="button"
                onClick={onGoToSettings}
                className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Set Endpoint
              </button>
            )}
            <button
              type="button"
              disabled={testing}
              onClick={handleTestWebhook}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {testing ? 'Sending...' : 'Send Test Webhook'}
            </button>
          </div>
        </div>

        {message && (
          <p
            className={`mx-6 mt-4 rounded-lg border px-3 py-2 text-xs ${
              message.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                : 'border-red-200 bg-red-50 text-[#B91C1C]'
            }`}
            role="alert"
          >
            {message.text}
          </p>
        )}

        {!authenticated ? (
          <div className="px-6 py-12 text-center">
            <Lock className="mx-auto h-6 w-6 text-slate-400" />
            <p className="mt-2 text-sm text-slate-500">Unlock the console to view delivery logs and send test events.</p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-4 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3E26]"
            >
              Unlock Console
            </button>
          </div>
        ) : deliveries.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">No webhook deliveries recorded yet.</div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-y border-slate-200 bg-[#F6F7F9] text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Event</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Sent</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.map((wh) => (
                  <tr key={wh.id}>
                    <td className="px-6 py-3 font-mono text-xs font-medium text-slate-900">{wh.eventType}</td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-slate-600">{wh.targetUrl}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className={wh.status === 'delivered' ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                        {wh.status === 'delivered' ? `HTTP ${wh.httpStatus}` : 'Failed'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">{formatDateTime(wh.createdAt)}</td>
                    <td className="px-6 py-3 text-right">
                      <button
                        type="button"
                        disabled={retryingId === wh.id}
                        onClick={() => handleRetry(wh.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium text-[#0F5132] hover:underline disabled:opacity-60"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {retryingId === wh.id ? 'Retrying...' : 'Retry'}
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
