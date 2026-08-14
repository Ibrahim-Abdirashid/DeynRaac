'use client';

import { useEffect, useState, use, useCallback } from 'react';
import Link from 'next/link';
import {
  Phone, Mail, MapPin, DollarSign, Calendar, FileText, Send, Plus,
  CreditCard, ArrowLeft, CheckCircle2, Clock, AlertTriangle, MessageSquare,
  Download, Printer, Loader2,
  Pencil, X,
} from 'lucide-react';
import { format } from 'date-fns';

interface CustomerDetails {
  id: string;
  externalId: string;
  name: string;
  contactPerson?: string;
  phone: string;
  originalPhone?: string;
  email?: string;
  address?: string;
  city?: string;
  paymentTerms?: string;
  creditLimit?: number;
  notes?: string;
  status?: string;
  currency: string;
  totalBalance: number;
  createdAt: string;
  invoices: any[];
  payments: any[];
  statements: CustomerStatement[];
  messageJobs: any[];
  stats: {
    totalInvoiced: number;
    totalPaid: number;
    unpaidCount: number;
    lastPurchaseDate: string | null;
    lastPaymentDate: string | null;
  };
}

interface CustomerStatement {
  id: string;
  month: number;
  year: number;
  statementDate: string;
  totalBalance: number | string;
  currency: string;
  pdfPath?: string | null;
  items: ImportedStatementItem[];
}

interface ImportedStatementItem {
  id: string;
  sourceRowNumber?: number | null;
  sourceDate?: string | null;
  sourceAccount?: string | null;
  sourceDocument?: string | null;
  sourceDescription?: string | null;
  sourceDebit?: string | null;
  sourceCredit?: string | null;
  sourceBalance?: string | null;
}

export default function CustomerDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const customerId = resolvedParams.id;

  const [customer, setCustomer] = useState<CustomerDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'invoices' | 'payments' | 'statements' | 'messages'>('overview');
  const [generatingStatement, setGeneratingStatement] = useState<string | null>(null);
  const [statementError, setStatementError] = useState('');
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [phoneNotice, setPhoneNotice] = useState('');

  const fetchCustomer = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/customers/${customerId}`);
      const json = await res.json();
      setCustomer(json.customer ?? null);
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => { fetchCustomer(); }, [fetchCustomer]);

  const generateStatement = async (statementId?: string) => {
    const key = statementId ?? 'new';
    setGeneratingStatement(key);
    setStatementError('');
    try {
      const now = new Date();
      const body = statementId
        ? { statementId }
        : { month: now.getMonth() + 1, year: now.getFullYear(), customerIds: [customerId] };
      const res = await fetch('/api/statements/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.results?.[0]?.success) {
        throw new Error(json.error || json.results?.[0]?.error || 'PDF generation failed');
      }
      await fetchCustomer();
      window.open(json.results[0].pdfUrl, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      setStatementError(err instanceof Error ? err.message : 'PDF generation failed');
    } finally {
      setGeneratingStatement(null);
    }
  };

  const openPhoneEditor = () => {
    if (!customer) return;
    setPhoneDraft(customer.originalPhone || customer.phone);
    setPhoneError('');
    setPhoneNotice('');
    setEditingPhone(true);
  };

  const savePhone = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingPhone(true);
    setPhoneError('');
    try {
      const response = await fetch(`/api/customers/${customerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneDraft }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to update WhatsApp number');
      setCustomer((current) => current ? {
        ...current,
        phone: result.customer.phone,
        originalPhone: result.customer.originalPhone,
      } : current);
      setPhoneNotice(result.warning || 'WhatsApp number updated successfully. Future messages will use the new number.');
      setEditingPhone(false);
    } catch (error: unknown) {
      setPhoneError(error instanceof Error ? error.message : 'Failed to update WhatsApp number');
    } finally {
      setSavingPhone(false);
    }
  };

  const fmtCurrency = (n: number, currency = 'USD') =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

  if (loading) {
    return (
      <div className="p-8">
        <div className="skeleton h-8 w-48 mb-4 rounded" />
        <div className="skeleton h-32 w-full rounded mb-6" />
        <div className="skeleton h-64 w-full rounded" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-bold text-slate-800">Customer Not Found</h2>
        <Link href="/customers" className="btn-primary mt-4 inline-flex items-center gap-2">
          <ArrowLeft className="w-4 h-4" /> Back to Customers
        </Link>
      </div>
    );
  }

  const stats = customer.stats || {
    totalInvoiced: customer.invoices?.reduce((sum, inv) => sum + Number(inv.invoiceAmount || 0), 0) || 0,
    totalPaid: customer.invoices?.reduce((sum, inv) => sum + Number(inv.paidAmount || 0), 0) || 0,
    unpaidCount: customer.invoices?.filter((inv) => Number(inv.remainingAmount || 0) > 0).length || 0,
    lastPurchaseDate: customer.invoices?.[0]?.invoiceDate ?? null,
    lastPaymentDate: customer.payments?.[0]?.paymentDate ?? null,
  };

  return (
    <div className="p-8">
      {/* Back button */}
      <Link href="/customers" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers
      </Link>

      {/* Header Profile */}
      {phoneNotice && <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{phoneNotice}</div>}
      <div className="card p-6 mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center text-blue-700 text-xl font-bold flex-shrink-0">
              {customer.name[0]}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900">{customer.name}</h1>
                <span className="text-xs font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                  {customer.externalId}
                </span>
                <span className={`badge ${customer.status === 'inactive' ? 'badge-failed' : 'badge-success'}`}>
                  {customer.status ?? 'active'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-2">
                <span className="flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-slate-400" /> {customer.phone}
                  <button type="button" onClick={openPhoneEditor} className="ml-1 rounded p-1 text-blue-600 hover:bg-blue-50" title="Edit WhatsApp number">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </span>
                {customer.email && <span className="flex items-center gap-1"><Mail className="w-3.5 h-3.5 text-slate-400" /> {customer.email}</span>}
                {customer.address && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-slate-400" /> {customer.address}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-400 uppercase">Outstanding Balance</div>
              <div className="text-2xl font-bold text-red-600">{fmtCurrency(Number(customer.totalBalance), customer.currency)}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-blue-50/60 rounded-xl p-4 border border-blue-100">
          <div className="text-2xl font-bold text-blue-700">{fmtCurrency(stats.totalInvoiced, customer.currency)}</div>
          <div className="text-xs text-blue-600 font-medium">Total Invoiced</div>
        </div>
        <div className="bg-green-50/60 rounded-xl p-4 border border-green-100">
          <div className="text-2xl font-bold text-green-700">{fmtCurrency(stats.totalPaid, customer.currency)}</div>
          <div className="text-xs text-green-600 font-medium">Total Paid</div>
        </div>
        <div className="bg-red-50/60 rounded-xl p-4 border border-red-100">
          <div className="text-2xl font-bold text-red-700">{stats.unpaidCount}</div>
          <div className="text-xs text-red-600 font-medium">Unpaid Invoices</div>
        </div>
        <div className="bg-purple-50/60 rounded-xl p-4 border border-purple-100">
          <div className="text-2xl font-bold text-purple-700">{customer.creditLimit ? fmtCurrency(customer.creditLimit) : 'N/A'}</div>
          <div className="text-xs text-purple-600 font-medium">Credit Limit</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 mb-6 flex gap-6">
        {(['overview', 'invoices', 'payments', 'statements', 'messages'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`pb-3 text-sm font-semibold capitalize border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab} {tab === 'invoices' ? `(${customer.invoices?.length || 0})` : tab === 'payments' ? `(${customer.payments?.length || 0})` : ''}
          </button>
        ))}
      </div>

      {/* TAB CONTENT */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="card p-5 space-y-4">
            <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">Customer Profile Information</h3>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div><span className="text-slate-400 block text-xs">Customer ID</span><span className="font-mono font-semibold">{customer.externalId}</span></div>
              <div><span className="text-slate-400 block text-xs">Contact Person</span><span>{customer.contactPerson || '-'}</span></div>
              <div><span className="text-slate-400 block text-xs">Phone</span><span>{customer.phone}</span></div>
              <div><span className="text-slate-400 block text-xs">Original Phone</span><span>{customer.originalPhone || customer.phone}</span></div>
              <div><span className="text-slate-400 block text-xs">Payment Terms</span><span>{customer.paymentTerms || 'Standard'}</span></div>
              <div><span className="text-slate-400 block text-xs">City</span><span>{customer.city || '-'}</span></div>
              <div><span className="text-slate-400 block text-xs">Last Purchase</span><span>{stats.lastPurchaseDate ? format(new Date(stats.lastPurchaseDate), 'MMM d, yyyy') : 'No purchases'}</span></div>
              <div><span className="text-slate-400 block text-xs">Last Payment</span><span>{stats.lastPaymentDate ? format(new Date(stats.lastPaymentDate), 'MMM d, yyyy') : 'No payments'}</span></div>
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <h3 className="font-bold text-slate-900 border-b border-slate-100 pb-2">Recent Invoices</h3>
            {customer.invoices?.length === 0 ? (
              <p className="text-sm text-slate-400 py-4">No invoices recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {customer.invoices?.slice(0, 5).map((inv: any) => (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-semibold text-slate-800">{inv.invoiceNumber}</div>
                      <div className="text-xs text-slate-400">{format(new Date(inv.invoiceDate), 'MMM d, yyyy')}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-red-600">{fmtCurrency(Number(inv.remainingAmount), inv.currency)}</div>
                      <span className={`badge ${inv.status === 'paid' ? 'badge-success' : inv.status === 'overdue' ? 'badge-failed' : 'badge-pending'} text-[10px]`}>
                        {inv.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'invoices' && (
        <div className="card overflow-hidden">
          <table className="data-table">
            <thead>
              <tr>
                <th>Invoice No</th>
                <th>Date</th>
                <th>Due Date</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Remaining</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {customer.invoices?.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-8 text-slate-400">No invoices recorded</td></tr>
              ) : (
                customer.invoices?.map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="font-semibold">{inv.invoiceNumber}</td>
                    <td>{format(new Date(inv.invoiceDate), 'MMM d, yyyy')}</td>
                    <td>{inv.dueDate ? format(new Date(inv.dueDate), 'MMM d, yyyy') : '-'}</td>
                    <td className="text-right font-medium">{fmtCurrency(Number(inv.invoiceAmount), inv.currency)}</td>
                    <td className="text-right text-green-600">{fmtCurrency(Number(inv.paidAmount), inv.currency)}</td>
                    <td className="text-right font-bold text-red-600">{fmtCurrency(Number(inv.remainingAmount), inv.currency)}</td>
                    <td>
                      <span className={`badge ${inv.status === 'paid' ? 'badge-success' : inv.status === 'overdue' ? 'badge-failed' : 'badge-pending'}`}>
                        {inv.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'payments' && (
        <div className="card overflow-hidden">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Reference</th>
                <th>Target Invoice</th>
              </tr>
            </thead>
            <tbody>
              {(!customer.payments || customer.payments.length === 0) ? (
                <tr><td colSpan={5} className="text-center py-8 text-slate-400">No payments recorded</td></tr>
              ) : (
                customer.payments.map((p: any) => (
                  <tr key={p.id}>
                    <td>{format(new Date(p.paymentDate), 'MMM d, yyyy')}</td>
                    <td className="font-bold text-green-600">{fmtCurrency(Number(p.amount), customer.currency)}</td>
                    <td className="uppercase text-xs font-semibold">{p.paymentMethod}</td>
                    <td className="font-mono text-xs">{p.reference || '-'}</td>
                    <td className="text-xs text-slate-600">{p.invoice?.invoiceNumber || 'General Account'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'statements' && (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h3 className="font-bold text-slate-900">Account Statements</h3>
              <p className="text-xs text-slate-500">Generate, print, or download this customer&apos;s statements.</p>
            </div>
            <button
              type="button"
              disabled={generatingStatement !== null || Number(customer.totalBalance) <= 0}
              onClick={() => generateStatement()}
              className="btn-primary text-xs"
            >
              {generatingStatement === 'new' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              Generate Current Statement
            </button>
          </div>
          {statementError && <div className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{statementError}</div>}
          {!customer.statements?.length ? (
            <div className="p-8 text-center text-slate-500">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p>No statements generated for {customer.name} yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {customer.statements.map((statement) => (
                <section key={statement.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div>
                      <div className="font-semibold">{format(new Date(statement.year, statement.month - 1), 'MMMM yyyy')}</div>
                      <div className="text-xs text-slate-500">Imported {format(new Date(statement.statementDate), 'MMM d, yyyy')}</div>
                    </div>
                    <div className="font-bold text-red-600">{fmtCurrency(Number(statement.totalBalance), statement.currency)}</div>
                    <div>
                      {statement.pdfPath ? (
                        <div className="flex gap-2">
                          <a href={`/api/statements/${statement.id}/pdf`} target="_blank" rel="noreferrer" className="btn-secondary text-xs px-2.5 py-1.5">
                            <Printer className="w-3.5 h-3.5" /> View / Print
                          </a>
                          <a href={`/api/statements/${statement.id}/pdf?download=1`} className="btn-secondary text-xs px-2.5 py-1.5">
                            <Download className="w-3.5 h-3.5" /> Download
                          </a>
                        </div>
                      ) : (
                        <button type="button" disabled={generatingStatement === statement.id} onClick={() => generateStatement(statement.id)} className="btn-secondary text-xs px-2.5 py-1.5">
                          {generatingStatement === statement.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                          Generate PDF
                        </button>
                      )}
                    </div>
                  </div>
                  {statement.items?.some((item) => item.sourceRowNumber != null) && (
                    <div className="overflow-x-auto border-t border-slate-100">
                      <table className="data-table min-w-[850px]">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>ACC</th>
                            <th>Doc#</th>
                            <th>Description</th>
                            <th className="text-right">Debit</th>
                            <th className="text-right">Credit</th>
                            <th className="text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {statement.items.map((item) => (
                            <tr key={item.id}>
                              <td className="whitespace-nowrap">{item.sourceDate}</td>
                              <td>{item.sourceAccount}</td>
                              <td>{item.sourceDocument}</td>
                              <td>{item.sourceDescription}</td>
                              <td className="text-right whitespace-nowrap">{item.sourceDebit}</td>
                              <td className="text-right whitespace-nowrap">{item.sourceCredit}</td>
                              <td className="text-right whitespace-nowrap">{item.sourceBalance}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'messages' && (
        <div className="card p-6 text-center text-slate-500">
          <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p>WhatsApp message history for {customer.phone} will appear here.</p>
        </div>
      )}

      {editingPhone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit WhatsApp Number</h3>
                <p className="text-sm text-slate-500">{customer.name} · {customer.externalId}</p>
              </div>
              <button type="button" onClick={() => setEditingPhone(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            {phoneError && <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{phoneError}</div>}
            <form onSubmit={savePhone}>
              <label htmlFor="customer-whatsapp-number" className="mb-1 block text-sm font-medium text-slate-700">New WhatsApp number</label>
              <input
                id="customer-whatsapp-number"
                autoFocus
                required
                value={phoneDraft}
                onChange={(event) => setPhoneDraft(event.target.value)}
                placeholder="0634924649 or +252634924649"
                className="input w-full"
              />
              <p className="mt-2 text-xs text-slate-500">Future statement messages will be sent to this number. Existing message history remains unchanged.</p>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setEditingPhone(false)} className="btn-secondary">Cancel</button>
                <button type="submit" disabled={savingPhone} className="btn-primary">
                  {savingPhone ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {savingPhone ? 'Saving…' : 'Save Number'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
