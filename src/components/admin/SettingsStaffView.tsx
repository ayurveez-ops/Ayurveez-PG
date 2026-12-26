import React, { useEffect, useState } from 'react';
import { Bell, Settings, Shield, Trash2 } from 'lucide-react';
import { emailToStaffDocId, formatTimestamp } from '../../domain/money';
import type {
  AuditEntry,
  BusinessDivision,
  GlobalPaymentSettings,
  NotificationEntry,
  StaffRole,
  StaffUser
} from '../../domain/types';
import { deleteStaffUser, saveGlobalSettings, saveStaffUser } from '../../lib/firestoreStore';

interface SettingsStaffViewProps {
  settings: GlobalPaymentSettings;
  businesses: BusinessDivision[];
  staffUsers: StaffUser[];
  notifications: NotificationEntry[];
  auditLogs: AuditEntry[];
  staffRole: StaffRole;
  currentUserEmail?: string | null;
  onRefresh: () => void;
}

export function SettingsStaffView({
  settings,
  businesses,
  staffUsers,
  notifications,
  auditLogs,
  staffRole,
  currentUserEmail,
  onRefresh
}: SettingsStaffViewProps) {
  const isSuperAdmin = staffRole === 'super_admin';

  const [centralUpiId, setCentralUpiId] = useState(settings.centralUpiId);
  const [centralPayeeName, setCentralPayeeName] = useState(settings.centralPayeeName);
  const [qrImageUrl, setQrImageUrl] = useState(settings.qrImageUrl || '');
  const [bankAccountName, setBankAccountName] = useState(settings.bankAccountName || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(settings.bankAccountNumber || '');
  const [bankIfsc, setBankIfsc] = useState(settings.bankIfsc || '');
  const [bankName, setBankName] = useState(settings.bankName || '');
  const [bankBranch, setBankBranch] = useState(settings.bankBranch || '');
  const [supportWhatsapp, setSupportWhatsapp] = useState(settings.supportWhatsapp);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [reservationMinutes, setReservationMinutes] = useState(String(settings.reservationMinutes));
  const [cooldownHours, setCooldownHours] = useState(String(settings.cooldownHours));

  // Gmail-only staff form (no Firebase Auth UID needed)
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRoleInput, setStaffRoleInput] = useState<StaffRole>('finance_admin');
  const [staffAllMerchants, setStaffAllMerchants] = useState(true);
  const [staffSelectedBizIds, setStaffSelectedBizIds] = useState<string[]>([]);
  const [editingStaffDocId, setEditingStaffDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setCentralUpiId(settings.centralUpiId);
    setCentralPayeeName(settings.centralPayeeName);
    setQrImageUrl(settings.qrImageUrl || '');
    setBankAccountName(settings.bankAccountName || '');
    setBankAccountNumber(settings.bankAccountNumber || '');
    setBankIfsc(settings.bankIfsc || '');
    setBankName(settings.bankName || '');
    setBankBranch(settings.bankBranch || '');
    setSupportWhatsapp(settings.supportWhatsapp);
    setSupportEmail(settings.supportEmail);
    setReservationMinutes(String(settings.reservationMinutes));
    setCooldownHours(String(settings.cooldownHours));
  }, [settings]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!/^[a-zA-Z0-9._-]{2,60}@[a-zA-Z]{2,30}$/.test(centralUpiId.trim())) {
      setError('Enter a valid central UPI ID (e.g. thersk@axl).');
      return;
    }
    setSaving(true);
    try {
      await saveGlobalSettings({
        centralUpiId,
        centralPayeeName,
        qrImageUrl,
        bankAccountName,
        bankAccountNumber,
        bankIfsc,
        bankName,
        bankBranch,
        supportWhatsapp,
        supportEmail,
        reservationMinutes: Number(reservationMinutes) || 30,
        cooldownHours: Number(cooldownHours) || 72
      });
      setMessage('Central payment settings saved to Firestore.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  }

  function resetStaffForm() {
    setStaffEmail('');
    setStaffName('');
    setStaffRoleInput('finance_admin');
    setStaffAllMerchants(true);
    setStaffSelectedBizIds([]);
    setEditingStaffDocId(null);
  }

  function handleStartEditStaff(u: StaffUser, docId: string) {
    setEditingStaffDocId(docId);
    setStaffEmail(u.email);
    setStaffName(u.displayName || '');
    const normalizedRole: StaffRole =
      u.role === 'super_admin' || u.role === 'finance_admin' || u.role === 'read_only'
        ? u.role
        : 'read_only';
    setStaffRoleInput(normalizedRole);
    const assigned = (u.businessIds || []).filter((id) => id && id !== '*');
    if (normalizedRole === 'super_admin' || assigned.length === 0) {
      setStaffAllMerchants(true);
      setStaffSelectedBizIds([]);
    } else {
      setStaffAllMerchants(false);
      setStaffSelectedBizIds(assigned);
    }
    setError('');
    setMessage('');
  }

  function toggleMerchantCheckbox(bizId: string) {
    setStaffSelectedBizIds((prev) =>
      prev.includes(bizId) ? prev.filter((id) => id !== bizId) : [...prev, bizId]
    );
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    const cleanEmail = staffEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid Gmail / Google email address.');
      return;
    }
    if (staffRoleInput !== 'super_admin' && !staffAllMerchants && staffSelectedBizIds.length === 0) {
      setError('Select at least one merchant division or choose All Merchants.');
      return;
    }
    try {
      await saveStaffUser({
        id: editingStaffDocId || undefined,
        email: cleanEmail,
        displayName: staffName,
        role: staffRoleInput,
        businessIds: staffRoleInput === 'super_admin' || staffAllMerchants ? [] : staffSelectedBizIds,
        active: true
      });
      const wasEdit = Boolean(editingStaffDocId);
      resetStaffForm();
      setMessage(
        wasEdit
          ? `Updated access for ${cleanEmail}.`
          : `${cleanEmail} is now authorized to sign in via Google.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save staff member.');
    }
  }

  async function handleDeleteStaff(docId: string, email: string) {
    setError('');
    setMessage('');
    try {
      await deleteStaffUser(docId, email);
      setConfirmDeleteId(null);
      setMessage(`Removed ${email} from authorized staff.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove staff member.');
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {message}
        </div>
      )}

      {/* Central Bank & UPI Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-[#1E3A8A]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Central Collection Account &amp; Smart Matching Policy
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          Default account used when a business division does not have its own UPI or bank override configured under Businesses &amp; Catalog.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Central UPI ID</label>
            <input
              type="text"
              value={centralUpiId}
              onChange={(e) => setCentralUpiId(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payee Name</label>
            <input
              type="text"
              value={centralPayeeName}
              onChange={(e) => setCentralPayeeName(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Custom QR Image URL (Optional)
            </label>
            <input
              type="url"
              value={qrImageUrl}
              onChange={(e) => setQrImageUrl(e.target.value)}
              placeholder="Leave blank for dynamic per-order QR"
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bank Account Name</label>
            <input
              type="text"
              value={bankAccountName}
              onChange={(e) => setBankAccountName(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Number</label>
            <input
              type="text"
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">IFSC Code</label>
            <input
              type="text"
              value={bankIfsc}
              onChange={(e) => setBankIfsc(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bank / Branch</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Bank"
                disabled={!isSuperAdmin}
                className="w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              />
              <input
                type="text"
                value={bankBranch}
                onChange={(e) => setBankBranch(e.target.value)}
                placeholder="Branch"
                disabled={!isSuperAdmin}
                className="w-full h-9 rounded-lg border border-slate-300 px-2 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Support WhatsApp</label>
            <input
              type="text"
              value={supportWhatsapp}
              onChange={(e) => setSupportWhatsapp(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Support Email</label>
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reservation (Minutes)</label>
            <input
              type="number"
              min="5"
              max="180"
              value={reservationMinutes}
              onChange={(e) => setReservationMinutes(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cooldown (Hours)</label>
            <input
              type="number"
              min="1"
              max="720"
              value={cooldownHours}
              onChange={(e) => setCooldownHours(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        {isSuperAdmin && (
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        )}
      </form>

      {/* Staff Roles (Gmail-only RBAC + Delete) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#1E3A8A]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Staff Access &amp; Roles
          </h2>
        </div>

        <p className="text-xs text-slate-600">
          Add authorized staff by their <strong>Gmail / Google email address</strong>. Only{' '}
          <span className="font-mono font-semibold text-slate-900">ayurveez@gmail.com</span> and active emails listed below can sign in to the console.
        </p>

        <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-1">
          <div>
            <strong>super_admin:</strong> Full access to all pages, merchants, settings, staff, and transaction deletion.
          </div>
          <div>
            <strong>finance_admin:</strong> Overview, Pending Verification, Transactions, Reconciliation &amp; Reports for assigned merchant(s) only. Businesses &amp; Settings are hidden.
          </div>
          <div>
            <strong>read_only:</strong> Overview &amp; Transactions only for assigned merchant(s). All other pages are hidden.
          </div>
        </div>

        {staffUsers.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-3">Gmail Address</th>
                  <th className="py-2 px-3">Name</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Merchant Access</th>
                  <th className="py-2 px-3">Status</th>
                  {isSuperAdmin && <th className="py-2 px-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffUsers.map((u) => {
                  const docId = u.id || u.uid || emailToStaffDocId(u.email);
                  const protectedAdmin =
                    u.email.toLowerCase() === 'ayurveez@gmail.com' ||
                    (currentUserEmail && u.email.toLowerCase() === currentUserEmail.toLowerCase());
                  const confirming = confirmDeleteId === docId;
                  const assignedIds = (u.businessIds || []).filter((id) => id && id !== '*');
                  const merchantLabel =
                    u.role === 'super_admin' || assignedIds.length === 0
                      ? 'All Merchants'
                      : assignedIds
                          .map((id) => businesses.find((b) => b.id === id)?.name || id)
                          .join(', ');
                  return (
                    <tr key={docId}>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{u.email}</td>
                      <td className="py-2.5 px-3 text-slate-600">{u.displayName || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-[#1E3A8A]">{u.role}</td>
                      <td className="py-2.5 px-3 text-slate-700">{merchantLabel}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                            u.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {u.active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      {isSuperAdmin && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {protectedAdmin ? (
                            <span className="text-[11px] text-slate-400">Primary</span>
                          ) : confirming ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteStaff(docId, u.email)}
                                className="h-6 px-2 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-6 px-2 rounded border border-slate-200 text-slate-600 text-[11px]"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleStartEditStaff(u, docId)}
                                className="h-6 px-2 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-[#1E3A8A]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await saveStaffUser({
                                      id: docId,
                                      uid: u.uid,
                                      email: u.email,
                                      displayName: u.displayName,
                                      role: u.role,
                                      businessIds: assignedIds,
                                      active: !u.active
                                    });
                                    onRefresh();
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Unable to update staff.');
                                  }
                                }}
                                className="h-6 px-2 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                              >
                                {u.active ? 'Disable' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(docId)}
                                title="Delete staff member"
                                className="h-6 px-2 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-medium text-rose-700 inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                Delete
                              </button>
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {isSuperAdmin && (
          <form onSubmit={handleAddStaff} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="email"
                required
                disabled={Boolean(editingStaffDocId)}
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="Staff Gmail address"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs disabled:bg-slate-100"
              />
              <input
                type="text"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Name (optional)"
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
              />
              <select
                value={staffRoleInput}
                onChange={(e) => {
                  const next = e.target.value as StaffRole;
                  setStaffRoleInput(next);
                  if (next === 'super_admin') {
                    setStaffAllMerchants(true);
                    setStaffSelectedBizIds([]);
                  }
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="finance_admin">finance_admin</option>
                <option value="read_only">read_only</option>
                <option value="super_admin">super_admin</option>
              </select>
              <div className="flex gap-1.5">
                <button
                  type="submit"
                  className="flex-1 h-9 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  {editingStaffDocId ? 'Save Changes' : 'Add Staff Email'}
                </button>
                {editingStaffDocId && (
                  <button
                    type="button"
                    onClick={resetStaffForm}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-600"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {staffRoleInput !== 'super_admin' && (
              <div className="space-y-2 pt-1 border-t border-slate-200/80">
                <div className="text-[11px] font-semibold text-slate-700">
                  Merchant Access ({staffRoleInput === 'finance_admin' ? 'which merchant(s) this Finance Admin can manage' : 'which merchant(s) this Read-Only user can view'})
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={staffAllMerchants}
                      onChange={(e) => {
                        setStaffAllMerchants(e.target.checked);
                        if (e.target.checked) setStaffSelectedBizIds([]);
                      }}
                      className="h-3.5 w-3.5 accent-[#1E3A8A]"
                    />
                    All Merchants
                  </label>
                  {businesses.map((biz) => {
                    const checked = !staffAllMerchants && staffSelectedBizIds.includes(biz.id);
                    return (
                      <label
                        key={biz.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setStaffAllMerchants(false);
                            toggleMerchantCheckbox(biz.id);
                          }}
                          className="h-3.5 w-3.5 accent-[#1E3A8A]"
                        />
                        {biz.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        )}
      </section>

      {/* Notification Logs + Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#1E3A8A]" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Notification Logs ({notifications.length})
            </h3>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-slate-500">No notifications recorded yet.</div>
            ) : (
              notifications.map((n, i) => (
                <div key={n.id || i} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-800 truncate">
                      {n.orderNumber} · {n.channel === 'email' ? 'Email' : 'WhatsApp'}
                    </div>
                    <div className="text-slate-500 truncate">
                      {n.recipient || '—'} · {n.statusFor}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-semibold ${
                        n.deliveryState === 'sent'
                          ? 'text-emerald-700'
                          : n.deliveryState === 'failed'
                            ? 'text-rose-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {n.deliveryState === 'sent'
                        ? 'Sent'
                        : n.deliveryState === 'failed'
                          ? 'Failed'
                          : 'Opened manually'}
                    </div>
                    <div className="text-[10px] text-slate-400">{formatTimestamp(n.createdAt)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Audit Logs ({auditLogs.length})
            </h3>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {auditLogs.length === 0 ? (
              <div className="p-6 text-center text-slate-500">No audit entries yet.</div>
            ) : (
              auditLogs.map((a, i) => (
                <div key={a.id || i} className="px-4 py-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-800">{a.action}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">{formatTimestamp(a.createdAt)}</span>
                  </div>
                  <div className="text-slate-600 mt-0.5">{a.detail}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{a.actorEmail}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Firebase Project & Vercel Deployment Reference */}
      <section className="bg-slate-900 text-slate-200 rounded-xl p-5 text-xs space-y-2">
        <div className="font-display text-sm font-semibold text-white">
          Firebase Project &amp; Vercel Environment Variables
        </div>
        <p className="text-slate-400">
          Add your Vercel domain under Firebase Console (open in a new browser tab) → Authentication → Settings → Authorized domains for project{' '}
          <span className="font-mono text-white">predictive-buffer-13zd3</span>.
        </p>
        <div className="font-mono text-[11px] bg-slate-950 rounded-lg p-3.5 space-y-1 text-indigo-200 overflow-x-auto">
          <div>FIREBASE_PROJECT_ID=predictive-buffer-13zd3</div>
          <div>FIREBASE_AUTH_DOMAIN=predictive-buffer-13zd3.firebaseapp.com</div>
          <div>FIRESTORE_DATABASE_ID=ai-studio-youpipg-06683a68-9d54-4290-8653-e6991fea3d27</div>
          <div>GMAIL_USER=ayurveez@gmail.com</div>
          <div>GMAIL_APP_PASSWORD=&lt;16-char Google App Password&gt;</div>
          <div>UPSTASH_REDIS_REST_URL=&lt;optional Upstash REST URL&gt;</div>
          <div>UPSTASH_REDIS_REST_TOKEN=&lt;optional Upstash REST token&gt;</div>
          <div>SUPPORT_WHATSAPP_NUMBER=918271890090</div>
        </div>
      </section>
    </div>
  );
}
