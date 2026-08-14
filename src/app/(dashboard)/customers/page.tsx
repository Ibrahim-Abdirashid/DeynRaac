'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search, Phone, DollarSign, FileText, ChevronRight, Users, Plus, Upload,
  RefreshCw, RotateCcw, X, CheckCircle2, AlertCircle, CreditCard,
  Eraser,
} from 'lucide-react';
import { format } from 'date-fns';

interface Customer {
  id: string;
  externalId: string;
  name: string;
  contactPerson?: string;
  phone: string;
  originalPhone?: string;
  email?: string;
  address?: string;
  currency: string;
  totalBalance: number;
  status?: string;
  updatedAt: string;
  _count?: { invoices: number; statements: number; messageJobs: number };
}

export default function CustomersPage() {
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Modals
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showAddInvoice, setShowAddInvoice] = useState<Customer | null>(null);
  const [showRecordPayment, setShowRecordPayment] = useState<Customer | null>(null);

  // Form states
  const [custForm, setCustForm] = useState({
    name: '', contactPerson: '', phone: '', email: '', address: '', city: '',
    paymentTerms: '', creditLimit: '', notes: '', status: 'active',
  });
  const [invForm, setInvForm] = useState({
    invoiceNumber: '', invoiceDate: new Date().toISOString().split('T')[0],
    dueDate: '', invoiceAmount: '', paidAmount: '0', currency: 'USD',
  });
  const [payForm, setPayForm] = useState({
    invoiceId: '', paymentDate: new Date().toISOString().split('T')[0],
    amount: '', reference: '', paymentMethod: 'cash', notes: '',
  });

  const [customerInvoices, setCustomerInvoices] = useState<any[]>([]);

  const [formError, setFormError] = useState('');
  const [formWarning, setFormWarning] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [clearingCustomerId, setClearingCustomerId] = useState<string | null>(null);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', search });
      const res = await fetch(`/api/customers?${params}`);
      const json = await res.json();
      setCustomers(json.customers ?? []);
      setTotal(json.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  const fmtCurrency = (n: number, currency = 'USD') =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

  // ----------------------------------------------------
  // Handlers
  // ----------------------------------------------------
  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormWarning('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/customers/master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(custForm),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add customer');

      if (json.warning) {
        setFormWarning(json.warning);
      }

      setShowAddCustomer(false);
      setCustForm({ name: '', contactPerson: '', phone: '', email: '', address: '', city: '', paymentTerms: '', creditLimit: '', notes: '', status: 'active' });
      fetchCustomers();
    } catch (err: any) {
      setFormError(err.message || 'Error creating customer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showAddInvoice) return;
    setFormError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: showAddInvoice.id,
          ...invForm,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add invoice');

      setShowAddInvoice(null);
      setInvForm({ invoiceNumber: '', invoiceDate: new Date().toISOString().split('T')[0], dueDate: '', invoiceAmount: '', paidAmount: '0', currency: 'USD' });
      fetchCustomers();
    } catch (err: any) {
      setFormError(err.message || 'Error creating invoice');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showRecordPayment) return;
    setFormError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: showRecordPayment.id,
          ...payForm,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to record payment');

      setShowRecordPayment(null);
      setPayForm({ invoiceId: '', paymentDate: new Date().toISOString().split('T')[0], amount: '', reference: '', paymentMethod: 'cash', notes: '' });
      fetchCustomers();
    } catch (err: any) {
      setFormError(err.message || 'Error recording payment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetDemoData = async () => {
    if (!confirm('Are you sure you want to reset original demo data? This will clear original demo contacts.')) return;
    try {
      const res = await fetch('/api/demo/reset', { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        alert(json.message);
        fetchCustomers();
      }
    } catch (err) {
      alert('Reset failed.');
    }
  };

  const openInvoiceModalFor = (c: Customer) => {
    setFormError('');
    setInvForm({
      invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
      invoiceDate: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
      invoiceAmount: '',
      paidAmount: '0',
      currency: c.currency || 'USD',
    });
    setShowAddInvoice(c);
  };

  const clearOutstanding = async (customer: Customer) => {
    if (!window.confirm(`Clear ${fmtCurrency(Number(customer.totalBalance), customer.currency)} outstanding for ${customer.name}?\n\nThis testing reset marks all open invoices paid and sets the balance to zero.`)) return;
    setClearingCustomerId(customer.id);
    setFormError('');
    try {
      const response = await fetch(`/api/customers/${customer.id}/clear-outstanding`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to clear outstanding balance');
      setCustomers((current) => current.map((item) => item.id === customer.id ? { ...item, totalBalance: 0 } : item));
      setFormWarning(`${customer.name}: outstanding balance cleared. ${result.clearedInvoices} open invoice(s) marked paid.`);
    } catch (error: unknown) {
      setFormError(error instanceof Error ? error.message : 'Failed to clear outstanding balance');
    } finally {
      setClearingCustomerId(null);
    }
  };

  const openPaymentModalFor = async (c: Customer) => {
    setFormError('');
    setPayForm({
      invoiceId: '',
      paymentDate: new Date().toISOString().split('T')[0],
      amount: String(c.totalBalance > 0 ? c.totalBalance : ''),
      reference: `PAY-${Date.now().toString().slice(-6)}`,
      paymentMethod: 'cash',
      notes: '',
    });
    setShowRecordPayment(c);

    try {
      const res = await fetch(`/api/customers/${c.id}`);
      const json = await res.json();
      setCustomerInvoices(json.customer?.invoices?.filter((inv: any) => Number(inv.remainingAmount) > 0) || []);
    } catch (e) {
      setCustomerInvoices([]);
    }
  };

  return (
    <div className="p-8">
      {/* Header & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="page-title">Customers</h1>
          <p className="page-subtitle">{total} customer accounts</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setShowAddCustomer(true)} className="btn-primary">
            <Plus className="w-4 h-4" /> Add Customer
          </button>
          <button onClick={() => router.push('/customers/import')} className="btn-secondary">
            <Upload className="w-4 h-4" /> Import Customers
          </button>
          <button onClick={handleResetDemoData} className="btn-ghost text-xs text-red-500 hover:text-red-700">
            <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
          </button>
        </div>
      </div>

      {/* Warning Alert if phone collision warning */}
      {formWarning && (
        <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-amber-800 text-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <span>{formWarning}</span>
          </div>
          <button onClick={() => setFormWarning('')} className="text-amber-500 hover:text-amber-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Search */}
      <div className="card mb-6">
        <div className="p-4 flex items-center gap-3">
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

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Customer ID</th>
              <th>Phone</th>
              <th>Invoices</th>
              <th className="text-right">Outstanding Balance</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(8)].map((_, i) => (
                <tr key={i}>
                  {[...Array(7)].map((_, j) => (
                    <td key={j}><div className="skeleton h-4 w-full rounded" /></td>
                  ))}
                </tr>
              ))
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <div className="empty-state py-12">
                    <div className="empty-state-icon"><Users className="w-7 h-7 text-slate-400" /></div>
                    <p className="text-slate-500 font-medium">No customers found</p>
                    <p className="text-slate-400 text-sm mt-1">Click "+ Add Customer" or "Import Customers" to start</p>
                  </div>
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    {c.contactPerson && <div className="text-xs text-slate-400">Contact: {c.contactPerson}</div>}
                  </td>
                  <td>
                    <span className="text-xs font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                      {c.externalId ?? '-'}
                    </span>
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <Phone className="w-3.5 h-3.5" />
                      {c.phone}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-pending">{c._count?.invoices ?? 0} invoices</span>
                  </td>
                  <td className="text-right">
                    <span className={`font-semibold ${Number(c.totalBalance) > 0 ? 'text-red-600' : 'text-green-600'}`}>
                      {fmtCurrency(Number(c.totalBalance || 0), c.currency || 'USD')}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${c.status === 'inactive' ? 'badge-failed' : 'badge-success'}`}>
                      {c.status ?? 'active'}
                    </span>
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link href={`/customers/${c.id}`} className="btn-ghost px-2 py-1 text-xs">
                        View
                      </Link>
                      <button onClick={() => openInvoiceModalFor(c)} className="btn-ghost px-2 py-1 text-xs text-blue-600">
                        + Invoice
                      </button>
                      <button onClick={() => openPaymentModalFor(c)} className="btn-ghost px-2 py-1 text-xs text-green-600">
                        Pay
                      </button>
                      {Number(c.totalBalance) > 0 && (
                        <button
                          onClick={() => void clearOutstanding(c)}
                          disabled={clearingCustomerId === c.id}
                          className="btn-ghost px-2 py-1 text-xs text-red-600 disabled:opacity-50"
                          title="Set outstanding balance to zero for testing"
                        >
                          {clearingCustomerId === c.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Eraser className="h-3.5 w-3.5" />}
                          Clear
                        </button>
                      )}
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
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} className="btn-secondary text-xs px-3 py-1.5">Previous</button>
              <button disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)} className="btn-secondary text-xs px-3 py-1.5">Next</button>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================== */}
      {/* MODAL: Add Customer */}
      {/* ========================================================== */}
      {showAddCustomer && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="card max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Add New Customer</h3>
              <button onClick={() => setShowAddCustomer(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>

            {formError && (
              <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{formError}</div>
            )}

            <form onSubmit={handleAddCustomer} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Business Name *</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Ibrahim Abdirashid Ibrahim Pharmacy"
                  value={custForm.name}
                  onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Phone Number *</label>
                  <input
                    required
                    type="text"
                    placeholder="0634924649 or +252634924649"
                    value={custForm.phone}
                    onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Contact Person</label>
                  <input
                    type="text"
                    placeholder="e.g. Ibrahim Abdirashid"
                    value={custForm.contactPerson}
                    onChange={(e) => setCustForm({ ...custForm, contactPerson: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Email</label>
                  <input
                    type="email"
                    placeholder="pharmacy@domain.so"
                    value={custForm.email}
                    onChange={(e) => setCustForm({ ...custForm, email: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">City</label>
                  <input
                    type="text"
                    placeholder="Mogadishu / Hargeisa"
                    value={custForm.city}
                    onChange={(e) => setCustForm({ ...custForm, city: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Address</label>
                <input
                  type="text"
                  placeholder="Street / District address"
                  value={custForm.address}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Payment Terms</label>
                  <input
                    type="text"
                    placeholder="Net 30 / Cash on Delivery"
                    value={custForm.paymentTerms}
                    onChange={(e) => setCustForm({ ...custForm, paymentTerms: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Credit Limit ($)</label>
                  <input
                    type="number"
                    placeholder="5000"
                    value={custForm.creditLimit}
                    onChange={(e) => setCustForm({ ...custForm, creditLimit: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowAddCustomer(false)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={submitting} className="btn-primary">
                  {submitting ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* MODAL: Add Invoice */}
      {/* ========================================================== */}
      {showAddInvoice && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="card max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Add Invoice</h3>
                <p className="text-xs text-slate-400">{showAddInvoice.name} ({showAddInvoice.externalId})</p>
              </div>
              <button onClick={() => setShowAddInvoice(null)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>

            {formError && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{formError}</div>}

            <form onSubmit={handleAddInvoice} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Invoice Number *</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. INV-2026-001"
                  value={invForm.invoiceNumber}
                  onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })}
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Invoice Date *</label>
                  <input
                    required
                    type="date"
                    value={invForm.invoiceDate}
                    onChange={(e) => setInvForm({ ...invForm, invoiceDate: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Due Date</label>
                  <input
                    type="date"
                    value={invForm.dueDate}
                    onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Invoice Amount ($) *</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    placeholder="800.00"
                    value={invForm.invoiceAmount}
                    onChange={(e) => setInvForm({ ...invForm, invoiceAmount: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Paid Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={invForm.paidAmount}
                    onChange={(e) => setInvForm({ ...invForm, paidAmount: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-lg text-xs text-slate-500 flex justify-between">
                <span>Calculated Remaining:</span>
                <span className="font-bold text-red-600">
                  ${(parseFloat(invForm.invoiceAmount || '0') - parseFloat(invForm.paidAmount || '0')).toFixed(2)}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowAddInvoice(null)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={submitting} className="btn-primary">
                  {submitting ? 'Creating...' : 'Create Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* MODAL: Record Payment */}
      {/* ========================================================== */}
      {showRecordPayment && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="card max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Record Payment</h3>
                <p className="text-xs text-slate-400">{showRecordPayment.name} ({showRecordPayment.externalId})</p>
              </div>
              <button onClick={() => setShowRecordPayment(null)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>

            {formError && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{formError}</div>}

            <form onSubmit={handleRecordPayment} className="space-y-4">
              {customerInvoices.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Target Invoice (Optional)</label>
                  <select
                    value={payForm.invoiceId}
                    onChange={(e) => setPayForm({ ...payForm, invoiceId: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="">General Account Payment</option>
                    {customerInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Remaining: ${inv.remainingAmount}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Payment Amount ($) *</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    placeholder="300.00"
                    value={payForm.amount}
                    onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500 font-bold text-green-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Payment Date *</label>
                  <input
                    required
                    type="date"
                    value={payForm.paymentDate}
                    onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Payment Method</label>
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="evc_plus">EVC Plus</option>
                    <option value="zaad">Zaad</option>
                    <option value="edahab">eDahab</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="check">Check</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Reference / Tx ID</label>
                  <input
                    type="text"
                    placeholder="PAY-00123 / EVC Ref"
                    value={payForm.reference}
                    onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setShowRecordPayment(null)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={submitting} className="btn-primary">
                  {submitting ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
