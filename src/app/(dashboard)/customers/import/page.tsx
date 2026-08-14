'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Upload, Download, X, CheckCircle2, AlertCircle, Loader2,
  ArrowLeft, Search,
} from 'lucide-react';

interface AnalyzedCustomer {
  customerId: string;
  businessName: string;
  contactPerson?: string;
  phoneInput?: string;
  originalPhone?: string;
  normalizedPhone?: string;
  status: string;
  isValid: boolean;
  errors?: string[];
}

interface CustomerImportAnalysis {
  summary: {
    customersDetected: number;
    validCustomers: number;
    invalidCustomers: number;
    duplicateCustomers: number;
    invalidPhones: number;
  };
  customers: AnalyzedCustomer[];
}

export default function CustomerImportPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<CustomerImportAnalysis | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const handleFileSelected = (selectedFile: File) => {
    setFile(selectedFile);
    setResult(null);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleAnalyze = async () => {
    if (!file) return;
    setAnalyzing(true);
    setErrorMsg('');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/customers/import/analyze', {
        method: 'POST',
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to analyze customer file');

      setResult(json);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error analyzing file');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirm = async () => {
    if (!result || !result.customers) return;
    setConfirming(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/customers/import/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customers: result.customers }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to import customers');

      setSuccessMsg(`✓ Imported ${json.customersCreated} new and updated ${json.customersUpdated} existing customer profiles.`);
      setTimeout(() => router.push('/customers'), 1500);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error confirming import');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="p-8">
      <Link href="/customers" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 mb-4">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers
      </Link>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="page-title">Import Customers</h1>
          <p className="page-subtitle">Upload customer master data (.xlsx or .csv)</p>
        </div>
        <a href="/api/customers/template" download className="btn-secondary">
          <Download className="w-4 h-4" /> Download Import Template
        </a>
      </div>

      {errorMsg && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between text-red-700 text-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-500" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg('')} className="text-red-400 hover:text-red-600"><X className="w-4 h-4" /></button>
        </div>
      )}

      {successMsg && (
        <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-xl flex items-center gap-2 text-green-700 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-green-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Upload Drag & Drop */}
      <div
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files?.[0]) handleFileSelected(e.dataTransfer.files[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className={`card mb-6 border-2 border-dashed transition-all cursor-pointer ${
          isDragOver ? 'border-blue-500 bg-blue-50/50' : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50'
        }`}
      >
        <div className="flex flex-col items-center justify-center py-12">
          <div className="w-14 h-14 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
            <Upload className="w-7 h-7 text-blue-600" />
          </div>
          <p className="text-base font-semibold text-slate-700 mb-1">
            {file ? file.name : 'Drag & drop customer master file here'}
          </p>
          <p className="text-sm text-slate-400 mb-4">.xlsx, .xls, .csv supported</p>
          <button onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }} className="btn-secondary text-sm">
            Choose File
          </button>
        </div>
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) handleFileSelected(e.target.files[0]); }} />
      </div>

      {file && !result && (
        <div className="flex justify-end gap-3 mb-6">
          <button onClick={() => setFile(null)} className="btn-secondary">Clear</button>
          <button onClick={() => void handleAnalyze()} disabled={analyzing} className="btn-primary py-2.5 px-5">
            {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Analyze File
          </button>
        </div>
      )}

      {/* Analysis Preview */}
      {result && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
            <div className="bg-blue-50 p-4 rounded-xl">
              <div className="text-2xl font-bold text-blue-700">{result.summary.customersDetected}</div>
              <div className="text-xs text-blue-600 font-medium">Customers Detected</div>
            </div>
            <div className="bg-green-50 p-4 rounded-xl">
              <div className="text-2xl font-bold text-green-700">{result.summary.validCustomers}</div>
              <div className="text-xs text-green-600 font-medium">Valid Customers</div>
            </div>
            <div className="bg-red-50 p-4 rounded-xl">
              <div className="text-2xl font-bold text-red-700">{result.summary.invalidCustomers}</div>
              <div className="text-xs text-red-600 font-medium">Invalid Customers</div>
            </div>
            <div className="bg-amber-50 p-4 rounded-xl">
              <div className="text-2xl font-bold text-amber-700">{result.summary.duplicateCustomers}</div>
              <div className="text-xs text-amber-600 font-medium">Duplicates</div>
            </div>
            <div className="bg-purple-50 p-4 rounded-xl">
              <div className="text-2xl font-bold text-purple-700">{result.summary.invalidPhones}</div>
              <div className="text-xs text-purple-600 font-medium">Invalid Phones</div>
            </div>
          </div>

          <div className="card overflow-hidden mb-6">
            <div className="px-5 py-4 border-b border-slate-100 font-semibold text-slate-900">
              Customer Master Preview
            </div>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer ID</th>
                    <th>Business Name</th>
                    <th>Contact Name</th>
                    <th>Original Phone</th>
                    <th>Normalized Phone</th>
                    <th>Status</th>
                    <th>Validation Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.customers.map((c, idx) => (
                    <tr key={idx}>
                      <td className="font-mono text-xs font-semibold text-slate-900">{c.customerId}</td>
                      <td className="font-semibold text-slate-900">{c.businessName}</td>
                      <td>{c.contactPerson || '-'}</td>
                      <td className="font-mono text-xs text-slate-600">{c.originalPhone || c.phoneInput || '-'}</td>
                      <td className="font-mono text-xs text-green-700 font-semibold">{c.normalizedPhone || '-'}</td>
                      <td>
                        <span className={`badge ${c.status === 'Active' ? 'badge-success' : 'badge-pending'}`}>
                          {c.status}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${c.isValid ? 'badge-success' : 'badge-failed'}`}>
                          {c.isValid ? 'Valid' : c.errors?.[0] || 'Invalid'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button onClick={() => setFile(null)} className="btn-secondary">Cancel</button>
            <button onClick={handleConfirm} disabled={confirming} className="btn-primary py-3 px-6">
              {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Confirm Import
            </button>
          </div>
        </>
      )}
    </div>
  );
}
