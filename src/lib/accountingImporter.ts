import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { createHash } from 'node:crypto';
import { analyzeFlexibleTable, preprocessOpenXmlBuffer, type ColumnMapping } from './flexibleImport';
export { preprocessOpenXmlBuffer } from './flexibleImport';

export interface RawInvoiceRow {
  fileIndex: number;
  fileName: string;
  rowNumber: number;
  source_fingerprint?: string;
  customer_id?: string;
  customer_name?: string;
  phone?: string;
  invoice_number?: string;
  invoice_date?: string;
  due_date?: string;
  invoice_amount?: number;
  paid_amount?: number;
  remaining_amount?: number;
  account?: string;
  description?: string;
  debit?: string | number;
  credit?: string | number;
  source_date?: string;
  source_account?: string;
  source_document?: string;
  source_description?: string;
  source_debit?: string;
  source_credit?: string;
  source_balance?: string;
  currency?: string;
  [key: string]: any;
}

export interface ValidatedInvoiceRow {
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
  currency: string;
  payment_date?: string;
  payment_reference?: string;
  payment_method?: string;
  source_date: string;
  source_account: string;
  source_document: string;
  source_description: string;
  source_debit: string;
  source_credit: string;
  source_balance: string;
  is_ledger_row: boolean;
  status: 'new' | 'existing' | 'duplicate' | 'invalid' | 'changed';
  isDuplicate: boolean;
  isValid: boolean;
  errors: string[];
}

export interface CustomerGroup {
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
  validationStatus: 'valid' | 'invalid' | 'warning';
  invoices: ValidatedInvoiceRow[];
  // Matching result against existing customer master
  matchedCustomerId?: string;   // DB id of matched customer
  matchedCustomerExternalId?: string; // externalId (CUST-0001) of matched customer
  matchMethod?: 'customer_id' | 'name' | 'saved_mapping' | 'manual' | 'none';
  unmatched?: boolean; // true when no existing customer found
  matchIssue?: string;
  isLedgerStatement: boolean;
}

// Company-scoped customer master records used for strict ID/name matching.
export interface ExistingCustomerRecord {
  id: string;          // DB primary key
  externalId: string;  // CUST-0001 etc.; may be empty for legacy records
  name: string;
  phone: string;       // normalized phone
}

export interface FileAnalysisResult {
  fileIndex: number;
  fileName: string;
  fileType: string;
  fileSize: number;
  rowCount: number;
  status: 'ready' | 'valid' | 'invalid' | 'unsupported';
  error?: string;
  rows: RawInvoiceRow[];
  headers?: string[];
  mapping?: ColumnMapping;
  headerRow?: number;
  skippedRows?: number;
  mappingRequired?: boolean;
}

export interface BatchAnalysisResult {
  fileCount: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  customersDetected: number;
  invoicesDetected: number;
  customersWithBalance: number;
  totalOutstanding: number;
  files: FileAnalysisResult[];
  customers: CustomerGroup[];
  allRows: ValidatedInvoiceRow[];
  errors: Array<{ fileName: string; rowNumber: number; field: string; message: string }>;
  duplicates: Array<{ fileName: string; rowNumber: number; invoiceNumber: string }>;
}

// ----------------------------------------------------
// Phone Normalization
// ----------------------------------------------------
export function normalizePhone(rawPhone: string | number | null | undefined): {
  originalPhone: string;
  normalizedPhone: string;
  isValid: boolean;
} {
  if (rawPhone === null || rawPhone === undefined) {
    return { originalPhone: '', normalizedPhone: '', isValid: false };
  }

  let str = String(rawPhone).trim();

  // If numeric from Excel without leading zero e.g. 634924649, 906440494, 672043648
  if (/^[697]\d{8}$/.test(str) || /^[697]\d{7}$/.test(str)) {
    str = '0' + str;
  }

  const digitsOnly = str.replace(/[^\d+]/g, '');

  if (!digitsOnly || digitsOnly.length < 7) {
    return { originalPhone: str, normalizedPhone: '', isValid: false };
  }

  // Already international +252...
  if (digitsOnly.startsWith('+252') && digitsOnly.length >= 12) {
    return { originalPhone: str, normalizedPhone: digitsOnly, isValid: true };
  }

  // Starting with 252...
  if (digitsOnly.startsWith('252') && digitsOnly.length >= 11) {
    return { originalPhone: str, normalizedPhone: `+${digitsOnly}`, isValid: true };
  }

  // Local Somalia format e.g. 0634924649, 0906440494, 0672043648, 061..., 068...
  if (digitsOnly.startsWith('0') && digitsOnly.length >= 9) {
    const withoutZero = digitsOnly.substring(1);
    return { originalPhone: str, normalizedPhone: `+252${withoutZero}`, isValid: true };
  }

  // Local Somalia format without leading 0 e.g. 634924649, 906440494
  if ((digitsOnly.startsWith('6') || digitsOnly.startsWith('9') || digitsOnly.startsWith('7')) && digitsOnly.length >= 8) {
    return { originalPhone: str, normalizedPhone: `+252${digitsOnly}`, isValid: true };
  }

  // Generic fallback if standard 10+ digits
  const cleaned = digitsOnly.startsWith('+') ? digitsOnly : `+${digitsOnly}`;
  return { originalPhone: str, normalizedPhone: cleaned, isValid: cleaned.length >= 8 };
}

// ----------------------------------------------------
// Column Header Normalization Layer
// ----------------------------------------------------
export const HEADER_ALIASES: Record<string, string[]> = {
  customer_id: [
    'customer_id', 'customer id', 'partner_id', 'partner id', 'customer code',
    'partner code', 'customer no', 'customer_no', 'cust id', 'partner_ref', 'id', 'code'
  ],
  customer_name: [
    'customer_name', 'customer name', 'customer', 'partner', 'partner name',
    'name', 'account name', 'business name', 'client', 'client name', 'company', 'customer_full_name'
  ],
  phone: [
    'phone', 'phone number', 'mobile', 'mobile number', 'whatsapp', 'tel',
    'contact', 'telephone', 'phone_no', 'whatsapp_number', 'mobile_no'
  ],
  invoice_number: [
    'invoice_number', 'invoice number', 'invoice', 'document number', 'invoice no',
    'ref', 'number', 'doc#', 'doc', 'doc no', 'doc_no', 'reference', 'inv_no', 'inv_number', 'invoice_id', 'document'
  ],
  account: ['acc', 'account', 'account code', 'acc code', 'ledger account'],
  description: ['description', 'details', 'narration', 'memo', 'label'],
  debit: ['debit', 'debit amount', 'dr'],
  credit: ['credit', 'credit amount', 'cr'],
  invoice_date: [
    'invoice_date', 'invoice date', 'date', 'bill date', 'posting date', 'doc date', 'issue_date'
  ],
  due_date: [
    'due_date', 'due date', 'payment due date', 'expiration date', 'expiry date', 'payment_date'
  ],
  invoice_amount: [
    'invoice_amount', 'invoice amount', 'total', 'total amount', 'amount',
    'subtotal', 'gross amount', 'original amount', 'inv_amount', 'total_invoiced', 'invoiced'
  ],
  paid_amount: [
    'paid_amount', 'paid amount', 'paid', 'payment', 'amount paid', 'total paid', 'paid_total'
  ],
  remaining_amount: [
    'remaining_amount', 'remaining amount', 'balance', 'amount due', 'residual',
    'unpaid amount', 'due amount', 'remaining balance', 'residual amount', 'outstanding', 'amount_residual'
  ],
  currency: [
    'currency', 'curr', 'moneda', 'currency_id', 'curr_code'
  ],
  payment_date: [
    'payment date', 'payment_date', 'date paid', 'paid date', 'last payment date'
  ],
  payment_reference: [
    'payment reference', 'payment_reference', 'payment ref', 'receipt', 'receipt number'
  ],
  payment_method: [
    'payment method', 'payment_method', 'method', 'payment type'
  ],
};

export function normalizeHeaderKey(rawHeader: string): string {
  const clean = rawHeader.trim().toLowerCase().replace(/[_\s]+/g, ' ');
  for (const [standardKey, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(clean)) {
      return standardKey;
    }
  }
  return clean.replace(/\s+/g, '_');
}

export function normalizeCustomerHeaderKey(rawHeader: string): string {
  const clean = rawHeader.trim().toLowerCase().replace(/[_\s]+/g, '_');
  if (['customer_id', 'customerid', 'cust_id', 'id', 'code', 'external_id', 'externalid'].includes(clean)) {
    return 'customer_id';
  }
  if (['business_name', 'businessname', 'customer_name', 'customername', 'name', 'business', 'company', 'pharmacy', 'clinic'].includes(clean)) {
    return 'business_name';
  }
  if (['contact_name', 'contactname', 'contact_person', 'contactperson', 'contact', 'person', 'representative'].includes(clean)) {
    return 'contact_name';
  }
  if (['phone', 'phone_number', 'phonenumber', 'mobile', 'whatsapp', 'tel', 'telephone', 'phone_no'].includes(clean)) {
    return 'phone';
  }
  if (['status', 'state', 'active'].includes(clean)) {
    return 'status';
  }
  if (['email', 'e_mail'].includes(clean)) return 'email';
  if (['address', 'street'].includes(clean)) return 'address';
  if (['city', 'town', 'location'].includes(clean)) return 'city';
  if (['payment_terms', 'terms'].includes(clean)) return 'payment_terms';
  if (['credit_limit', 'credit'].includes(clean)) return 'credit_limit';
  return clean;
}

// ----------------------------------------------------
// File Parsers: Excel & CSV
// ----------------------------------------------------
export async function parseSingleFile(
  buffer: Buffer,
  fileName: string,
  fileIndex: number,
  mapping: ColumnMapping = {},
): Promise<FileAnalysisResult> {
  const fileExt = fileName.substring(fileName.lastIndexOf('.')).toLowerCase();
  const fileSize = buffer.length;

  let rows: RawInvoiceRow[] = [];

  try {
    if (!['.csv', '.xlsx', '.xls', '.pdf'].includes(fileExt)) {
      return {
        fileIndex,
        fileName,
        fileType: fileExt,
        fileSize,
        rowCount: 0,
        status: 'unsupported',
        error: `Unsupported file extension: ${fileExt}. Allowed formats: .xlsx, .xls, .csv, .pdf`,
        rows: [],
      };
    }

    const flexible = await analyzeFlexibleTable(buffer, fileName, HEADER_ALIASES, mapping);
    rows = mapRawObjectsToRows(flexible.rows, fileName, fileIndex);
    const sourceFingerprint = createHash('sha256').update(buffer).digest('hex');
    rows.forEach((row) => { row.source_fingerprint = sourceFingerprint; });
    const requiredMapping = ['customer_name', 'phone', 'remaining_amount'];
    const mappingRequired = requiredMapping.some((field) => !flexible.mapping[field]);

    return {
      fileIndex,
      fileName,
      fileType: fileExt,
      fileSize,
      rowCount: rows.length,
      status: 'ready',
      rows,
      headers: flexible.headers,
      mapping: flexible.mapping,
      headerRow: flexible.headerRow,
      skippedRows: flexible.skippedRows,
      mappingRequired,
    };
  } catch (err: any) {
    return {
      fileIndex,
      fileName,
      fileType: fileExt,
      fileSize,
      rowCount: 0,
      status: 'unsupported',
      error: `Failed to parse Excel/CSV layout: ${err.message}`,
      rows: [],
    };
  }
}

function parseCsvBuffer(buffer: Buffer, fileName: string, fileIndex: number): RawInvoiceRow[] {
  const content = buffer.toString('utf-8');
  const parsed = Papa.parse<Record<string, any>>(content, {
    header: true,
    skipEmptyLines: 'greedy',
  });

  if (!parsed.data || parsed.data.length === 0) return [];

  return mapRawObjectsToRows(parsed.data, fileName, fileIndex);
}

async function parseExcelBuffer(buffer: Buffer, fileName: string, fileIndex: number): Promise<RawInvoiceRow[]> {
  const workbook = new ExcelJS.Workbook();
  const cleanedBuffer = await preprocessOpenXmlBuffer(buffer);
  await workbook.xlsx.load(cleanedBuffer as any);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error('No worksheet found in Excel file');

  const rawRows: Record<string, any>[] = [];
  let headerRowIndex = -1;
  let headers: string[] = [];

  // Odoo Statement Metadata
  let metadataCustomerName = '';
  let metadataPhone = '';
  let metadataCustomerId = '';

  // Scan first 15 rows for headers or metadata
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber > 25 && headerRowIndex === -1) return;

    const cellValues: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      let val = cell.value;
      if (val && typeof val === 'object') {
        if ('result' in val) val = (val as any).result;
        else if ('text' in val) val = (val as any).text;
      }
      if (val instanceof Date) {
        val = val.toISOString().split('T')[0];
      }
      cellValues[colNumber - 1] = String(val ?? '').trim();
    });

    const joinedRow = cellValues.join(' ').toLowerCase();

    // Check statement metadata e.g. "Customer: Ibrahim Abdirashid", "Phone: 0634924649"
    if (headerRowIndex === -1) {
      for (const val of cellValues) {
        if (!val) continue;
        if (/customer\s*:\s*(.+)/i.test(val)) {
          metadataCustomerName = val.replace(/customer\s*:\s*/i, '').trim();
        }
        if (/phone\s*:\s*(.+)/i.test(val) || /mobile\s*:\s*(.+)/i.test(val)) {
          metadataPhone = val.replace(/(phone|mobile)\s*:\s*/i, '').trim();
        }
        if (/customer\s*id\s*:\s*(.+)/i.test(val)) {
          metadataCustomerId = val.replace(/customer\s*id\s*:\s*/i, '').trim();
        }
      }

      // Check if this row looks like a header row (contains invoice or customer or date or balance)
      const matchesHeaderCount = cellValues.filter((c) => {
        const key = normalizeHeaderKey(c);
        return ['invoice_number', 'invoice_date', 'remaining_amount', 'invoice_amount', 'customer_name', 'phone'].includes(key);
      }).length;

      if (matchesHeaderCount >= 2 || (joinedRow.includes('invoice') && (joinedRow.includes('date') || joinedRow.includes('balance') || joinedRow.includes('amount')))) {
        headerRowIndex = rowNumber;
        headers = cellValues.map((c) => c ? normalizeHeaderKey(c) : '');
        return;
      }
    }

    if (headerRowIndex !== -1 && rowNumber > headerRowIndex) {
      const obj: Record<string, any> = {};
      let hasData = false;

      headers.forEach((header, colIdx) => {
        if (!header) return;
        const rawVal = cellValues[colIdx];
        if (rawVal !== undefined && rawVal !== '') {
          hasData = true;
          obj[header] = rawVal;
        }
      });

      if (hasData) {
        if (metadataCustomerName && !obj['customer_name']) obj['customer_name'] = metadataCustomerName;
        if (metadataPhone && !obj['phone']) obj['phone'] = metadataPhone;
        if (metadataCustomerId && !obj['customer_id']) obj['customer_id'] = metadataCustomerId;

        rawRows.push(obj);
      }
    }
  });

  return mapRawObjectsToRows(rawRows, fileName, fileIndex);
}

function mapRawObjectsToRows(rawObjects: Record<string, any>[], fileName: string, fileIndex: number): RawInvoiceRow[] {
  const result: RawInvoiceRow[] = [];

  rawObjects.forEach((raw, idx) => {
    const rowObj: RawInvoiceRow = {
      fileIndex,
      fileName,
      rowNumber: idx + 2,
    };

    // Normalize keys
    for (const [key, val] of Object.entries(raw)) {
      const normalizedKey = normalizeHeaderKey(key);
      rowObj[normalizedKey] = val;
    }

    // Preserve the source ledger cells before any numeric/date normalization.
    rowObj.source_date = String(rowObj.invoice_date ?? '');
    rowObj.source_account = String(rowObj.account ?? '');
    rowObj.source_document = String(rowObj.invoice_number ?? '');
    rowObj.source_description = String(rowObj.description ?? '');
    rowObj.source_debit = String(rowObj.debit ?? rowObj.invoice_amount ?? '');
    rowObj.source_credit = String(rowObj.credit ?? rowObj.paid_amount ?? '');
    rowObj.source_balance = String(rowObj.remaining_amount ?? '');

    // Coerce numeric values
    for (const field of ['invoice_amount', 'paid_amount', 'remaining_amount']) {
      if (rowObj[field] !== undefined && rowObj[field] !== null && rowObj[field] !== '') {
        const num = parseFloat(String(rowObj[field]).replace(/,/g, '').replace(/[$€£]/g, ''));
        rowObj[field] = isNaN(num) ? 0 : num;
      }
    }

    // If remaining_amount missing but invoice_amount & paid_amount present
    if (rowObj.remaining_amount === undefined && rowObj.invoice_amount !== undefined) {
      const paid = rowObj.paid_amount ?? 0;
      rowObj.remaining_amount = Math.max(0, rowObj.invoice_amount - paid);
    }

    // Default paid_amount if remaining_amount and invoice_amount present
    if (rowObj.paid_amount === undefined && rowObj.invoice_amount !== undefined && rowObj.remaining_amount !== undefined) {
      rowObj.paid_amount = Math.max(0, rowObj.invoice_amount - rowObj.remaining_amount);
    }

    result.push(rowObj);
  });

  return result;
}

// ----------------------------------------------------
// Validation & Customer Grouping Engine
// ----------------------------------------------------
/**
 * Strict customer matching:
 * 1. The imported name must exactly equal one database customer name.
 * 2. If an external customer ID is supplied, it must identify that same row.
 * Phone numbers are never identity keys.
 */
export function matchToExistingCustomer(
  customerId: string,
  customerName: string,
  existingCustomers: ExistingCustomerRecord[]
): { match: ExistingCustomerRecord | null; method: 'customer_id' | 'name' | 'none'; issue?: string } {
  if (!existingCustomers || existingCustomers.length === 0) {
    return { match: null, method: 'none', issue: 'No customer master records are available' };
  }

  if (!customerName) return { match: null, method: 'none', issue: 'Customer name is missing' };
  const exactNameMatches = existingCustomers.filter((customer) => customer.name === customerName);
  if (exactNameMatches.length === 0) {
    return { match: null, method: 'none', issue: `No exact customer name match for "${customerName}"` };
  }
  if (exactNameMatches.length > 1) {
    return { match: null, method: 'none', issue: `Customer name "${customerName}" is not unique in the customer master` };
  }

  const exactNameMatch = exactNameMatches[0];
  if (customerId) {
    const idMatch = existingCustomers.find((customer) => customer.id === customerId || customer.externalId === customerId);
    if (!idMatch) return { match: null, method: 'none', issue: `Customer ID "${customerId}" was not found` };
    if (idMatch.id !== exactNameMatch.id) {
      return { match: null, method: 'none', issue: `Customer ID "${customerId}" does not belong to exact name "${customerName}"` };
    }
    return { match: exactNameMatch, method: 'customer_id' };
  }

  return { match: exactNameMatch, method: 'name' };
}

export function validateAndGroupBatch(
  fileResults: FileAnalysisResult[],
  existingInvoicesInDb: Set<string> = new Set(),
  existingCustomers: ExistingCustomerRecord[] = []
): BatchAnalysisResult {
  const allRows: ValidatedInvoiceRow[] = [];
  const errors: BatchAnalysisResult['errors'] = [];
  const duplicates: BatchAnalysisResult['duplicates'] = [];
  const seenInBatch = new Set<string>();

  for (const fileRes of fileResults) {
    if (fileRes.status === 'unsupported' || !fileRes.rows) continue;

    for (const raw of fileRes.rows) {
      const rowErrors: string[] = [];

      const customerName = String(raw.customer_name ?? '').trim();
      const phoneInput = raw.phone;
      const invoiceNumber = String(raw.invoice_number ?? raw.invoice ?? '').trim();
      const customerId = String(raw.customer_id ?? '').trim();

      const phoneResult = normalizePhone(phoneInput);
      const isLedgerRow = raw.debit !== undefined || raw.credit !== undefined
        || raw.account !== undefined || raw.description !== undefined;
      const debitResult = parseAccountingAmount(raw.invoice_amount ?? raw.debit, true);
      const creditResult = parseAccountingAmount(raw.paid_amount ?? raw.credit, true);
      const parsedBalance = parseAccountingAmount(
        raw.remaining_amount ?? (debitResult.value - creditResult.value),
        raw.remaining_amount === undefined,
      );
      // A Partner Ledger may omit Balance on transaction/detail rows. Keep
      // that row and later use the last explicitly numeric running balance.
      const balanceResult = isLedgerRow && !parsedBalance.isValid
        ? { value: 0, isValid: true }
        : parsedBalance;
      const invoiceAmount = debitResult.value;
      const paidAmount = creditResult.value;
      const remainingAmount = balanceResult.value;
      const currency = String(raw.currency ?? 'USD').trim().toUpperCase();

      // Date parsing
      const invoiceDate = parseDateString(raw.invoice_date);
      const dueDate = parseDateString(raw.due_date ?? raw.invoice_date);

      // Validation Checks
      if (!customerName) rowErrors.push('Customer name is required');
      if (!phoneResult.isValid && !customerId) rowErrors.push('Phone number is missing or invalid');
      if (!invoiceNumber) rowErrors.push('Invoice number is required');
      if (!debitResult.isValid || invoiceAmount < 0) rowErrors.push('Debit/Invoice amount must be numeric and non-negative');
      if (!creditResult.isValid) rowErrors.push('Credit/Paid amount must be numeric');
      if (!isLedgerRow && paidAmount < 0) rowErrors.push('Paid amount must not be negative');
      if (!balanceResult.isValid) rowErrors.push('Balance must be numeric');

      // Duplicate Check
      let isDuplicate = false;
      let status: ValidatedInvoiceRow['status'] = 'new';

      if (invoiceNumber) {
        if (seenInBatch.has(invoiceNumber)) {
          isDuplicate = true;
          status = 'duplicate';
          duplicates.push({ fileName: raw.fileName, rowNumber: raw.rowNumber, invoiceNumber });
          rowErrors.push(`Duplicate invoice number ${invoiceNumber} in import batch`);
        } else if (existingInvoicesInDb.has(invoiceNumber)) {
          isDuplicate = true;
          status = 'existing';
          duplicates.push({ fileName: raw.fileName, rowNumber: raw.rowNumber, invoiceNumber });
          rowErrors.push(`Invoice ${invoiceNumber} already exists in database`);
        }
        seenInBatch.add(invoiceNumber);
      }

      const isValid = rowErrors.length === 0;

      if (!isValid) {
        status = 'invalid';
        rowErrors.forEach((msg) => {
          errors.push({
            fileName: raw.fileName,
            rowNumber: raw.rowNumber,
            field: 'validation',
            message: msg,
          });
        });
      }

      allRows.push({
        fileIndex: raw.fileIndex,
        fileName: raw.fileName,
        rowNumber: raw.rowNumber,
        source_fingerprint: String(raw.source_fingerprint ?? ''),
        customer_id: customerId,
        customer_name: customerName,
        original_phone: phoneResult.originalPhone,
        normalized_phone: phoneResult.normalizedPhone,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        due_date: dueDate,
        invoice_amount: invoiceAmount,
        paid_amount: isLedgerRow ? Math.abs(paidAmount) : paidAmount,
        remaining_amount: remainingAmount,
        currency: currency || 'USD',
        payment_date: raw.payment_date ? parseDateString(raw.payment_date) : undefined,
        payment_reference: raw.payment_reference ? String(raw.payment_reference).trim() : undefined,
        payment_method: raw.payment_method ? String(raw.payment_method).trim() : undefined,
        source_date: String(raw.source_date ?? raw.invoice_date ?? ''),
        source_account: String(raw.source_account ?? raw.account ?? ''),
        source_document: String(raw.source_document ?? raw.invoice_number ?? ''),
        source_description: String(raw.source_description ?? raw.description ?? ''),
        source_debit: String(raw.source_debit ?? raw.debit ?? raw.invoice_amount ?? ''),
        source_credit: String(raw.source_credit ?? raw.credit ?? raw.paid_amount ?? ''),
        source_balance: String(raw.source_balance ?? raw.remaining_amount ?? ''),
        is_ledger_row: isLedgerRow,
        status,
        isDuplicate,
        isValid,
        errors: rowErrors,
      });
    }
  }

  // ----------------------------------------------------
  // Customer Grouping with strict database binding
  // ----------------------------------------------------
  const customerMap = new Map<string, CustomerGroup>();

  // First pass: include ALL rows (valid AND invalid) for grouping
  // Only group valid rows for financial totals; show invalid separately
  for (const row of allRows) {
    const { match, method, issue } = matchToExistingCustomer(row.customer_id, row.customer_name, existingCustomers);
    const sourceIdentity = row.customer_id || row.customer_name;
    // A collection of statement PDFs often has no embedded customer metadata.
    // Never merge those anonymous files into one customer group: each uploaded
    // file needs an independent owner selection.
    const groupKey = match
      ? `CUSTOMER::${match.id}`
      : sourceIdentity
        ? `UNMATCHED::${row.fileIndex}::${sourceIdentity}`
        : `UNMATCHED_FILE::${row.fileIndex}`;

    if (!customerMap.has(groupKey)) {
      customerMap.set(groupKey, {
        key: groupKey,
        externalId: match?.externalId || row.customer_id || `CUST-${row.normalized_phone.slice(-4)}`,
        sourceCustomerId: row.customer_id,
        sourceCustomerName: row.customer_name,
        sourceFileName: row.fileName,
        sourceFingerprint: row.source_fingerprint,
        name: match?.name || row.customer_name,
        originalPhone: row.original_phone,
        normalizedPhone: match?.phone || row.normalized_phone,
        currency: row.currency || 'USD',
        totalInvoiced: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        invoiceCount: 0,
        overdueCount: 0,
        validationStatus: row.isValid ? 'valid' : 'warning',
        invoices: [],
        matchedCustomerId: match?.id,
        matchedCustomerExternalId: match?.externalId,
        matchMethod: method,
        unmatched: !match,
        matchIssue: issue,
        isLedgerStatement: row.is_ledger_row,
      });
    }

    const group = customerMap.get(groupKey)!;
    group.invoices.push(row);
    group.isLedgerStatement ||= row.is_ledger_row;

    // Only add to financial totals if the row is valid
    if (row.isValid) {
      group.totalInvoiced += row.invoice_amount;
      group.totalPaid += row.paid_amount;
      group.outstandingBalance += row.remaining_amount;
      group.invoiceCount += 1;

      // Overdue check
      if (row.due_date && new Date(row.due_date) < new Date() && row.remaining_amount > 0) {
        group.overdueCount += 1;
      }
    }

    // Flag group as unmatched / warning
    if (group.unmatched) group.validationStatus = 'warning';
    if (!row.isValid) {
      group.validationStatus = group.unmatched ? 'warning' : 'invalid';
    }
  }

  const customers = Array.from(customerMap.values());
  for (const customer of customers) {
    if (!customer.isLedgerStatement) continue;
    const validLedgerRows = customer.invoices
      .filter((row) => row.isValid && parseAccountingAmount(row.source_balance, false).isValid)
      .sort((left, right) => left.fileIndex - right.fileIndex || left.rowNumber - right.rowNumber);
    const finalLedgerRow = validLedgerRows.at(-1);
    customer.outstandingBalance = finalLedgerRow
      ? parseAccountingAmount(finalLedgerRow.source_balance, false).value
      : 0;
  }
  const validRowsCount = allRows.filter((r) => r.isValid).length;
  const invalidRowsCount = allRows.filter((r) => !r.isValid).length;
  const customersWithBalance = customers.filter((c) => c.outstandingBalance > 0).length;
  const totalOutstanding = customers.reduce((sum, c) => sum + c.outstandingBalance, 0);

  return {
    fileCount: fileResults.length,
    totalRows: allRows.length,
    validRows: validRowsCount,
    invalidRows: invalidRowsCount,
    duplicateRows: duplicates.length,
    customersDetected: customers.length,
    invoicesDetected: validRowsCount,
    customersWithBalance,
    totalOutstanding,
    files: fileResults,
    customers,
    allRows,
    errors,
    duplicates,
  };
}

function parseAccountingAmount(
  rawValue: unknown,
  blankIsZero: boolean,
): { value: number; isValid: boolean } {
  if (typeof rawValue === 'number') {
    return { value: rawValue, isValid: Number.isFinite(rawValue) };
  }

  const original = String(rawValue ?? '').trim();
  if (original === '' || /^[-–—]$/.test(original)) {
    return { value: 0, isValid: blankIsZero };
  }

  const isParenthesized = /^\(.*\)$/.test(original);
  const normalized = original
    .replace(/[()]/g, '')
    .replace(/[^0-9,.-]/g, '')
    .replace(/,/g, '');
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return { value: 0, isValid: false };
  return { value: isParenthesized ? -Math.abs(parsed) : parsed, isValid: true };
}

function parseDateString(rawDate: any): string {
  if (!rawDate) return new Date().toISOString().split('T')[0];
  if (rawDate instanceof Date) return rawDate.toISOString().split('T')[0];

  const str = String(rawDate).trim();
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return new Date().toISOString().split('T')[0];
}
