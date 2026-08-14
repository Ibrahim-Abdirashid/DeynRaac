'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Search, Phone, ChevronRight, AlertTriangle, Send, Eraser, Loader2 } from 'lucide-react';

interface Customer {
  id: string;
  externalId: string;
  name: string;
  phone: string;
  currency: string;
  totalBalance: number;
  updatedAt: string;
  _count: { invoices: number; statements: number; messageJobs: number };
}

export default function OutstandingBalancesPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [clearingCustomerId, setClearingCustomerId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', search, hasBalance: 'true' });
      const res = await fetch(`/api/customers?${params}`);
      const json = await res.json();
      setCustomers(json.customers ?? []);
      setTotal(json.total ?? 0);
      
      // Calculate total amount for all customers if this is page 1 and no search
      if (page === 1 && !search) {
          const allRes = await fetch(`/api/customers?limit=1000&hasBalance=true`);
          const allJson = await allRes.json();
          const sum = (allJson.customers || []).reduce((acc: number, c: Customer) => acc + Number(c.totalBalance), 0);
          setTotalAmount(sum);
      }
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchCustomers(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchCustomers]);

  const fmtCurrency = (n: number, currency = 'USD') =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

  const clearOutstanding = async (customer: Customer) => {
    if (!window.confirm(`Clear ${fmtCurrency(Number(customer.totalBalance), customer.currency)} outstanding for ${customer.name}?\n\nThis testing reset marks all open invoices paid and sets the balance to zero.`)) return;
    setClearingCustomerId(customer.id);
    setError('');
    try {
      const response = await fetch(`/api/customers/${customer.id}/clear-outstanding`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to clear outstanding balance');
      await fetchCustomers();
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Failed to clear outstanding balance');
    } finally {
      setClearingCustomerId(null);
    }
  };

  const clearAllOutstanding = async () => {
    if (!window.confirm(`CLEAR ALL OUTSTANDING BALANCES?\n\nThis testing reset will set ${total} customer balances (${fmtCurrency(totalAmount)}) to zero and mark every open invoice paid. Customers, statements, and message history will remain.`)) return;
    setClearingAll(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/customers/clear-outstanding', { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to clear all outstanding balances');
      setCustomers([]);
      setTotal(0);
      setTotalAmount(0);
      setNotice(`Cleared ${result.customersCleared} customers and ${result.invoicesCleared} open invoices. Total outstanding is now $0.00.`);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Failed to clear all outstanding balances');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="page-title">Outstanding Balances</h1>
          <p className="page-subtitle">{total} customers with active debt</p>
        </div>
        
        {totalAmount > 0 && (
            <div className="bg-red-50 border border-red-100 rounded-xl px-5 py-3 flex items-center gap-4">
                <div className="w-10 h-10 bg-red-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <AlertTriangle className="w-5 h-5 text-red-600" />
                </div>
                <div>
                    <div className="text-xs font-semibold text-red-600 uppercase tracking-wide">Total Outstanding</div>
                    <div className="text-xl font-bold text-red-700">{fmtCurrency(totalAmount)}</div>
                </div>
            </div>
        )}
      </div>

      {/* Actions */}
      {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
      <div className="flex flex-col md:flex-row gap-4 mb-6">
          <div className="card flex-1">
            <div className="p-3 flex items-center gap-3">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                id="customer-search"
                type="text"
                placeholder="Search by name, phone, or customer ID..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="flex-1 text-sm text-slate-900 placeholder-slate-400 bg-transparent outline-none"
              />
            </div>
          </div>
          <Link href="/send-center" className="btn-primary py-3">
            <Send className="w-4 h-4" /> Go to Send Center
          </Link>
          <button
            type="button"
            onClick={() => void clearAllOutstanding()}
            disabled={clearingAll || total === 0}
            className="flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {clearingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eraser className="h-4 w-4" />}
            {clearingAll ? 'Clearing All…' : 'Clear All Outstanding'}
          </button>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Outstanding Invoices</th>
              <th className="text-right">Outstanding Balance</th>
              <th></th>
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
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div className="empty-state py-12">
                    <div className="empty-state-icon"><AlertTriangle className="w-7 h-7 text-green-500" /></div>
                    <p className="text-slate-500 font-medium">No outstanding balances</p>
                    <p className="text-slate-400 text-sm mt-1">All your customers are fully paid!</p>
                  </div>
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    {c.externalId && <div className="text-xs text-slate-500 mt-0.5">ID: {c.externalId}</div>}
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <Phone className="w-3.5 h-3.5" />
                      {c.phone}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-pending">{c._count?.invoices ?? 1} active invoices</span>
                  </td>
                  <td className="text-right">
                    <span className="font-semibold text-red-600 text-base">
                      {fmtCurrency(Number(c.totalBalance || 0), c.currency || 'USD')}
                    </span>
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link href={`/customers/${c.id}`} className="btn-ghost px-2 py-1 text-xs">
                        View Details <ChevronRight className="w-3.5 h-3.5" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => void clearOutstanding(c)}
                        disabled={clearingCustomerId === c.id}
                        className="btn-ghost px-2 py-1 text-xs text-red-600 disabled:opacity-50"
                      >
                        {clearingCustomerId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eraser className="h-3.5 w-3.5" />}
                        Clear
                      </button>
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
