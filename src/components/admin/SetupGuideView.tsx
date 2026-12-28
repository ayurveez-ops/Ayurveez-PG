import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Clock,
  Code2,
  Copy,
  CreditCard,
  Database,
  Download,
  FileCode2,
  Menu,
  Package,
  ReceiptText,
  Settings,
  ShoppingBag
} from 'lucide-react';
import type { BusinessDivision, ProductItem } from '../../domain/types';
import standaloneGatewayCode from '../../templates/StandalonePaymentGateway.tsx?raw';

export interface SetupGuideViewProps {
  businesses: BusinessDivision[];
  products: ProductItem[];
}

const USAGE_SNIPPET = `import PaymentGateway from './pages/PaymentGateway';

// Option A: Drop inside your Admin Portal / Hamburger Menu route
export function PaymentGatewayPage() {
  return <PaymentGateway />;
}

// Option B: Sync with your own backend database (Firestore, Supabase, API)
// <PaymentGateway
//   storageKey="my_brand_pg"
//   initialData={dataFromServer}
//   onStateChange={(next) => saveToBackend(next)}
//   defaultReturnUrl="https://yourwebsite.com/shop"
// />`;

const INCLUDED_MODULES = [
  {
    icon: Menu,
    title: 'Admin Sidebar & Mobile Menu',
    detail: 'Responsive desktop sidebar + mobile hamburger drawer with zero extra packages.'
  },
  {
    icon: CreditCard,
    title: 'Customer Checkout Page',
    detail: 'UPI with built-in QR generator, Bank Transfer, 2/3-part EMI (≤ MRP), and COD.'
  },
  {
    icon: Clock,
    title: 'Pending Verification',
    detail: 'UTR review, smart-decimal discount check, approve/reject, and WhatsApp notify.'
  },
  {
    icon: Package,
    title: 'Order Management',
    detail: 'Delivery address copy, pincode lookup, fulfillment status, tracking link & WhatsApp.'
  },
  {
    icon: ShoppingBag,
    title: 'Catalog & Direct Links',
    detail: 'Search, filter, sort, list/3-col grid, stock +/−, extra charges, hide = Out of Stock.'
  },
  {
    icon: ReceiptText,
    title: 'Transactions & CSV',
    detail: 'Searchable ledger filtered by status and payment method with safe CSV export.'
  },
  {
    icon: BarChart3,
    title: 'Revenue Reports',
    detail: 'Verified revenue totals, method breakdown, print view, and CSV export.'
  },
  {
    icon: Settings,
    title: 'Settings & JSON Backup',
    detail: 'Branding, logo, UPI ID, custom QR image, bank info, toggles, and export/import.'
  }
];

export function SetupGuideView(_props: SetupGuideViewProps) {
  const [copiedKey, setCopiedKey] = useState<'full' | 'usage' | null>(null);

  const fileStats = useMemo(() => {
    const lines = standaloneGatewayCode.split('\n').length;
    const kb = (new Blob([standaloneGatewayCode]).size / 1024).toFixed(1);
    return { lines, kb };
  }, []);

  function copyText(key: 'full' | 'usage', text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2200);
  }

  function handleDownloadFile() {
    const blob = new Blob([standaloneGatewayCode], {
      type: 'text/typescript;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'PaymentGateway.tsx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="rounded-2xl border border-emerald-200 bg-[#0B291E] p-5 sm:p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              <FileCode2 className="w-3.5 h-3.5" />
              One-File Self-Hosted Payment Gateway
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
              Standalone <span className="font-mono text-emerald-200">PaymentGateway.tsx</span>
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/85 max-w-2xl leading-relaxed">
              Copy or download this single React + TypeScript + Tailwind CSS file into any GitHub
              project to get your own complete payment gateway inside your admin portal or hamburger
              menu — with zero extra npm packages required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => copyText('full', standaloneGatewayCode)}
              className="h-10 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0B291E] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {copiedKey === 'full' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              {copiedKey === 'full' ? 'Full Code Copied!' : 'Copy Full Code'}
            </button>
            <button
              type="button"
              onClick={handleDownloadFile}
              className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PaymentGateway.tsx
            </button>
          </div>
        </div>
      </section>

      {/* 3-Step Drop-In Guide */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              3-Step Drop-In Setup
            </h3>
            <p className="text-xs text-slate-500">
              Requires only <span className="font-mono text-slate-700">react</span> and Tailwind CSS
              — no icon library, no QR package, no Firebase import inside the file.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-mono text-slate-700 self-start sm:self-auto">
            {fileStats.lines.toLocaleString()} lines · {fileStats.kb} KB
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F5132] text-[11px] font-bold text-white">
                1
              </span>
              <h4 className="text-xs font-semibold text-slate-900">Add One File</h4>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed pl-8">
              Create <span className="font-mono text-slate-800">src/pages/PaymentGateway.tsx</span>{' '}
              in your GitHub project and paste the full code below.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F5132] text-[11px] font-bold text-white">
                2
              </span>
              <h4 className="text-xs font-semibold text-slate-900">Link in Your Menu</h4>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed pl-8">
              Render <span className="font-mono text-slate-800">&lt;PaymentGateway /&gt;</span> on
              your admin route and add &ldquo;Payment Gateway&rdquo; to your hamburger menu.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F5132] text-[11px] font-bold text-white">
                3
              </span>
              <h4 className="text-xs font-semibold text-slate-900">Connect DB (Optional)</h4>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed pl-8">
              Works instantly with <span className="font-mono text-slate-800">localStorage</span>.
              Pass <span className="font-mono text-slate-800">initialData</span> &amp;{' '}
              <span className="font-mono text-slate-800">onStateChange</span> to sync with your
              backend.
            </p>
          </div>
        </div>

        {/* Usage Snippet */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
              <Code2 className="w-3.5 h-3.5" />
              Example Usage
            </span>
            <button
              type="button"
              onClick={() => copyText('usage', USAGE_SNIPPET)}
              className="h-6 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'usage' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              {copiedKey === 'usage' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="bg-slate-950 text-emerald-200 p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
            <code>{USAGE_SNIPPET}</code>
          </pre>
        </div>
      </section>

      {/* Included Modules */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
          What&apos;s Included Inside This Single File
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {INCLUDED_MODULES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 flex items-start gap-2.5"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#0F5132] border border-emerald-100">
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 leading-snug">
                    {item.title}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{item.detail}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Honest Storage Note */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950 leading-relaxed">
          <Database className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <strong>Production note:</strong> Out of the box, data saves in browser{' '}
            <span className="font-mono">localStorage</span> so you can run and test immediately on
            one device. For live multi-device customer orders, shared catalog stock, and secure
            server-side payment verification, connect{' '}
            <span className="font-mono">initialData</span> and{' '}
            <span className="font-mono">onStateChange</span> to your own backend database
            (Firestore, Supabase, or REST API) and protect your admin route with login auth.
          </div>
        </div>
      </section>

      {/* Full Verbatim Code Viewer */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-mono font-semibold text-white truncate">
              src/pages/PaymentGateway.tsx
            </span>
            <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
              ({fileStats.lines.toLocaleString()} lines · {fileStats.kb} KB)
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyText('full', standaloneGatewayCode)}
              className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0B291E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedKey === 'full' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'full' ? 'Copied!' : 'Copy Full Code'}
            </button>
            <button
              type="button"
              onClick={handleDownloadFile}
              className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
          </div>
        </div>

        <pre className="max-h-[68vh] overflow-auto bg-slate-950 text-emerald-100 p-4 text-[11px] sm:text-xs font-mono leading-relaxed select-text">
          <code>{standaloneGatewayCode}</code>
        </pre>
      </section>
    </div>
  );
}
