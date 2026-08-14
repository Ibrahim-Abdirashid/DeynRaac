// Accounting Data Provider Interface
// This abstraction allows switching between CSV import and Odoo API
// without changing the rest of the system.

export interface ParsedInvoiceRow {
  customer_id: string;
  customer_name: string;
  phone: string;
  invoice_number: string;
  invoice_date: string;
  invoice_amount: number;
  paid_amount: number;
  remaining_amount: number;
  currency: string;
  due_date: string;
}

export interface CustomerBalance {
  externalId: string;
  name: string;
  phone: string;
  currency: string;
  totalBalance: number;
  invoices: ParsedInvoiceRow[];
}

export interface ImportPreviewResult {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  customersDetected: number;
  totalBalance: number;
  customers: CustomerBalance[];
  errors: Array<{ row: number; field: string; message: string; data?: any }>;
  duplicates: Array<{ row: number; invoiceNumber: string }>;
}

export interface AccountingDataProvider {
  parseFile(input: Buffer | string, fileType: 'csv' | 'xlsx'): Promise<ParsedInvoiceRow[]>;
  validateAndGroup(rows: ParsedInvoiceRow[]): Promise<ImportPreviewResult>;
}
