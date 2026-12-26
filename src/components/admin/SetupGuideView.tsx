import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Menu,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Workflow
} from 'lucide-react';
import { formatPaiseCompact } from '../../domain/money';
import type { BusinessDivision, ProductItem } from '../../domain/types';

interface SetupGuideViewProps {
  businesses: BusinessDivision[];
  products: ProductItem[];
}

export function SetupGuideView({ businesses, products }: SetupGuideViewProps) {
  const defaultBiz =
    businesses.find((b) => b.slug === 'ayurveez-connect') || businesses[0] || null;
  const [gatewayUrlInput, setGatewayUrlInput] = useState('https://ayurveez-pg.vercel.app');
  const [selectedBizId, setSelectedBizId] = useState(defaultBiz?.id || '');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [customTitle, setCustomTitle] = useState('Workshop Registration');
  const [customAmount, setCustomAmount] = useState('499');
  const [websiteDomain, setWebsiteDomain] = useState('https://ayurveez-connect.vercel.app');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = (gatewayUrlInput.trim() || 'https://ayurveez-pg.vercel.app').replace(/\/+$/, '');
  const activeBiz = businesses.find((b) => b.id === selectedBizId) || businesses[0] || null;
  const bizProducts = useMemo(
    () => products.filter((p) => p.businessId === activeBiz?.id && p.active),
    [products, activeBiz?.id]
  );
  const activeProd = bizProducts.find((p) => p.id === selectedProdId) || null;

  const bizName = activeBiz?.name || 'Ayurveez Connect';
  const slugOrId = activeBiz?.slug || activeBiz?.id || 'ayurveez-connect';

  const normalizedWebsite = (websiteDomain.trim() || 'https://ayurveez-connect.vercel.app').replace(/\/+$/, '');
  const customerCheckoutUrl = activeProd
    ? `${origin}/checkout?business=${encodeURIComponent(slugOrId)}&product=${encodeURIComponent(activeProd.id)}&returnUrl=${encodeURIComponent(normalizedWebsite)}`
    : `${origin}/checkout?business=${encodeURIComponent(slugOrId)}&title=${encodeURIComponent(
        customTitle.trim() || 'Ayurveez Payment'
      )}&amount=${encodeURIComponent(customAmount.trim() || '499')}&returnUrl=${encodeURIComponent(normalizedWebsite)}`;

  const adminGatewayUrl = `${origin}/?business=${encodeURIComponent(slugOrId)}`;

  const productListForPrompt =
    bizProducts.length > 0
      ? bizProducts
          .map(
            (p) =>
              `  - ${p.name} (${formatPaiseCompact(p.originalAmountPaise)}): ${origin}/checkout?business=${slugOrId}&product=${p.id}&returnUrl=${encodeURIComponent(normalizedWebsite)}`
          )
          .join('\n')
      : `  - Example Checkout Link: ${origin}/checkout?business=${slugOrId}&title=${encodeURIComponent(
          customTitle.trim() || 'Service Name'
        )}&amount=${customAmount.trim() || '499'}&returnUrl=${encodeURIComponent(normalizedWebsite)}`;

  const aiStudioMasterPrompt = `Integrate my website (${normalizedWebsite.replace(/^https?:\/\//, '')}) with my central payment gateway AYURVEEZ PAY hosted at ${origin} for the merchant division "${bizName}" (slug: "${slugOrId}").

Please make these exact changes:

1. Customer Payment / Checkout Links:
   - Update all "Buy Now" / "Pay Now" buttons in this app to redirect customers to AYURVEEZ PAY using:
     ${origin}/checkout?business=${slugOrId}&title=<PRODUCT_OR_SERVICE_NAME>&amount=<PRICE_IN_RUPEES>&returnUrl=<CURRENT_PAGE_OR_HOMEPAGE_URL>
   - Always pass window.location.href (URL-encoded) as returnUrl so that if a customer clicks "Back / Cancel & Go Back" on the checkout page, they return straight back to where they left off on ${normalizedWebsite}.
   - For catalog products created in Ayurveez Pay, you can link directly using their product ID:
${productListForPrompt}
   - Do NOT add Razorpay, Cashfree, or any other gateway. Do NOT hardcode any API keys or secrets.

2. Admin Dashboard Hamburger Menu → "Payment Gateway":
   - When an admin is logged in to this website's Admin Dashboard, add a new menu item labeled "Payment Gateway" inside BOTH the desktop sidebar and the mobile hamburger menu.
   - Clicking "Payment Gateway" should open the ${bizName} payment console at:
     ${adminGatewayUrl}
   - Open it in a NEW tab (target="_blank" rel="noopener noreferrer") instead of a cross-origin <iframe>, so Google Sign-In popup authentication and session cookies work reliably and the admin can view all ${bizName} transactions, pending verifications, reconciliation, and reports directly.
   - Optional: Also show a small info card inside the admin dashboard with a button "Open ${bizName} Payments" linking to ${adminGatewayUrl}.

3. Safety & Consistency:
   - Preserve all existing features, pages, and authentication of this website.
   - Never treat redirects alone as paid; all payments are manually verified inside ${origin} against bank records.`;

  const htmlCheckoutSnippet = `<a
  href="${customerCheckoutUrl}"
  target="_blank"
  rel="noopener noreferrer"
  style="display:inline-block;background:#0F5132;color:#fff;padding:12px 22px;border-radius:8px;font-weight:600;text-decoration:none;"
>
  Pay Now (${activeProd ? formatPaiseCompact(activeProd.originalAmountPaise) : `₹${customAmount || '499'}`})
</a>`;

  const reactMenuSnippet = `<a
  href="${adminGatewayUrl}"
  target="_blank"
  rel="noopener noreferrer"
  className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100"
>
  Payment Gateway
</a>`;

  function copyText(key: string, value: string) {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <div className="space-y-6">
      {/* Intro Banner */}
      <section className="rounded-2xl border border-emerald-200 bg-[#0B291E] p-6 text-white">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              <BookOpen className="w-3.5 h-3.5" />
              1-Prompt AI Studio Setup Guide
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
              Link Any AI Studio Website to ayurveez-pg.vercel.app
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/85 max-w-2xl leading-relaxed">
              <strong>Yes, it is 100% possible!</strong> Pick your merchant division below, copy the{' '}
              <strong>1-Click AI Studio Prompt</strong>, and paste it inside your other website (e.g.{' '}
              <span className="font-mono text-emerald-200">ayurveez-connect.vercel.app</span>) in AI Studio.
              It will connect customer checkout AND add the <strong>Payment Gateway</strong> button inside your admin hamburger menu automatically.
            </p>
          </div>
          <div className="shrink-0 rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-xs space-y-1">
            <div className="text-emerald-200/80">Central Gateway URL</div>
            <div className="font-mono font-semibold text-white break-all">{origin}</div>
            <div className="text-emerald-200/80 pt-1">Firebase Project ID</div>
            <div className="font-mono text-emerald-300">predictive-buffer-13zd3</div>
          </div>
        </div>
      </section>

      {/* CONFIGURATION BAR */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Link2 className="w-5 h-5 text-[#1E3A8A]" />
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Step 1 — Select Your Website &amp; Merchant Division
            </h3>
            <p className="text-xs text-slate-500">
              Both the 1-Click AI Studio Prompt and all links below update automatically.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Payment Gateway Domain (Live URL)
            </label>
            <input
              type="url"
              value={gatewayUrlInput}
              onChange={(e) => setGatewayUrlInput(e.target.value)}
              placeholder="https://ayurveez-pg.vercel.app"
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Merchant Division to Link
            </label>
            <select
              value={activeBiz?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedBizId(nextId);
                setSelectedProdId('');
                const found = businesses.find((b) => b.id === nextId);
                if (found) {
                  setWebsiteDomain(`https://${found.slug}.vercel.app`);
                }
              }}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Your Other Website URL
            </label>
            <input
              type="url"
              value={websiteDomain}
              onChange={(e) => setWebsiteDomain(e.target.value)}
              placeholder="https://ayurveez-connect.vercel.app"
              className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
            />
          </div>
        </div>
      </section>

      {/* 1-CLICK AI STUDIO MASTER PROMPT */}
      <section className="bg-white border-2 border-[#1E3A8A]/25 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#1E3A8A]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Step 2 — Copy &amp; Paste This 1 Prompt Inside AI Studio
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Open your <strong>{bizName}</strong> website project inside AI Studio and paste this exact prompt once.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText('masterPrompt', aiStudioMasterPrompt)}
            className="h-10 px-4 rounded-xl bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            {copiedKey === 'masterPrompt' ? (
              <Check className="w-4 h-4 text-emerald-300" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            {copiedKey === 'masterPrompt' ? 'Prompt Copied!' : 'Copy Full AI Studio Prompt'}
          </button>
        </div>

        <pre className="bg-slate-950 text-emerald-200 rounded-xl p-4 text-[11px] sm:text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap">
          {aiStudioMasterPrompt}
        </pre>

        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 leading-relaxed">
          <strong>Why new tab instead of iframe?</strong> When an admin clicks{' '}
          <strong>Payment Gateway</strong> from the hamburger menu, opening{' '}
          <span className="font-mono">{adminGatewayUrl}</span> in a new tab ensures{' '}
          <strong>Google Sign-In popup login</strong> and session cookies work 100% smoothly without browser security blocks (which happen inside cross-origin Vercel iframes).
        </div>
      </section>

      {/* VISUAL FLOW CHART */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex items-center gap-2">
          <Workflow className="w-5 h-5 text-[#1E3A8A]" />
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              How Everything Connects — Visual Flow Chart
            </h3>
            <p className="text-xs text-slate-500">
              One central gateway ({origin}) powers all Ayurveez websites with separate records &amp; branding.
            </p>
          </div>
        </div>

        {/* Flow A: Customer Payment Flow */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0F5132]">
            Flow A — Customer Payment Flow
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-stretch gap-2.5">
            <FlowNode
              step="1"
              icon={<Globe className="w-4 h-4 text-[#0F5132]" />}
              title={bizName}
              subtitle={websiteDomain.replace(/^https?:\/\//, '')}
              detail='Customer clicks "Buy Now / Pay"'
              tone="white"
            />
            <FlowArrow />
            <FlowNode
              step="2"
              icon={<Smartphone className="w-4 h-4 text-[#0F5132]" />}
              title="ayurveez-pg Checkout"
              subtitle={`/checkout?business=${slugOrId}`}
              detail={`Fixed ${bizName} name, Product Title & QR`}
              tone="emerald"
            />
            <FlowArrow />
            <FlowNode
              step="3"
              icon={<ShieldCheck className="w-4 h-4 text-[#0F5132]" />}
              title="Payment Submitted"
              subtitle="GPay / PhonePe / Paytm / Bank"
              detail="Shows 3–6 hr verification pending message"
              tone="white"
            />
            <FlowArrow />
            <FlowNode
              step="4"
              icon={<CheckCircle2 className="w-4 h-4 text-[#0F5132]" />}
              title="Verified & Receipt"
              subtitle="Confirmed against bank credit"
              detail="PNG receipt download + WhatsApp/Email"
              tone="emerald"
            />
          </div>
        </div>

        {/* Flow B: Admin Hamburger Menu Flow */}
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A8A]">
            Flow B — Admin Dashboard Hamburger Menu Flow
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-stretch gap-2.5">
            <FlowNode
              step="1"
              icon={<Menu className="w-4 h-4 text-[#1E3A8A]" />}
              title="Website Admin Panel"
              subtitle={`${websiteDomain.replace(/^https?:\/\//, '')}/admin`}
              detail='Admin taps Hamburger Menu → "Payment Gateway"'
              tone="white"
            />
            <FlowArrow blue />
            <FlowNode
              step="2"
              icon={<ExternalLink className="w-4 h-4 text-[#1E3A8A]" />}
              title="Opens Filtered Console"
              subtitle={`/?business=${slugOrId}`}
              detail="Opens in new tab (Google Login works 100%)"
              tone="indigo"
            />
            <FlowArrow blue />
            <FlowNode
              step="3"
              icon={<UserCheck className="w-4 h-4 text-[#1E3A8A]" />}
              title="Role & Merchant Check"
              subtitle="Super Admin / Finance Admin"
              detail={`Loads ONLY ${bizName} transactions & reports`}
              tone="white"
            />
            <FlowArrow blue />
            <FlowNode
              step="4"
              icon={<CheckCircle2 className="w-4 h-4 text-[#1E3A8A]" />}
              title="Verify & Manage"
              subtitle="Pending / Reconcile / Reports"
              detail="Verify payments, refund & send WhatsApp"
              tone="indigo"
            />
          </div>
        </div>
      </section>

      {/* REMAINING MANUAL STEPS */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900">
          Steps 3–5 — Quick One-Time Finish Checklist
        </h3>
        <div className="space-y-3">
          <StepCard
            num={3}
            title="Assign Merchant Access in Settings & Staff"
            body={`Go to Settings & Staff inside AYURVEEZ PAY → add the Gmail address of the ${bizName} admin with role finance_admin → select ONLY "${bizName}". They will manage only ${bizName} orders, pending verifications, reconciliation, and reports (Businesses & Settings stay hidden).`}
          />
          <StepCard
            num={4}
            title="Add Vercel Domains in Firebase Authorized Domains"
            body={`Open Firebase Console → select project predictive-buffer-13zd3 → Authentication → Settings → Authorized domains → Add domain: ayurveez-pg.vercel.app, ${websiteDomain.replace(/^https?:\/\//, '')}, and any other division website domain (e.g. ayurveez.vercel.app).`}
          />
          <StepCard
            num={5}
            title="Deploy Both Apps & Test Once"
            body={`Publish/deploy ${websiteDomain.replace(/^https?:\/\//, '')} after pasting the prompt in AI Studio. Then click a Buy Now button to confirm the permanent ${bizName} checkout screen, and click Hamburger Menu → Payment Gateway from the website's Admin Dashboard to verify orders directly.`}
          />
        </div>
      </section>

      {/* INDIVIDUAL LINK & SNIPPET BUILDER */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900">
          Manual Link &amp; Code Snippets (Optional)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={selectedProdId}
            onChange={(e) => setSelectedProdId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="">Custom Product Title &amp; Price</option>
            {bizProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatPaiseCompact(p.originalAmountPaise)}
              </option>
            ))}
          </select>
          {!activeProd && (
            <>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Product / Service Title"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                type="number"
                min="1"
                step="0.01"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="Amount (INR)"
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
              />
            </>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#0F5132]">Direct Checkout URL</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-white border border-emerald-200 px-2.5 py-2 text-[11px] font-mono text-slate-800">
                {customerCheckoutUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText('custUrl', customerCheckoutUrl)}
                className="h-8 px-3 rounded-lg bg-[#0F5132] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'custUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'custUrl' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#1E3A8A]">Admin Payment Gateway URL</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-white border border-indigo-200 px-2.5 py-2 text-[11px] font-mono text-slate-800">
                {adminGatewayUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText('adminUrl', adminGatewayUrl)}
                className="h-8 px-3 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'adminUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'adminUrl' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <SnippetCard
            title="HTML Buy Button Code"
            code={htmlCheckoutSnippet}
            copied={copiedKey === 'htmlBuy'}
            onCopy={() => copyText('htmlBuy', htmlCheckoutSnippet)}
          />
          <SnippetCard
            title="Admin Hamburger Menu Link (React / JSX)"
            code={reactMenuSnippet}
            copied={copiedKey === 'reactMenu'}
            onCopy={() => copyText('reactMenu', reactMenuSnippet)}
          />
        </div>
      </section>
    </div>
  );
}

function FlowNode({
  step,
  icon,
  title,
  subtitle,
  detail,
  tone
}: {
  step: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  detail: string;
  tone: 'white' | 'emerald' | 'indigo';
}) {
  const bg =
    tone === 'emerald'
      ? 'bg-white border-emerald-300 shadow-xs'
      : tone === 'indigo'
        ? 'bg-white border-indigo-300 shadow-xs'
        : 'bg-white border-slate-200';
  const badge =
    tone === 'indigo' ? 'bg-[#1E3A8A] text-white' : 'bg-[#0F5132] text-white';

  return (
    <div className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2 ${bg}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          {icon}
          <span className="text-xs font-bold text-slate-900">{title}</span>
        </div>
        <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${badge}`}>
          {step}
        </span>
      </div>
      <div className="font-mono text-[10px] text-slate-500 break-all">{subtitle}</div>
      <div className="text-[11px] leading-snug text-slate-700">{detail}</div>
    </div>
  );
}

function FlowArrow({ blue = false }: { blue?: boolean }) {
  const color = blue ? 'text-indigo-500' : 'text-emerald-600';
  return (
    <div className="flex items-center justify-center">
      <ArrowRight className={`hidden lg:block w-5 h-5 shrink-0 ${color}`} />
      <ArrowDown className={`block lg:hidden w-4 h-4 shrink-0 ${color}`} />
    </div>
  );
}

function StepCard({ num, title, body }: { num: number; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-xs font-bold text-white">
        {num}
      </div>
      <div className="space-y-1 min-w-0">
        <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        <p className="text-xs leading-relaxed text-slate-600">{body}</p>
      </div>
    </div>
  );
}

function SnippetCard({
  title,
  code,
  copied,
  onCopy
}: {
  title: string;
  code: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-700">{title}</span>
        <button
          type="button"
          onClick={onCopy}
          className="h-6 px-2 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy Code'}
        </button>
      </div>
      <pre className="bg-slate-950 text-emerald-200 p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}
