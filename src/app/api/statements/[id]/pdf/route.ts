import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import fs from 'fs';
import path from 'path';
import { generateStatementPdf, type StatementData } from '@/lib/pdf/statementGenerator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const requestedCompanyId = (session.user as { companyId?: string }).companyId;
  const requestedCompany = requestedCompanyId
    ? await prisma.company.findUnique({ where: { id: requestedCompanyId }, select: { id: true } })
    : null;
  const companyId = requestedCompany?.id ?? 'company-somhealth';

  const statement = await prisma.statement.findFirst({
    where: { id, customer: { companyId } },
    include: {
      customer: { include: { company: true } },
      items: { orderBy: { invoiceDate: 'asc' } },
    },
  });

  if (!statement) return NextResponse.json({ error: 'Statement not found' }, { status: 404 });

  // Always regenerate on direct access so persisted statements immediately use
  // the current Shafici template instead of serving a legacy PDF from disk.
  const statementData: StatementData = {
    companyName: statement.customer.company.name,
    companyPhone: statement.customer.company.phone ?? undefined,
    companyEmail: statement.customer.company.email ?? undefined,
    companyAddress: statement.customer.company.address ?? undefined,
    paymentInstructions: statement.customer.company.paymentInstructions ?? undefined,
    customerName: statement.customer.name,
    customerPhone: statement.customer.phone,
    customerExternalId: statement.customer.externalId ?? undefined,
    statementMonth: statement.month,
    statementYear: statement.year,
    statementDate: new Date(),
    currency: statement.currency,
    totalBalance: Number(statement.totalBalance),
    invoices: statement.items.map((item) => ({
      invoiceNumber: item.invoiceNumber,
      invoiceDate: item.invoiceDate,
      dueDate: item.dueDate,
      invoiceAmount: Number(item.invoiceAmount),
      paidAmount: Number(item.paidAmount),
      remainingAmount: Number(item.remainingAmount),
      status: item.status,
    })),
  };
  const configuredOutputDir = process.env.PDF_STORAGE_PATH ?? './storage/pdfs';
  const outputDir = path.isAbsolute(configuredOutputDir)
    ? configuredOutputDir
    : path.resolve(process.cwd(), configuredOutputDir);
  const generatedPath = await generateStatementPdf(statementData, outputDir);
  await prisma.statement.update({ where: { id: statement.id }, data: { pdfPath: generatedPath, statementDate: new Date() } });

  const pdfBuffer = fs.readFileSync(generatedPath);
  const disposition = req.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline';
  const fileName = path.basename(generatedPath).replace(/["\r\n]/g, '');

  return new NextResponse(pdfBuffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposition}; filename="${fileName}"`,
      'Cache-Control': 'no-store, max-age=0, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    },
  });
}
