import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Lock, Upload } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { formatDateTime, formatInrExact } from '../format';
import type { AdminOrder, ObservationRecord } from '../types';

interface ReconcileTabProps {
  authenticated: boolean;
  refreshToken: number;
  onUpdated: () => void;
  onRequireAuth: () => void;
}

const SAMPLE_ALERTS = [
  {
    label: 'HDFC UPI SMS',
    text: 'Rs.799.00 credited to a/c **1234 on 25-12-26 by UPI ref 429812345678. -HDFC Bank'
  },
  {
    label: 'SBI Credit SMS',
    text: 'Dear UPI user A/C X5678 credited by Rs 499.00 on date 25Dec26 trf to AYURVEEZ Refno 512398765432 -SBI'
  },
  {
    label: 'ICICI Alert',
    text: 'Acct XX9012 credited with INR 1.00 on 25-Dec-26. UPI/CR/612345678901/TEST. -ICICI Bank'
  }
];

interface CsvResult {
  scannedLines: number;
  parsedRows: number;
  matchedCount: number;
  matched: Array<{ orderRef: string; utr: string; amountRupees: string }>;
}

interface SimulateResult {
  parsed: { detected: boolean; amountPaise: number | null; utr: string | null; bankHint: string | null };
  observation: ObservationRecord;
  matchedOrder: AdminOrder | null;
}

export function ReconcileTab({ authenticated, refreshToken, onUpdated, onRequireAuth }: ReconcileTabProps) {
  const [observations, setObservations] = useState<ObservationRecord[]>([]);
  const [csvText, setCsvText] = useState('');
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvResult, setCsvResult] = useState<CsvResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [sampleText, setSampleText] = useState(SAMPLE_ALERTS[0].text);
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<SimulateResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  function loadObservations() {
    if (!authenticated) return;
    apiFetch<{ observations: ObservationRecord[] }>('/api/admin/observations')
      .then((res) => setObservations(res.observations))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onRequireAuth();
      });
  }

  useEffect(() => {
    loadObservations();
  }, [authenticated, refreshToken]);

  if (!authenticated) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">Unlock Reconciliation & Bank Parser</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          Upload bank statement CSVs, inspect incoming observer alerts, or run sandbox SMS parser checks after unlocking.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26]"
        >
          Unlock Console
        </button>
      </div>
    );
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    e.target.value = '';
  }

  async function handleReconcileCsv(e: FormEvent) {
    e.preventDefault();
    setCsvError(null);
    setCsvResult(null);
    setCsvBusy(true);
    try {
      const res = await apiFetch<CsvResult>('/api/admin/reconcile-csv', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText })
      });
      setCsvResult(res);
      loadObservations();
      onUpdated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setCsvError(err instanceof Error ? err.message : 'Unable to reconcile CSV statement.');
    } finally {
      setCsvBusy(false);
    }
  }

  async function handleSimulateAlert(e: FormEvent) {
    e.preventDefault();
    setSimError(null);
    setSimResult(null);
    setSimBusy(true);
    try {
      const res = await apiFetch<SimulateResult>('/api/admin/observations/simulate', {
        method: 'POST',
        body: JSON.stringify({ message: sampleText })
      });
      setSimResult(res);
      loadObservations();
      onUpdated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireAuth();
        return;
      }
      setSimError(err instanceof Error ? err.message : 'Could not parse credit alert.');
    } finally {
      setSimBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Bank Statement CSV Reconciliation */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Bank Statement CSV Reconciliation</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Upload or paste bank rows containing a 12-digit UTR and credit amount to match submitted orders.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
              Upload CSV
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="sr-only" />
            </label>
          </div>

          <form onSubmit={handleReconcileCsv} className="mt-4 space-y-3">
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'2026-12-25,UPI/CR/429812345678,429812345678,799.00\n2026-12-25,UPI/CR/512398765432,512398765432,499.00'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
            <button
              type="submit"
              disabled={csvBusy || !csvText.trim()}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3E26] disabled:opacity-60"
            >
              {csvBusy ? 'Matching rows...' : 'Reconcile Statement'}
            </button>
          </form>

          {csvError && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
              {csvError}
            </p>
          )}
          {csvResult && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-[#F6F7F9] p-3.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Scanned {csvResult.scannedLines} rows · Parsed {csvResult.parsedRows} valid credits · Matched {csvResult.matchedCount} orders
              </p>
              {csvResult.matched.length > 0 && (
                <ul className="mt-2 space-y-1 font-mono text-[11px] text-[#15803D]">
                  {csvResult.matched.map((m) => (
                    <li key={`${m.orderRef}-${m.utr}`}>
                      Matched {m.orderRef} — ₹{m.amountRupees} (UTR {m.utr})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Sandbox SMS Parser Test */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Bank Alert Parser (Sandbox Test)</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Test how HDFC, SBI, ICICI, Axis, Kotak, and other credit SMS formats parse and auto-match orders. Entries are flagged as <span className="font-mono text-xs">sandbox</span>.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {SAMPLE_ALERTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setSampleText(sample.text)}
                className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {sample.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSimulateAlert} className="mt-3 space-y-3">
            <textarea
              rows={4}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              placeholder="Paste a bank credit SMS alert here..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            />
            <button
              type="submit"
              disabled={simBusy || !sampleText.trim()}
              className="whitespace-nowrap shrink-0 rounded-lg border border-[#0F5132] bg-white px-4 py-2 text-sm font-medium text-[#0F5132] hover:bg-[#0F5132]/5 disabled:opacity-60"
            >
              {simBusy ? 'Parsing...' : 'Run Sandbox Parser'}
            </button>
          </form>

          {simError && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#B91C1C]" role="alert">
              {simError}
            </p>
          )}
          {simResult && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-[#F6F7F9] p-3.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Detected {simResult.parsed.bankHint || 'Bank'} credit ·{' '}
                <span className="font-mono">{formatInrExact(simResult.parsed.amountPaise || 0)}</span> · UTR{' '}
                <span className="font-mono">{simResult.parsed.utr || 'missing'}</span>
              </p>
              <p className={`mt-1 font-medium ${simResult.matchedOrder ? 'text-[#15803D]' : 'text-slate-600'}`}>
                {simResult.matchedOrder
                  ? `Auto-matched order ${simResult.matchedOrder.orderRef} and marked Paid.`
                  : 'Recorded as unmatched observation. Submit this UTR on a matching-amount checkout to trigger instant match.'}
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Recent Observations Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">Recorded Bank Observations</h2>
        </div>
        {observations.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No SMS, email, CSV, or sandbox alerts recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-[#F6F7F9] text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Source</th>
                  <th className="px-4 py-3">Bank</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">UTR</th>
                  <th className="px-4 py-3">Match</th>
                  <th className="px-6 py-3 text-right">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {observations.map((obs) => (
                  <tr key={obs.id}>
                    <td className="px-6 py-3 font-mono text-xs font-medium uppercase text-slate-700">{obs.source}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{obs.bankHint || '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatInrExact(obs.amountPaise)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">{obs.utr || '—'}</td>
                    <td className={`px-4 py-3 text-xs font-semibold ${obs.matchedOrderId ? 'text-[#15803D]' : 'text-slate-500'}`}>
                      {obs.matchedOrderId ? 'Matched' : 'Unmatched'}
                    </td>
                    <td className="px-6 py-3 text-right text-xs text-slate-500 tabular-nums">
                      {formatDateTime(obs.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
