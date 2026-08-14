import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { z } from 'zod';
import {
  AccountingDataProvider,
  CustomerBalance,
  ImportPreviewResult,
  ParsedInvoiceRow,
} from './AccountingDataProvider';

// Zod schema for one invoice row
const invoiceRowSchema = z.object({
  customer_id: z.string().min(1, 'customer_id is required'),
  customer_name: z.string().min(1, 'customer_name is required'),
  phone: z
    .string()
    .min(1, 'phone is required')
    .regex(/^\+?[1-9]\d{6,14}$/, 'phone must be a valid international number'),
  invoice_number: z.string().min(1, 'invoice_number is required'),
  invoice_date: z.string().min(1, 'invoice_date is required'),
  invoice_amount: z
    .number()
    .nonnegative('invoice_amount cannot be negative'),
  paid_amount: z
    .number()
    .nonnegative('paid_amount cannot be negative'),
  remaining_amount: z
    .number()
    .nonnegative('remaining_amount cannot be negative'),
  currency: z.string().min(1, 'currency is required'),
  due_date: z.string().default(''),
});

function normalizeRow(raw: Record<string, any>): Record<string, any> {
  const normalized: Record<string, any> = {};
  for (const key of Object.keys(raw)) {
    const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '_');
    let value = raw[key];
    if (typeof value === 'string') value = value.trim();
    normalized[cleanKey] = value;
  }
  // Coerce numeric fields
  for (const field of ['invoice_amount', 'paid_amount', 'remaining_amount']) {
    if (normalized[field] !== undefined && normalized[field] !== '') {
      normalized[field] = parseFloat(String(normalized[field]).replace(/,/g, ''));
    }
  }
  return normalized;
}

export class CsvAccountingProvider implements AccountingDataProvider {
  async parseFile(input: any, fileType: 'csv' | 'xlsx'): Promise<ParsedInvoiceRow[]> {
    if (fileType === 'xlsx') {
      return this.parseXlsx(input);
    }
    return this.parseCsv(input.toString('utf-8'));
  }

  private async parseXlsx(buffer: any): Promise<ParsedInvoiceRow[]> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) throw new Error('No worksheets found in the Excel file');

    const rows: Record<string, any>[] = [];
    const headers: string[] = [];

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.eachCell((cell) => {
          headers.push(String(cell.value ?? '').trim());
        });
      } else {
        const obj: Record<string, any> = {};
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          const header = headers[colNumber - 1];
          if (header) {
            let val = cell.value;
            if (val && typeof val === 'object' && 'result' in val) {
              val = (val as any).result;
            }
            if (val instanceof Date) {
              val = val.toISOString().split('T')[0];
            }
            obj[header] = val ?? '';
          }
        });
        rows.push(obj);
      }
    });

    return rows.map(normalizeRow) as ParsedInvoiceRow[];
  }

  private async parseCsv(content: string): Promise<ParsedInvoiceRow[]> {
    const result = Papa.parse(content, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_'),
    });
    return (result.data as Record<string, any>[]).map((row) => {
      for (const field of ['invoice_amount', 'paid_amount', 'remaining_amount']) {
        if (row[field] !== undefined && row[field] !== '') {
          row[field] = parseFloat(String(row[field]).replace(/,/g, ''));
        }
      }
      return row as ParsedInvoiceRow;
    });
  }

  async validateAndGroup(rows: ParsedInvoiceRow[]): Promise<ImportPreviewResult> {
    const errors: ImportPreviewResult['errors'] = [];
    const duplicates: ImportPreviewResult['duplicates'] = [];
    const validRows: ParsedInvoiceRow[] = [];
    const seenInvoices = new Set<string>();

    rows.forEach((row, index) => {
      const rowNum = index + 2; // +2 because row 1 is header
      const result = invoiceRowSchema.safeParse(row);

      if (!result.success) {
        result.error.issues.forEach((e: any) => {
          errors.push({
            row: rowNum,
            field: e.path.join('.'),
            message: e.message,
            data: row,
          });
        });
        return;
      }

      const invoiceKey = `${result.data.customer_id}::${result.data.invoice_number}`;
      if (seenInvoices.has(invoiceKey)) {
        duplicates.push({ row: rowNum, invoiceNumber: result.data.invoice_number });
        return;
      }
      seenInvoices.add(invoiceKey);
      validRows.push(result.data);
    });

    // Group by customer
    const customerMap = new Map<string, CustomerBalance>();
    for (const row of validRows) {
      const key = row.customer_id;
      if (!customerMap.has(key)) {
        customerMap.set(key, {
          externalId: row.customer_id,
          name: row.customer_name,
          phone: row.phone,
          currency: row.currency,
          totalBalance: 0,
          invoices: [],
        });
      }
      const customer = customerMap.get(key)!;
      customer.totalBalance += row.remaining_amount;
      customer.invoices.push(row);
    }

    const customers = Array.from(customerMap.values());
    const totalBalance = customers.reduce((sum, c) => sum + c.totalBalance, 0);

    return {
      totalRows: rows.length,
      validRows: validRows.length,
      invalidRows: errors.length > 0 ? rows.length - validRows.length - duplicates.length : 0,
      duplicateRows: duplicates.length,
      customersDetected: customers.length,
      totalBalance,
      customers,
      errors,
      duplicates,
    };
  }
}
