'use client';

import { useEffect, useState, useCallback } from 'react';
import { Search, FileText, Download, Printer, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

interface StatementRow {
  id: string;
  month: number;
  year: number;
  statementDate: string;
  totalBalance: number | string;
  pdfPath?: string | null;
  customer: { name: string; phone: string; externalId?: string | null };
}

export default function StatementsPage() {
  const [statements, setStatements] = useState<StatementRow[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const fetchStatements = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', search });
      const res = await fetch(`/api/statements?${params}`);
      const json = await res.json();
      setStatements(json.statements ?? []);
      setTotal(json.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchStatements(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchStatements]);

  const generatePdf = async (statement: StatementRow) => {
    // Open synchronously from the click event so popup blockers allow it. This
    // is a plain browser tab, not a Next.js navigation.
    const pdfTab = window.open('about:blank', '_blank');
    setGeneratingId(statement.id);
    setError('');
    try {
      const res = await fetch('/api/statements/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statementId: statement.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.results?.[0]?.success) {
        throw new Error(json.error || json.results?.[0]?.error || 'PDF generation failed');
      }
      const generatedStatementId = String(json.results[0].statementId ?? '').trim();
      if (!generatedStatementId) throw new Error('The PDF API did not return a statement ID');

      const expectedPdfUrl = `/api/statements/${encodeURIComponent(generatedStatementId)}/pdf`;
      const returnedPdfUrl = String(json.results[0].pdfUrl ?? '').trim();
      const pdfUrl = returnedPdfUrl || expectedPdfUrl;
      const parsedPdfUrl = new URL(pdfUrl, window.location.origin);
      if (
        parsedPdfUrl.origin !== window.location.origin ||
        parsedPdfUrl.pathname !== expectedPdfUrl
      ) {
        throw new Error('The PDF API returned an invalid PDF URL');
      }

      // Resolve the API response before navigating the new tab. Handler-level
      // 404/500 responses are shown in this page rather than as a Next 404 tab.
      const pdfResponse = await fetch(parsedPdfUrl.pathname, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!pdfResponse.ok) {
        const payload = await pdfResponse.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || `Unable to open PDF (${pdfResponse.status})`);
      }
      const contentType = pdfResponse.headers.get('content-type') ?? '';
      if (!contentType.includes('application/pdf')) {
        throw new Error('The PDF endpoint did not return a PDF document');
      }

      const pdfBlobUrl = URL.createObjectURL(await pdfResponse.blob());
      setStatements((current) => current.map((row) => (
        row.id === generatedStatementId ? { ...row, pdfPath: expectedPdfUrl } : row
      )));

      if (pdfTab) pdfTab.location.replace(pdfBlobUrl);
      else window.open(pdfBlobUrl, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(pdfBlobUrl), 60_000);
    } catch (err: unknown) {
      pdfTab?.close();
      setError(err instanceof Error ? err.message : 'PDF generation failed');
    } finally {
      setGeneratingId(null);
    }
  };

  const fmtCurrency = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="page-title">Statements</h1>
          <p className="page-subtitle">{total} statements generated</p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* Search */}
      <div className="card mb-6">
        <div className="p-4 flex items-center gap-3">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            id="statement-search"
            type="text"
            placeholder="Search by customer name or phone..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="flex-1 text-sm text-slate-900 placeholder-slate-400 bg-transparent outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Period</th>
              <th>Date Generated</th>
              <th className="text-right">Balance</th>
              <th>PDF</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(8)].map((_, i) => (
                <tr key={i}>
                  {[...Array(5)].map((_, j) => (
                    <td key={j}><div className="skeleton h-4 w-full rounded" /></td>
                  ))}
                </tr>
              ))
            ) : statements.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div className="empty-state py-12">
                    <div className="empty-state-icon"><FileText className="w-7 h-7 text-slate-400" /></div>
                    <p className="text-slate-500 font-medium">No statements found</p>
                  </div>
                </td>
              </tr>
            ) : (
              statements.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div className="font-semibold text-slate-900">{s.customer.name}</div>
                    <div className="text-xs text-slate-500">{s.customer.phone}</div>
                  </td>
                  <td className="font-semibold">
                    {new Date(s.year, s.month - 1).toLocaleString('default', { month: 'long' })} {s.year}
                  </td>
                  <td>{format(new Date(s.statementDate), 'MMM d, yyyy HH:mm')}</td>
                  <td className="text-right">
                    <span className={`font-semibold ${Number(s.totalBalance) > 0 ? 'text-red-600' : 'text-green-600'}`}>
                      {fmtCurrency(Number(s.totalBalance))}
                    </span>
                  </td>
                  <td>
                    {s.pdfPath ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/api/statements/${s.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-900 text-xs font-semibold bg-blue-50 px-2.5 py-1.5 rounded-lg"
                        >
                          <Printer className="w-3.5 h-3.5" /> View / Print
                        </a>
                        <a
                          href={`/api/statements/${s.id}/pdf?download=1`}
                          className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-900 text-xs font-semibold bg-slate-100 px-2.5 py-1.5 rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" /> Download
                        </a>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={generatingId === s.id}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void generatePdf(s);
                        }}
                        className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-900 disabled:opacity-60 text-xs font-semibold bg-blue-50 px-2.5 py-1.5 rounded-lg"
                      >
                        {generatingId === s.id
                          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          : <FileText className="w-3.5 h-3.5" />}
                        {generatingId === s.id ? 'Generating…' : 'Generate PDF'}
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {total > 20 && (
          <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-sm text-slate-500">Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total}</span>
            <div className="flex gap-2">
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Previous
              </button>
              <button
                disabled={page * 20 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
