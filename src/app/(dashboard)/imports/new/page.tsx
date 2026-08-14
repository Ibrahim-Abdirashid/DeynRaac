'use client';

import { useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Upload, FileSpreadsheet, X, AlertCircle, CheckCircle2, Loader2,
  ChevronDown, ChevronRight, Users, FileText, DollarSign, AlertTriangle,
  Trash2, Plus, Search, ArrowRight, FolderUp,
} from 'lucide-react';

interface FileEntry {
  file: File;
  name: string;
  type: string;
  size: number;
  status: 'ready' | 'analyzing' | 'valid' | 'invalid' | 'unsupported';
  error?: string;
  rowCount?: number;
  customersDetected?: number;
}

interface InvoiceRow {
  fileIndex: number;
  fileName: string;
  rowNumber: number;
  source_fingerprint: string;
  customer_id: string;
  customer_name: string;
  original_phone: string;
  normalized_phone: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  invoice_amount: number;
  paid_amount: number;
  remaining_amount: number;
  source_balance: string;
  currency: string;
  status: string;
  isDuplicate: boolean;
  isValid: boolean;
  errors: string[];
  is_ledger_row: boolean;
}

interface CustomerGroup {
  key: string;
  externalId: string;
  sourceCustomerId: string;
  sourceCustomerName: string;
  sourceFileName: string;
  sourceFingerprint: string;
  name: string;
  originalPhone: string;
  normalizedPhone: string;
  currency: string;
  totalInvoiced: number;
  totalPaid: number;
  outstandingBalance: number;
  invoiceCount: number;
  overdueCount: number;
  validationStatus: string;
  invoices: InvoiceRow[];
  matchedCustomerId?: string;
  matchedCustomerExternalId?: string;
  matchMethod?: 'customer_id' | 'name' | 'saved_mapping' | 'manual' | 'none';
  unmatched?: boolean;
  matchIssue?: string;
  isLedgerStatement: boolean;
}

interface AnalysisResult {
  fileCount: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  customersDetected: number;
  invoicesDetected: number;
  customersWithBalance: number;
  totalOutstanding: number;
  unmatchedCount: number;
  files: MappingFileResult[];
  customers: CustomerGroup[];
  errors: Array<{ fileName: string; rowNumber: number; field: string; message: string }>;
  duplicates: Array<{ fileName: string; rowNumber: number; invoiceNumber: string }>;
}

interface MappingFileResult {
  fileIndex: number;
  fileName: string;
  status: string;
  rowCount: number;
  error?: string;
  headers?: string[];
  mapping?: Record<string, string>;
  headerRow?: number;
  skippedRows?: number;
  mappingRequired?: boolean;
}

interface ConfirmResult {
  customersCreated: number;
  customersUpdated?: number;
  invoicesCreated: number;
  totalOutstanding?: number;
}

interface CustomerOption {
  id: string;
  externalId: string;
  name: string;
  phone: string;
}

type PageState = 'upload' | 'analyzing' | 'preview' | 'confirming' | 'success';

const fmtCurrency = (n: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);

const fmtBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
};

const parseLedgerBalance = (value: string): number | null => {
  const original = String(value ?? '').trim();
  if (!original || /^[-–—]$/.test(original)) return null;
  const parenthesized = /^\(.*\)$/.test(original);
  const parsed = Number.parseFloat(original.replace(/[()]/g, '').replace(/[^0-9,.-]/g, '').replace(/,/g, ''));
  if (!Number.isFinite(parsed)) return null;
  return parenthesized ? -Math.abs(parsed) : parsed;
};

export default function ImportOdooPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [files, setFiles] = useState<FileEntry[]>([]);
  const [pageState, setPageState] = useState<PageState>('upload');
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [expandedCustomers, setExpandedCustomers] = useState<Set<string>>(new Set());
  const [confirmResult, setConfirmResult] = useState<ConfirmResult | null>(null);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [assigningGroupKey, setAssigningGroupKey] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerOptions, setCustomerOptions] = useState<CustomerOption[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // --------------------------------------------------
  // File Management
  // --------------------------------------------------
  const addFiles = useCallback((newFiles: FileList | File[]) => {
    const entries: FileEntry[] = Array.from(newFiles)
      .filter((f) => {
        const ext = f.name.split('.').pop()?.toLowerCase();
        return ['xlsx', 'xls', 'csv', 'pdf', 'json'].includes(ext ?? '');
      })
      .map((f) => ({
        file: f,
        name: f.name,
        type: f.name.split('.').pop()?.toLowerCase() ?? '',
        size: f.size,
        status: 'ready' as const,
      }));

    if (entries.length === 0) {
      setErrorMsg('Please select Odoo .xlsx, .xls, .csv, .pdf files or a DeynRaac manifest .json file.');
      return;
    }

    setFiles((prev) => [...prev, ...entries]);
    setErrorMsg('');
    setAnalysis(null);
    setPageState('upload');
  }, []);

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setAnalysis(null);
    setPageState('upload');
  };

  const clearAll = () => {
    setFiles([]);
    setAnalysis(null);
    setPageState('upload');
    setErrorMsg('');
    setExpandedCustomers(new Set());
  };

  const openCustomerAssignment = async (groupKey: string) => {
    setAssigningGroupKey(groupKey);
    setCustomerSearch('');
    setLoadingCustomers(true);
    try {
      const response = await fetch('/api/customers?limit=500', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load customers');
      setCustomerOptions(data.customers ?? []);
    } catch (error: unknown) {
      setErrorMsg(error instanceof Error ? error.message : 'Failed to load customers');
      setAssigningGroupKey(null);
    } finally {
      setLoadingCustomers(false);
    }
  };

  const assignStatementOwner = (customer: CustomerOption) => {
    if (!assigningGroupKey) return;
    const nextUnmatchedKey = analysis?.customers.find((group) => group.key !== assigningGroupKey && group.unmatched)?.key ?? null;
    setAnalysis((current) => {
      if (!current) return current;
      const assignedGroup = current.customers.find((group) => group.key === assigningGroupKey);
      const assignedRows = new Set(assignedGroup?.invoices.map((row) => `${row.fileIndex}:${row.rowNumber}`) ?? []);
      const customers = current.customers.map((group) => {
        if (group.key !== assigningGroupKey) return group;
        const invoices = group.invoices.map((row) => {
          const errors = row.errors.filter((message) =>
            message !== 'Customer name is required'
            && message !== 'Phone number is missing or invalid'
            && !(row.is_ledger_row && message === 'Paid amount must not be negative'));
          return {
            ...row,
            customer_id: customer.externalId,
            customer_name: customer.name,
            original_phone: customer.phone,
            normalized_phone: customer.phone,
            paid_amount: row.is_ledger_row ? Math.abs(row.paid_amount) : row.paid_amount,
            errors,
            isValid: errors.length === 0,
            status: errors.length === 0 ? 'new' : 'invalid',
          };
        });
        const validInvoices = invoices.filter((row) => row.isValid);
        const orderedValidInvoices = [...validInvoices].sort((left, right) =>
          left.fileIndex - right.fileIndex || left.rowNumber - right.rowNumber);
        const finalLedgerBalance = [...orderedValidInvoices]
          .reverse()
          .map((row) => parseLedgerBalance(row.source_balance))
          .find((balance) => balance !== null);
        return {
          ...group,
          externalId: customer.externalId,
          name: customer.name,
          originalPhone: customer.phone,
          normalizedPhone: customer.phone,
          invoices,
          totalInvoiced: validInvoices.reduce((sum, row) => sum + row.invoice_amount, 0),
          totalPaid: validInvoices.reduce((sum, row) => sum + row.paid_amount, 0),
          outstandingBalance: group.isLedgerStatement
            ? finalLedgerBalance ?? 0
            : validInvoices.reduce((sum, row) => sum + row.remaining_amount, 0),
          invoiceCount: validInvoices.length,
          validationStatus: invoices.every((row) => row.isValid) ? 'valid' : 'warning',
          matchedCustomerId: customer.id,
          matchedCustomerExternalId: customer.externalId,
          matchMethod: 'manual' as const,
          unmatched: false,
          matchIssue: undefined,
        };
      });
      const allRows = customers.flatMap((group) => group.invoices);
      const errors = current.errors.filter((error) => !assignedRows.has(`${current.files.find((file) => file.fileName === error.fileName)?.fileIndex ?? -1}:${error.rowNumber}`)
        || !['Customer name is required', 'Phone number is missing or invalid', 'Paid amount must not be negative'].includes(error.message));
      return {
        ...current,
        customers,
        errors,
        validRows: allRows.filter((row) => row.isValid).length,
        invalidRows: allRows.filter((row) => !row.isValid).length,
        invoicesDetected: allRows.filter((row) => row.isValid).length,
        customersWithBalance: customers.filter((group) => group.outstandingBalance !== 0).length,
        totalOutstanding: customers.reduce((sum, group) => sum + group.outstandingBalance, 0),
        unmatchedCount: customers.filter((group) => group.unmatched).length,
      };
    });
    setAssigningGroupKey(nextUnmatchedKey);
  };

  // Drag & Drop
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setIsDragOver(true); };
  const onDragLeave = () => setIsDragOver(false);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
  };

  // --------------------------------------------------
  // Analyze Files
  // --------------------------------------------------
  const analyzeFiles = async () => {
    if (files.length === 0) return;
    setPageState('analyzing');
    setErrorMsg('');

    // Mark all files as analyzing
    setFiles((prev) => prev.map((f) => ({ ...f, status: 'analyzing' as const })));

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append(f.type === 'json' ? 'manifests' : 'files', f.file));

      const res = await fetch('/api/import/odoo/analyze', { method: 'POST', body: formData });
      const json = await res.json();

      if (!res.ok) throw new Error(json.error || 'Analysis failed');

      const result: AnalysisResult = json.analysis;
      setAnalysis(result);

      // Update file statuses from analysis
      setFiles((prev) =>
        prev.map((f) => {
          if (f.type === 'json') return { ...f, status: 'valid' as const, rowCount: 0 };
          const reportIndex = prev.filter((candidate) => candidate.type !== 'json').findIndex((candidate) => candidate === f);
          const fileResult = result.files?.find((fr) => fr.fileIndex === reportIndex);
          return {
            ...f,
            status: fileResult?.status === 'unsupported' ? 'invalid' : 'valid',
            rowCount: fileResult?.rowCount ?? 0,
            customersDetected: result.customers?.filter((c) =>
              c.invoices.some((inv) => inv.fileIndex === reportIndex)
            ).length ?? 0,
            error: fileResult?.error,
          };
        })
      );

      setPageState('preview');
      const firstUnmatched = result.customers.find((customer) => customer.unmatched);
      if (firstUnmatched) void openCustomerAssignment(firstUnmatched.key);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to analyze files');
      setFiles((prev) => prev.map((f) => ({ ...f, status: 'ready' })));
      setPageState('upload');
    }
  };

  // --------------------------------------------------
  // Confirm Import
  // --------------------------------------------------
  const confirmImport = async () => {
    if (!analysis) return;
    setShowConfirmDialog(false);
    setPageState('confirming');

    try {
      if (analysis.customers.some((customer) => customer.unmatched || !customer.matchedCustomerId)) {
        setErrorMsg('Statement kasta customer-kiisa u dooro ka hor intaadan save-gareyn.');
        setPageState('preview');
        return;
      }
      const validCustomers = analysis.customers.filter((c) =>
        c.validationStatus !== 'invalid' && !c.unmatched && Boolean(c.matchedCustomerId));
      if (validCustomers.length === 0) {
        setErrorMsg('No exactly matched customers are available to import. Unmatched customers were excluded.');
        setPageState('preview');
        return;
      }

      const res = await fetch('/api/import/odoo/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customers: validCustomers,
          files: files.map((f) => ({
            fileName: f.name,
            fileType: f.type,
            fileSize: f.size,
            rowCount: f.rowCount ?? 0,
          })),
          summary: {
            fileCount: analysis.fileCount,
            totalRows: analysis.totalRows,
            validRows: analysis.validRows,
            invalidRows: analysis.invalidRows,
            duplicateRows: analysis.duplicateRows,
            customersDetected: analysis.customersDetected,
            invoicesDetected: analysis.invoicesDetected,
            totalOutstanding: analysis.totalOutstanding,
          },
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Import failed');

      setConfirmResult(json);
      setPageState('success');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import data');
      setPageState('preview');
    }
  };

  // --------------------------------------------------
  // Customer expand/collapse
  // --------------------------------------------------
  const toggleCustomer = (key: string) => {
    setExpandedCustomers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // ===================================================
  // RENDER
  // ===================================================
  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="page-title">Import Odoo Data</h1>
        <p className="page-subtitle">
          Upload customer accounting Excel files exported from Odoo
        </p>
      </div>

      {errorMsg && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-semibold text-red-700">Error</div>
            <div className="text-sm text-red-600">{errorMsg}</div>
          </div>
          <button onClick={() => setErrorMsg('')} className="ml-auto text-red-400 hover:text-red-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ===== SUCCESS STATE ===== */}
      {pageState === 'success' && confirmResult && (
        <div className="space-y-6">
          <div className="card p-8 text-center">
            <div className="w-16 h-16 bg-green-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Import Completed Successfully</h2>
            <p className="text-slate-500 mb-6">Your customer data has been saved to the database.</p>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-2xl mx-auto mb-8">
              <div className="bg-blue-50 rounded-xl p-4">
                <div className="text-2xl font-bold text-blue-700">{confirmResult.customersCreated + (confirmResult.customersUpdated || 0)}</div>
                <div className="text-xs text-blue-600 font-medium">Customers Imported</div>
              </div>
              <div className="bg-purple-50 rounded-xl p-4">
                <div className="text-2xl font-bold text-purple-700">{confirmResult.invoicesCreated}</div>
                <div className="text-xs text-purple-600 font-medium">Invoices Imported</div>
              </div>
              <div className="bg-red-50 rounded-xl p-4">
                <div className="text-2xl font-bold text-red-700">{fmtCurrency(confirmResult.totalOutstanding || 0)}</div>
                <div className="text-xs text-red-600 font-medium">Outstanding</div>
              </div>
              <div className="bg-green-50 rounded-xl p-4">
                <div className="text-2xl font-bold text-green-700">{analysis?.invalidRows || 0}</div>
                <div className="text-xs text-green-600 font-medium">Invalid Excluded</div>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3">
              <button onClick={() => router.push('/customers')} className="btn-primary">
                <Users className="w-4 h-4" /> View Customers
              </button>
              <button onClick={() => router.push('/outstanding-balances')} className="btn-secondary">
                <DollarSign className="w-4 h-4" /> Outstanding Balances
              </button>
              <button onClick={() => router.push('/statements')} className="btn-secondary">
                <FileText className="w-4 h-4" /> Generate Statements
              </button>
              <button onClick={() => router.push('/send-center')} className="btn-secondary">
                <ArrowRight className="w-4 h-4" /> Go to Send Center
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== UPLOAD & PREVIEW STATES ===== */}
      {pageState !== 'success' && (
        <>
          {/* Drag & Drop Zone */}
          <div
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={`card mb-6 border-2 border-dashed transition-all cursor-pointer ${
              isDragOver
                ? 'border-blue-500 bg-blue-50/50'
                : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50'
            }`}
            onClick={() => inputRef.current?.click()}
          >
            <div className="flex flex-col items-center justify-center py-12">
              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-4 ${
                isDragOver ? 'bg-blue-100' : 'bg-slate-100'
              }`}>
                <FolderUp className={`w-7 h-7 ${isDragOver ? 'text-blue-600' : 'text-slate-400'}`} />
              </div>
              <p className="text-base font-semibold text-slate-700 mb-1">
                {isDragOver ? 'Drop files here' : 'Drag & drop Excel files here'}
              </p>
              <p className="text-sm text-slate-400 mb-4">
                or click to browse • Odoo files and deynraac-manifest.json supported
              </p>
              <button
                onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
                className="btn-secondary text-sm"
              >
                <Upload className="w-4 h-4" /> Choose Files
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.pdf,.json"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Selected Files List */}
          {files.length > 0 && (
            <div className="card mb-6 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">
                  Selected Files <span className="text-slate-400 font-normal">({files.length})</span>
                </h3>
                <div className="flex gap-2">
                  <button onClick={() => inputRef.current?.click()} className="btn-ghost text-xs px-2 py-1">
                    <Plus className="w-3.5 h-3.5" /> Add More
                  </button>
                  <button onClick={clearAll} className="btn-ghost text-xs px-2 py-1 text-red-500 hover:text-red-700">
                    <Trash2 className="w-3.5 h-3.5" /> Clear All
                  </button>
                </div>
              </div>
              <div className="divide-y divide-slate-50">
                {files.map((f, i) => (
                  <div key={i} className="px-5 py-3 flex items-center gap-4">
                    <div className="w-9 h-9 rounded-lg bg-green-50 flex items-center justify-center flex-shrink-0">
                      <FileSpreadsheet className="w-4.5 h-4.5 text-green-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{f.name}</div>
                      <div className="text-xs text-slate-400 flex gap-3">
                        <span>{f.type.toUpperCase()}</span>
                        <span>{fmtBytes(f.size)}</span>
                        {f.rowCount !== undefined && <span>{f.rowCount} rows</span>}
                        {f.customersDetected !== undefined && f.customersDetected > 0 && (
                          <span>{f.customersDetected} customers</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {f.status === 'ready' && (
                        <span className="badge badge-pending">Ready</span>
                      )}
                      {f.status === 'analyzing' && (
                        <span className="badge badge-pending flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" /> Analyzing
                        </span>
                      )}
                      {f.status === 'valid' && (
                        <span className="badge badge-success flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Valid
                        </span>
                      )}
                      {(f.status === 'invalid' || f.status === 'unsupported') && (
                        <span className="badge badge-failed flex items-center gap-1" title={f.error}>
                          <AlertCircle className="w-3 h-3" /> {f.error ? 'Unsupported' : 'Invalid'}
                        </span>
                      )}
                      <button
                        onClick={() => removeFile(i)}
                        className="text-slate-300 hover:text-red-500 transition-colors p-1"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Analyze Button */}
              {pageState === 'upload' && (
                <div className="px-5 py-4 border-t border-slate-100 bg-slate-50">
                  <button onClick={analyzeFiles} className="btn-primary w-full py-3">
                    <Search className="w-4 h-4" /> Analyze Files
                  </button>
                </div>
              )}
              {pageState === 'analyzing' && (
                <div className="px-5 py-4 border-t border-slate-100 bg-slate-50">
                  <button disabled className="btn-primary w-full py-3 opacity-70 cursor-wait">
                    <Loader2 className="w-4 h-4 animate-spin" /> Analyzing {files.length} files...
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ===== ANALYSIS PREVIEW ===== */}
          {pageState === 'preview' && analysis && (
            <>
              {/* Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4 mb-6">
                <SummaryCard label="Files Analyzed" value={analysis.fileCount} color="blue" />
                <SummaryCard label="Total Rows" value={analysis.totalRows} color="slate" />
                <SummaryCard label="Valid Rows" value={analysis.validRows} color="green" />
                <SummaryCard label="Invalid Rows" value={analysis.invalidRows} color="red" />
                <SummaryCard label="Customers Detected" value={analysis.customersDetected} color="purple" />
                <SummaryCard label="Invoices Detected" value={analysis.invoicesDetected} color="indigo" />
                <SummaryCard label="Duplicate Invoices" value={analysis.duplicateRows} color="amber" />
                <SummaryCard label="Unmatched Customers" value={analysis.unmatchedCount ?? 0} color="orange" />
                <SummaryCard
                  label="Total Outstanding"
                  value={fmtCurrency(analysis.totalOutstanding)}
                  color="red"
                  isLarge
                />
              </div>

              {/* Unmatched Warning */}
              {(analysis.unmatchedCount ?? 0) > 0 && (
                <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-amber-700">{analysis.unmatchedCount} customer{analysis.unmatchedCount !== 1 ? 's' : ''} not matched to Customer Master</div>
                    <div className="text-xs text-amber-600 mt-0.5">Dooro “Assign Customer” si balance-ka iyo statement-ka loogu xiro Customer Number-ka saxda ah. Mapping-kan waa la keydinayaa upload-yada dambe.</div>
                  </div>
                </div>
              )}

              {/* Errors Table */}
              {analysis.errors.length > 0 && (
                <div className="card mb-6 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <h3 className="font-semibold text-slate-900">
                      Validation Errors <span className="text-slate-400 font-normal">({analysis.errors.length})</span>
                    </h3>
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <table className="data-table text-sm">
                      <thead>
                        <tr>
                          <th>File</th>
                          <th>Row</th>
                          <th>Issue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.errors.slice(0, 50).map((err, i) => (
                          <tr key={i}>
                            <td className="text-slate-500 text-xs">{err.fileName}</td>
                            <td className="text-slate-600">Row {err.rowNumber}</td>
                            <td className="text-red-600">{err.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Customer Preview Table */}
              <div className="card overflow-hidden mb-6">
                <div className="px-5 py-4 border-b border-slate-100">
                  <h3 className="font-semibold text-slate-900">
                    Customer Preview <span className="text-slate-400 font-normal">({analysis.customers.length})</span>
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 32 }}></th>
                        <th>Customer</th>
                        <th>Customer ID</th>
                        <th>Phone</th>
                        <th>Invoices</th>
                        <th className="text-right">Total Invoiced</th>
                        <th className="text-right">Total Paid</th>
                        <th className="text-right">Outstanding Balance</th>
                        <th>Currency</th>
                        <th>Match</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.customers.map((cg) => (
                        <CustomerRow
                          key={cg.key}
                          cg={cg}
                          isExpanded={expandedCustomers.has(cg.key)}
                          onToggle={() => toggleCustomer(cg.key)}
                          onAssign={() => openCustomerAssignment(cg.key)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Confirm / Cancel */}
              <div className="flex justify-end gap-3">
                <button onClick={clearAll} className="btn-secondary">
                  Cancel Import
                </button>
                <button onClick={() => setShowConfirmDialog(true)} className="btn-primary py-3 px-6">
                  <CheckCircle2 className="w-4 h-4" /> Confirm Import
                </button>
              </div>
            </>
          )}

          {/* Confirming State */}
          {pageState === 'confirming' && (
            <div className="card p-12 text-center">
              <Loader2 className="w-10 h-10 text-blue-500 animate-spin mx-auto mb-4" />
              <p className="text-lg font-semibold text-slate-700">Saving import data...</p>
              <p className="text-sm text-slate-400 mt-1">Creating customers and invoices</p>
            </div>
          )}

          {/* Confirm Dialog */}
          {showConfirmDialog && analysis && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="card max-w-lg w-full p-6">
                <h3 className="text-lg font-bold text-slate-900 mb-4">Confirm Import</h3>
                <div className="space-y-3 mb-6">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Customers being imported</span>
                    <span className="font-semibold text-slate-900">{analysis.customers.filter((customer) => !customer.unmatched && customer.matchedCustomerId).length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Invoices being imported</span>
                    <span className="font-semibold text-slate-900">{analysis.invoicesDetected}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Total outstanding amount</span>
                    <span className="font-semibold text-red-600">{fmtCurrency(analysis.totalOutstanding)}</span>
                  </div>
                  {analysis.invalidRows > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Invalid records excluded</span>
                      <span className="font-semibold text-amber-600">{analysis.invalidRows}</span>
                    </div>
                  )}
                  {analysis.duplicateRows > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Duplicate records detected</span>
                      <span className="font-semibold text-amber-600">{analysis.duplicateRows}</span>
                    </div>
                  )}
                </div>
                <div className="flex gap-3 justify-end">
                  <button onClick={() => setShowConfirmDialog(false)} className="btn-secondary">Cancel</button>
                  <button onClick={confirmImport} className="btn-primary">
                    <CheckCircle2 className="w-4 h-4" /> Confirm Import
                  </button>
                </div>
              </div>
            </div>
          )}

          {assigningGroupKey && analysis && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="card max-w-2xl w-full p-6">
                <h3 className="text-lg font-bold text-slate-900">Statement-kan yaa iska leh?</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Dooro customer number-ka iyo magaca saxda ah. Doorashadan waa la keydinayaa, upload-ka xigana si otomaatig ah ayaa loo match-gareynayaa.
                </p>
                <div className="mt-4 rounded-lg bg-blue-50 p-3 text-sm">
                  {(() => {
                    const source = analysis.customers.find((group) => group.key === assigningGroupKey);
                    return (
                      <div className="space-y-1">
                        <div><span className="font-semibold">File: </span>{source?.sourceFileName}</div>
                        <div>
                          <span className="font-semibold">Statement source: </span>
                          {source?.sourceCustomerId || 'Number ma leh'} — {source?.sourceCustomerName || 'Magac ma leh'}
                        </div>
                        <div className="flex gap-4 text-xs text-blue-700">
                          <span>{source?.invoices.length ?? 0} transaction rows</span>
                          <span>Balance: {fmtCurrency(source?.outstandingBalance ?? 0, source?.currency ?? 'USD')}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div className="relative mt-4">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    autoFocus
                    value={customerSearch}
                    onChange={(event) => setCustomerSearch(event.target.value)}
                    placeholder="Raadi Customer Number ama magaca..."
                    className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500"
                  />
                </div>
                <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  {loadingCustomers ? (
                    <div className="p-8 text-center text-sm text-slate-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading customers...</div>
                  ) : customerOptions
                      .filter((customer) => `${customer.externalId} ${customer.name} ${customer.phone}`.toLowerCase().includes(customerSearch.toLowerCase()))
                      .map((customer) => (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() => assignStatementOwner(customer)}
                          className="flex w-full items-center justify-between border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-blue-50"
                        >
                          <div><div className="font-semibold text-slate-900">{customer.name}</div><div className="text-xs text-slate-500">{customer.phone}</div></div>
                          <span className="rounded bg-slate-100 px-2 py-1 font-mono text-xs font-semibold">{customer.externalId}</span>
                        </button>
                      ))}
                </div>
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={() => setAssigningGroupKey(null)} className="btn-secondary">Cancel</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ======================================================
// Sub-Components
// ======================================================

function SummaryCard({ label, value, color, isLarge }: {
  label: string; value: string | number; color: string; isLarge?: boolean;
}) {
  const bgMap: Record<string, string> = {
    blue: 'bg-blue-50', green: 'bg-green-50', red: 'bg-red-50', purple: 'bg-purple-50',
    amber: 'bg-amber-50', indigo: 'bg-indigo-50', orange: 'bg-orange-50', slate: 'bg-slate-50',
  };
  const textMap: Record<string, string> = {
    blue: 'text-blue-700', green: 'text-green-700', red: 'text-red-700', purple: 'text-purple-700',
    amber: 'text-amber-700', indigo: 'text-indigo-700', orange: 'text-orange-700', slate: 'text-slate-700',
  };
  const subMap: Record<string, string> = {
    blue: 'text-blue-600', green: 'text-green-600', red: 'text-red-600', purple: 'text-purple-600',
    amber: 'text-amber-600', indigo: 'text-indigo-600', orange: 'text-orange-600', slate: 'text-slate-500',
  };

  return (
    <div className={`${bgMap[color] || 'bg-slate-50'} rounded-xl p-4 ${isLarge ? 'col-span-2 md:col-span-1' : ''}`}>
      <div className={`${isLarge ? 'text-xl' : 'text-2xl'} font-bold ${textMap[color] || 'text-slate-700'}`}>
        {value}
      </div>
      <div className={`text-xs font-medium mt-1 ${subMap[color] || 'text-slate-500'}`}>{label}</div>
    </div>
  );
}

function CustomerRow({ cg, isExpanded, onToggle, onAssign }: {
  cg: CustomerGroup; isExpanded: boolean; onToggle: () => void; onAssign: () => void;
}) {
  const statusBadge = cg.validationStatus === 'valid'
    ? 'badge-success'
    : cg.validationStatus === 'warning'
    ? 'badge-pending'
    : 'badge-failed';

  const matchLabel = cg.unmatched
    ? <span className="badge badge-failed text-[10px]">⚠ Not Matched</span>
    : cg.matchMethod === 'customer_id'
    ? <span className="badge badge-success text-[10px]">ID + Exact Name</span>
    : cg.matchMethod === 'name'
    ? <span className="badge badge-success text-[10px]">Exact Name Match</span>
    : cg.matchMethod === 'saved_mapping'
    ? <span className="badge badge-success text-[10px]">Saved Owner</span>
    : cg.matchMethod === 'manual'
    ? <span className="badge badge-success text-[10px]">Owner Selected</span>
    : <span className="badge badge-pending text-[10px]">—</span>;

  return (
    <>
      <tr
        className={`cursor-pointer hover:bg-slate-50 transition-colors ${cg.unmatched ? 'bg-amber-50/40' : ''}`}
        onClick={onToggle}
      >
        <td className="text-center">
          {isExpanded ? (
            <ChevronDown className="w-4 h-4 text-slate-400 inline" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400 inline" />
          )}
        </td>
        <td>
          <div className="font-semibold text-slate-900">{cg.name}</div>
          {cg.unmatched && (
            <div className="text-[10px] text-amber-600 mt-0.5" title={cg.matchIssue}>Unmatched Customer</div>
          )}
          {cg.matchedCustomerExternalId && (
            <div className="text-[10px] text-slate-400 mt-0.5">→ {cg.matchedCustomerExternalId}</div>
          )}
        </td>
        <td className="text-xs text-slate-500">{cg.externalId}</td>
        <td>
          <div className="text-sm text-slate-600">{cg.normalizedPhone}</div>
          {cg.originalPhone && cg.originalPhone !== cg.normalizedPhone && (
            <div className="text-xs text-slate-400">was: {cg.originalPhone}</div>
          )}
        </td>
        <td>
          <span className="badge badge-pending">{cg.invoiceCount} invoices</span>
        </td>
        <td className="text-right font-medium text-slate-700">
          {fmtCurrency(cg.totalInvoiced, cg.currency)}
        </td>
        <td className="text-right text-green-600">
          {fmtCurrency(cg.totalPaid, cg.currency)}
        </td>
        <td className="text-right font-semibold text-red-600">
          {fmtCurrency(cg.outstandingBalance, cg.currency)}
        </td>
        <td className="text-xs text-slate-500">{cg.currency}</td>
        <td>
          {matchLabel}
          {cg.unmatched && (
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); onAssign(); }}
              className="mt-1 block text-xs font-semibold text-blue-600 hover:text-blue-800"
            >
              Assign Customer
            </button>
          )}
        </td>
        <td>
          <span className={`badge ${statusBadge}`}>
            {cg.validationStatus === 'valid' ? 'Valid' : cg.validationStatus === 'warning' ? 'Warning' : 'Invalid'}
          </span>
        </td>
      </tr>
      {isExpanded && cg.invoices.map((inv, idx) => (
        <tr key={`${cg.key}-inv-${idx}`} className="bg-slate-50/60">
          <td></td>
          <td className="text-xs text-slate-400" colSpan={2}>
            ↳ {inv.invoice_number}
          </td>
          <td className="text-xs text-slate-400">{inv.invoice_date}</td>
          <td className="text-xs text-slate-400">{inv.due_date}</td>
          <td className="text-right text-xs text-slate-600">{fmtCurrency(inv.invoice_amount, inv.currency)}</td>
          <td className="text-right text-xs text-green-600">{fmtCurrency(inv.paid_amount, inv.currency)}</td>
          <td className="text-right text-xs text-red-600 font-medium">{fmtCurrency(inv.remaining_amount, inv.currency)}</td>
          <td className="text-xs text-slate-400">{inv.currency}</td>
          <td></td>
          <td>
            {inv.isValid ? (
              <span className="badge badge-success text-[10px]">Valid</span>
            ) : (
              <span className="badge badge-failed text-[10px]" title={inv.errors.join(', ')}>
                {inv.errors[0] || 'Invalid'}
              </span>
            )}
          </td>
        </tr>
      ))}
    </>
  );
}
