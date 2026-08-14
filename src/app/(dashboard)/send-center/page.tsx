'use client';

import { useEffect, useState } from 'react';
import { Send, FileText, AlertCircle, CheckCircle2, MessageSquare, Loader2, Users, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';

interface MessageTemplate {
  id: string;
  name: string;
  body: string;
  isDefault?: boolean;
}

interface EligibleCustomer {
  id: string;
  externalId: string;
  name: string;
  phone: string;
  currency: string;
  totalBalance: number;
  alreadySent: boolean;
  deliveryStatus?: string | null;
  lastSentAt?: string | null;
}

export default function SendCenterPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [customers, setCustomers] = useState<EligibleCustomer[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [preview, setPreview] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [forceResend, setForceResend] = useState(false);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    Promise.all([
      fetch('/api/templates').then(r => r.json()),
      fetch('/api/send/recipients', { cache: 'no-store' }).then(r => r.json()),
    ])
      .then(([templatesData, customersData]) => {
        setTemplates(templatesData.templates ?? []);
        setCustomers(customersData.customers ?? []);
        setSelectedCustomerIds(new Set(
          (customersData.customers ?? [])
            .filter((customer: EligibleCustomer) => !customer.alreadySent)
            .map((customer: EligibleCustomer) => customer.id),
        ));
        if (templatesData.templates?.length > 0) {
          setSelectedTemplateId(templatesData.templates[0].id);
        }
        setLoading(false);
      })
      .catch(err => {
        setError('Failed to load data. ' + err.message);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!selectedTemplateId || customers.length === 0) return;

    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: selectedTemplateId,
          customerIds: selectedCustomerIds.size > 0 ? [...selectedCustomerIds] : undefined,
          isPreview: true,
        }),
      })
        .then(r => r.json())
        .then(data => {
          if (data.preview) setPreview(data.preview);
        })
        .finally(() => setPreviewLoading(false));
    }, 0);

    return () => window.clearTimeout(timer);
  }, [selectedTemplateId, customers.length, selectedCustomerIds]);

  const selectedCount = selectedCustomerIds.size;
  const previouslySentCount = customers.filter((customer) => customer.alreadySent).length;

  const toggleCustomer = (customer: EligibleCustomer) => {
    if (customer.alreadySent && !forceResend) return;
    setSelectedCustomerIds((current) => {
      const next = new Set(current);
      if (next.has(customer.id)) next.delete(customer.id);
      else next.add(customer.id);
      return next;
    });
  };

  const updateForceResend = (enabled: boolean) => {
    setForceResend(enabled);
    if (!enabled) {
      const sentIds = new Set(customers.filter((customer) => customer.alreadySent).map((customer) => customer.id));
      setSelectedCustomerIds((current) => new Set([...current].filter((id) => !sentIds.has(id))));
    }
  };

  const handleSend = async () => {
    const warning = forceResend
      ? ` Force resend is enabled, so customers already notified this month can receive another WhatsApp message.`
      : '';
    if (selectedCount === 0) {
      setError('Select at least one customer to receive this dispatch.');
      return;
    }
    if (!confirm(`Are you sure you want to generate PDFs and send messages to ${selectedCount} customers?${warning}`)) {
      return;
    }
    
    setSending(true);
    setError('');
    setSuccess('');
    
    try {
      const res = await fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: selectedTemplateId, customerIds: [...selectedCustomerIds], forceResend }),
      });
      const data = await res.json();
      
      if (res.ok) {
        setSuccess(`Successfully queued ${data.queued} messages in batch ${data.batchId}`);
        setTimeout(() => router.push('/message-queue'), 2000);
      } else {
        setError(data.error || 'Failed to queue messages');
        setSending(false);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to queue messages');
      setSending(false);
    }
  };

  if (loading) {
    return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>;
  }

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <div className="mb-8">
        <h1 className="page-title">Send Center</h1>
        <p className="page-subtitle">Configure and dispatch monthly statement notifications</p>
      </div>

      {error && (
        <div className="mb-6 px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
          <div className="text-sm text-red-800">{error}</div>
        </div>
      )}

      {success && (
        <div className="mb-6 px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
          <div className="text-sm text-green-800 font-medium">{success}</div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Config Column */}
        <div className="lg:col-span-2 space-y-6">
          
          <div className="card p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600" />
              1. Recipients
            </h2>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <div className="font-medium text-slate-900">Customers with outstanding balance</div>
                <div className="text-sm text-slate-500 mt-1">Customers not notified this month are selected automatically.</div>
              </div>
              <div className="text-right"><div className="text-3xl font-bold text-blue-600">{selectedCount}</div><div className="text-xs text-slate-500">of {customers.length}</div></div>
            </div>
            {previouslySentCount > 0 && (
              <p className="mt-3 text-sm text-emerald-700">{previouslySentCount} customer{previouslySentCount === 1 ? '' : 's'} already notified this month and excluded.</p>
            )}
            <div className="mt-4 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
              {customers.map((customer) => {
                const disabled = customer.alreadySent && !forceResend;
                return (
                  <label key={customer.id} className={`flex items-center gap-3 px-4 py-3 ${disabled ? 'cursor-not-allowed bg-slate-50 opacity-65' : 'cursor-pointer hover:bg-blue-50'}`}>
                    <input
                      type="checkbox"
                      checked={selectedCustomerIds.has(customer.id)}
                      disabled={disabled}
                      onChange={() => toggleCustomer(customer)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">{customer.name}</span>
                        <span className="font-mono text-xs text-slate-500">{customer.externalId}</span>
                      </div>
                      <div className="text-xs text-slate-500">{customer.phone}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold text-red-600">{customer.currency} {customer.totalBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                      <div className={`text-xs font-medium ${customer.alreadySent ? 'text-emerald-700' : 'text-blue-600'}`}>
                        {customer.alreadySent ? 'Already sent' : 'Not sent yet'}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
            {customers.length === 0 && (
              <p className="text-red-500 text-sm mt-3">You do not have any customers with outstanding balances right now.</p>
            )}
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-blue-600" />
              2. Message Template
            </h2>
            {templates.length > 0 ? (
              <div className="space-y-4">
                {templates.map(t => (
                  <label
                    key={t.id}
                    className={`block p-4 rounded-xl border cursor-pointer transition-all ${
                      selectedTemplateId === t.id
                        ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                        : 'border-slate-200 hover:border-blue-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="template"
                          value={t.id}
                          checked={selectedTemplateId === t.id}
                          onChange={(e) => setSelectedTemplateId(e.target.value)}
                          className="w-4 h-4 text-blue-600 border-slate-300 focus:ring-blue-600"
                        />
                        <span className="font-medium text-slate-900">{t.name}</span>
                      </div>
                      {t.isDefault && <span className="badge badge-pending">Default</span>}
                    </div>
                    <p className="text-sm text-slate-500 ml-6 line-clamp-2">{t.body}</p>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-amber-600 text-sm">No message templates found. Please create one in Settings.</p>
            )}
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <Send className="w-5 h-5 text-blue-600" />
              3. Dispatch
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Clicking send will lock in current balances, generate a personalized PDF statement for each customer, and queue the WhatsApp messages for delivery.
            </p>
            <label className={`mb-6 flex items-start gap-3 rounded-xl border p-4 cursor-pointer ${forceResend ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
              <input
                type="checkbox"
                checked={forceResend}
                onChange={(event) => updateForceResend(event.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span>
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  <RotateCcw className="h-4 w-4" />
                  Bypass Deduplication (Force Resend)
                </span>
                <span className="mt-1 block text-sm text-slate-600">
                  Send again even if a customer was already notified this month. Use carefully to avoid duplicate messages.
                </span>
              </span>
            </label>
            <button
              onClick={handleSend}
              disabled={sending || selectedCount === 0 || !selectedTemplateId}
              className="btn-primary w-full py-4 text-lg justify-center shadow-md hover:shadow-lg disabled:shadow-none"
            >
              {sending ? (
                <><Loader2 className="w-6 h-6 animate-spin" /> Processing {selectedCount} statements...</>
              ) : (
                <><Send className="w-6 h-6" /> Start Sending to {selectedCount} Customers</>
              )}
            </button>
          </div>

        </div>

        {/* Preview Column */}
        <div className="lg:col-span-1">
          <div className="card sticky top-8">
            <div className="card-header bg-slate-50">
              <h2 className="font-semibold text-slate-900">Message Preview</h2>
            </div>
            <div className="p-4 bg-[url('https://raw.githubusercontent.com/FortAwesome/Font-Awesome/6.x/svgs/brands/whatsapp.svg')] bg-opacity-5 relative min-h-[400px]">
              {previewLoading ? (
                <div className="absolute inset-0 flex items-center justify-center bg-white/50 backdrop-blur-sm">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                </div>
              ) : preview ? (
                <div className="bg-[#e1f5c4] rounded-2xl rounded-tr-none p-4 shadow-sm text-sm text-slate-800 whitespace-pre-wrap relative border border-green-200/50 mb-4">
                  {preview}
                  <div className="text-[10px] text-right text-slate-500 mt-2 flex justify-end items-center gap-1">
                    {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    <CheckCircle2 className="w-3 h-3 text-blue-500" />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500 text-center mt-20">Select a template to view preview</p>
              )}

              {/* PDF Mock Attachment */}
              {preview && (
                <div className="bg-[#e1f5c4] rounded-2xl rounded-tr-none p-3 shadow-sm border border-green-200/50 flex items-center gap-3">
                   <div className="w-10 h-10 bg-red-100 rounded flex items-center justify-center flex-shrink-0">
                     <FileText className="w-5 h-5 text-red-600" />
                   </div>
                   <div className="min-w-0">
                     <div className="text-sm font-semibold text-slate-800 truncate">Statement_August_2026.pdf</div>
                     <div className="text-xs text-slate-500">2 pages • 145 KB</div>
                   </div>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-slate-100 bg-slate-50 text-xs text-slate-500 text-center">
              This preview uses data from the first eligible customer.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
