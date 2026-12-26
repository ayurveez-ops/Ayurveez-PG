import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X
} from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import type { MerchantProfile, MerchantSettingsFull } from '../types';

interface SettingsTabProps {
  authenticated: boolean;
  refreshToken: number;
  onSaved: () => void;
  onRequireAuth: () => void;
}

const DEFAULT_UPI_ID = 'thersk@axl';
const DEFAULT_PHONE = '8271890090';
const DEFAULT_EMAIL = 'ayurveez@gmail.com';

export function SettingsTab({ authenticated, refreshToken, onSaved, onRequireAuth }: SettingsTabProps) {
  const [settings, setSettings] = useState<MerchantSettingsFull | null>(null);
  const [merchants, setMerchants] = useState<MerchantProfile[]>([]);
  const [merchantMessage, setMerchantMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Add merchant form
  const [showAddMerchant, setShowAddMerchant] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPayee, setNewPayee] = useState('');
  const [newUpi, setNewUpi] = useState(DEFAULT_UPI_ID);
  const [newPhone, setNewPhone] = useState(DEFAULT_PHONE);
  const [newEmail, setNewEmail] = useState(DEFAULT_EMAIL);
  const [newDefault, setNewDefault] = useState(false);
  const [creatingMerchant, setCreatingMerchant] = useState(false);

  // Edit merchant form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPayee, setEditPayee] = useState('');
  const [editUpi, setEditUpi] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingMerchant, setSavingMerchant] = useState(false);

  // Gateway settings form
  const [businessName, setBusinessName] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [upiId, setUpiId] = useState(DEFAULT_UPI_ID);
  const [supportEmail, setSupportEmail] = useState(DEFAULT_EMAIL);
  const [supportPhone, setSupportPhone] = useState(DEFAULT_PHONE);
  const [expiryMinutes, setExpiryMinutes] = useState('15');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [allowUpi, setAllowUpi] = useState(true);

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
    Promise.all([
      apiFetch<MerchantSettingsFull>('/api/admin/settings'),
      apiFetch<{ merchants: MerchantProfile[] }>('/api/admin/merchants')
    ])
      .then(([data, merchantRes]) => {
        setSettings(data);
        setBusinessName(data.businessName);
        setPayeeName(data.payeeName);
        setUpiId(data.upiId);
        setSupportEmail(data.supportEmail);
        setSupportPhone(data.supportPhone);
        setExpiryMinutes(String(data.expiryMinutes));
        setWebhookUrl(data.webhookUrl);
        setAllowUpi(data.allowUpi);
        setMerchants(merchantRes.merchants || []);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onRequireAuth();
      });
  }, [authenticated, refreshToken]);

  function startEditMerchant(m: MerchantProfile) {
    setEditingId(m.id);
    setEditName(m.businessName);
    setEditPayee(m.payeeName);
    setEditUpi(m.upiId);
    setEditPhone(m.supportPhone || DEFAULT_PHONE);
    setEditEmail(m.supportEmail || DEFAULT_EMAIL);
    setMerchantMessage(null);
  }

  async function handleAddMerchant(e: FormEvent) {
    e.preventDefault();
    setMerchantMessage(null);
    setCreatingMerchant(true);
    try {
      const res = await apiFetch<{ merchant: MerchantProfile; merchants: MerchantProfile[] }>('/api/admin/merchants', {
        method: 'POST',
        body: JSON.stringify({
          businessName: newName.trim(),
          payeeName: newPayee.trim() || newName.trim(),
          upiId: newUpi.trim() || DEFAULT_UPI_ID,
          supportPhone: newPhone.trim() || DEFAULT_PHONE,
          supportEmail: newEmail.trim() || DEFAULT_EMAIL,
          isDefault: newDefault
        })
      });
      setMerchants(res.merchants);
      setNewName('');
      setNewPayee('');
      setNewUpi(DEFAULT_UPI_ID);
      setNewPhone(DEFAULT_PHONE);
      setNewEmail(DEFAULT_EMAIL);
      setNewDefault(false);
      setShowAddMerchant(false);
      setMerchantMessage({ kind: 'success', text: `Added merchant "${res.merchant.businessName}".` });
      onSaved();
    } catch (err) {
      setMerchantMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to add merchant.' });
    } finally {
      setCreatingMerchant(false);
    }
  }

  async function handleSaveMerchant(e: FormEvent, merchantId: string) {
    e.preventDefault();
    setMerchantMessage(null);
    setSavingMerchant(true);
    try {
      const res = await apiFetch<{ merchant: MerchantProfile; merchants: MerchantProfile[] }>(
        `/api/admin/merchants/${encodeURIComponent(merchantId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            businessName: editName.trim(),
            payeeName: editPayee.trim() || editName.trim(),
            upiId: editUpi.trim(),
            supportPhone: editPhone.trim(),
            supportEmail: editEmail.trim()
          })
        }
      );
      setMerchants(res.merchants);
      setEditingId(null);
      setMerchantMessage({ kind: 'success', text: `Saved changes for "${res.merchant.businessName}".` });
      onSaved();
    } catch (err) {
      setMerchantMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to update merchant.' });
    } finally {
      setSavingMerchant(false);
    }
  }

  async function handleSetDefaultMerchant(m: MerchantProfile) {
    setMerchantMessage(null);
    try {
      const res = await apiFetch<{ merchants: MerchantProfile[] }>(
        `/api/admin/merchants/${encodeURIComponent(m.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ isDefault: true })
        }
      );
      setMerchants(res.merchants);
      setMerchantMessage({ kind: 'success', text: `"${m.businessName}" is now your default merchant.` });
      onSaved();
    } catch (err) {
      setMerchantMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to set default merchant.' });
    }
  }

  async function handleDeleteMerchant(m: MerchantProfile) {
    setMerchantMessage(null);
    try {
      const res = await apiFetch<{ merchants: MerchantProfile[] }>(
        `/api/admin/merchants/${encodeURIComponent(m.id)}`,
        { method: 'DELETE' }
      );
      setMerchants(res.merchants);
      if (editingId === m.id) setEditingId(null);
      setMerchantMessage({ kind: 'success', text: `Removed "${m.businessName}".` });
      onSaved();
    } catch (err) {
      setMerchantMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to remove merchant.' });
    }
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
          allowCod: false
        })
      });
      setSettings(updated);
      setMessage({ kind: 'success', text: 'Gateway settings saved successfully.' });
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
      {/* Multi-Merchant Manager */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#0F5132]" />
              <h2 className="text-base font-semibold text-slate-900">Merchants</h2>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">
              Manage multiple merchant brands (e.g. Ayurveez BAMS, Ayurveez Healthcare, Ayurveez Connect). New merchants default to{' '}
              <span className="font-mono text-xs text-slate-700">{DEFAULT_UPI_ID}</span>,{' '}
              <span className="font-mono text-xs text-slate-700">{DEFAULT_PHONE}</span>, and{' '}
              <span className="font-mono text-xs text-slate-700">{DEFAULT_EMAIL}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAddMerchant((v) => !v);
              setMerchantMessage(null);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0B3E26]"
          >
            {showAddMerchant ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showAddMerchant ? 'Cancel' : 'Add Merchant'}
          </button>
        </div>

        {/* Add Merchant Form */}
        {showAddMerchant && (
          <form onSubmit={handleAddMerchant} className="mt-5 rounded-xl border border-slate-200 bg-[#F6F7F9] p-4">
            <h3 className="text-sm font-semibold text-slate-900">Add New Merchant</h3>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label htmlFor="m-new-name" className="block text-xs font-medium text-slate-700">
                  Merchant Name
                </label>
                <input
                  id="m-new-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Ayurveez Academy"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="m-new-payee" className="block text-xs font-medium text-slate-700">
                  UPI Payee Name (optional)
                </label>
                <input
                  id="m-new-payee"
                  type="text"
                  value={newPayee}
                  onChange={(e) => setNewPayee(e.target.value)}
                  placeholder="Defaults to merchant name"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="m-new-upi" className="block text-xs font-medium text-slate-700">
                  UPI ID
                </label>
                <input
                  id="m-new-upi"
                  type="text"
                  required
                  value={newUpi}
                  onChange={(e) => setNewUpi(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="m-new-phone" className="block text-xs font-medium text-slate-700">
                  Mobile Number
                </label>
                <input
                  id="m-new-phone"
                  type="tel"
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div>
                <label htmlFor="m-new-email" className="block text-xs font-medium text-slate-700">
                  Email Address
                </label>
                <input
                  id="m-new-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={newDefault}
                    onChange={(e) => setNewDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F5132] focus:ring-[#0F5132]"
                  />
                  Set as default merchant
                </label>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="submit"
                disabled={creatingMerchant}
                className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
              >
                {creatingMerchant ? 'Adding...' : 'Save Merchant'}
              </button>
              <button
                type="button"
                onClick={() => setShowAddMerchant(false)}
                className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {merchantMessage && (
          <p
            className={`mt-4 rounded-lg border px-3 py-2 text-xs ${
              merchantMessage.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                : 'border-red-200 bg-red-50 text-[#B91C1C]'
            }`}
            role="alert"
          >
            {merchantMessage.text}
          </p>
        )}

        {/* Merchants List */}
        <div className="mt-5 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200">
          {merchants.map((m) => {
            const isEditing = editingId === m.id;
            return (
              <div key={m.id} className="bg-white p-4">
                {isEditing ? (
                  <form onSubmit={(e) => handleSaveMerchant(e, m.id)} className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Merchant Name</label>
                        <input
                          type="text"
                          required
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">UPI Payee Name</label>
                        <input
                          type="text"
                          required
                          value={editPayee}
                          onChange={(e) => setEditPayee(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">UPI ID</label>
                        <input
                          type="text"
                          required
                          value={editUpi}
                          onChange={(e) => setEditUpi(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Mobile Number</label>
                        <input
                          type="tel"
                          required
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium text-slate-700">Email Address</label>
                        <input
                          type="email"
                          required
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={savingMerchant}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {savingMerchant ? 'Saving...' : 'Save Changes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">{m.businessName}</p>
                        {m.isDefault && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132]">
                            <Star className="h-3 w-3 fill-[#0F5132]" />
                            Default
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="font-mono text-slate-700">{m.upiId}</span>
                        <span className="font-mono">+91 {m.supportPhone}</span>
                        <span className="truncate">{m.supportEmail}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!m.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultMerchant(m)}
                          className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Set Default
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEditMerchant(m)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={merchants.length <= 1}
                        onClick={() => handleDeleteMerchant(m)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-[#B91C1C] disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        aria-label={`Delete ${m.businessName}`}
                        title={merchants.length <= 1 ? 'At least one merchant must remain' : 'Delete merchant'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {merchants.length === 0 && (
            <div className="bg-white px-4 py-8 text-center text-sm text-slate-500">
              No merchants loaded yet.
            </div>
          )}
        </div>
      </section>

      {/* General Gateway Settings */}
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Checkout Expiry & Webhook Settings</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Configure session timeout, fallback profile, and webhook destination. Cash on Delivery (COD) is enabled individually per checkout or payment link.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="s-biz" className="block text-xs font-medium text-slate-700">
              Primary Business Name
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
              Fallback Payee Name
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
              Fallback UPI ID (VPA)
            </label>
            <input
              id="s-upi"
              type="text"
              required
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="thersk@axl"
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
              Support Phone
            </label>
            <input
              id="s-phone"
              type="tel"
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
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
