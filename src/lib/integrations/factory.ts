import type { IntegrationConnection } from '@prisma/client';
import { decryptCredentials } from './credentials';
import { OdooConnector } from './odoo/OdooConnector';
import { AccountingConnector, ConnectorError } from './types';

export function createConnector(connection: IntegrationConnection): AccountingConnector {
  if (connection.provider === 'odoo') {
    const credentials = decryptCredentials<{ apiKey: string; username?: string; password?: string }>(connection.encryptedCredentials);
    return new OdooConnector({
      baseUrl: connection.baseUrl ?? '',
      database: connection.databaseName ?? '',
      credentials,
    });
  }
  throw new ConnectorError(`Provider "${connection.provider}" is not implemented yet`, 'CONFIGURATION');
}
