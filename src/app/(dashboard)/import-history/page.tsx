'use client';

import { useEffect, useState, useCallback } from 'react';
import { Upload, FileText, CheckCircle2, AlertTriangle, AlertCircle } from 'lucide-react';
import { format } from 'date-fns';

export default function ImportHistoryPage() {
  const [imports, setImports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const fetchImports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/imports?page=${page}&limit=20`);
      const json = await res.json();
      setImports(json.imports ?? []);
      setTotal(json.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { fetchImports(); }, [fetchImports]);

  const fmtCurrency = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);

  const statusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle2 className="w-5 h-5 text-green-600" />;
      case 'rejected': return <AlertCircle className="w-5 h-5 text-red-600" />;
      case 'processing': return <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />;
      default: return <AlertTriangle className="w-5 h-5 text-amber-600" />;
    }
  };

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      completed: 'badge-completed',
      rejected: 'badge-failed',
      pending: 'badge-pending',
      processing: 'badge-processing',
    };
    return `badge ${map[status] ?? 'badge-pending'}`;
  };

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="page-title">Import History</h1>
          <p className="page-subtitle">Track your data syncs from Odoo or CSV uploads</p>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>File Name</th>
              <th>Date</th>
              <th className="text-right">Customers</th>
              <th className="text-right">Total Balance</th>
              <th className="text-right">Valid Rows</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i}>
                  <td colSpan={6}><div className="skeleton h-4 w-full rounded my-2" /></td>
                </tr>
              ))
            ) : imports.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="empty-state py-12">
                    <div className="empty-state-icon"><Upload className="w-7 h-7 text-slate-400" /></div>
                    <p className="text-slate-500 font-medium">No import history</p>
                  </div>
                </td>
              </tr>
            ) : (
              imports.map(imp => (
                <tr key={imp.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      {statusIcon(imp.status)}
                      <span className={statusBadge(imp.status)}>{imp.status}</span>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <FileText className="w-4 h-4 text-slate-400" />
                      {imp.fileName}
                    </div>
                  </td>
                  <td>{format(new Date(imp.createdAt), 'MMM d, yyyy HH:mm')}</td>
                  <td className="text-right font-medium">{imp.customersDetected}</td>
                  <td className="text-right font-medium text-red-600">
                    {imp.totalBalance > 0 ? fmtCurrency(imp.totalBalance) : '-'}
                  </td>
                  <td className="text-right">
                    <div className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-50 text-slate-700 text-xs font-medium">
                      <span className="text-green-600">{imp.validRows}</span> / {imp.totalRows}
                    </div>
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
                onClick={() => setPage(p => p - 1)}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Previous
              </button>
              <button
                disabled={page * 20 >= total}
                onClick={() => setPage(p => p + 1)}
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
