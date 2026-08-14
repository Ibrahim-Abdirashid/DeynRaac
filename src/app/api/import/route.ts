import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { CsvAccountingProvider } from '@/lib/providers/accounting/CsvAccountingProvider';
import { createAuditLog } from '@/lib/audit';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;
  const userId = (session.user as any).id;

  const formData = await req.formData();
  const file = formData.get('file') as File | null;

  if (!file) return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });

  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(ext ?? '')) {
    return NextResponse.json({ error: 'Only CSV and XLSX files are supported' }, { status: 400 });
  }

  const fileType = ext === 'csv' ? 'csv' : 'xlsx';
  const buffer = Buffer.from(await file.arrayBuffer());

  const provider = new CsvAccountingProvider();

  try {
    const rows = await provider.parseFile(buffer, fileType);
    const preview = await provider.validateAndGroup(rows);

    // Save import batch record
    const batch = await prisma.importBatch.create({
      data: {
        companyId,
        fileName: file.name,
        fileType,
        totalRows: preview.totalRows,
        validRows: preview.validRows,
        invalidRows: preview.invalidRows,
        duplicateRows: preview.duplicateRows,
        customersDetected: preview.customersDetected,
        totalBalance: preview.totalBalance,
        status: 'pending',
        errorSummary: {
          errors: preview.errors,
          duplicates: preview.duplicates,
        },
        rows: {
          create: rows.map((row, i) => {
            const hasError = preview.errors.some((e) => e.row === i + 2);
            const isDuplicate = preview.duplicates.some((d) => d.row === i + 2);
            return {
              rowNumber: i + 2,
              rawData: row as any,
              isValid: !hasError && !isDuplicate,
              isDuplicate,
              errors: (hasError
                ? preview.errors.filter((e) => e.row === i + 2).map((e) => e.message)
                : null) as any,
            };
          }),
        },
      },
    });

    await createAuditLog({
      companyId,
      userId,
      action: 'import_file',
      entityType: 'import_batch',
      entityId: batch.id,
      detail: `Uploaded ${file.name}: ${preview.totalRows} rows, ${preview.customersDetected} customers`,
    });

    return NextResponse.json({ batchId: batch.id, preview });
  } catch (err: any) {
    return NextResponse.json({ error: err.message ?? 'Failed to parse file' }, { status: 422 });
  }
}
