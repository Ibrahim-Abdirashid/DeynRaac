'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowRight, Building2, Cable, CheckCircle2, Clock3, Database,
  KeyRound, Loader2, Plus, RefreshCw, Server, ShieldCheck, Unplug, X,
} from 'lucide-react';

interface Branch { id: string; code: string; name: string; type: string }
interface BranchMapping { id: string; externalId: string; externalName: string | null; branchId: string; branch: Omit<Branch, 'id'> }
interface SyncRun {
  id: string; status: string; trigger: string; startedAt: string; completedAt: string | null;
  customersWritten: number; invoicesWritten: number; paymentsWritten: number; errorCount: number;
}
interface Connection {
  id: string; name: string; provider: string; status: string; baseUrl: string | null;
  databaseName: string | null; providerVersion: string | null; syncMode: string;
  syncIntervalMinutes: number; lastSyncedAt: string | null; lastSuccessfulAt: string | null;
  lastError: string | null; isActive: boolean; createdAt: string;
  branchMappings: BranchMapping[]; syncRuns: SyncRun[];
  _count: { branchMappings: number; syncRuns: number };
}

const emptyForm = {
  name: '', baseUrl: '', databaseName: '', apiKey: '', username: '', password: '', syncIntervalMinutes: 15,
};

export default function IntegrationsPage() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [showConnect, setShowConnect] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mappingId, setMappingId] = useState<string | null>(null);
  const [mappingDraft, setMappingDraft] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [connectionsResponse, branchesResponse] = await Promise.all([fetch('/api/integrations'), fetch('/api/branches')]);
      const connectionsData = await connectionsResponse.json();
      const branchesData = await branchesResponse.json();
      if (!connectionsResponse.ok) throw new Error(connectionsData.error ?? 'Unable to load integrations');
      if (!branchesResponse.ok) throw new Error(branchesData.error ?? 'Unable to load branches');
      setConnections(connectionsData.connections ?? []);
      setBranches(branchesData.branches ?? []);
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Unable to load integrations' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const healthyCount = useMemo(() => connections.filter((connection) => connection.status === 'connected').length, [connections]);
  const mappedBranches = useMemo(() => connections.reduce((sum, connection) => sum + connection._count.branchMappings, 0), [connections]);

  async function connectOdoo(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch('/api/integrations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, provider: 'odoo' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Odoo connection failed');
      setNotice({ type: 'success', text: `Connected to Odoo ${data.test?.providerVersion ?? ''}. ${data.discoveredBranches?.length ?? 0} branch(es) discovered.` });
      setForm(emptyForm);
      setShowConnect(false);
      await loadData();
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Odoo connection failed' });
    } finally { setSaving(false); }
  }

  async function runAction(connectionId: string, action: 'test' | 'sync') {
    setBusyId(connectionId);
    setNotice(null);
    try {
      const response = await fetch(`/api/integrations/${connectionId}/${action}`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `${action} failed`);
      setNotice({ type: 'success', text: action === 'test' ? 'Connection verified successfully.' : `Sync ${data.status}. Customers, invoices and payments are now up to date.` });
      await loadData();
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : `${action} failed` });
    } finally { setBusyId(null); }
  }

  function openMapping(connection: Connection) {
    setMappingId(connection.id);
    setMappingDraft(Object.fromEntries(connection.branchMappings.map((mapping) => [mapping.id, mapping.branchId])));
  }

  async function saveMappings(connection: Connection) {
    setBusyId(connection.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/integrations/${connection.id}/branches`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings: connection.branchMappings.map((mapping) => ({ mappingId: mapping.id, branchId: mappingDraft[mapping.id] })) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Unable to save branch mappings');
      setNotice({ type: 'success', text: 'Branch mappings saved.' });
      setMappingId(null);
      await loadData();
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Unable to save branch mappings' });
    } finally { setBusyId(null); }
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-8">
        <div>
          <h1 className="page-title">Accounting Integrations</h1>
          <p className="page-subtitle">Connect accounting systems once. DeynRaac keeps debt data synchronized automatically.</p>
        </div>
        <button type="button" onClick={() => setShowConnect(true)} className="btn-primary">
          <Plus className="w-4 h-4" /> Connect Odoo
        </button>
      </div>

      {notice && (
        <div className={`mb-6 px-4 py-3 rounded-xl border flex items-start gap-3 text-sm ${notice.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          {notice.type === 'success' ? <CheckCircle2 className="w-5 h-5 flex-none" /> : <AlertCircle className="w-5 h-5 flex-none" />}
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <Metric icon={Cable} label="Connections" value={connections.length} tone="blue" />
        <Metric icon={ShieldCheck} label="Healthy" value={healthyCount} tone="emerald" />
        <Metric icon={Building2} label="Branch mappings" value={mappedBranches} tone="violet" />
      </div>

      {loading ? (
        <div className="card p-16 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-blue-600" /></div>
      ) : connections.length === 0 ? (
        <div className="card empty-state px-6">
          <div className="empty-state-icon"><Unplug className="w-7 h-7 text-slate-500" /></div>
          <h2 className="text-lg font-semibold text-slate-900">No accounting system connected</h2>
          <p className="mt-2 max-w-lg text-sm text-slate-500">Connect Odoo to synchronize customers, open invoices, payments, and company branches without downloading statements.</p>
          <button type="button" onClick={() => setShowConnect(true)} className="btn-primary mt-5"><Plus className="w-4 h-4" /> Connect your first system</button>
        </div>
      ) : (
        <div className="space-y-5">
          {connections.map((connection) => {
            const lastRun = connection.syncRuns[0];
            const isBusy = busyId === connection.id;
            return (
              <section key={connection.id} className="card overflow-hidden">
                <div className="p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center flex-none"><Server className="w-6 h-6" /></div>
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <h2 className="font-semibold text-slate-900 text-lg">{connection.name}</h2>
                        <StatusBadge status={connection.status} />
                      </div>
                      <div className="mt-1 text-sm text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                        <span>{connection.baseUrl}</span><span>Database: {connection.databaseName}</span>
                        {connection.providerVersion && <span>Odoo {connection.providerVersion}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={isBusy} onClick={() => openMapping(connection)} className="btn-secondary"><Building2 className="w-4 h-4" /> Map branches</button>
                    <button type="button" disabled={isBusy} onClick={() => void runAction(connection.id, 'test')} className="btn-secondary"><ShieldCheck className="w-4 h-4" /> Test</button>
                    <button type="button" disabled={isBusy} onClick={() => void runAction(connection.id, 'sync')} className="btn-primary">
                      {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Sync now
                    </button>
                  </div>
                </div>

                {connection.lastError && <div className="mx-6 mb-5 px-3 py-2.5 rounded-lg bg-red-50 text-red-700 text-sm flex gap-2"><AlertCircle className="w-4 h-4 mt-0.5 flex-none" />{connection.lastError}</div>}

                <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-4 grid grid-cols-2 lg:grid-cols-5 gap-4 text-sm">
                  <Detail label="Schedule" value={`Every ${connection.syncIntervalMinutes} min`} icon={Clock3} />
                  <Detail label="Last successful sync" value={formatDate(connection.lastSuccessfulAt)} icon={CheckCircle2} />
                  <Detail label="Branches" value={String(connection._count.branchMappings)} icon={Building2} />
                  <Detail label="Customers / invoices" value={lastRun ? `${lastRun.customersWritten} / ${lastRun.invoicesWritten}` : '—'} icon={Database} />
                  <Detail label="Payments" value={lastRun ? String(lastRun.paymentsWritten) : '—'} icon={RefreshCw} />
                </div>

                {mappingId === connection.id && (
                  <div className="border-t border-slate-200 p-6 bg-white">
                    <div className="flex items-start justify-between gap-4 mb-4">
                      <div><h3 className="font-semibold text-slate-900">Branch mapping</h3><p className="text-sm text-slate-500 mt-0.5">Match each Odoo company with the DeynRaac branch that owns its debt.</p></div>
                      <button type="button" aria-label="Close branch mapping" onClick={() => setMappingId(null)} className="btn-ghost p-2"><X className="w-4 h-4" /></button>
                    </div>
                    <div className="space-y-3">
                      {connection.branchMappings.map((mapping) => (
                        <div key={mapping.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 p-3 rounded-lg border border-slate-200">
                          <div><div className="text-xs font-medium uppercase tracking-wide text-slate-400">Odoo</div><div className="text-sm font-medium text-slate-800">{mapping.externalName ?? mapping.externalId}</div></div>
                          <ArrowRight className="w-4 h-4 text-slate-400" />
                          <div>
                            <label className="sr-only" htmlFor={`mapping-${mapping.id}`}>DeynRaac branch for {mapping.externalName}</label>
                            <select id={`mapping-${mapping.id}`} className="input" value={mappingDraft[mapping.id] ?? ''} onChange={(event) => setMappingDraft((current) => ({ ...current, [mapping.id]: event.target.value }))}>
                              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}
                            </select>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex justify-end"><button type="button" disabled={isBusy || !connection.branchMappings.length} onClick={() => void saveMappings(connection)} className="btn-primary">{isBusy && <Loader2 className="w-4 h-4 animate-spin" />} Save mappings</button></div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {showConnect && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="connect-title">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between">
              <div><h2 id="connect-title" className="text-xl font-bold text-slate-900">Connect Odoo</h2><p className="text-sm text-slate-500 mt-1">DeynRaac verifies access before saving the encrypted credentials.</p></div>
              <button type="button" aria-label="Close connection form" onClick={() => setShowConnect(false)} className="btn-ghost p-2"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={connectOdoo} className="p-6 space-y-5">
              <div className="rounded-xl bg-blue-50 border border-blue-100 p-4 flex gap-3 text-sm text-blue-900"><ShieldCheck className="w-5 h-5 flex-none text-blue-600" /><p>Use a dedicated read-only Odoo integration user. API keys and passwords are encrypted and never returned to the browser.</p></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Connection name" icon={Cable}><input required className="input pl-10" placeholder="Shaafici Odoo" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
                <Field label="Odoo URL" icon={Server}><input required type="url" className="input pl-10" placeholder="https://erp.company.com" value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} /></Field>
                <Field label="Database name" icon={Database}><input required className="input pl-10" placeholder="company-production" value={form.databaseName} onChange={(event) => setForm({ ...form, databaseName: event.target.value })} /></Field>
                <Field label="Sync interval" icon={Clock3}><select className="input pl-10" value={form.syncIntervalMinutes} onChange={(event) => setForm({ ...form, syncIntervalMinutes: Number(event.target.value) })}><option value={5}>Every 5 minutes</option><option value={15}>Every 15 minutes</option><option value={30}>Every 30 minutes</option><option value={60}>Every hour</option></select></Field>
                <Field label="API key" icon={KeyRound} full><input required type="password" autoComplete="new-password" minLength={8} className="input pl-10" placeholder="Odoo API key" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} /></Field>
                <Field label="Username (Odoo 18 and older)" icon={Server}><input type="email" autoComplete="username" className="input pl-10" placeholder="sync@company.com" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /></Field>
                <Field label="Password (legacy Odoo only)" icon={KeyRound}><input type="password" autoComplete="new-password" className="input pl-10" placeholder="Optional for Odoo 19" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field>
              </div>
              <div className="pt-2 flex justify-end gap-3"><button type="button" onClick={() => setShowConnect(false)} className="btn-secondary">Cancel</button><button type="submit" disabled={saving} className="btn-primary">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}{saving ? 'Testing connection…' : 'Test & connect'}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ icon: Icon, label, value, tone }: { icon: typeof Cable; label: string; value: number; tone: 'blue' | 'emerald' | 'violet' }) {
  const tones = { blue: 'bg-blue-100 text-blue-700', emerald: 'bg-emerald-100 text-emerald-700', violet: 'bg-violet-100 text-violet-700' };
  return <div className="stat-card flex-row items-center"><div className={`w-11 h-11 rounded-xl flex items-center justify-center ${tones[tone]}`}><Icon className="w-5 h-5" /></div><div><div className="text-2xl font-bold text-slate-900">{value}</div><div className="stat-label">{label}</div></div></div>;
}
function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = { connected: 'bg-emerald-100 text-emerald-700', degraded: 'bg-amber-100 text-amber-800', pending: 'bg-slate-100 text-slate-700', disconnected: 'bg-red-100 text-red-700' };
  return <span className={`badge ${styles[status] ?? styles.pending}`}><span className={`w-1.5 h-1.5 rounded-full ${status === 'connected' ? 'bg-emerald-500' : status === 'degraded' ? 'bg-amber-500' : 'bg-slate-400'}`} />{status}</span>;
}
function Detail({ icon: Icon, label, value }: { icon: typeof Cable; label: string; value: string }) {
  return <div className="flex items-start gap-2"><Icon className="w-4 h-4 text-slate-400 mt-0.5 flex-none" /><div><div className="text-xs text-slate-400">{label}</div><div className="font-medium text-slate-700 mt-0.5">{value}</div></div></div>;
}
function Field({ label, icon: Icon, full, children }: { label: string; icon: typeof Cable; full?: boolean; children: React.ReactNode }) {
  return <div className={full ? 'sm:col-span-2' : ''}><label className="label">{label}</label><div className="relative"><Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />{children}</div></div>;
}
function formatDate(value: string | null): string {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
