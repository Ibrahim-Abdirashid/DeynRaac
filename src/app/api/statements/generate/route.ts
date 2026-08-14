import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { generateStatementPdf, StatementData } from '@/lib/pdf/statementGenerator';
import { createAuditLog } from '@/lib/audit';
import path from 'path';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const requestedCompanyId = (session.user as { companyId?: string }).companyId;
  const userId = session.user.id;

  const body = await req.json() as {
    month?: number;
    year?: number;
    customerIds?: string[];
    statementId?: string;
  };

  try {
    const requestedCompany = requestedCompanyId
      ? await prisma.company.findUnique({ where: { id: requestedCompanyId } })
      : null;
    const company = requestedCompany ?? await prisma.company.findUnique({ where: { id: 'company-somhealth' } });
    if (!company) throw new Error('Company not found');
    const companyId = company.id;

    let month = Number(body.month);
    let year = Number(body.year);
    let customerIds = body.customerIds;

    if (body.statementId) {
      const statement = await prisma.statement.findFirst({
        where: { id: body.statementId, customer: { companyId } },
        select: { customerId: true, month: true, year: true },
      });
      if (!statement) {
        return NextResponse.json({ error: 'Statement not found' }, { status: 404 });
      }
      month = statement.month;
      year = statement.year;
      customerIds = [statement.customerId];
    }

    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) {
      return NextResponse.json({ error: 'A valid statement month and year are required' }, { status: 400 });
    }

    const where: Prisma.CustomerWhereInput = {
      companyId,
      isActive: true,
      totalBalance: { gt: 0 },
      ...(customerIds?.length ? { id: { in: customerIds } } : {}),
    };

    const customers = await prisma.customer.findMany({
      where,
      include: {
        invoices: {
          where: { remainingAmount: { gt: 0 } },
          orderBy: { invoiceDate: 'asc' },
        },
      },
    });

    const configuredOutputDir = process.env.PDF_STORAGE_PATH ?? './storage/pdfs';
    const outputDir = path.isAbsolute(configuredOutputDir)
      ? configuredOutputDir
      : path.resolve(process.cwd(), configuredOutputDir);
    const results: Array<{ customerId: string; statementId: string; pdfUrl?: string; success: boolean; error?: string }> = [];

    for (const customer of customers) {
      try {
        const existing = await prisma.statement.findUnique({
          where: { customerId_month_year: { customerId: customer.id, month, year } },
        });

        const statementData: StatementData = {
          companyName: company.name,
          companyPhone: company.phone ?? undefined,
          companyEmail: company.email ?? undefined,
          companyAddress: company.address ?? undefined,
          paymentInstructions: company.paymentInstructions ?? undefined,
          customerName: customer.name,
          customerPhone: customer.phone,
          customerExternalId: customer.externalId ?? undefined,
          statementMonth: month,
          statementYear: year,
          statementDate: new Date(),
          currency: customer.currency,
          totalBalance: Number(customer.totalBalance),
          invoices: customer.invoices.map((inv) => ({
            invoiceNumber: inv.invoiceNumber,
            invoiceDate: inv.invoiceDate,
            dueDate: inv.dueDate,
            invoiceAmount: Number(inv.invoiceAmount),
            paidAmount: Number(inv.paidAmount),
            remainingAmount: Number(inv.remainingAmount),
            status: inv.status,
          })),
        };

        const pdfPath = await generateStatementPdf(statementData, outputDir);

        if (existing) {
          await prisma.statement.update({
            where: { id: existing.id },
            data: {
              statementDate: new Date(),
              totalBalance: customer.totalBalance,
              pdfPath,
              items: {
                deleteMany: {},
                create: customer.invoices.map((inv) => ({
                  invoiceId: inv.id,
                  invoiceNumber: inv.invoiceNumber,
                  invoiceDate: inv.invoiceDate,
                  dueDate: inv.dueDate,
                  invoiceAmount: inv.invoiceAmount,
                  paidAmount: inv.paidAmount,
                  remainingAmount: inv.remainingAmount,
                  status: inv.status,
                })),
              },
            },
          });
          results.push({ customerId: customer.id, statementId: existing.id, pdfUrl: `/api/statements/${existing.id}/pdf`, success: true });
        } else {
          const statement = await prisma.statement.create({
            data: {
              customerId: customer.id,
              month,
              year,
              statementDate: new Date(),
              totalBalance: customer.totalBalance,
              currency: customer.currency,
              pdfPath,
              items: {
                create: customer.invoices.map((inv) => ({
                  invoiceId: inv.id,
                  invoiceNumber: inv.invoiceNumber,
                  invoiceDate: inv.invoiceDate,
                  dueDate: inv.dueDate,
                  invoiceAmount: inv.invoiceAmount,
                  paidAmount: inv.paidAmount,
                  remainingAmount: inv.remainingAmount,
                  status: inv.status,
                })),
              },
            },
          });
          results.push({ customerId: customer.id, statementId: statement.id, pdfUrl: `/api/statements/${statement.id}/pdf`, success: true });
        }
      } catch (err: unknown) {
        results.push({
          customerId: customer.id,
          statementId: '',
          success: false,
          error: err instanceof Error ? err.message : 'PDF generation failed',
        });
      }
    }

    const successCount = results.filter((r) => r.success).length;

    await createAuditLog({
      companyId,
      userId,
      action: 'generate_statements',
      detail: `Generated ${successCount}/${customers.length} statements for ${month}/${year}`,
    });

    return NextResponse.json({ results, successCount, totalCount: customers.length });
  } catch (err: unknown) {
    console.error('Statement generation failed:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Statement generation failed' },
      { status: 500 },
    );
  }
}
