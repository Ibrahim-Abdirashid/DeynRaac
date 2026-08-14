import {
  AccountingConnector,
  ConnectionTestResult,
  ConnectorError,
  ConnectorPage,
  ExternalBranch,
  ExternalCustomer,
  ExternalInvoice,
  ExternalPayment,
} from '../types';
import { normalizeRemoteBaseUrl } from '../urlSafety';

interface OdooCredentials { apiKey: string; username?: string; password?: string }
interface OdooOptions { baseUrl: string; database: string; credentials: OdooCredentials; pageSize?: number }
type OdooRecord = Record<string, unknown> & { id: number };

export class OdooConnector implements AccountingConnector {
  readonly provider = 'odoo' as const;
  private readonly baseUrl: string;
  private readonly database: string;
  private readonly credentials: OdooCredentials;
  private readonly pageSize: number;
  private majorVersion?: number;
  private uid?: number;

  constructor(options: OdooOptions) {
    this.baseUrl = normalizeRemoteBaseUrl(options.baseUrl);
    this.database = options.database.trim();
    this.credentials = options.credentials;
    this.pageSize = Math.min(Math.max(options.pageSize ?? 200, 10), 500);
    if (!this.database || !this.credentials.apiKey) throw new ConnectorError('Odoo database and API key are required', 'CONFIGURATION');
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const version = await this.getVersion();
    const users = await this.searchRead('res.users', [['id', '=', await this.currentUserId()]], ['name', 'login'], 1, 0);
    return { ok: true, providerVersion: version, identity: String(users[0]?.name ?? users[0]?.login ?? ''), message: 'Connected to Odoo' };
  }

  async discoverBranches(): Promise<ExternalBranch[]> {
    const companies = await this.searchRead('res.company', [], ['name'], 100, 0);
    return companies.map((company, index) => ({
      externalId: String(company.id),
      name: String(company.name ?? `Odoo company ${company.id}`),
      isHeadquarters: index === 0,
      metadata: { odooModel: 'res.company' },
    }));
  }

  async getCustomers(cursor?: string): Promise<ConnectorPage<ExternalCustomer>> {
    const offset = decodeCursor(cursor);
    const rows = await this.searchRead(
      'res.partner',
      [['customer_rank', '>', 0], ['active', '=', true]],
      ['name', 'phone', 'mobile', 'email', 'contact_address', 'company_id', 'write_date'],
      this.pageSize,
      offset,
    );
    return page(rows.map((row) => ({
      externalId: String(row.id),
      branchExternalId: relationId(row.company_id),
      name: String(row.name ?? ''),
      phone: optionalString(row.mobile) ?? optionalString(row.phone),
      email: optionalString(row.email),
      address: optionalString(row.contact_address),
      updatedAt: optionalString(row.write_date),
      metadata: { odooModel: 'res.partner' },
    })), offset, this.pageSize);
  }

  async getInvoices(cursor?: string): Promise<ConnectorPage<ExternalInvoice>> {
    const offset = decodeCursor(cursor);
    const rows = await this.searchRead(
      'account.move',
      [['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted']],
      ['name', 'partner_id', 'company_id', 'invoice_date', 'invoice_date_due', 'amount_total', 'amount_residual', 'currency_id', 'payment_state', 'move_type', 'write_date'],
      this.pageSize,
      offset,
    );
    return page(rows.map((row) => {
      const total = numberValue(row.amount_total);
      const residual = numberValue(row.amount_residual);
      return {
        externalId: String(row.id),
        customerExternalId: relationId(row.partner_id) ?? '',
        branchExternalId: relationId(row.company_id),
        invoiceNumber: String(row.name ?? row.id),
        invoiceDate: String(row.invoice_date ?? ''),
        dueDate: optionalString(row.invoice_date_due),
        totalAmount: total,
        outstandingAmount: residual,
        currency: relationName(row.currency_id) ?? 'USD',
        status: invoiceStatus(String(row.payment_state ?? ''), residual),
        updatedAt: optionalString(row.write_date),
        metadata: { odooModel: 'account.move', moveType: row.move_type },
      };
    }), offset, this.pageSize);
  }

  async getPayments(cursor?: string): Promise<ConnectorPage<ExternalPayment>> {
    const offset = decodeCursor(cursor);
    const rows = await this.searchRead(
      'account.payment',
      [['state', '=', 'paid'], ['partner_type', '=', 'customer']],
      ['partner_id', 'company_id', 'date', 'amount', 'currency_id', 'ref', 'payment_method_line_id', 'write_date'],
      this.pageSize,
      offset,
    );
    return page(rows.map((row) => ({
      externalId: String(row.id),
      customerExternalId: relationId(row.partner_id) ?? '',
      branchExternalId: relationId(row.company_id),
      paymentDate: String(row.date ?? ''),
      amount: numberValue(row.amount),
      currency: relationName(row.currency_id) ?? 'USD',
      reference: optionalString(row.ref),
      method: relationName(row.payment_method_line_id),
      updatedAt: optionalString(row.write_date),
      metadata: { odooModel: 'account.payment' },
    })), offset, this.pageSize);
  }

  private async getVersion(): Promise<string> {
    const response = await this.request('/web/version', { method: 'GET' });
    const body = await response.json() as { version?: string; version_info?: unknown[] };
    const version = body.version ?? String(body.version_info?.[0] ?? '');
    const majorVersion = version.match(/(?:saas~)?(\d+)/)?.[1];
    this.majorVersion = majorVersion ? Number.parseInt(majorVersion, 10) : Number.NaN;
    if (!Number.isFinite(this.majorVersion)) throw new ConnectorError('Odoo returned an invalid version', 'INVALID_RESPONSE');
    return version;
  }

  private async currentUserId(): Promise<number> {
    if ((this.majorVersion ?? await this.loadMajorVersion()) >= 19) {
      const context = await this.json2('res.users', 'context_get', {}) as { uid?: number };
      if (!context.uid) throw new ConnectorError('Odoo did not return the integration user', 'INVALID_RESPONSE');
      return context.uid;
    }
    if (this.uid) return this.uid;
    const login = this.credentials.username;
    if (!login) throw new ConnectorError('Odoo versions before 19 require a username', 'CONFIGURATION');
    const uid = await this.rpc('common', 'authenticate', [this.database, login, this.credentials.password ?? this.credentials.apiKey, {}]);
    if (!uid || typeof uid !== 'number') throw new ConnectorError('Odoo authentication failed', 'AUTHENTICATION');
    this.uid = uid;
    return uid;
  }

  private async loadMajorVersion(): Promise<number> { await this.getVersion(); return this.majorVersion!; }

  private async searchRead(model: string, domain: unknown[], fields: string[], limit: number, offset: number): Promise<OdooRecord[]> {
    if ((this.majorVersion ?? await this.loadMajorVersion()) >= 19) {
      return await this.json2(model, 'search_read', { domain, fields, limit, offset, order: 'id asc' }) as OdooRecord[];
    }
    const uid = await this.currentUserId();
    return await this.rpc('object', 'execute_kw', [this.database, uid, this.credentials.password ?? this.credentials.apiKey, model, 'search_read', [domain], { fields, limit, offset, order: 'id asc' }]) as OdooRecord[];
  }

  private async json2(model: string, method: string, body: Record<string, unknown>): Promise<unknown> {
    const response = await this.request(`/json/2/${model}/${method}`, {
      method: 'POST',
      headers: { Authorization: `bearer ${this.credentials.apiKey}`, 'X-Odoo-Database': this.database, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.json();
  }

  private async rpc(service: string, method: string, args: unknown[]): Promise<unknown> {
    const response = await this.request('/jsonrpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }),
    });
    const payload = await response.json() as { result?: unknown; error?: { message?: string } };
    if (payload.error) throw new ConnectorError(payload.error.message ?? 'Odoo RPC request failed', 'INVALID_RESPONSE');
    return payload.result;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(30_000), cache: 'no-store' });
    } catch (error) {
      throw new ConnectorError(`Unable to reach Odoo: ${error instanceof Error ? error.message : 'network error'}`, 'NETWORK', true);
    }
    if (response.ok) return response;
    const detail = (await response.text()).slice(0, 500);
    if (response.status === 401) throw new ConnectorError('Odoo rejected the credentials', 'AUTHENTICATION');
    if (response.status === 403) throw new ConnectorError('The Odoo integration user lacks permission', 'PERMISSION');
    if (response.status === 429) throw new ConnectorError('Odoo rate limit reached', 'RATE_LIMIT', true);
    throw new ConnectorError(`Odoo request failed (${response.status}): ${detail}`, 'INVALID_RESPONSE', response.status >= 500);
  }
}

function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  const value = Number.parseInt(Buffer.from(cursor, 'base64url').toString('utf8'), 10);
  if (!Number.isSafeInteger(value) || value < 0) throw new ConnectorError('Invalid sync cursor', 'CONFIGURATION');
  return value;
}
function page<T>(records: T[], offset: number, size: number): ConnectorPage<T> {
  const hasMore = records.length === size;
  return { records, hasMore, nextCursor: hasMore ? Buffer.from(String(offset + records.length)).toString('base64url') : undefined };
}
function relationId(value: unknown): string | undefined { return Array.isArray(value) && value.length ? String(value[0]) : undefined; }
function relationName(value: unknown): string | undefined { return Array.isArray(value) && value.length > 1 ? String(value[1]) : undefined; }
function optionalString(value: unknown): string | undefined { return value === false || value == null || value === '' ? undefined : String(value); }
function numberValue(value: unknown): number { const number = Number(value); return Number.isFinite(number) ? number : 0; }
function invoiceStatus(paymentState: string, residual: number): ExternalInvoice['status'] {
  if (paymentState === 'paid' || residual <= 0) return 'paid';
  if (paymentState === 'partial' || paymentState === 'in_payment') return 'partial';
  return 'open';
}
