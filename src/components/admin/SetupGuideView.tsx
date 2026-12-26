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
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Webhook,
  Workflow
} from 'lucide-react';
import { formatPaiseCompact } from '../../domain/money';
import type { BusinessDivision, ProductItem } from '../../domain/types';
import { sendTestWebhook } from '../../lib/notifyClient';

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
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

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
  const websiteWebhookUrl =
    activeBiz?.webhookUrl?.trim() || `${normalizedWebsite}/api/youpi/webhook`;
  const gatewaySyncUrl = `${origin}/api/youpi/sync`;
  const websiteHost = normalizedWebsite.replace(/^https?:\/\//i, '').split('/')[0];

  const gatewayEnvBlock = `# Set these in Vercel → ayurveez-pg → Settings → Environment Variables
YOUPI_WEBHOOK_SECRET=<PASTE_SAME_32_CHAR_RANDOM_SECRET_ON_BOTH_PROJECTS>
AYURVEEZ_CONNECT_WEBHOOK_URL=${websiteWebhookUrl}
AYURVEEZ_ALLOWED_WEBHOOK_HOSTS=${websiteHost}`;

  const websiteEnvBlock = `# Set these in Vercel → ${websiteHost} → Settings → Environment Variables
YOUPI_WEBHOOK_SECRET=<PASTE_SAME_32_CHAR_RANDOM_SECRET_ON_BOTH_PROJECTS>
YOUPI_GATEWAY_URL=${origin}
YOUPI_SYNC_URL=${gatewaySyncUrl}
YOUPI_WEBHOOK_URL=${websiteWebhookUrl}`;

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

2. Live Two-Way Webhook Receiver (POST /api/youpi/webhook) & Signed Sync:
   - Receive gateway events at: ${websiteWebhookUrl}
   - Verify HMAC-SHA256 signature computed over the RAW unparsed JSON request bytes using process.env.YOUPI_WEBHOOK_SECRET (matching the exact same value configured on ${origin}):
     - Header "X-Gateway-Signature": "sha256=<64-char-hex-hmac>" (also sent as "X-Ayurveez-Signature")
     - Header "X-Gateway-Event": "SUCCESS" | "PAYMENT_VERIFICATION_PENDING" | "REJECTED" | "FAILED" | "CANCELLED" | "EXPIRED" | "REFUND_PENDING" | "REFUNDED" | "WEBHOOK_TEST"
     - Header "X-Gateway-Delivery-Id": unique UUID for idempotency
     - Header "X-Gateway-Timestamp": unix milliseconds
   - Use crypto.timingSafeEqual when comparing signatures and reject mismatches with HTTP 401.
   - JSON payload fields: { event, status, paymentId, orderId, orderNumber, businessId, businessName, productName, amount, amountPaise, originalAmountPaise, currency, method, paymentMethod, utr, customerName, customerEmail, customerWhatsapp, rejectionReason, completedAt, timestamp }.
   - Respond HTTP 200 { received: true } after saving/updating the event idempotently.
   - For outbound signed status checks or connectivity pings from this website to AYURVEEZ PAY, POST JSON signed with the same HMAC-SHA256 secret (X-Gateway-Signature + X-Gateway-Timestamp) to:
     ${gatewaySyncUrl}
     Body examples:
     - Ping: { "action": "ping" }
     - Order status: { "action": "order_status", "accessToken": "<checkout_token>" }
   - Never hardcode YOUPI_WEBHOOK_SECRET in source code; read it strictly from server-side process.env.YOUPI_WEBHOOK_SECRET.

3. Admin Dashboard Hamburger Menu → "Payment Gateway":
   - When an admin is logged in to this website's Admin Dashboard, add a new menu item labeled "Payment Gateway" inside BOTH the desktop sidebar and the mobile hamburger menu.
   - Clicking "Payment Gateway" should open the ${bizName} payment console at:
     ${adminGatewayUrl}
   - Open it in a NEW tab (target="_blank" rel="noopener noreferrer") instead of a cross-origin <iframe>, so Google Sign-In popup authentication and session cookies work reliably and the admin can view all ${bizName} transactions, pending verifications, reconciliation, and reports directly.
   - Optional: Also show a small info card inside the admin dashboard with a button "Open ${bizName} Payments" linking to ${adminGatewayUrl}.

4. Safety & Consistency:
   - Preserve all existing features, pages, and authentication of this website.
   - Never treat browser redirects alone as paid; only treat server-verified webhook events with event === "SUCCESS" and method !== "COD" as paid.`;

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

  async function handleSendTestWebhook() {
    if (!activeBiz) {
      setWebhookTestResult({ ok: false, text: 'Select a business division first.' });
      return;
    }
    setTestingWebhook(true);
    setWebhookTestResult(null);
    try {
      const res = await sendTestWebhook({
        businessId: activeBiz.id,
        businessName: activeBiz.name,
        webhookUrl: websiteWebhookUrl
      });
      if (res.ok) {
        setWebhookTestResult({
          ok: true,
          text: `Test webhook delivered to ${res.targetUrl || websiteWebhookUrl} (HTTP ${res.httpStatus || 200}). Check ${websiteHost}'s webhook feed!`
        });
      } else {
        setWebhookTestResult({
          ok: false,
          text: res.error || 'Webhook test failed. Make sure YOUPI_WEBHOOK_SECRET is set on both Vercel projects and redeploy.'
        });
      }
    } finally {
      setTestingWebhook(false);
    }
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

      {/* LIVE TWO-WAY WEBHOOK & SYNC SETUP */}
      <section className="bg-white border-2 border-emerald-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#0F5132]">
              <Webhook className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Live Two-Way Webhook &amp; Sync URLs (Ready Now)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Copy these exact endpoints and matching environment variables to both Vercel projects so every payment event appears automatically in <strong>{websiteHost}</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={testingWebhook || !activeBiz}
            onClick={handleSendTestWebhook}
            className="h-9 px-3.5 rounded-xl bg-[#0F5132] hover:bg-[#0B3E26] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            {testingWebhook ? 'Sending Test…' : 'Send Test Webhook'}
          </button>
        </div>

        {webhookTestResult && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              webhookTestResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {webhookTestResult.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#0F5132]">
              Webhook URL (Target on {websiteHost})
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-white border border-emerald-200 px-2.5 py-2 text-[11px] font-mono text-slate-800">
                {websiteWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText('whUrl', websiteWebhookUrl)}
                className="h-8 px-3 rounded-lg bg-[#0F5132] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'whUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'whUrl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-[11px] text-slate-600">
              Also paste this in <strong>Businesses &amp; Catalog → Edit {bizName} → Live Webhook URL</strong>.
            </p>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#1E3A8A]">
              Signed Sync URL (Hosted on ayurveez-pg.vercel.app)
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg bg-white border border-indigo-200 px-2.5 py-2 text-[11px] font-mono text-slate-800">
                {gatewaySyncUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText('syncUrl', gatewaySyncUrl)}
                className="h-8 px-3 rounded-lg bg-[#1E3A8A] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                {copiedKey === 'syncUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'syncUrl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-[11px] text-slate-600">
              Supports signed <span className="font-mono">POST</span> actions: <span className="font-mono">ping</span> and <span className="font-mono">order_status</span>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <SnippetCard
            title="Vercel Env Vars → ayurveez-pg.vercel.app"
            code={gatewayEnvBlock}
            copied={copiedKey === 'gwEnv'}
            onCopy={() => copyText('gwEnv', gatewayEnvBlock)}
          />
          <SnippetCard
            title={`Vercel Env Vars → ${websiteHost}`}
            code={websiteEnvBlock}
            copied={copiedKey === 'webEnv'}
            onCopy={() => copyText('webEnv', websiteEnvBlock)}
          />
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
            title="Add Matching Secret & Webhook URL in Vercel (Both Projects)"
            body={`Generate one strong random secret (e.g. 32+ characters) and add it as YOUPI_WEBHOOK_SECRET on both Vercel projects (ayurveez-pg.vercel.app and ${websiteHost}). On ayurveez-pg, also save ${websiteWebhookUrl} in Businesses & Catalog → Edit ${bizName} → Live Webhook URL (or set AYURVEEZ_CONNECT_WEBHOOK_URL).`}
          />
          <StepCard
            num={4}
            title="Assign Merchant Access & Firebase Authorized Domains"
            body={`In Settings & Staff add the Gmail of the ${bizName} admin with role finance_admin scoped to "${bizName}". In Firebase Console → predictive-buffer-13zd3 → Authentication → Authorized domains, add ayurveez-pg.vercel.app and ${websiteHost}.`}
          />
          <StepCard
            num={5}
            title="Redeploy Both Apps & Click Send Test Webhook"
            body={`Redeploy both Vercel projects so the new env vars take effect. Then click "Send Test Webhook" above — you should see HTTP 200 and the test event immediately inside ${websiteHost}'s webhook feed.`}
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
