import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  Building2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  X
} from 'lucide-react';
import type {
  AuditEntry,
  BankCreditTx,
  BusinessDivision,
  GlobalPaymentSettings,
  NotificationEntry,
  PaymentOrder,
  ProductItem,
  StaffRole,
  StaffUser
} from './domain/types';
import { auth, testFirestoreConnection } from './lib/firebase';
import {
  fetchAdminOrders,
  fetchAllBusinessesAdmin,
  fetchAllProductsAdmin,
  fetchAuditLogs,
  fetchBankTransactions,
  fetchCurrentStaffProfile,
  fetchGlobalSettings,
  fetchNotifications,
  fetchStaffUsers,
  seedInitialWorkspace,
  type StaffProfile
} from './lib/firestoreStore';
import { AuthGate } from './components/AuthGate';
import { BrandMark } from './components/BrandMark';
import { CheckoutPage } from './components/CheckoutPage';
import { BusinessesProductsView } from './components/admin/BusinessesProductsView';
import { DashboardView } from './components/admin/DashboardView';
import { OrderDetailsView } from './components/admin/OrderDetailsView';
import { OrderVerifyModal } from './components/admin/OrderVerifyModal';
import { PendingQueueView } from './components/admin/PendingQueueView';
import { ReconcileView } from './components/admin/ReconcileView';
import { ReportsView } from './components/admin/ReportsView';
import { SettingsStaffView } from './components/admin/SettingsStaffView';
import { SetupGuideView } from './components/admin/SetupGuideView';
import { TransactionsView } from './components/admin/TransactionsView';

type AdminTab =
  | 'dashboard'
  | 'pending'
  | 'orders'
  | 'transactions'
  | 'reconcile'
  | 'businesses'
  | 'reports'
  | 'guide'
  | 'settings';

function parseRoute(pathname: string): { kind: 'admin' } | { kind: 'checkout'; token: string | null } {
  const payMatch = /^\/pay\/([a-zA-Z0-9_-]+)\/?$/.exec(pathname);
  if (payMatch) {
    return { kind: 'checkout', token: payMatch[1] };
  }
  if (pathname === '/checkout' || pathname === '/checkout/') {
    return { kind: 'checkout', token: null };
  }
  return { kind: 'admin' };
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffProfile | null>(null);
  const [roleChecking, setRoleChecking] = useState(false);

  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [urlBizParam, setUrlBizParam] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('business') || '').trim();
  });

  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [seeding, setSeeding] = useState(false);

  const [businesses, setBusinesses] = useState<BusinessDivision[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [bankTxs, setBankTxs] = useState<BankCreditTx[]>([]);
  const [settings, setSettings] = useState<GlobalPaymentSettings | null>(null);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);

  const [activeOrder, setActiveOrder] = useState<PaymentOrder | null>(null);

  const navigate = useCallback((nextPath: string) => {
    const isInternalCheckout = nextPath === '/checkout' || nextPath.startsWith('/checkout?');
    if (isInternalCheckout) {
      try {
        window.sessionStorage.removeItem('ayz_checkout_return_url');
      } catch {
        // Ignore storage issues
      }
    }
    if (window.location.pathname !== nextPath) {
      window.history.pushState(isInternalCheckout ? { internalCheckout: true } : {}, '', nextPath);
    }
    setPathname(nextPath);
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname);
      const params = new URLSearchParams(window.location.search);
      setUrlBizParam((params.get('business') || '').trim());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setStaffProfile(null);
        return;
      }
      setRoleChecking(true);
      const profile = await fetchCurrentStaffProfile();
      setStaffProfile(profile);
      setRoleChecking(false);
    });
    return () => unsub();
  }, []);

  const staffRole: StaffRole | null = staffProfile?.role ?? null;

  const loadAdminData = useCallback(async () => {
    if (!user || !staffRole) return;
    setDataLoading(true);
    setDataError('');
    try {
      const [bizList, prodList, ordList, btxList, sett, ntfList, audList, staffList] =
        await Promise.all([
          fetchAllBusinessesAdmin(),
          fetchAllProductsAdmin(),
          fetchAdminOrders(300),
          fetchBankTransactions(250),
          fetchGlobalSettings(),
          fetchNotifications(100),
          fetchAuditLogs(100),
          staffRole === 'super_admin' ? fetchStaffUsers() : Promise.resolve([])
        ]);
      setBusinesses(bizList);
      setProducts(prodList);
      setOrders(ordList);
      setBankTxs(btxList);
      setSettings(sett);
      setNotifications(ntfList);
      setAuditLogs(audList);
      setStaffUsers(staffList);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load Firestore workspace data.');
    } finally {
      setDataLoading(false);
    }
  }, [user, staffRole]);

  useEffect(() => {
    if (user && staffRole && parseRoute(pathname).kind === 'admin') {
      loadAdminData();
    }
  }, [user, staffRole, pathname, loadAdminData]);

  async function handleSeedWorkspace() {
    setSeeding(true);
    setDataError('');
    try {
      await seedInitialWorkspace();
      await loadAdminData();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed initializing divisions.');
    } finally {
      setSeeding(false);
    }
  }

  function handleOrderUpdated(updated: PaymentOrder) {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    setActiveOrder(updated);
    // Refresh notifications & audit trails softly
    fetchNotifications(100).then(setNotifications).catch(() => {});
    fetchAuditLogs(100).then(setAuditLogs).catch(() => {});
  }

  function handleOrderDeleted(deletedOrderId: string) {
    setOrders((prev) => prev.filter((o) => o.id !== deletedOrderId));
    if (activeOrder?.id === deletedOrderId) {
      setActiveOrder(null);
    }
    fetchAuditLogs(100).then(setAuditLogs).catch(() => {});
  }

  function clearUrlBusinessFilter() {
    setUrlBizParam('');
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('business');
    window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}`);
  }

  const route = parseRoute(pathname);
  if (route.kind === 'checkout') {
    return (
      <CheckoutPage
        accessToken={route.token}
        onNavigateHome={() => navigate('/')}
        onNavigateToToken={(tok) => navigate(tok ? `/pay/${tok}` : '/checkout')}
      />
    );
  }

  if (!authReady || roleChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <BrandMark size={38} />
          <div className="text-sm font-medium text-slate-600">Loading AYURVEEZ PAY…</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate mode="signed_out" onOpenCheckout={() => navigate('/checkout')} />;
  }

  if (!staffRole) {
    return (
      <AuthGate
        mode="unauthorized"
        userEmail={user.email}
        onOpenCheckout={() => navigate('/checkout')}
      />
    );
  }

  const assignedBizIds = staffRole === 'super_admin' ? [] : staffProfile?.businessIds || [];
  const roleScopedBusinesses =
    assignedBizIds.length > 0
      ? businesses.filter((b) => assignedBizIds.includes(b.id))
      : businesses;

  const urlMatchedBiz = urlBizParam
    ? roleScopedBusinesses.find(
        (b) =>
          b.id.toLowerCase() === urlBizParam.toLowerCase() ||
          b.slug.toLowerCase() === urlBizParam.toLowerCase()
      )
    : undefined;

  const visibleBusinesses = urlMatchedBiz ? [urlMatchedBiz] : roleScopedBusinesses;
  const visibleBizIdSet = new Set(visibleBusinesses.map((b) => b.id));
  const visibleOrders =
    assignedBizIds.length > 0 || urlMatchedBiz
      ? orders.filter((o) => visibleBizIdSet.has(o.businessId))
      : orders;

  const pendingCount = visibleOrders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length;

  const allowedTabs: AdminTab[] =
    staffRole === 'super_admin'
      ? ['dashboard', 'pending', 'orders', 'transactions', 'reconcile', 'businesses', 'reports', 'guide', 'settings']
      : staffRole === 'finance_admin'
        ? ['dashboard', 'pending', 'orders', 'transactions', 'reconcile', 'reports']
        : ['dashboard', 'orders', 'transactions'];

  const physicalPendingCount = visibleOrders.filter(
    (o) =>
      (o.productCategory === 'physical' || o.paymentMethod === 'COD') &&
      (o.fulfillmentStatus || 'PLACED') === 'PLACED'
  ).length;

  const allNavItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'pending', label: 'Pending Verification', icon: Clock, badge: pendingCount || undefined },
    { id: 'orders', label: 'Order Details', icon: Package, badge: physicalPendingCount || undefined },
    { id: 'transactions', label: 'Transactions', icon: ListChecks },
    { id: 'reconcile', label: 'Reconciliation', icon: FileSpreadsheet },
    { id: 'businesses', label: 'Businesses & Catalog', icon: Building2 },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'guide', label: 'Guide Setup', icon: BookOpen },
    { id: 'settings', label: 'Settings & Staff', icon: Settings }
  ];

  const navItems = allNavItems.filter((item) => allowedTabs.includes(item.id));
  const effectiveTab: AdminTab = allowedTabs.includes(tab) ? tab : 'dashboard';
  const activeTitle = navItems.find((n) => n.id === effectiveTab)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col sticky top-0 h-screen">
        <div className="px-5 h-16 border-b border-slate-200 flex items-center gap-2.5">
          <BrandMark size={30} />
          <div className="leading-tight min-w-0">
            <div className="font-display text-sm font-bold tracking-tight text-slate-900">
              AYURVEEZ PAY
            </div>
            <div className="text-[11px] text-slate-500 truncate">Central Payment Console</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full h-10 px-3 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                      active ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <button
            type="button"
            onClick={() => navigate('/checkout')}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#1E3A8A] inline-flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Customer Checkout
          </button>
          <div className="px-2 py-1">
            <div className="text-xs font-medium text-slate-900 truncate">{user.email}</div>
            <div className="text-[11px] font-mono text-slate-500">{staffRole}</div>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full h-9 px-3 rounded-lg hover:bg-slate-100 text-xs font-medium text-slate-600 inline-flex items-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col shadow-2xl">
            <div className="px-4 h-14 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrandMark size={26} />
                <span className="font-display text-sm font-bold text-slate-900">AYURVEEZ PAY</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full h-10 px-3 rounded-lg text-sm font-medium flex items-center justify-between ${
                      active ? 'bg-[#0F172A] text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => navigate('/checkout')}
                className="w-full h-9 rounded-lg border border-slate-200 text-xs font-semibold text-[#1E3A8A]"
              >
                Open Customer Checkout
              </button>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full h-9 rounded-lg hover:bg-slate-100 text-xs font-medium text-slate-600"
              >
                Sign Out ({user.email})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
                {activeTitle}
              </h1>
              {urlMatchedBiz && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#1E3A8A]">
                  <span>{urlMatchedBiz.name}</span>
                  {roleScopedBusinesses.length > 1 && (
                    <button
                      type="button"
                      onClick={clearUrlBusinessFilter}
                      className="text-indigo-500 hover:text-indigo-900 underline font-medium"
                    >
                      Show all
                    </button>
                  )}
                </span>
              )}
              {!urlMatchedBiz && assignedBizIds.length > 0 && (
                <span className="hidden sm:inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  {roleScopedBusinesses.map((b) => b.name).join(', ')}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAdminData}
              disabled={dataLoading}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/checkout')}
              className="lg:hidden h-9 px-3 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold"
            >
              Checkout
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 pb-20 sm:p-6 lg:pb-6 max-w-7xl w-full mx-auto space-y-5 sm:space-y-6">
          {dataError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 break-words">
              {dataError}
            </div>
          )}

          {/* First-run Initialization Prompt */}
          {!dataLoading && businesses.length === 0 && !dataError && (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-2xl mx-auto text-center space-y-4">
              <BrandMark size={40} />
              <h2 className="font-display text-xl font-semibold text-slate-900">
                Initialize Ayurveez Pay Divisions
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your Cloud Firestore database is ready. Click below to seed the three core
                Ayurveez business divisions (<strong>Ayurveez BAMS</strong>,{' '}
                <strong>Ayurveez Healthcare</strong>, <strong>Ayurveez Connect</strong>), central
                UPI ID (<span className="font-mono text-slate-900">thersk@axl</span>), WhatsApp
                support (<span className="font-mono text-slate-900">+91 8271890090</span>), and
                starter catalog items (including physical COD and online-only consultation).
              </p>
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedWorkspace}
                className="h-11 px-6 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-sm font-semibold disabled:opacity-60"
              >
                {seeding ? 'Initializing…' : 'Initialize Ayurveez Divisions'}
              </button>
            </div>
          )}

          {businesses.length > 0 && (
            <>
              {effectiveTab === 'dashboard' && (
                <DashboardView
                  orders={visibleOrders}
                  businesses={visibleBusinesses}
                  onOpenOrder={setActiveOrder}
                  onGoToQueue={() => {
                    if (allowedTabs.includes('pending')) setTab('pending');
                    else setTab('transactions');
                  }}
                  onGoToTransactions={() => setTab('transactions')}
                />
              )}
              {effectiveTab === 'pending' && allowedTabs.includes('pending') && (
                <PendingQueueView orders={visibleOrders} onOpenOrder={setActiveOrder} />
              )}
              {effectiveTab === 'orders' && allowedTabs.includes('orders') && (
                <OrderDetailsView
                  orders={visibleOrders}
                  businesses={visibleBusinesses}
                  staffRole={staffRole}
                  onOrderUpdated={handleOrderUpdated}
                  onOpenPaymentVerify={setActiveOrder}
                />
              )}
              {effectiveTab === 'transactions' && (
                <TransactionsView
                  orders={visibleOrders}
                  businesses={visibleBusinesses}
                  staffRole={staffRole}
                  initialBizFilter={urlMatchedBiz?.id}
                  onOpenOrder={setActiveOrder}
                  onOrderDeleted={handleOrderDeleted}
                />
              )}
              {effectiveTab === 'reconcile' && allowedTabs.includes('reconcile') && (
                <ReconcileView
                  orders={visibleOrders}
                  bankTxs={bankTxs}
                  staffRole={staffRole}
                  onRefresh={loadAdminData}
                  onOpenOrder={setActiveOrder}
                />
              )}
              {effectiveTab === 'businesses' && allowedTabs.includes('businesses') && (
                <BusinessesProductsView
                  businesses={businesses}
                  products={products}
                  orders={orders}
                  staffRole={staffRole}
                  onRefresh={loadAdminData}
                />
              )}
              {effectiveTab === 'reports' && allowedTabs.includes('reports') && (
                <ReportsView
                  orders={visibleOrders}
                  businesses={visibleBusinesses}
                  bankTxs={bankTxs}
                />
              )}
              {effectiveTab === 'guide' && allowedTabs.includes('guide') && (
                <SetupGuideView businesses={businesses} products={products} />
              )}
              {effectiveTab === 'settings' && allowedTabs.includes('settings') && settings && (
                <SettingsStaffView
                  settings={settings}
                  businesses={businesses}
                  staffUsers={staffUsers}
                  notifications={notifications}
                  auditLogs={auditLogs}
                  staffRole={staffRole}
                  currentUserEmail={user.email}
                  onRefresh={loadAdminData}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      {(() => {
        const mobileBottomItems = [
          { id: 'dashboard' as AdminTab, label: 'Home', icon: LayoutDashboard },
          ...(allowedTabs.includes('pending')
            ? [{ id: 'pending' as AdminTab, label: 'Pending', icon: Clock, badge: pendingCount || undefined }]
            : []),
          { id: 'orders' as AdminTab, label: 'Orders', icon: Package, badge: physicalPendingCount || undefined },
          allowedTabs.includes('businesses')
            ? { id: 'businesses' as AdminTab, label: 'Catalog', icon: Building2 }
            : { id: 'transactions' as AdminTab, label: 'Txns', icon: ListChecks }
        ].slice(0, 4);
        return (
          <nav
            aria-label="Mobile quick navigation"
            className={`no-print fixed bottom-0 inset-x-0 z-30 lg:hidden bg-white/95 backdrop-blur border-t border-slate-200 grid ${
              mobileBottomItems.length === 3 ? 'grid-cols-4' : 'grid-cols-5'
            } h-16 px-1`}
          >
            {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const active = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                  active ? 'text-[#0F172A]' : 'text-slate-500'
                }`}
              >
                <span className="relative">
                  <Icon className="w-5 h-5" />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white font-mono text-[9px] font-bold flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate max-w-[60px]">{item.label}</span>
              </button>
            );
          })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500"
            >
              <Menu className="w-5 h-5" />
              <span>Menu</span>
            </button>
          </nav>
        );
      })()}

      {activeOrder && (
        <OrderVerifyModal
          order={activeOrder}
          staffRole={staffRole}
          onClose={() => setActiveOrder(null)}
          onOrderUpdated={handleOrderUpdated}
        />
      )}
    </div>
  );
}
