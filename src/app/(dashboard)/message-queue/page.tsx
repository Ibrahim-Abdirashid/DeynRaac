'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { format } from 'date-fns';

interface QueueBatch {
  id: string;
  name: string;
  status: string;
  totalCustomers: number;
  sentCount: number;
  failedCount: number;
  pendingCount: number;
  processingCount: number;
  createdAt: string;
}

interface QueueJob {
  id: string;
  phone: string;
  status: string;
  lastAttemptAt?: string | null;
  customer: { name: string };
  batch?: { name: string } | null;
}

interface QueueTelemetry {
  workerActive: boolean;
  stalePendingCount: number;
}

interface TriggerResult {
  error?: string;
  pendingFound?: number;
  requeued?: number;
  promoted?: number;
}

export default function MessageQueuePage() {
  const [batches, setBatches] = useState<QueueBatch[]>([]);
  const [jobs, setJobs] = useState<QueueJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [totalJobs, setTotalJobs] = useState(0);
  const [resetting, setResetting] = useState<string | null>(null);
  const [resetError, setResetError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [refreshSuccess, setRefreshSuccess] = useState('');
  const [telemetry, setTelemetry] = useState<QueueTelemetry>({ workerActive: false, stalePendingCount: 0 });
  const [triggering, setTriggering] = useState(false);
  const [triggerError, setTriggerError] = useState('');
  const toastTimer = useRef<number | null>(null);

  const fetchData = useCallback(async ({ initial = false, manual = false } = {}) => {
    if (initial) setLoading(true);
    if (manual) setRefreshing(true);

    try {
      const cacheBuster = Date.now();
      const [batchesRes, jobsRes, queueRes] = await Promise.all([
        fetch(`/api/batches?limit=5&_=${cacheBuster}`, { cache: 'no-store' }),
        fetch(`/api/jobs?page=${page}&limit=20&_=${cacheBuster}`, { cache: 'no-store' }),
        fetch(`/api/queue?_=${cacheBuster}`, { cache: 'no-store' }),
      ]);
      if (!batchesRes.ok || !jobsRes.ok || !queueRes.ok) {
        throw new Error('The latest queue data could not be loaded.');
      }
      const [batchesData, jobsData, queueData] = await Promise.all([
        batchesRes.json(),
        jobsRes.json(),
        queueRes.json() as Promise<QueueTelemetry>,
      ]);
      setBatches(batchesData.batches ?? []);
      setJobs(jobsData.jobs ?? []);
      setTotalJobs(jobsData.total ?? 0);
      setTelemetry({ workerActive: queueData.workerActive, stalePendingCount: queueData.stalePendingCount });
      if (manual) {
        const updatedAt = format(new Date(), 'HH:mm:ss');
        setRefreshSuccess(`Queue updated at ${updatedAt}`);
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setRefreshSuccess(''), 3000);
      }
    } catch (error: unknown) {
      setRefreshError(error instanceof Error ? error.message : 'Failed to refresh queue data');
    } finally {
      if (initial) setLoading(false);
      if (manual) setRefreshing(false);
    }
  }, [page]);

  const handleRefresh = () => {
    setResetError('');
    setRefreshError('');
    setTriggerError('');
    setRefreshSuccess('');
    setRefreshing(true);
    void fetchData({ manual: true });
  };

  const triggerQueue = async (emergency = false) => {
    if (emergency && !window.confirm(`Emergency retry ${telemetry.stalePendingCount} stalled pending job(s)?`)) return;
    setTriggering(true);
    setTriggerError('');
    setRefreshSuccess('');
    try {
      const response = await fetch('/api/whatsapp/trigger-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
      });
      const body = await response.json() as TriggerResult;
      if (!response.ok) throw new Error(body.error ?? 'Failed to trigger pending jobs');
      setRefreshSuccess(`Worker resumed: ${body.requeued ?? 0} restored, ${body.promoted ?? 0} promoted`);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setRefreshSuccess(''), 4000);
      await fetchData();
    } catch (error: unknown) {
      setTriggerError(error instanceof Error ? error.message : 'Failed to trigger pending jobs');
    } finally {
      setTriggering(false);
    }
  };

  const resetHistory = async (batchId?: string) => {
    const target = batchId ? 'this batch and its delivery records' : 'all queue and batch history';
    if (!window.confirm(`Clear ${target}? This cannot be undone. Customers can be sent notifications again afterward.`)) return;

    setResetting(batchId ?? 'all');
    setResetError('');
    try {
      const response = await fetch('/api/messages/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchId ? { batchId } : {}),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Failed to clear queue history');
      setPage(1);
      await fetchData();
    } catch (error: unknown) {
      setResetError(error instanceof Error ? error.message : 'Failed to clear queue history');
    } finally {
      setResetting(null);
    }
  };

  useEffect(() => {
    const initialFetch = window.setTimeout(() => void fetchData({ initial: true }), 0);
    // Auto refresh every 5 seconds if there are active batches
    const interval = setInterval(() => {
      setBatches((currentBatches) => {
        if (currentBatches.some(b => ['pending', 'processing'].includes(b.status))) {
          void fetchData();
        }
        return currentBatches;
      });
    }, 5000);
    return () => {
      window.clearTimeout(initialFetch);
      clearInterval(interval);
    };
  }, [fetchData]);

  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      sent: 'badge-sent',
      delivered: 'badge-delivered',
      failed: 'badge-failed',
      pending: 'badge-pending',
      processing: 'badge-processing',
      sending: 'badge-processing',
      skipped: 'badge-skipped',
      completed: 'badge-completed',
    };
    return `badge ${map[status] ?? 'badge-pending'}`;
  };

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 mb-8 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="page-title">Message Queue</h1>
          <p className="page-subtitle">Monitor the dispatch status of your batches</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${telemetry.workerActive ? 'border-green-200 bg-green-50 text-green-700' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            <span className={`h-2 w-2 rounded-full ${telemetry.workerActive ? 'bg-green-500 animate-pulse' : 'bg-slate-400'}`} />
            <Activity className="h-4 w-4" />
            {telemetry.workerActive ? 'Worker Active' : 'Worker Inactive'}
          </div>
          <button onClick={() => void triggerQueue()} disabled={triggering} className="btn-secondary">
            <RotateCcw className={`w-4 h-4 ${triggering ? 'animate-spin' : ''}`} />
            {triggering ? 'Retrying…' : 'Retry All Pending'}
          </button>
          <button onClick={() => void resetHistory()} disabled={resetting !== null} className="btn-secondary text-red-600 hover:text-red-700">
            <Trash2 className="w-4 h-4" />
            {resetting === 'all' ? 'Clearing...' : 'Clear Queue History'}
          </button>
          <button onClick={handleRefresh} disabled={refreshing} className="btn-secondary" aria-busy={refreshing}>
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {resetError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{resetError}</div>
      )}

      {refreshError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{refreshError}</div>
      )}

      {triggerError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{triggerError}</div>
      )}

      {telemetry.stalePendingCount > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 flex-shrink-0" />
            <span><strong>{telemetry.stalePendingCount}</strong> pending job(s) have been waiting for more than one minute.</span>
          </div>
          <button onClick={() => void triggerQueue(true)} disabled={triggering} className="flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
            <RotateCcw className={`h-4 w-4 ${triggering ? 'animate-spin' : ''}`} />
            Emergency Retry
          </button>
        </div>
      )}

      {refreshSuccess && (
        <div role="status" className="fixed right-6 top-6 z-50 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800 shadow-lg transition-all">
          <CheckCircle2 className="h-4 w-4" />
          {refreshSuccess}
        </div>
      )}

      {/* Batches Overview */}
      <h2 className="text-lg font-semibold text-slate-900 mb-4">Recent Batches</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {loading && batches.length === 0 ? (
          <div className="card p-5 skeleton h-32" />
        ) : batches.length === 0 ? (
          <div className="col-span-full card p-8 text-center text-slate-500">
            No message batches found.
          </div>
        ) : (
          batches.map(b => (
            <div key={b.id} className="card p-5">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="font-semibold text-slate-900">{b.name}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{format(new Date(b.createdAt), 'MMM d, yyyy HH:mm')}</p>
                </div>
                <span className={statusBadge(b.status)}>{b.status}</span>
              </div>
              
              <div className="flex justify-between text-sm text-slate-600 mb-1">
                <span>Progress</span>
                <span className="font-medium">{Math.round((b.sentCount / b.totalCustomers) * 100) || 0}%</span>
              </div>
              <div className="progress-bar mb-3">
                <div
                  className={`progress-fill ${b.status === 'failed' ? 'bg-red-500' : 'bg-blue-600'}`}
                  style={{ width: `${(b.sentCount / b.totalCustomers) * 100}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="bg-slate-50 rounded py-1 border border-slate-100">
                  <div className="font-semibold text-slate-700">{b.sentCount}</div>
                  <div className="text-slate-500">Sent</div>
                </div>
                <div className="bg-slate-50 rounded py-1 border border-slate-100">
                  <div className="font-semibold text-red-600">{b.failedCount}</div>
                  <div className="text-slate-500">Failed</div>
                </div>
                <div className="bg-slate-50 rounded py-1 border border-slate-100">
                  <div className="font-semibold text-amber-600">{b.pendingCount + b.processingCount}</div>
                  <div className="text-slate-500">Pending</div>
                </div>
              </div>
              <button
                onClick={() => void resetHistory(b.id)}
                disabled={resetting !== null}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {resetting === b.id ? 'Resetting...' : 'Reset Batch'}
              </button>
            </div>
          ))
        )}
      </div>

      {/* Jobs Table */}
      <h2 className="text-lg font-semibold text-slate-900 mb-4">Job Details</h2>
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Batch</th>
              <th>Status</th>
              <th>Last Attempt</th>
            </tr>
          </thead>
          <tbody>
            {loading && jobs.length === 0 ? (
              [...Array(5)].map((_, i) => (
                <tr key={i}>
                  <td colSpan={5}><div className="skeleton h-4 w-full rounded my-2" /></td>
                </tr>
              ))
            ) : jobs.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center py-8 text-slate-400">No jobs found.</td>
              </tr>
            ) : (
              jobs.map(job => (
                <tr key={job.id}>
                  <td className="font-medium text-slate-900">{job.customer.name}</td>
                  <td className="font-mono text-sm text-slate-600">{job.phone}</td>
                  <td className="text-xs text-slate-500">{job.batch?.name || '-'}</td>
                  <td><span className={statusBadge(job.status)}>{job.status}</span></td>
                  <td className="text-sm text-slate-500">
                    {job.lastAttemptAt ? format(new Date(job.lastAttemptAt), 'HH:mm:ss') : 'Waiting'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {totalJobs > 20 && (
          <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-sm text-slate-500">Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, totalJobs)} of {totalJobs}</span>
            <div className="flex gap-2">
              <button
                disabled={page === 1}
                onClick={() => setPage(p => p - 1)}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Previous
              </button>
              <button
                disabled={page * 20 >= totalJobs}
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
