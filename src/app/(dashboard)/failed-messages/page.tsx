'use client';

import { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, RefreshCw, RefreshCcw, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

export default function FailedMessagesPage() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [totalJobs, setTotalJobs] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchFailedJobs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/jobs?status=failed&page=${page}&limit=20`);
      const json = await res.json();
      setJobs(json.jobs ?? []);
      setTotalJobs(json.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { fetchFailedJobs(); }, [fetchFailedJobs]);

  const handleRetry = async (jobId?: string) => {
    const idsToRetry = jobId ? [jobId] : jobs.map(j => j.id);
    if (idsToRetry.length === 0) return;

    if (!jobId && !confirm(`Are you sure you want to retry ${idsToRetry.length} failed messages?`)) {
      return;
    }

    setRetryingIds((prev: Set<string>) => {
      const next = new Set(prev);
      idsToRetry.forEach(id => next.add(id));
      return next;
    });
    setError('');
    setSuccess('');

    try {
      const res = await fetch('/api/jobs/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobIds: idsToRetry }),
      });
      const data = await res.json();
      if (res.ok) {
        setSuccess(`Successfully requeued ${data.retriedCount} jobs.`);
        fetchFailedJobs();
      } else {
        setError(data.error || 'Failed to retry jobs');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRetryingIds((prev: Set<string>) => {
        const next = new Set(prev);
        idsToRetry.forEach(id => next.delete(id));
        return next;
      });
    }
  };

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="page-title">Failed Messages</h1>
          <p className="page-subtitle">{totalJobs} messages require your attention</p>
        </div>
        <div className="flex gap-3">
          <button onClick={() => fetchFailedJobs()} disabled={loading} className="btn-secondary">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => handleRetry()}
            disabled={jobs.length === 0 || retryingIds.size > 0}
            className="btn-primary bg-red-600 hover:bg-red-700"
          >
            {retryingIds.size > 0 && !retryingIds.has(jobs[0]?.id) ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Retrying...</>
            ) : (
              <><RefreshCcw className="w-4 h-4" /> Retry All Failed</>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-red-800 text-sm">
          {error}
        </div>
      )}
      
      {success && (
        <div className="mb-6 px-4 py-3 bg-green-50 border border-green-200 rounded-xl text-green-800 text-sm">
          {success}
        </div>
      )}

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Batch</th>
              <th>Error Reason</th>
              <th>Failed At</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i}>
                  <td colSpan={6}><div className="skeleton h-4 w-full rounded my-2" /></td>
                </tr>
              ))
            ) : jobs.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="empty-state py-12">
                    <div className="empty-state-icon"><AlertTriangle className="w-7 h-7 text-green-500" /></div>
                    <p className="text-slate-500 font-medium">No failed messages</p>
                    <p className="text-slate-400 text-sm mt-1">All messages are processing or have been sent successfully.</p>
                  </div>
                </td>
              </tr>
            ) : (
              jobs.map(job => (
                <tr key={job.id}>
                  <td className="font-medium text-slate-900">{job.customer.name}</td>
                  <td className="font-mono text-sm text-slate-600">{job.phone}</td>
                  <td className="text-xs text-slate-500">{job.batch?.name || '-'}</td>
                  <td>
                    <div className="text-xs text-red-600 font-medium bg-red-50 p-2 rounded max-w-md break-words">
                      {job.failureReason || 'Unknown error'}
                    </div>
                  </td>
                  <td className="text-xs text-slate-500">
                    {job.lastAttemptAt ? format(new Date(job.lastAttemptAt), 'MMM d, HH:mm') : '-'}
                  </td>
                  <td className="text-right">
                    <button
                      onClick={() => handleRetry(job.id)}
                      disabled={retryingIds.has(job.id)}
                      className="btn-secondary text-xs px-3 py-1.5"
                    >
                      {retryingIds.has(job.id) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <><RefreshCcw className="w-3.5 h-3.5" /> Retry</>
                      )}
                    </button>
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
