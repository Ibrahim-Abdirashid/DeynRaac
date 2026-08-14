import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createConnector } from './factory';
import type { ConnectorPage, ExternalCustomer, ExternalInvoice, ExternalPayment } from './types';

type Resource = 'customers' | 'invoices' | 'payments';
type SyncCounts = { read: number; written: number; errors: Array<{ resource: Resource; externalId?: string; message: string }> };

export async function runConnectionSync(input: { companyId: string; connectionId: string; userId?: string; trigger?: string }) {
  const connection = await prisma.integrationConnection.findFirst({ where: { id: input.connectionId, companyId: input.companyId, isActive: true } });
  if (!connection) throw new Error('Integration connection not found');
  const connector = createConnector(connection);
  const run = await prisma.syncRun.create({ data: { companyId: input.companyId, connectionId: connection.id, triggeredById: input.userId, trigger: input.trigger ?? 'manual' } });
  const counts: Record<Resource, SyncCounts> = {
    customers: { read: 0, written: 0, errors: [] },
    invoices: { read: 0, written: 0, errors: [] },
    payments: { read: 0, written: 0, errors: [] },
  };

  try {
    await syncResource(connection.id, 'customers', connector.getCustomers.bind(connector), (record) => saveCustomer(input.companyId, connection.id, record), counts.customers);
    await syncResource(connection.id, 'invoices', connector.getInvoices.bind(connector), (record) => saveInvoice(input.companyId, connection.id, record), counts.invoices);
    await syncResource(connection.id, 'payments', connector.getPayments.bind(connector), (record) => savePayment(input.companyId, connection.id, record), counts.payments);
    const errors = Object.values(counts).flatMap((count) => count.errors);
    const status = errors.length ? 'partial' : 'completed';
    await prisma.$transaction([
      prisma.syncRun.update({ where: { id: run.id }, data: {
        status, completedAt: new Date(), errorCount: errors.length, errorSummary: errors as Prisma.InputJsonValue,
        customersRead: counts.customers.read, customersWritten: counts.customers.written,
        invoicesRead: counts.invoices.read, invoicesWritten: counts.invoices.written,
        paymentsRead: counts.payments.read, paymentsWritten: counts.payments.written,
      } }),
      prisma.integrationConnection.update({ where: { id: connection.id }, data: {
        status: errors.length ? 'degraded' : 'connected', lastSyncedAt: new Date(),
        ...(errors.length ? { lastError: errors[0].message } : { lastSuccessfulAt: new Date(), lastError: null }),
      } }),
    ]);
    return { runId: run.id, status, counts };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed';
    await prisma.$transaction([
      prisma.syncRun.update({ where: { id: run.id }, data: { status: 'failed', completedAt: new Date(), errorCount: 1, errorSummary: [{ message }] } }),
      prisma.integrationConnection.update({ where: { id: connection.id }, data: { status: 'degraded', lastSyncedAt: new Date(), lastError: message } }),
    ]);
    throw error;
  }
}

async function syncResource<T extends { externalId: string }>(
  connectionId: string,
  resource: Resource,
  fetchPage: (cursor?: string) => Promise<ConnectorPage<T>>,
  save: (record: T) => Promise<void>,
  counts: SyncCounts,
) {
  let cursor = (await prisma.syncCursor.findUnique({ where: { connectionId_resource: { connectionId, resource } } }))?.cursor ?? undefined;
  for (let pageNumber = 0; pageNumber < 10_000; pageNumber += 1) {
    const result = await fetchPage(cursor);
    counts.read += result.records.length;
    for (const record of result.records) {
      try { await save(record); counts.written += 1; }
      catch (error) { counts.errors.push({ resource, externalId: record.externalId, message: error instanceof Error ? error.message : 'Record sync failed' }); }
    }
    await prisma.syncCursor.upsert({
      where: { connectionId_resource: { connectionId, resource } },
      create: { connectionId, resource, cursor: result.nextCursor },
      update: { cursor: result.nextCursor },
    });
    if (!result.hasMore || !result.nextCursor) break;
    cursor = result.nextCursor;
  }
}

async function branchIdFor(connectionId: string, externalId?: string): Promise<string | null> {
  if (!externalId) return null;
  return (await prisma.integrationBranchMapping.findUnique({ where: { connectionId_externalId: { connectionId, externalId } }, select: { branchId: true } }))?.branchId ?? null;
}

async function saveCustomer(companyId: string, connectionId: string, record: ExternalCustomer) {
  const mapping = await prisma.externalRecord.findUnique({ where: { connectionId_entityType_externalId: { connectionId, entityType: 'customer', externalId: record.externalId } } });
  const branchId = await branchIdFor(connectionId, record.branchExternalId);
  const customer = mapping?.customerId
    ? await prisma.customer.update({ where: { id: mapping.customerId }, data: customerData(record, branchId) })
    : await prisma.customer.upsert({
        where: { companyId_externalId: { companyId, externalId: `odoo:${connectionId}:${record.externalId}` } },
        update: customerData(record, branchId),
        create: { companyId, externalId: `odoo:${connectionId}:${record.externalId}`, ...customerData(record, branchId) },
      });
  await saveMapping({ companyId, connectionId, entityType: 'customer', externalId: record.externalId, customerId: customer.id, updatedAt: record.updatedAt, record });
}

function customerData(record: ExternalCustomer, branchId: string | null) {
  return { branchId, name: record.name, phone: record.phone ?? '', originalPhone: record.phone, email: record.email, address: record.address, currency: record.currency ?? 'USD' };
}

async function saveInvoice(companyId: string, connectionId: string, record: ExternalInvoice) {
  const customerMapping = await prisma.externalRecord.findUnique({ where: { connectionId_entityType_externalId: { connectionId, entityType: 'customer', externalId: record.customerExternalId } } });
  if (!customerMapping?.customerId) throw new Error(`Customer ${record.customerExternalId} must sync before invoice ${record.externalId}`);
  const mapping = await prisma.externalRecord.findUnique({ where: { connectionId_entityType_externalId: { connectionId, entityType: 'invoice', externalId: record.externalId } } });
  const branchId = await branchIdFor(connectionId, record.branchExternalId);
  const data = {
    companyId, branchId, customerId: customerMapping.customerId, invoiceNumber: record.invoiceNumber,
    invoiceDate: validDate(record.invoiceDate), dueDate: record.dueDate ? validDate(record.dueDate) : null,
    invoiceAmount: record.totalAmount, paidAmount: Math.max(0, record.totalAmount - record.outstandingAmount),
    remainingAmount: record.outstandingAmount, currency: record.currency, status: record.status === 'open' ? 'pending' : record.status,
  };
  const invoice = mapping?.invoiceId
    ? await prisma.invoice.update({ where: { id: mapping.invoiceId }, data })
    : await prisma.invoice.upsert({ where: { customerId_invoiceNumber: { customerId: customerMapping.customerId, invoiceNumber: record.invoiceNumber } }, update: data, create: data });
  await saveMapping({ companyId, connectionId, entityType: 'invoice', externalId: record.externalId, invoiceId: invoice.id, customerId: customerMapping.customerId, updatedAt: record.updatedAt, record });
  await refreshCustomerBalance(customerMapping.customerId);
}

async function savePayment(companyId: string, connectionId: string, record: ExternalPayment) {
  const customerMapping = await prisma.externalRecord.findUnique({ where: { connectionId_entityType_externalId: { connectionId, entityType: 'customer', externalId: record.customerExternalId } } });
  if (!customerMapping?.customerId) throw new Error(`Customer ${record.customerExternalId} must sync before payment ${record.externalId}`);
  const mapping = await prisma.externalRecord.findUnique({ where: { connectionId_entityType_externalId: { connectionId, entityType: 'payment', externalId: record.externalId } } });
  const branchId = await branchIdFor(connectionId, record.branchExternalId);
  const data = { companyId, branchId, customerId: customerMapping.customerId, paymentDate: validDate(record.paymentDate), amount: record.amount, reference: record.reference, paymentMethod: record.method, notes: 'Synchronized from Odoo' };
  const payment = mapping?.paymentId ? await prisma.payment.update({ where: { id: mapping.paymentId }, data }) : await prisma.payment.create({ data });
  await saveMapping({ companyId, connectionId, entityType: 'payment', externalId: record.externalId, paymentId: payment.id, customerId: customerMapping.customerId, updatedAt: record.updatedAt, record });
}

async function saveMapping(input: { companyId: string; connectionId: string; entityType: string; externalId: string; customerId?: string; invoiceId?: string; paymentId?: string; updatedAt?: string; record: unknown }) {
  const json = JSON.stringify(input.record);
  const data = {
    companyId: input.companyId, customerId: input.customerId, invoiceId: input.invoiceId, paymentId: input.paymentId,
    externalUpdatedAt: input.updatedAt ? validDate(input.updatedAt) : null, lastSyncedAt: new Date(),
    checksum: createHash('sha256').update(json).digest('hex'), metadata: input.record as Prisma.InputJsonValue,
  };
  await prisma.externalRecord.upsert({ where: { connectionId_entityType_externalId: { connectionId: input.connectionId, entityType: input.entityType, externalId: input.externalId } }, update: data, create: { connectionId: input.connectionId, entityType: input.entityType, externalId: input.externalId, ...data } });
}

async function refreshCustomerBalance(customerId: string) {
  const total = (await prisma.invoice.aggregate({ where: { customerId, remainingAmount: { gt: 0 } }, _sum: { remainingAmount: true } }))._sum.remainingAmount ?? new Prisma.Decimal(0);
  await prisma.customer.update({ where: { id: customerId }, data: { totalBalance: total } });
}
function validDate(value: string): Date { const date = new Date(value); if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${value}`); return date; }
