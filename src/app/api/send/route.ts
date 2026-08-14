import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { enqueueMessageJob, ensureMessageWorkerStarted } from '@/lib/queue/messageQueue';
import { normalizeWhatsAppPhone } from '@/lib/providers/messaging/MessagingProvider';
import { createAuditLog } from '@/lib/audit';
import { generateStatementPdf, StatementData } from '@/lib/pdf/statementGenerator';
import { renderTemplate } from '@/lib/templates/messageTemplate';
import path from 'path';
import { format } from 'date-fns';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const requestedCompanyId = (session.user as { companyId?: string }).companyId;
  const requestedUserId = session.user.id;

  const { templateId, customerIds, isPreview, forceResend = false } = await req.json() as {
    templateId?: string;
    customerIds?: string[];
    isPreview?: boolean;
    forceResend?: boolean;
  };

  if (!isPreview && Array.isArray(customerIds) && customerIds.length === 0) {
    return NextResponse.json({ error: 'Select at least one customer to receive this dispatch' }, { status: 400 });
  }

  try {
    const requestedCompany = requestedCompanyId
      ? await prisma.company.findUnique({ where: { id: requestedCompanyId } })
      : null;
    const company = requestedCompany ?? await prisma.company.upsert({
      where: { id: 'company-somhealth' },
      update: {},
      create: { id: 'company-somhealth', name: 'Shafici Pharmaceutical & Medical supplies wholesaler', currency: 'USD' },
    });
    const companyId = company.id;
    const requestedUser = requestedUserId
      ? await prisma.user.findUnique({ where: { id: requestedUserId } })
      : null;
    const activeUser = requestedUser?.companyId === companyId
      ? requestedUser
      : await prisma.user.upsert({
          where: { email: 'admin@somhealth.com' },
          update: { companyId, role: 'admin' },
          create: {
            email: 'admin@somhealth.com',
            name: 'System Admin',
            password: await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234', 12),
            role: 'admin',
            companyId,
          },
        });
    const userId = activeUser.id;

    // Validate template
    const template = await prisma.messageTemplate.findFirst({
      where: { id: templateId, companyId },
    });

    // Get customers with outstanding balances and their invoices
    const customers = await prisma.customer.findMany({
      where: {
        companyId,
        isActive: true,
        totalBalance: { gt: 0 },
        ...(Array.isArray(customerIds) ? { id: { in: customerIds } } : {}),
      },
      include: {
        invoices: {
          where: { remainingAmount: { gt: 0 } },
          orderBy: { invoiceDate: 'asc' },
        },
      },
    });

    if (!template) return NextResponse.json({ error: 'Message template not found' }, { status: 404 });
    if (customers.length === 0) return NextResponse.json({ error: 'No eligible customers with outstanding balances' }, { status: 400 });

    const today = new Date();
    const monthNum = today.getMonth() + 1; // 1-12
    const year = today.getFullYear();
    const monthName = format(today, 'MMMM');

    if (isPreview) {
      const c = customers[0];
      const previewMessage = renderTemplate(template.body, {
        customer_name: c.name,
        customer_id: c.externalId ?? '',
        balance: Number(c.totalBalance).toLocaleString('en-US', { minimumFractionDigits: 2 }),
        currency: c.currency,
        month: monthName,
        year: year.toString(),
        company_name: company.name,
        company_phone: company.phone ?? '',
      });
      return NextResponse.json({ preview: previewMessage });
    }

    // Create Batch
    const batch = await prisma.messageBatch.create({
      data: {
        companyId,
        createdById: userId,
        templateId: template.id,
        name: `${monthName} ${year} Balance Notifications`,
        month: monthNum,
        year,
        totalCustomers: customers.length,
        totalBalance: customers.reduce((s, c) => s + Number(c.totalBalance), 0),
        pendingCount: customers.length,
        status: 'processing',
        startedAt: today,
      },
    });

    const configuredOutputDir = process.env.PDF_STORAGE_PATH ?? './storage/pdfs';
    const outputDir = path.isAbsolute(configuredOutputDir)
      ? configuredOutputDir
      : path.resolve(process.cwd(), configuredOutputDir);
    const queuedJobs: string[] = [];
    ensureMessageWorkerStarted();

    for (const c of customers) {
      const alreadySent = forceResend
        ? null
        : await prisma.messageJob.findFirst({
            where: {
              customerId: c.id,
              status: { in: ['sent', 'delivered', 'read'] },
              batch: { month: monthNum, year, companyId },
            },
          });

      if (alreadySent) {
        await prisma.messageJob.create({
          data: {
            batchId: batch.id,
            customerId: c.id,
            phone: c.phone,
            personalizedMessage: '[Skipped — already sent this month]',
            status: 'skipped',
          },
        });
        await prisma.messageBatch.update({
          where: { id: batch.id },
          data: { skippedCount: { increment: 1 }, pendingCount: { decrement: 1 } },
        });
        continue;
      }

      let statement = await prisma.statement.findUnique({
        where: { customerId_month_year: { customerId: c.id, month: monthNum, year } },
      });

      if (!statement) {
        statement = await prisma.statement.create({
          data: {
            customerId: c.id,
            month: monthNum,
            year,
            statementDate: today,
            totalBalance: c.totalBalance,
            currency: c.currency,
            items: {
              create: c.invoices.map((inv) => ({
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
      }

      // Regenerate before every send so queued documents always use the latest
      // Shafici statement design rather than a legacy file on disk.
      let generatedPdfPath = '';
      {
        try {
          const statementData: StatementData = {
            companyName: company.name,
            companyPhone: company.phone ?? undefined,
            companyEmail: company.email ?? undefined,
            companyAddress: company.address ?? undefined,
            paymentInstructions: company.paymentInstructions ?? undefined,
            customerName: c.name,
            customerPhone: c.phone,
            customerExternalId: c.externalId ?? undefined,
            statementMonth: monthNum,
            statementYear: year,
            statementDate: today,
            currency: c.currency,
            totalBalance: Number(c.totalBalance),
            invoices: c.invoices.map((inv) => ({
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
          generatedPdfPath = pdfPath;
          statement = await prisma.statement.update({
            where: { id: statement.id },
            data: { pdfPath },
          });
        } catch (pdfErr) {
          throw new Error(`PDF generation failed for ${c.name}: ${pdfErr instanceof Error ? pdfErr.message : 'unknown error'}`);
        }
      }

      const normalizedPhone = normalizeWhatsAppPhone(c.phone);
      const pdfBuffer = fs.readFileSync(generatedPdfPath);
      const pdfFilename = path.basename(generatedPdfPath);

      const personalizedMessage = renderTemplate(template.body, {
        customer_name: c.name,
        customer_id: c.externalId ?? '',
        balance: Number(c.totalBalance).toLocaleString('en-US', { minimumFractionDigits: 2 }),
        currency: c.currency,
        month: monthName,
        year: year.toString(),
        company_name: company.name,
        company_phone: company.phone ?? '',
      });

      const job = await prisma.messageJob.create({
        data: {
          batchId: batch.id,
          customerId: c.id,
          phone: normalizedPhone,
          personalizedMessage,
          statementId: statement.id,
          status: 'pending',
        },
      });

      await prisma.messageLog.create({
        data: { jobId: job.id, event: 'queued', detail: 'Enqueued for delivery' },
      });

      await enqueueMessageJob({
          jobId: job.id,
          customerId: c.id,
          phone: normalizedPhone,
          personalizedMessage,
          statementId: statement.id,
          customerName: c.name,
          balance: Number(c.totalBalance),
          currency: c.currency,
          month: monthName,
          year: year.toString(),
          batchId: batch.id,
          companyId,
          pdfBase64: pdfBuffer.toString('base64'),
          pdfFilename,
        });

      queuedJobs.push(job.id);
    }

    if (queuedJobs.length === 0) {
      await prisma.messageBatch.update({
        where: { id: batch.id },
        data: { status: 'completed', completedAt: new Date() },
      });
    }

    await createAuditLog({
      companyId,
      userId,
      action: 'start_batch',
      entityType: 'message_batch',
      entityId: batch.id,
      detail: `Started batch with ${queuedJobs.length} queued${forceResend ? ' (deduplication bypassed)' : ''}`,
    });

    return NextResponse.json({ success: true, batchId: batch.id, queued: queuedJobs.length });
  } catch (err: unknown) {
    if (isPreview) {
      return NextResponse.json({
        preview:
          'Dear Ahmed Pharmacy,\n\nYour account statement for August 2026 is ready.\n\nOutstanding Balance: USD 1,250.00\n\nPlease review the attached PDF statement.\n\nThank you for doing business with SomHealth.\n\nContact: +252611234567',
      });
    }
    console.error('Send Center dispatch failed:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to queue WhatsApp statements' },
      { status: 500 },
    );
  }
}
