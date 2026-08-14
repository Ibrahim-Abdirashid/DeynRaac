'use client';

import { useEffect, useState, useCallback } from 'react';
import { Users, DollarSign, FileText, Send, AlertTriangle, TrendingUp, RefreshCw, Database, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

interface DashboardData {
  totalCustomers: number;
  customersWithBalance: number;
  totalOutstanding: number;
  statementsThisMonth: number;
  messageCounts: { ready: number; sent: number; failed: number; total: number };
  recentActivity: any[];
  latestBatch: any;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoSuccess, setDemoSuccess] = useState('');

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/dashboard');
      const json = await res.json();
      setData(json);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchDashboard(); }, [fetchDashboard]);

  const handleLoadDemoData = async () => {
    if (!confirm('This will clear existing data and load 25 demo customers. Continue?')) return;
    setDemoLoading(true);
    setDemoSuccess('');
    try {
      const res = await fetch('/api/demo/load', { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        setDemoSuccess(`✓ Loaded ${json.customersCreated} demo customers successfully`);
        await fetchDashboard();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDemoLoading(false);
    }
  };

  const fmtCurrency = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

  const statCards = data
    ? [
        { label: 'Total Customers', value: data.totalCustomers, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
        { label: 'With Outstanding Balance', value: data.customersWithBalance, icon: AlertTriangle, color: 'text-amber-600', bg: 'bg-amber-50' },
        { label: 'Total Outstanding', value: fmtCurrency(data.totalOutstanding), icon: DollarSign, color: 'text-red-600', bg: 'bg-red-50' },
        { label: 'Statements This Month', value: data.statementsThisMonth, icon: FileText, color: 'text-purple-600', bg: 'bg-purple-50' },
        { label: 'Messages Ready', value: data.messageCounts.ready, icon: Send, color: 'text-indigo-600', bg: 'bg-indigo-50' },
        { label: 'Messages Sent', value: data.messageCounts.sent, icon: TrendingUp, color: 'text-green-600', bg: 'bg-green-50' },
        { label: 'Messages Failed', value: data.messageCounts.failed, icon: AlertTriangle, color: 'text-red-600', bg: 'bg-red-50' },
      ]
    : [];

  const actionIcons: Record<string, string> = {
    login: '🔑', import_file: '📁', import_accepted: '✅', generate_statements: '📄',
    start_batch: '🚀', send_message: '📨', retry_message: '🔄', load_demo_data: '🎯',
    change_template: '✏️', update_settings: '⚙️',
  };

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Real-time overview of your statement distribution system</p>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={fetchDashboard} disabled={loading} className="btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleLoadDemoData}
            disabled={demoLoading}
            id="load-demo-btn"
            className="btn-primary"
          >
            {demoLoading ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Loading Demo...</>
            ) : (
              <><Database className="w-4 h-4" /> Load Demo Data</>
            )}
          </button>
        </div>
      </div>

      {demoSuccess && (
        <div className="mb-6 px-4 py-3 bg-green-50 border border-green-200 rounded-xl text-green-800 text-sm font-medium">
          {demoSuccess}
        </div>
      )}

      {/* Stats Grid */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {[...Array(7)].map((_, i) => (
            <div key={i} className="card p-6">
              <div className="skeleton h-4 w-24 mb-3 rounded" />
              <div className="skeleton h-8 w-16 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {statCards.map(({ label, value, icon: Icon, color, bg }) => (
            <div key={label} className="card p-5 flex items-start gap-4">
              <div className={`w-10 h-10 ${bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
                <Icon className={`w-5 h-5 ${color}`} />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{label}</div>
                <div className="text-2xl font-bold text-slate-900 mt-0.5">{value}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Latest Batch */}
        <div className="card">
          <div className="card-header">
            <h2 className="font-semibold text-slate-900">Latest Batch</h2>
          </div>
          <div className="card-body">
            {data?.latestBatch ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-900">{data.latestBatch.name}</span>
                  <span className={`badge ${
                    data.latestBatch.status === 'completed' ? 'badge-sent' :
                    data.latestBatch.status === 'processing' ? 'badge-processing' :
                    data.latestBatch.status === 'failed' ? 'badge-failed' : 'badge-pending'
                  }`}>{data.latestBatch.status}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-green-50 rounded-lg p-3">
                    <div className="text-lg font-bold text-green-700">{data.latestBatch.sentCount}</div>
                    <div className="text-xs text-green-600">Sent</div>
                  </div>
                  <div className="bg-red-50 rounded-lg p-3">
                    <div className="text-lg font-bold text-red-700">{data.latestBatch.failedCount}</div>
                    <div className="text-xs text-red-600">Failed</div>
                  </div>
                  <div className="bg-amber-50 rounded-lg p-3">
                    <div className="text-lg font-bold text-amber-700">{data.latestBatch.pendingCount}</div>
                    <div className="text-xs text-amber-600">Pending</div>
                  </div>
                </div>
                {data.latestBatch.totalCustomers > 0 && (
                  <div>
                    <div className="flex justify-between text-xs text-slate-500 mb-1">
                      <span>Progress</span>
                      <span>{Math.round((data.latestBatch.sentCount / data.latestBatch.totalCustomers) * 100)}%</span>
                    </div>
                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.round((data.latestBatch.sentCount / data.latestBatch.totalCustomers) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="empty-state py-8">
                <p className="text-slate-400 text-sm">No batches yet. Start by loading demo data.</p>
              </div>
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="card">
          <div className="card-header">
            <h2 className="font-semibold text-slate-900">Recent Activity</h2>
          </div>
          <div className="card-body p-0">
            {data?.recentActivity?.length ? (
              <div className="divide-y divide-slate-50">
                {data.recentActivity.slice(0, 8).map((log: any) => (
                  <div key={log.id} className="flex items-start gap-3 px-6 py-3">
                    <span className="text-base mt-0.5">{actionIcons[log.action] ?? '📋'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-700 truncate">
                        <span className="font-medium">{log.user?.name ?? 'System'}:</span>{' '}
                        {log.detail ?? log.action.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {format(new Date(log.createdAt), 'MMM d, HH:mm')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state py-8">
                <p className="text-slate-400 text-sm">No activity yet</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
