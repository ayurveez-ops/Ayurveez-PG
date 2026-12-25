import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, Lock, RefreshCw } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import type { MerchantSettingsFull } from '../types';

interface SettingsTabProps {
  authenticated: boolean;
  refreshToken: number;
  onSaved: () => void;
  onRequireAuth: () => void;
}

export function SettingsTab({ authenticated, refreshToken, onSaved, onRequireAuth }: SettingsTabProps) {
  const [settings, setSettings] = useState<MerchantSettingsFull | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [expiryMinutes, setExpiryMinutes] = useState('15');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [allowUpi, setAllowUpi] = useState(true);
  const [allowCod, setAllowCod] = useState(true);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState<string | null>(null);

  useEffect(() => {
    if (!authenticated) {
      setSettings(null);
      return;
    }
    apiFetch<MerchantSettingsFull>('/api/admin/settings')
      .then((data) => {
        setSettings(data);
        setBusinessName(data.businessName);
        setPayeeName(data.payeeName);
        setUpiId(data.upiId);
        setSupportEmail(data.supportEmail);
        setSupportPhone(data.supportPhone);
        setExpiryMinutes(String(data.expiryMinutes));
        setWebhookUrl(data.webhookUrl);
        setAllowUpi(data.allowUpi);
        setAllowCod(data.allowCod);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onRequireAuth();
      });
  }, [authenticated, refreshToken]);

  if (!authenticated) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">Unlock Merchant Settings</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          Update your receiving UPI ID, webhook endpoint, API keys, and Android/email observer token after unlocking.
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

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      const updated = await apiFetch<MerchantSettingsFull>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          businessName,
          payeeName,
          upiId,
          supportEmail,
          supportPhone,
          expiryMinutes: Number(expiryMinutes),
          webhookUrl,
          allowUpi,
          allowCod
        })
      });
      setSettings(updated);
      setMessage({ kind: 'success', text: 'Merchant settings saved. New checkouts will use this UPI ID immediately.' });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to save settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleRotate(kind: 'api' | 'webhook' | 'observer') {
    setRotating(kind);
    setMessage(null);
    try {
      const res = await apiFetch<{ value: string; kind: string }>('/api/admin/keys/rotate', {
        method: 'POST',
        body: JSON.stringify({ kind })
      });
      setSettings((prev) => {
        if (!prev) return prev;
        if (kind === 'api') return { ...prev, apiKey: res.value };
        if (kind === 'webhook') return { ...prev, webhookSecret: res.value };
        return { ...prev, observerToken: res.value };
      });
      setRevealed((prev) => ({ ...prev, [kind]: true }));
      setMessage({ kind: 'success', text: `Rotated ${kind} credential. Update any connected servers or forwarders.` });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to rotate key.' });
    } finally {
      setRotating(null);
    }
  }

  async function handleCopy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pay.yourdomain.com';

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Receiving Account & Checkout Profile</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Payments scanned from your QR codes go straight to the UPI ID below.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="s-biz" className="block text-xs font-medium text-slate-700">
              Business Name
            </label>
            <input
              id="s-biz"
              type="text"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div>
            <label htmlFor="s-payee" className="block text-xs font-medium text-slate-700">
              UPI Payee Name (shown in GPay / PhonePe)
            </label>
            <input
              id="s-payee"
              type="text"
              required
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div>
            <label htmlFor="s-upi" className="block text-xs font-medium text-slate-700">
              Merchant UPI ID (VPA)
            </label>
            <input
              id="s-upi"
              type="text"
              required
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g. ayurveez@okicici or yourname@ybl"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div>
            <label htmlFor="s-expiry" className="block text-xs font-medium text-slate-700">
              Checkout Expiry (minutes)
            </label>
            <input
              id="s-expiry"
              type="number"
              min="5"
              max="1440"
              value={expiryMinutes}
              onChange={(e) => setExpiryMinutes(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div>
            <label htmlFor="s-email" className="block text-xs font-medium text-slate-700">
              Support Email
            </label>
            <input
              id="s-email"
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div>
            <label htmlFor="s-phone" className="block text-xs font-medium text-slate-700">
              Support Phone (optional)
            </label>
            <input
              id="s-phone"
              type="tel"
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="s-webhook" className="block text-xs font-medium text-slate-700">
              Webhook Endpoint URL (HTTPS public URL)
            </label>
            <input
              id="s-webhook"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://ayurveez.com/api/ayurveez-webhook"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-6 border-t border-slate-100 pt-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={allowUpi}
              onChange={(e) => setAllowUpi(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0F5132] focus:ring-[#0F5132]"
            />
            Accept UPI QR / Intent Payments
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={allowCod}
              onChange={(e) => setAllowCod(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#0F5132] focus:ring-[#0F5132]"
            />
            Allow Cash on Delivery Fallback
          </label>
        </div>

        {message && (
          <p
            className={`mt-4 rounded-lg border px-3 py-2 text-xs ${
              message.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                : 'border-red-200 bg-red-50 text-[#B91C1C]'
            }`}
            role="alert"
          >
            {message.text}
          </p>
        )}

        <div className="mt-5">
          <button
            type="submit"
            disabled={saving}
            className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Server Credentials */}
      {settings && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">Server API Keys & Observer Token</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Keep these strictly on your backend or SMS/email forwarder app — never expose them in frontend browser code.
          </p>

          <div className="mt-5 space-y-4">
            {[
              { id: 'api' as const, label: 'Merchant API Key (X-Ayurveez-Key)', value: settings.apiKey },
              { id: 'webhook' as const, label: 'Webhook Signing Secret (HMAC-SHA256)', value: settings.webhookSecret },
              { id: 'observer' as const, label: 'Observer Bearer Token (/api/observers/ingest)', value: settings.observerToken }
            ].map((item) => {
              const isShown = Boolean(revealed[item.id]);
              return (
                <div key={item.id} className="rounded-lg border border-slate-200 bg-[#F6F7F9] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">{item.label}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRevealed((prev) => ({ ...prev, [item.id]: !isShown }))}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        {isShown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {isShown ? 'Hide' : 'Reveal'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, item.value)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        {copiedKey === item.id ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedKey === item.id ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        disabled={rotating === item.id}
                        onClick={() => handleRotate(item.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5132] hover:underline disabled:opacity-60"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {rotating === item.id ? 'Rotating...' : 'Rotate'}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 break-all font-mono text-xs text-slate-900">
                    {isShown ? item.value : `${item.value.slice(0, 10)}${'•'.repeat(24)}`}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Live Observer Endpoint Example
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              <code>{`curl -X POST ${origin}/api/observers/ingest \\
  -H "Authorization: Bearer <OBSERVER_TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{"source":"sms","message":"Rs.799.00 credited by UPI ref 429812345678 -HDFC"}'`}</code>
            </pre>
          </div>
        </section>
      )}
    </div>
  );
}
