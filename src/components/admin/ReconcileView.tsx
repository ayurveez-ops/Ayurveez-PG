import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Plus } from 'lucide-react';
import {
  formatPaise,
  formatTimestamp,
  parseRupeesToPaise
} from '../../domain/money';
import type { BankCreditTx, PaymentOrder, StaffRole } from '../../domain/types';
import {
  createBankTransactionsBatch,
  markBankTxReconciled
} from '../../lib/firestoreStore';

interface ReconcileViewProps {
  orders: PaymentOrder[];
  bankTxs: BankCreditTx[];
  staffRole: StaffRole;
  onRefresh: () => void;
  onOpenOrder: (order: PaymentOrder) => void;
}

function parseStatementCsv(raw: string): Array<{
  amountPaise: number;
  utr?: string;
  payerName?: string;
  transactionTime?: string;
  rawDescription?: string;
}> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: Array<{
    amountPaise: number;
    utr?: string;
    payerName?: string;
    transactionTime?: string;
    rawDescription?: string;
  }> = [];

  for (const line of lines) {
    // Skip obvious CSV header rows
    if (/^(date|txn|transaction|description|narration|utr|amount)/i.test(line) && !/\d{2,}/.test(line)) {
      continue;
    }
    const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    let amountPaise: number | null = null;
    let utr = '';
    let txTime = '';
    let payer = '';

    for (const c of cols) {
      if (!utr && /\b([0-9]{12})\b/.test(c)) {
        utr = RegExp.$1;
      }
      if (!txTime && /\d{2,4}[-/]\d{1,2}[-/]\d{2,4}/.test(c)) {
        txTime = c;
      }
      if (amountPaise === null) {
        const cleaned = c.replace(/[₹,\s]|rs\.?|inr/gi, '');
        if (/^\d+(\.\d{1,2})?$/.test(cleaned)) {
          const parsed = parseRupeesToPaise(cleaned);
          if (parsed && parsed >= 100) amountPaise = parsed;
        }
      }
    }

    if (amountPaise === null) {
      const m = line.match(/(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
      if (m?.[1]) amountPaise = parseRupeesToPaise(m[1].replace(/,/g, ''));
    }

    if (!payer && cols.length >= 2) {
      const candidate = cols.find(
        (c) => /[a-zA-Z]{3,}/.test(c) && !/^(cr|dr|credit|debit|upi|neft|imps|rtgs)$/i.test(c)
      );
      if (candidate) payer = candidate.slice(0, 80);
    }

    if (amountPaise !== null) {
      out.push({
        amountPaise,
        utr: utr || undefined,
        payerName: payer || undefined,
        transactionTime: txTime || undefined,
        rawDescription: line.slice(0, 300)
      });
    }
  }
  return out;
}

export function ReconcileView({
  orders,
  bankTxs,
  staffRole,
  onRefresh,
  onOpenOrder
}: ReconcileViewProps) {
  const canEdit = staffRole === 'super_admin' || staffRole === 'finance_admin';
  const [csvText, setCsvText] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualUtr, setManualUtr] = useState('');
  const [manualPayer, setManualPayer] = useState('');
  const [manualTime, setManualTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Suggested matches computed purely from exact integer paise + UTR/time hints (NEVER auto-approves)
  const suggestedMatches = useMemo(() => {
    const map = new Map<string, { order: PaymentOrder; confidence: 'High' | 'Exact Amount' }[]>();
    for (const tx of bankTxs) {
      if (tx.reconciled) continue;
      const candidates: { order: PaymentOrder; confidence: 'High' | 'Exact Amount' }[] = [];
      for (const o of orders) {
        if (o.status !== 'PAYMENT_VERIFICATION_PENDING' && o.status !== 'PAYMENT_PENDING') continue;
        if (o.payableAmountPaise !== tx.amountPaise) continue;
        const utrHit =
          Boolean(tx.utr && o.customerUtr && tx.utr.toUpperCase() === o.customerUtr.toUpperCase());
        candidates.push({ order: o, confidence: utrHit ? 'High' : 'Exact Amount' });
      }
      map.set(tx.id, candidates);
    }
    return map;
  }, [bankTxs, orders]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setMessage(`Loaded ${file.name}. Review rows and click Import Bank Credits.`);
  }

  async function handleImportCsv() {
    setError('');
    setMessage('');
    const parsed = parseStatementCsv(csvText);
    if (parsed.length === 0) {
      setError('No valid credit amounts found in CSV. Ensure rows include amount (and optional 12-digit UTR).');
      return;
    }
    setBusy(true);
    try {
      const res = await createBankTransactionsBatch({
        filename: 'bank-statement-import.csv',
        rows: parsed
      });
      setCsvText('');
      setMessage(
        `Imported ${res.added} bank credit entries (${res.duplicates} duplicate UTR${res.duplicates === 1 ? '' : 's'} flagged). Suggested matches are shown below — review and verify manually.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import bank entries.');
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    const amountPaise = parseRupeesToPaise(manualAmount);
    if (!amountPaise) {
      setError('Enter a valid credit amount in INR.');
      return;
    }
    setBusy(true);
    try {
      const res = await createBankTransactionsBatch({
        filename: 'manual-entry',
        rows: [
          {
            amountPaise,
            utr: manualUtr.trim() || undefined,
            payerName: manualPayer.trim() || undefined,
            transactionTime: manualTime.trim() || undefined,
            rawDescription: `Manual entry${manualPayer ? ` — ${manualPayer}` : ''}`
          }
        ]
      });
      setManualAmount('');
      setManualUtr('');
      setManualPayer('');
      setManualTime('');
      setMessage(
        res.duplicates > 0
          ? 'Entry recorded and flagged as a DUPLICATE UTR.'
          : 'Manual bank credit entry added.'
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkSuggestion(tx: BankCreditTx, order: PaymentOrder) {
    try {
      await markBankTxReconciled({
        txId: tx.id,
        reconciled: true,
        matchedOrderId: order.id,
        anomaly: 'none'
      });
      onRefresh();
      // Open order modal so admin still explicitly checks bank credit & clicks Verify
      onOpenOrder(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update reconciliation status.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* CSV Import */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#1E3A8A]" />
                Import Bank Statement CSV
              </h2>
              <p className="text-xs text-slate-500">
                Suggested matching only — orders are never automatically approved.
              </p>
            </div>
            {canEdit && (
              <label className="h-8 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center cursor-pointer">
                Choose CSV
                <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
              </label>
            )}
          </div>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Paste bank statement CSV lines (e.g. 26/12/2026,UPI/CR/436112345678/RAHUL,498.83)"
            className="w-full rounded-lg border border-slate-300 p-3 text-xs font-mono"
            disabled={!canEdit}
          />
          {canEdit && (
            <button
              type="button"
              disabled={busy || !csvText.trim()}
              onClick={handleImportCsv}
              className="h-9 px-4 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold disabled:opacity-50"
            >
              {busy ? 'Importing…' : 'Import Bank Credits'}
            </button>
          )}
        </section>

        {/* Manual Bank Entry */}
        <form
          onSubmit={handleManualAdd}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#1E3A8A]" />
            Add Manual Bank Credit
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (INR)</label>
              <input
                type="number"
                step="0.01"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                placeholder="498.83"
                disabled={!canEdit}
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">UTR (Optional)</label>
              <input
                type="text"
                value={manualUtr}
                onChange={(e) => setManualUtr(e.target.value)}
                placeholder="12-digit UTR"
                disabled={!canEdit}
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payer Name</label>
              <input
                type="text"
                value={manualPayer}
                onChange={(e) => setManualPayer(e.target.value)}
                disabled={!canEdit}
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Credit Time</label>
              <input
                type="text"
                value={manualTime}
                onChange={(e) => setManualTime(e.target.value)}
                placeholder="26 Dec 14:30"
                disabled={!canEdit}
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
          </div>
          {canEdit && (
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              Record Bank Credit
            </button>
          )}
        </form>
      </div>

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

      {/* Bank Credits & Suggested Order Matching */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Bank Credits &amp; Suggested Matches ({bankTxs.length})
          </h2>
          <p className="text-xs text-slate-500">
            Duplicate UTRs are flagged automatically. Click &ldquo;Review &amp; Verify&rdquo; to confirm actual credit before marking Verified.
          </p>
        </div>

        {bankTxs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No bank credit records imported yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Amount</th>
                  <th className="py-2.5 px-4">UTR</th>
                  <th className="py-2.5 px-4">Payer / Description</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Flag</th>
                  <th className="py-2.5 px-4">Suggested Match</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bankTxs.map((tx) => {
                  const suggestions = suggestedMatches.get(tx.id) || [];
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs font-bold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatPaise(tx.amountPaise)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {tx.utr || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-xs truncate">
                        {tx.payerName || tx.rawDescription || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {tx.transactionTime || formatTimestamp(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {tx.reconciled ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Reconciled
                          </span>
                        ) : tx.anomaly === 'duplicate' ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Duplicate UTR
                          </span>
                        ) : (
                          <span className="text-slate-500">Unmatched</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {tx.reconciled ? (
                          <span className="text-slate-400">Linked</span>
                        ) : suggestions.length === 0 ? (
                          <span className="text-slate-400">No exact match</span>
                        ) : (
                          <div className="space-y-1.5">
                            {suggestions.slice(0, 2).map((s) => (
                              <div key={s.order.id} className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-slate-800">
                                  {s.order.orderNumber}
                                </span>
                                <span className="text-[11px] text-indigo-700">
                                  ({s.confidence})
                                </span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => handleLinkSuggestion(tx, s.order)}
                                    className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                                  >
                                    Review &amp; Verify
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
