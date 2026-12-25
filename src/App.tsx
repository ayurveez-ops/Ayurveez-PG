import { useCallback, useEffect, useState } from 'react';
import {
  FileCheck2,
  LayoutDashboard,
  Link2,
  Lock,
  Menu,
  Plus,
  ReceiptText,
  Settings,
  Unlock,
  Webhook,
  X
} from 'lucide-react';
import { apiFetch, getAdminToken, setAdminToken } from './api';
import { AdminAuthModal } from './components/AdminAuthModal';
import { CheckoutView } from './components/CheckoutView';
import { LinksTab } from './components/LinksTab';
import { OrderDrawer } from './components/OrderDrawer';
import { OverviewTab } from './components/OverviewTab';
import { ReconcileTab } from './components/ReconcileTab';
import { SettingsTab } from './components/SettingsTab';
import { TransactionsTab } from './components/TransactionsTab';
import { WebhooksTab } from './components/WebhooksTab';
import type { AuthStatus, MerchantPublic, OrderStatus, PaymentLink, PublicOrder, SummaryStats } from './types';

type TabId = 'overview' | 'transactions' | 'links' | 'reconcile' | 'webhooks' | 'settings';

interface SummaryPayload {
  merchant: MerchantPublic;
  stats: SummaryStats;
  links: PaymentLink[];
  recentOrders: Array<{
    id: string;
    orderRef: string;
    title: string;
    amountPaise: number;
    status: OrderStatus;
    method: 'UPI' | 'COD';
    utr: string | null;
    createdAt: string;
  }>;
}

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ReceiptText },
  { id: 'links', label: 'Payment Links', icon: Link2 },
  { id: 'reconcile', label: 'Reconcile', icon: FileCheck2 },
  { id: 'webhooks', label: 'Webhooks & SDK', icon: Webhook },
  { id: 'settings', label: 'Settings', icon: Settings }
];

function parseCheckoutRoute(): { orderId: string; embed: boolean } | null {
  if (typeof window === 'undefined') return null;
  const match = /^\/pay\/([^/]+)\/?$/.exec(window.location.pathname);
  if (!match) return null;
  const params = new URLSearchParams(window.location.search);
  return { orderId: decodeURIComponent(match[1]), embed: params.get('embed') === '1' };
}

export function App() {
  const checkoutRoute = parseCheckoutRoute();
  if (checkoutRoute) {
    return <CheckoutView orderId={checkoutRoute.orderId} embed={checkoutRoute.embed} />;
  }

  return <MerchantConsole />;
}

function MerchantConsole() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    configured: false,
    usingEnvPasscode: false,
    authenticated: false
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  const [activeCheckoutId, setActiveCheckoutId] = useState<string | null>(null);
  const [drawerOrderId, setDrawerOrderId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [sumData, authData] = await Promise.all([
        apiFetch<SummaryPayload>('/api/public/summary'),
        apiFetch<AuthStatus>('/api/auth/status')
      ]);
      setSummary(sumData);
      setAuthStatus(authData);
      if (!authData.authenticated && getAdminToken()) {
        setAdminToken(null);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to Ayurveez Pay server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshToken]);

  const bumpRefresh = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  async function handleLockOrUnlock() {
    if (authStatus.authenticated) {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // Clear locally regardless
      }
      setAdminToken(null);
      setDrawerOrderId(null);
      setAuthStatus((prev) => ({ ...prev, authenticated: false }));
    } else {
      setAuthModalOpen(true);
    }
  }

  async function handleQuickNewCheckout() {
    try {
      const order = await apiFetch<PublicOrder>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify({ title: 'Live Test Payment', amount: 1 })
      });
      setActiveCheckoutId(order.id);
      bumpRefresh();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to create checkout.');
    }
  }

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] text-[#0F172A]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[240px] flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F5132] font-display text-sm font-bold text-white">
              A
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold leading-tight text-slate-900">
                Ayurveez Pay
              </p>
              <p className="truncate text-[11px] text-slate-500">UPI Merchant Console</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#0F5132]/8 text-[#0F5132]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#0F5132]' : 'text-slate-400'}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          <p className="truncate font-medium text-slate-800">{summary?.merchant.businessName || 'Ayurveez'}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">{summary?.merchant.upiId || '—'}</p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline">Ayurveez Pay</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <h1 className="truncate font-display text-base font-semibold text-slate-900">{currentNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleLockOrUnlock}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              {authStatus.authenticated ? (
                <>
                  <Unlock className="h-3.5 w-3.5 text-[#15803D]" />
                  Lock Console
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-slate-500" />
                  Unlock Console
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleQuickNewCheckout}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3E26]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Checkout
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6">
          {loadError && (
            <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]" role="alert">
              {loadError}
            </div>
          )}

          {loading || !summary ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-500">
              Loading Ayurveez Pay console...
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewTab
                  merchant={summary.merchant}
                  stats={summary.stats}
                  links={summary.links}
                  recentOrders={summary.recentOrders}
                  onOrderCreated={(order) => {
                    setActiveCheckoutId(order.id);
                    bumpRefresh();
                  }}
                  onViewOrder={(orderId) => setActiveCheckoutId(orderId)}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsTab
                  authenticated={authStatus.authenticated}
                  refreshToken={refreshToken}
                  onSelectOrder={(orderId) => setDrawerOrderId(orderId)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {activeTab === 'links' && (
                <LinksTab
                  links={summary.links}
                  authenticated={authStatus.authenticated}
                  onRefresh={bumpRefresh}
                  onOpenCheckout={(order) => {
                    setActiveCheckoutId(order.id);
                    bumpRefresh();
                  }}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {activeTab === 'reconcile' && (
                <ReconcileTab
                  authenticated={authStatus.authenticated}
                  refreshToken={refreshToken}
                  onUpdated={bumpRefresh}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}

              {activeTab === 'webhooks' && (
                <WebhooksTab
                  authenticated={authStatus.authenticated}
                  refreshToken={refreshToken}
                  webhookConfigured={Boolean(summary.merchant.webhookConfigured)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onGoToSettings={() => setActiveTab('settings')}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsTab
                  authenticated={authStatus.authenticated}
                  refreshToken={refreshToken}
                  onSaved={bumpRefresh}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Live Checkout Modal */}
      {activeCheckoutId && (
        <CheckoutView
          orderId={activeCheckoutId}
          onClose={() => {
            setActiveCheckoutId(null);
            bumpRefresh();
          }}
          onOrderUpdated={bumpRefresh}
        />
      )}

      {/* Order Reconciliation Drawer */}
      <OrderDrawer
        orderId={drawerOrderId}
        onClose={() => setDrawerOrderId(null)}
        onUpdated={bumpRefresh}
        onRequireAuth={() => {
          setDrawerOrderId(null);
          setAuthModalOpen(true);
        }}
      />

      {/* Admin Passcode Setup / Sign-In Modal */}
      <AdminAuthModal
        open={authModalOpen}
        authStatus={authStatus}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={() => {
          setAuthModalOpen(false);
          bumpRefresh();
        }}
      />
    </div>
  );
}

export default App;
