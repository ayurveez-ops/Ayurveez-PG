import { useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { formatInrExact } from '../format';
import type { PaymentLink, PublicOrder } from '../types';

interface LinksTabProps {
  links: PaymentLink[];
  authenticated: boolean;
  onRefresh: () => void;
  onOpenCheckout: (order: PublicOrder) => void;
  onRequireAuth: () => void;
}

export function LinksTab({ links, authenticated, onRefresh, onOpenCheckout, onRequireAuth }: LinksTabProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [creating, setCreating] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setError(null);
    setCreating(true);
    try {
      await apiFetch('/api/admin/links', {
        method: 'POST',
        body: JSON.stringify({ title, description, amount })
      });
      setTitle('');
      setDescription('');
      setAmount('');
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to create payment link.');
    } finally {
      setCreating(false);
    }
  }

  async function handleOpenLink(link: PaymentLink) {
    setOpeningId(link.id);
    setError(null);
    try {
      const order = await apiFetch<PublicOrder>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify({ linkId: link.id })
      });
      onOpenCheckout(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start checkout for this link.');
    } finally {
      setOpeningId(null);
    }
  }

  async function handleCopyLink(link: PaymentLink) {
    setError(null);
    try {
      const order = await apiFetch<PublicOrder>('/api/public/orders', {
        method: 'POST',
        body: JSON.stringify({ linkId: link.id })
      });
      const url = `${window.location.origin}/pay/${encodeURIComponent(order.id)}`;
      await navigator.clipboard.writeText(url);
      setCopiedId(link.id);
      window.setTimeout(() => setCopiedId(null), 1800);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to copy checkout link.');
    }
  }

  async function handleDelete(linkId: string) {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/admin/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to remove payment link.');
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Create Payment Link</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Reusable product presets that launch a single-use UPI checkout session.
            </p>
          </div>
          {!authenticated && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="whitespace-nowrap shrink-0 text-xs font-medium text-[#0F5132] hover:underline"
            >
              Unlock console to edit
            </button>
          )}
        </div>

        <form onSubmit={handleCreate} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="link-title" className="block text-xs font-medium text-slate-700">
              Title
            </label>
            <input
              id="link-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Triphala Detox Kit"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="link-amount" className="block text-xs font-medium text-slate-700">
              Amount (INR)
            </label>
            <input
              id="link-amount"
              type="number"
              required
              min="1"
              max="500000"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="499"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="link-desc" className="block text-xs font-medium text-slate-700">
              Description (optional)
            </label>
            <input
              id="link-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short customer-facing note"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {creating ? 'Saving...' : 'Add Link'}
            </button>
          </div>
        </form>

        {error && (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
            {error}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {links.map((link) => (
          <article key={link.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900">{link.title}</h3>
                <span className="shrink-0 font-display text-lg font-semibold text-slate-900 tabular-nums">
                  {formatInrExact(link.amountPaise)}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-500">
                {link.description || 'Direct UPI checkout link for Ayurveez orders.'}
              </p>
            </div>

            <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={openingId === link.id}
                onClick={() => handleOpenLink(link)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F5132] px-3 py-2 text-xs font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {openingId === link.id ? 'Opening...' : 'Open Checkout'}
              </button>
              <button
                type="button"
                onClick={() => handleCopyLink(link)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                title="Create & copy single-use checkout URL"
              >
                {copiedId === link.id ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === link.id ? 'Copied' : 'Copy URL'}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(link.id)}
                className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-[#B91C1C]"
                aria-label={`Delete ${link.title}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        ))}

        {links.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500 md:col-span-2 xl:col-span-3">
            No active payment links yet. Create one above to share checkouts faster.
          </div>
        )}
      </div>
    </div>
  );
}
