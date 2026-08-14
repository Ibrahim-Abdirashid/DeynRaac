import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import type { CustomerGroup, ValidatedInvoiceRow } from '@/lib/accountingImporter';

interface ImportFileInput {
  fileName: string;
  fileType: string;
  fileSize: number;
  rowCount: number;
}

interface ImportSummaryInput {
  fileCount: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  customersDetected: number;
  invoicesDetected: number;
  totalOutstanding: number;
}

interface ConfirmImportBody {
  customers: CustomerGroup[];
  files: ImportFileInput[];
  summary: ImportSummaryInput;
}

const DEFAULT_COMPANY_ID = 'company-somhealth';
const DEFAULT_ADMIN_EMAIL = 'admin@somhealth.com';

async function ensureImportIdentity(requestedCompanyId?: string, requestedUserId?: string) {
  // This deliberately runs before the import transaction. Some demo sessions
  // contain IDs that were never persisted, so the FK targets must be committed
  // and then verified before ImportBatch is inserted.
  const requestedCompany = requestedCompanyId
    ? await prisma.company.findUnique({ where: { id: requestedCompanyId } })
    : null;
  const company = requestedCompany ?? await prisma.company.upsert({
    where: { id: DEFAULT_COMPANY_ID },
    update: {},
    create: {
      id: DEFAULT_COMPANY_ID,
      name: 'SomHealth Pharmaceutical Supplies',
      phone: '+252611234567',
      email: 'accounts@somhealth.com',
      currency: 'USD',
    },
  });

  const requestedUser = requestedUserId
    ? await prisma.user.findUnique({ where: { id: requestedUserId } })
    : null;
  if (requestedUser?.companyId === company.id) {
    return { companyId: company.id, userId: requestedUser.id };
  }

  const password = await bcrypt.hash(
    process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234',
    12,
  );
  const defaultAdmin = await prisma.user.upsert({
    where: { email: DEFAULT_ADMIN_EMAIL },
    update: {
      name: 'System Admin',
      role: 'admin',
      companyId: company.id,
    },
    create: {
      // Preserve the session ID when possible. This makes demo sessions and
      // their persisted User row converge on the same identity.
      ...(requestedUserId ? { id: requestedUserId } : {}),
      email: DEFAULT_ADMIN_EMAIL,
      name: 'System Admin',
      password,
      role: 'admin',
      companyId: company.id,
    },
  });

  // Do not trust only the upsert return value: force a separate committed read
  // before allowing its ID to be used as a foreign key.
  const verifiedAdmin = await prisma.user.findUnique({
    where: { id: defaultAdmin.id },
    select: { id: true, companyId: true },
  });
  if (!verifiedAdmin || verifiedAdmin.companyId !== company.id) {
    throw new Error('Unable to provision a database-backed user for this import');
  }

  return { companyId: company.id, userId: verifiedAdmin.id };
}

function getInvoiceStatus(remaining: number, paid: number, dueDate?: string): string {
  if (remaining <= 0) return 'paid';
  if (paid > 0) return 'partial';
  if (dueDate && new Date(dueDate) < new Date()) return 'overdue';
  return 'pending';
}

function requireValidDate(value: string, field: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid ${field}: ${value}`);
  return date;
}

function hasPaymentMetadata(invoice: ValidatedInvoiceRow): boolean {
  return Boolean(invoice.payment_date || invoice.payment_reference || invoice.payment_method);
}

function parseSourceLedgerBalance(value: string): number | null {
  const original = value.trim();
  if (!original || /^[-–—]$/.test(original)) return null;
  const parenthesized = /^\(.*\)$/.test(original);
  const normalized = original.replace(/[()]/g, '').replace(/[^0-9,.-]/g, '').replace(/,/g, '');
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return null;
  return parenthesized ? -Math.abs(parsed) : parsed;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const requestedCompanyId = (session.user as { companyId?: string }).companyId;
  const requestedUserId = session.user.id;

  try {
    const { customers, files, summary } = (await req.json()) as ConfirmImportBody;
    if (!customers?.length) {
      return NextResponse.json({ error: 'No customers to import' }, { status: 400 });
    }
    if (!files?.length || !summary) {
      return NextResponse.json({ error: 'Import files and summary are required' }, { status: 400 });
    }

    const identity = await ensureImportIdentity(requestedCompanyId, requestedUserId);

    const result = await prisma.$transaction(async (tx) => {
      const companyId = identity.companyId;
      const verifiedUser = await tx.user.findUnique({
        where: { id: identity.userId },
        select: { id: true },
      });
      // createdById is optional in the Prisma schema. In the unlikely event of
      // a concurrent deletion after provisioning, NULL is always FK-safe and
      // the import itself should not be lost because audit attribution raced.
      const userId = verifiedUser?.id ?? null;

      const batch = await tx.importBatch.create({
        data: {
          companyId,
          createdById: userId,
          fileName: files.map((file) => file.fileName).join(', '),
          fileType: files.length > 1 ? 'multi' : files[0].fileType,
          fileCount: files.length,
          totalRows: summary.totalRows,
          validRows: summary.validRows,
          invalidRows: summary.invalidRows,
          duplicateRows: summary.duplicateRows,
          customersDetected: summary.customersDetected,
          invoiceCount: 0,
          totalBalance: 0,
          status: 'processing',
          files: {
            create: files.map((file) => ({
              originalFileName: file.fileName,
              fileType: file.fileType,
              fileSize: file.fileSize,
              rowCount: file.rowCount,
              status: 'imported',
            })),
          },
        },
      });

      const customersCreated = 0;
      let customersUpdated = 0;
      let invoicesCreated = 0;
      let invoicesUpdated = 0;
      let invoicesSkipped = 0;
      let paymentsCreated = 0;
      let statementsGenerated = 0;
      let unmatchedCustomersSkipped = 0;
      const importedCustomerIds = new Set<string>();

      for (const group of customers) {
        const validInvoices = group.invoices.filter((invoice) => invoice.isValid && !invoice.isDuplicate);
        invoicesSkipped += group.invoices.length - validInvoices.length;
        if (!validInvoices.length) continue;

        if (group.unmatched || !group.matchedCustomerId) {
          unmatchedCustomersSkipped += 1;
          invoicesSkipped += validInvoices.length;
          continue;
        }

        const usesExplicitOwnership = group.matchMethod === 'manual' || group.matchMethod === 'saved_mapping';
        const existingCustomer = await tx.customer.findFirst({
          where: {
            id: group.matchedCustomerId,
            companyId,
            ...(!usesExplicitOwnership ? { name: group.name } : {}),
            ...(group.matchedCustomerExternalId ? { externalId: group.matchedCustomerExternalId } : {}),
          },
        });
        if (!existingCustomer) {
          throw new Error(`Customer binding changed after analysis for exact name "${group.name}". Analyze the file again.`);
        }
        const customer = existingCustomer;

        if (group.matchMethod === 'manual' || group.matchMethod === 'saved_mapping') {
          const sourceCustomerId = group.sourceCustomerId?.trim() || null;
          const sourceFingerprint = group.sourceFingerprint || null;
          const sourceName = group.sourceCustomerName.trim()
            || (sourceFingerprint ? `__anonymous__:${sourceFingerprint}` : group.name.trim());
          await tx.$executeRaw`
            DELETE FROM "StatementCustomerMapping"
            WHERE "companyId" = ${companyId}
              AND ("sourceName" = ${sourceName}
                OR (${sourceCustomerId}::text IS NOT NULL AND "sourceCustomerId" = ${sourceCustomerId})
                OR (${sourceFingerprint}::text IS NOT NULL AND "sourceFingerprint" = ${sourceFingerprint}))
          `;
          await tx.$executeRaw`
            INSERT INTO "StatementCustomerMapping"
              ("id", "companyId", "customerId", "sourceCustomerId", "sourceName", "sourceFingerprint", "createdAt", "updatedAt")
            VALUES
              (${randomUUID()}, ${companyId}, ${customer.id}, ${sourceCustomerId}, ${sourceName}, ${sourceFingerprint}, NOW(), NOW())
          `;
        }
        customersUpdated += 1;
        importedCustomerIds.add(customer.id);

        for (const invoice of validInvoices) {
          const invoiceDate = requireValidDate(invoice.invoice_date, 'invoice date');
          const dueDate = invoice.due_date ? requireValidDate(invoice.due_date, 'due date') : null;
          const existingInvoice = await tx.invoice.findUnique({
            where: {
              customerId_invoiceNumber: {
                customerId: customer.id,
                invoiceNumber: invoice.invoice_number,
              },
            },
          });

          const savedInvoice = await tx.invoice.upsert({
            where: {
              customerId_invoiceNumber: {
                customerId: customer.id,
                invoiceNumber: invoice.invoice_number,
              },
            },
            update: {
              importBatchId: batch.id,
              invoiceDate,
              dueDate,
              invoiceAmount: invoice.invoice_amount,
              paidAmount: invoice.paid_amount,
              remainingAmount: invoice.remaining_amount,
              currency: invoice.currency || group.currency || 'USD',
              status: getInvoiceStatus(invoice.remaining_amount, invoice.paid_amount, invoice.due_date),
            },
            create: {
              customerId: customer.id,
              importBatchId: batch.id,
              invoiceNumber: invoice.invoice_number,
              invoiceDate,
              dueDate,
              invoiceAmount: invoice.invoice_amount,
              paidAmount: invoice.paid_amount,
              remainingAmount: invoice.remaining_amount,
              currency: invoice.currency || group.currency || 'USD',
              status: getInvoiceStatus(invoice.remaining_amount, invoice.paid_amount, invoice.due_date),
            },
          });

          if (existingInvoice) invoicesUpdated += 1;
          else invoicesCreated += 1;

          if (invoice.paid_amount > 0 && hasPaymentMetadata(invoice)) {
            const paymentDate = requireValidDate(invoice.payment_date || invoice.invoice_date, 'payment date');
            const existingPayment = await tx.payment.findFirst({
              where: {
                companyId,
                customerId: customer.id,
                invoiceId: savedInvoice.id,
                amount: invoice.paid_amount,
                paymentDate,
                reference: invoice.payment_reference || null,
              },
            });
            if (!existingPayment) {
              await tx.payment.create({
                data: {
                  companyId,
                  customerId: customer.id,
                  invoiceId: savedInvoice.id,
                  paymentDate,
                  amount: invoice.paid_amount,
                  reference: invoice.payment_reference || null,
                  paymentMethod: invoice.payment_method || null,
                  notes: `Imported from ${invoice.fileName}`,
                },
              });
              paymentsCreated += 1;
            }
          }
        }
      }

      for (const customerId of importedCustomerIds) {
        const importedGroup = customers.find((group) => group.matchedCustomerId === customerId);
        const ledgerRows = importedGroup?.invoices
          .filter((row) => row.isValid && row.is_ledger_row && parseSourceLedgerBalance(row.source_balance) !== null)
          .sort((left, right) => left.fileIndex - right.fileIndex || left.rowNumber - right.rowNumber);
        const totalBalance = importedGroup?.isLedgerStatement && ledgerRows?.length
          ? new Prisma.Decimal(parseSourceLedgerBalance(ledgerRows.at(-1)?.source_balance ?? '') ?? 0)
          : (await tx.invoice.aggregate({
              where: { customerId, remainingAmount: { gt: 0 } },
              _sum: { remainingAmount: true },
            }))._sum.remainingAmount ?? new Prisma.Decimal(0);
        await tx.customer.update({
          where: { id: customerId },
          data: { totalBalance },
        });
      }

      // A confirmed accounting import must immediately be usable by the
      // Statements and Send Center screens.  Store the current statement in
      // the same transaction as the invoices so those screens can never see a
      // partially completed import.
      const now = new Date();
      const month = now.getMonth() + 1;
      const year = now.getFullYear();
      for (const customerId of importedCustomerIds) {
        const customer = await tx.customer.findUniqueOrThrow({
          where: { id: customerId },
        });
        const importedGroup = customers.find((group) => group.matchedCustomerId === customerId);
        if (!importedGroup) continue;
        const importedInvoices = await tx.invoice.findMany({
          where: { customerId, importBatchId: batch.id },
        });
        const invoiceByNumber = new Map(importedInvoices.map((invoice) => [invoice.invoiceNumber, invoice]));
        const statementItems = importedGroup.invoices
          // Duplicate document numbers can be legitimate ledger lines. They are
          // deduplicated only for operational invoices, never from the source statement.
          .filter((source) => source.isValid || source.isDuplicate)
          .sort((left, right) => left.fileIndex - right.fileIndex || left.rowNumber - right.rowNumber)
          .flatMap((source) => {
            const invoice = invoiceByNumber.get(source.invoice_number);
            return [{
              invoiceId: invoice?.id ?? null,
              invoiceNumber: source.invoice_number,
              invoiceDate: requireValidDate(source.invoice_date, 'statement date'),
              dueDate: source.due_date ? requireValidDate(source.due_date, 'statement due date') : null,
              invoiceAmount: source.invoice_amount,
              paidAmount: source.paid_amount,
              remainingAmount: source.remaining_amount,
              status: invoice?.status ?? source.status,
              sourceFileIndex: source.fileIndex,
              sourceRowNumber: source.rowNumber,
              sourceDate: source.source_date,
              sourceAccount: source.source_account,
              sourceDocument: source.source_document,
              sourceDescription: source.source_description,
              sourceDebit: source.source_debit,
              sourceCredit: source.source_credit,
              sourceBalance: source.source_balance,
              sourceData: {
                date: source.source_date,
                account: source.source_account,
                document: source.source_document,
                description: source.source_description,
                debit: source.source_debit,
                credit: source.source_credit,
                balance: source.source_balance,
              },
            }];
          });

        if (statementItems.length === 0) continue;

        await tx.statement.upsert({
          where: { customerId_month_year: { customerId, month, year } },
          update: {
            statementDate: now,
            totalBalance: customer.totalBalance,
            currency: customer.currency,
            // The PDF is regenerated on demand by the statement/send routes.
            pdfPath: null,
            pdfUrl: null,
            items: {
              deleteMany: {},
              create: statementItems,
            },
          },
          create: {
            customerId,
            month,
            year,
            statementDate: now,
            totalBalance: customer.totalBalance,
            currency: customer.currency,
            items: {
              create: statementItems,
            },
          },
        });
        statementsGenerated += 1;
      }

      const importedBalances = await tx.customer.aggregate({
        where: { id: { in: [...importedCustomerIds] } },
        _sum: { totalBalance: true },
      });
      const debtors = await tx.customer.aggregate({
        where: { companyId, isActive: true, totalBalance: { gt: 0 } },
        _count: { id: true },
        _sum: { totalBalance: true },
      });
      const persistedInvoiceCount = invoicesCreated + invoicesUpdated;
      const completedBatch = await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          invoiceCount: persistedInvoiceCount,
          totalBalance: importedBalances._sum.totalBalance ?? new Prisma.Decimal(0),
          status: 'completed',
          completedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: 'import_odoo_confirmed',
          entityType: 'import_batch',
          entityId: batch.id,
          detail: `Persisted ${persistedInvoiceCount} invoices for ${importedCustomerIds.size} customers from ${files.length} files`,
        },
      });

      return {
        batchId: completedBatch.id,
        customersCreated,
        customersUpdated,
        customerCount: importedCustomerIds.size,
        invoicesCreated,
        invoicesUpdated,
        invoiceCount: persistedInvoiceCount,
        invoicesSkipped,
        unmatchedCustomersSkipped,
        paymentsCreated,
        statementsGenerated,
        debtorCount: debtors._count.id,
        totalOutstanding: Number(importedBalances._sum.totalBalance ?? 0),
      };
    }, { maxWait: 10_000, timeout: 30_000 });

    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    console.error('Odoo import confirmation failed:', error);
    const message = error instanceof Error ? error.message : 'Failed to persist import data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
