import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { parseSingleFile, validateAndGroupBatch, type BatchAnalysisResult, type ExistingCustomerRecord } from '@/lib/accountingImporter';
import { prisma } from '@/lib/prisma';
import { DEMO_CUSTOMERS_LIST } from '@/lib/demoData';
import { createHash } from 'node:crypto';

interface SavedStatementMapping {
  sourceCustomerId: string | null;
  sourceName: string;
  sourceFingerprint: string | null;
  customerId: string;
}

interface SmartManifestEntry {
  fileName: string;
  customerId?: string;
  customerName?: string;
}

function normalizeFileName(value: string) {
  return value.trim().replace(/\\/g, '/').split('/').pop()?.toLocaleLowerCase() ?? '';
}

async function readSmartManifest(files: File[]): Promise<SmartManifestEntry[]> {
  const entries: SmartManifestEntry[] = [];
  for (const file of files.filter((candidate) => candidate.name.toLowerCase().endsWith('.json'))) {
    const parsed: unknown = JSON.parse(await file.text());
    const rawEntries = Array.isArray(parsed)
      ? parsed
      : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown[] }).entries)
          ? (parsed as { entries: unknown[] }).entries
          : []);
    for (const raw of rawEntries) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const fileName = String(item.fileName ?? item.filename ?? '').trim();
      if (!fileName) continue;
      entries.push({
        fileName,
        customerId: String(item.customerId ?? item.customer_id ?? '').trim() || undefined,
        customerName: String(item.customerName ?? item.customer_name ?? '').trim() || undefined,
      });
    }
  }
  return entries;
}

function sourceAmount(value: string): number | null {
  const original = String(value ?? '').trim();
  if (!original || /^[-–—]$/.test(original)) return null;
  const parenthesized = /^\(.*\)$/.test(original);
  const parsed = Number.parseFloat(original.replace(/[()]/g, '').replace(/[^0-9,.-]/g, '').replace(/,/g, ''));
  if (!Number.isFinite(parsed)) return null;
  return parenthesized ? -Math.abs(parsed) : parsed;
}

function bindMatchedOwner(group: BatchAnalysisResult['customers'][number], customer: ExistingCustomerRecord) {
  group.matchedCustomerId = customer.id;
  group.matchedCustomerExternalId = customer.externalId;
  group.matchMethod = 'saved_mapping';
  group.unmatched = false;
  group.matchIssue = undefined;
  group.externalId = customer.externalId;
  group.name = customer.name;
  group.originalPhone = customer.phone;
  group.normalizedPhone = customer.phone;

  for (const row of group.invoices) {
    row.customer_id = customer.externalId;
    row.customer_name = customer.name;
    row.original_phone = customer.phone;
    row.normalized_phone = customer.phone;
    row.errors = row.errors.filter((message) =>
      message !== 'Customer name is required' && message !== 'Phone number is missing or invalid');
    row.isValid = row.errors.length === 0;
    if (row.isValid && row.status === 'invalid') row.status = 'new';
  }

  const validRows = group.invoices.filter((row) => row.isValid);
  group.totalInvoiced = validRows.reduce((sum, row) => sum + row.invoice_amount, 0);
  group.totalPaid = validRows.reduce((sum, row) => sum + row.paid_amount, 0);
  group.invoiceCount = validRows.length;
  if (group.isLedgerStatement) {
    const finalBalance = [...validRows]
      .sort((left, right) => left.fileIndex - right.fileIndex || left.rowNumber - right.rowNumber)
      .reverse()
      .map((row) => sourceAmount(row.source_balance))
      .find((balance) => balance !== null);
    group.outstandingBalance = finalBalance ?? 0;
  } else {
    group.outstandingBalance = validRows.reduce((sum, row) => sum + row.remaining_amount, 0);
  }
  group.validationStatus = group.invoices.every((row) => row.isValid) ? 'valid' : 'warning';
}

function refreshAnalysisSummary(result: BatchAnalysisResult) {
  const rows = result.customers.flatMap((group) => group.invoices);
  result.allRows = rows;
  result.validRows = rows.filter((row) => row.isValid).length;
  result.invalidRows = rows.length - result.validRows;
  result.invoicesDetected = result.validRows;
  result.customersWithBalance = result.customers.filter((group) => group.outstandingBalance !== 0).length;
  result.totalOutstanding = result.customers.reduce((sum, group) => sum + group.outstandingBalance, 0);
  result.errors = rows.flatMap((row) => row.errors.map((message) => ({
    fileName: row.fileName,
    rowNumber: row.rowNumber,
    field: 'validation',
    message,
  })));
}

function ledgerSignature(rows: Array<{
  sourceDate?: string | null;
  sourceAccount?: string | null;
  sourceDocument?: string | null;
  sourceDebit?: string | null;
  sourceCredit?: string | null;
  sourceBalance?: string | null;
}>): string {
  const content = rows.map((row) => [
    row.sourceDate, row.sourceAccount, row.sourceDocument,
    row.sourceDebit, row.sourceCredit, row.sourceBalance,
  ].map((value) => String(value ?? '').trim()).join('|')).join('\n');
  return createHash('sha256').update(content).digest('hex');
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId ?? 'company-somhealth';

  try {
    const formData = await req.formData();
    const uploadedFiles = [
      ...(formData.getAll('files') as File[]),
      ...(formData.getAll('manifests') as File[]),
    ];
    const files = uploadedFiles.filter((file) => !file.name.toLowerCase().endsWith('.json'));
    const manifestEntries = await readSmartManifest(uploadedFiles);

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files uploaded' }, { status: 400 });
    }

    // Load the complete company customer master for strict ID/name matching.
    let existingCustomers: ExistingCustomerRecord[] = [];
    try {
      const dbCustomers = await prisma.customer.findMany({
        where: { companyId },
        select: { id: true, externalId: true, name: true, phone: true },
      });
      existingCustomers = dbCustomers.map((c) => ({
          id: c.id,
          externalId: c.externalId ?? '',
          name: c.name,
          phone: c.phone,
        }));
    } catch {
      // Fallback to in-memory demo customers when DB is offline
      existingCustomers = DEMO_CUSTOMERS_LIST.map((c) => ({
          id: c.id,
          externalId: c.externalId,
          name: c.name,
          phone: c.phone,
        }));
    }

    // Parse each file
    const fileResults = await Promise.all(
      files.map(async (file, index) => {
        const buffer = Buffer.from(await file.arrayBuffer());
        return parseSingleFile(buffer, file.name, index);
      })
    );

    // Validate and group with strict unique-ID and exact-name matching.
    const result: BatchAnalysisResult = validateAndGroupBatch(fileResults, new Set(), existingCustomers);

    // Smart Downloader manifests bind a generic Odoo filename to an exact,
    // company-scoped customer ID/name. Never infer ownership from file order.
    for (const group of result.customers) {
      if (!group.unmatched) continue;
      const normalizedSource = normalizeFileName(group.sourceFileName);
      const manifest = manifestEntries.find((entry) => normalizeFileName(entry.fileName) === normalizedSource);
      const fileCustomerId = group.sourceFileName.match(/(?:^|__)\s*(CUST-\d+)\s*(?:__|\.)/i)?.[1];
      const requestedId = manifest?.customerId || fileCustomerId;
      const customer = requestedId
        ? existingCustomers.find((candidate) => candidate.externalId.toLocaleLowerCase() === requestedId.toLocaleLowerCase())
        : manifest?.customerName
          ? existingCustomers.find((candidate) => candidate.name === manifest.customerName)
          : undefined;
      if (customer) bindMatchedOwner(group, customer);
    }

    // Explicit ownership saved by the user is consulted only after strict
    // exact ID/name matching has failed.
    let savedMappings: SavedStatementMapping[] = [];
    try {
      savedMappings = await prisma.$queryRaw<SavedStatementMapping[]>`
        SELECT "sourceCustomerId", "sourceName", "sourceFingerprint", "customerId"
        FROM "StatementCustomerMapping"
        WHERE "companyId" = ${companyId}
      `;
    } catch {
      // The table may not exist until the schema update is applied.
    }
    for (const group of result.customers) {
      if (!group.unmatched) continue;
      const saved = savedMappings.find((mapping) =>
        (group.sourceFingerprint && mapping.sourceFingerprint === group.sourceFingerprint)
        || (group.sourceCustomerId && mapping.sourceCustomerId === group.sourceCustomerId)
        || (group.sourceCustomerName && mapping.sourceName === group.sourceCustomerName));
      const customer = saved && existingCustomers.find((candidate) => candidate.id === saved.customerId);
      if (!customer) continue;
      bindMatchedOwner(group, customer);
    }

    // Backward compatibility for statements assigned before file fingerprints
    // existed: match the exact persisted ledger rows to their customer.
    const stillUnmatched = result.customers.filter((group) => group.unmatched);
    if (stillUnmatched.length > 0) {
      const historicalItems = await prisma.statementItem.findMany({
        where: { statement: { customer: { companyId } }, sourceRowNumber: { not: null } },
        orderBy: [{ statementId: 'asc' }, { sourceFileIndex: 'asc' }, { sourceRowNumber: 'asc' }],
        select: {
          statementId: true,
          sourceDate: true,
          sourceAccount: true,
          sourceDocument: true,
          sourceDebit: true,
          sourceCredit: true,
          sourceBalance: true,
          statement: { select: { customerId: true } },
        },
      });
      const statementRows = new Map<string, typeof historicalItems>();
      for (const item of historicalItems) {
        const rows = statementRows.get(item.statementId) ?? [];
        rows.push(item);
        statementRows.set(item.statementId, rows);
      }
      const historicalSignatures = [...statementRows.values()].map((rows) => ({
        signature: ledgerSignature(rows),
        customerId: rows[0]?.statement.customerId,
      }));

      for (const group of stillUnmatched) {
        const signature = ledgerSignature(group.invoices.map((row) => ({
          sourceDate: row.source_date,
          sourceAccount: row.source_account,
          sourceDocument: row.source_document,
          sourceDebit: row.source_debit,
          sourceCredit: row.source_credit,
          sourceBalance: row.source_balance,
        })));
        const historical = historicalSignatures.find((candidate) => candidate.signature === signature);
        const customer = historical && existingCustomers.find((candidate) => candidate.id === historical.customerId);
        if (!customer) continue;
        bindMatchedOwner(group, customer);
      }
    }

    refreshAnalysisSummary(result);

    const unmatchedCount = result.customers.filter((c) => c.unmatched).length;

    return NextResponse.json({ analysis: { ...result, unmatchedCount } });
  } catch (err: unknown) {
    console.error('Analyze error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to analyze files' },
      { status: 422 }
    );
  }
}
