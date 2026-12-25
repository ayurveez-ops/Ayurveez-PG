import { useEffect, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { ApiError, apiFetch, setAdminToken } from '../api';
import type { AuthStatus } from '../types';

interface AdminAuthModalProps {
  open: boolean;
  authStatus: AuthStatus;
  onClose: () => void;
  onAuthenticated: () => void;
}

export function AdminAuthModal({ open, authStatus, onClose, onAuthenticated }: AdminAuthModalProps) {
  const [liveStatus, setLiveStatus] = useState<AuthStatus>(authStatus);
  const [mode, setMode] = useState<'setup' | 'login'>(
    !authStatus.configured && !authStatus.usingEnvPasscode ? 'setup' : 'login'
  );
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Refresh auth status every time the modal opens so stale state (or a Vercel cold start) never shows the wrong form.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setLiveStatus(authStatus);
    setMode(!authStatus.configured && !authStatus.usingEnvPasscode ? 'setup' : 'login');

    let active = true;
    apiFetch<AuthStatus>('/api/auth/status')
      .then((fresh) => {
        if (!active) return;
        setLiveStatus(fresh);
        setMode(!fresh.configured && !fresh.usingEnvPasscode ? 'setup' : 'login');
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [open, authStatus.configured, authStatus.usingEnvPasscode]);

  if (!open) return null;

  const isSetup = mode === 'setup' && !liveStatus.usingEnvPasscode;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (isSetup) {
      if (passcode.length < 6) {
        setError('Choose a passcode with at least 6 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
    } else if (!passcode) {
      setError('Enter your admin passcode.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const data = await apiFetch<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode })
      });
      setAdminToken(data.token);
      setPasscode('');
      setConfirmPasscode('');
      onAuthenticated();
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'SETUP_REQUIRED' || /no admin passcode configured/i.test(err.message))
      ) {
        setMode('setup');
        setConfirmPasscode('');
        setNotice('No passcode is saved on this instance yet. Set a new passcode below to unlock the console.');
        setError(null);
        return;
      }
      if (err instanceof ApiError && err.code === 'ALREADY_CONFIGURED') {
        setMode('login');
        setConfirmPasscode('');
        setNotice('A passcode is already configured. Enter it below to unlock.');
        setError(null);
        return;
      }
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F5132]/10 text-[#0F5132]">
              {isSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="admin-auth-title" className="text-lg font-semibold text-slate-900">
                {isSetup ? 'Set Merchant Passcode' : 'Unlock Merchant Console'}
              </h2>
              <p className="text-sm text-slate-500">
                {isSetup
                  ? 'First-run setup to protect admin actions and credentials.'
                  : 'Enter your passcode to verify orders, edit settings, or rotate keys.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {liveStatus.usingEnvPasscode && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Admin access is configured via the <span className="font-mono font-medium">ADMIN_PASSCODE</span> environment variable.
            </p>
          )}

          {notice && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-slate-700">
              {notice}
            </p>
          )}

          <div>
            <label htmlFor="admin-passcode" className="block text-sm font-medium text-slate-700">
              {isSetup ? 'New Admin Passcode' : 'Admin Passcode'}
            </label>
            <input
              id="admin-passcode"
              type="password"
              autoFocus
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={isSetup ? 'Minimum 6 characters' : 'Enter passcode'}
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>

          {isSetup && (
            <div>
              <label htmlFor="admin-passcode-confirm" className="block text-sm font-medium text-slate-700">
                Confirm Passcode
              </label>
              <input
                id="admin-passcode-confirm"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter passcode"
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#B91C1C]" role="alert">
              {error}
            </p>
          )}

          <p className="text-xs text-slate-500">
            Session tokens stay strictly in memory for this tab. On serverless hosts like Vercel, set{' '}
            <span className="font-mono font-medium">ADMIN_PASSCODE</span> in Environment Variables so it stays permanent across restarts.
          </p>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0B3E26] disabled:opacity-60"
            >
              {submitting ? 'Checking...' : isSetup ? 'Save & Unlock' : 'Unlock Console'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
