export type IntegrationProvider = 'odoo' | 'quickbooks' | 'generic_rest' | 'local_bridge';

export interface ConnectorPage<T> {
  records: T[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface ExternalBranch {
  externalId: string;
  name: string;
  code?: string;
  isHeadquarters?: boolean;
  metadata?: Record<string, unknown>;
}

export interface ExternalCustomer {
  externalId: string;
  branchExternalId?: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  currency?: string;
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface ExternalInvoice {
  externalId: string;
  customerExternalId: string;
  branchExternalId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  totalAmount: number;
  outstandingAmount: number;
  currency: string;
  status: 'draft' | 'open' | 'partial' | 'paid' | 'cancelled';
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface ExternalPayment {
  externalId: string;
  customerExternalId: string;
  invoiceExternalIds?: string[];
  branchExternalId?: string;
  paymentDate: string;
  amount: number;
  currency: string;
  reference?: string;
  method?: string;
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface ConnectionTestResult {
  ok: boolean;
  providerVersion?: string;
  identity?: string;
  message: string;
}

export interface AccountingConnector {
  readonly provider: IntegrationProvider;
  testConnection(): Promise<ConnectionTestResult>;
  discoverBranches(): Promise<ExternalBranch[]>;
  getCustomers(cursor?: string): Promise<ConnectorPage<ExternalCustomer>>;
  getInvoices(cursor?: string): Promise<ConnectorPage<ExternalInvoice>>;
  getPayments(cursor?: string): Promise<ConnectorPage<ExternalPayment>>;
}

export class ConnectorError extends Error {
  constructor(
    message: string,
    readonly code: 'AUTHENTICATION' | 'PERMISSION' | 'RATE_LIMIT' | 'NETWORK' | 'INVALID_RESPONSE' | 'CONFIGURATION',
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}
