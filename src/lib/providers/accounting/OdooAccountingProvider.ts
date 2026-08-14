// OdooAccountingProvider — Stub for future Odoo API integration
// Implement this class to connect DeynRaac to an Odoo instance via XML-RPC or JSON-RPC.
// The rest of the system uses AccountingDataProvider interface, so no other changes are needed.

import {
  AccountingDataProvider,
  ImportPreviewResult,
  ParsedInvoiceRow,
} from './AccountingDataProvider';

export class OdooAccountingProvider implements AccountingDataProvider {
  private readonly url: string;
  private readonly db: string;
  private readonly apiKey: string;

  constructor(url: string, db: string, apiKey: string) {
    this.url = url;
    this.db = db;
    this.apiKey = apiKey;
  }

  async parseFile(_input: Buffer, _fileType: 'csv' | 'xlsx'): Promise<ParsedInvoiceRow[]> {
    // Odoo provider fetches data directly from the API, not from a file.
    // This method is a no-op for Odoo.
    throw new Error('OdooAccountingProvider does not accept file uploads. Use syncFromOdoo() instead.');
  }

  async validateAndGroup(_rows: ParsedInvoiceRow[]): Promise<ImportPreviewResult> {
    throw new Error('OdooAccountingProvider uses syncFromOdoo() directly.');
  }

  // TODO: Implement Odoo JSON-RPC / XML-RPC calls here
  // async syncFromOdoo(): Promise<ImportPreviewResult> { ... }
  // async authenticate(): Promise<number> { ... }  // returns uid
  // async fetchOpenInvoices(uid: number): Promise<ParsedInvoiceRow[]> { ... }
}
