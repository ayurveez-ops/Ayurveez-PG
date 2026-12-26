import React, { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { BrandMark } from './BrandMark';

interface AuthGateProps {
  mode: 'signed_out' | 'unauthorized';
  userEmail?: string | null;
  onOpenCheckout: () => void;
}

export function AuthGate({ mode, userEmail, onOpenCheckout }: AuthGateProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleGoogleLogin() {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in could not complete.';
      if (/popup-closed/i.test(msg)) {
        setError('Sign-in popup was closed. Please try again.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark size={30} />
            <div className="leading-tight">
              <div className="font-display text-sm font-bold tracking-tight text-slate-900">
                AYURVEEZ PAY
              </div>
              <div className="text-[11px] text-slate-500">One Platform. Every Ayurveez Payment.</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCheckout}
            className="text-sm font-medium text-[#1E3A8A] hover:text-[#0F172A] inline-flex items-center gap-1.5 transition-colors"
          >
            Customer Checkout
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-[0_12px_36px_rgba(15,23,42,0.06)]">
          <div className="md:col-span-6 bg-[#0F172A] text-white p-8 md:p-10 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-300 mb-6">
                <ShieldCheck className="w-4 h-4" />
                Internal Payment Operations
              </div>
              <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight leading-tight">
                Centralized collections for every Ayurveez division.
              </h1>
              <p className="mt-4 text-sm text-slate-300 leading-relaxed">
                Manage Ayurveez BAMS, Ayurveez Healthcare, and Ayurveez Connect payments in one
                auditable workspace with Smart Decimal Matching, manual bank credit verification,
                and reconciliation.
              </p>
            </div>
            <div className="mt-10 pt-6 border-t border-slate-800 space-y-2.5 text-xs text-slate-400">
              <div className="flex items-center justify-between">
                <span>Central Collection Account</span>
                <span className="font-mono text-slate-200">One Bank Account</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Smart Decimal Matching</span>
                <span className="font-mono text-slate-200">−₹0.01 to −₹0.99</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Amount Cooldown Policy</span>
                <span className="font-mono text-slate-200">30m + 72h</span>
              </div>
            </div>
          </div>

          <div className="md:col-span-6 p-8 md:p-10 flex flex-col justify-center">
            {mode === 'signed_out' ? (
              <>
                <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[#1E3A8A] mb-5">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Sign in to Admin Console
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Use your authorized Google workspace account (<span className="font-mono text-xs text-slate-800">ayurveez@gmail.com</span> or an approved staff email).
                </p>

                {error && (
                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="mt-6 w-full h-11 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#FFFFFF"
                      d="M21.35 11.1H12v2.9h5.35c-.25 1.4-1.6 4.1-5.35 4.1-3.2 0-5.85-2.65-5.85-5.95S8.8 6.2 12 6.2c1.85 0 3.05.8 3.75 1.45l2.55-2.45C16.65 3.65 14.55 2.7 12 2.7 6.85 2.7 2.7 6.85 2.7 12s4.15 9.3 9.3 9.3c5.35 0 8.9-3.75 8.9-9.05 0-.6-.05-1.05-.15-1.15z"
                    />
                  </svg>
                  {loading ? 'Signing in…' : 'Continue with Google'}
                </button>

                <button
                  type="button"
                  onClick={onOpenCheckout}
                  className="mt-3 w-full h-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors"
                >
                  Open Customer Checkout Page
                </button>
              </>
            ) : (
              <>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Access not authorized
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  You are signed in as{' '}
                  <span className="font-mono text-xs text-slate-900">{userEmail}</span>, which is
                  not registered as an active Ayurveez Pay staff member. Ask the Super Admin to
                  add your UID in Settings → Staff &amp; Roles.
                </p>
                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => signOut(auth)}
                    className="w-full h-10 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-medium transition-colors"
                  >
                    Sign out and switch account
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCheckout}
                    className="w-full h-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors"
                  >
                    Open Customer Checkout Page
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="py-5 text-center text-xs text-slate-500">
        AYURVEEZ PAY · Internal Business Payment Operations
      </footer>
    </div>
  );
}
