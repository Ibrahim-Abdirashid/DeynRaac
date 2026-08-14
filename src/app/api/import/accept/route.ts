import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';

// Accept/commit an import batch — creates/updates customers and invoices
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;
  const userId = (session.user as any).id;

  const { batchId } = await req.json();
  if (!batchId) return NextResponse.json({ error: 'batchId is required' }, { status: 400 });

  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, companyId },
    include: { rows: { where: { isValid: true, isDuplicate: false } } },
  });

  if (!batch) return NextResponse.json({ error: 'Import batch not found' }, { status: 404 });
  if (batch.status === 'completed') {
    return NextResponse.json({ error: 'This batch was already accepted' }, { status: 409 });
  }

  // Group valid rows by customer
  const customerMap = new Map<string, { name: string; phone: string; currency: string; invoices: any[] }>();

  for (const row of batch.rows) {
    const data = row.rawData as any;
    const key = data.customer_id;
    if (!customerMap.has(key)) {
      customerMap.set(key, {
        name: data.customer_name,
        phone: data.phone,
        currency: data.currency ?? 'USD',
        invoices: [],
      });
    }
    customerMap.get(key)!.invoices.push(data);
  }

  let customersCreated = 0;
  let customersUpdated = 0;
  let invoicesCreated = 0;

  for (const [externalId, customerData] of customerMap.entries()) {
    const totalBalance = customerData.invoices.reduce(
      (sum: number, inv: any) => sum + (parseFloat(inv.remaining_amount) || 0),
      0
    );

    // Upsert customer
    const customer = await prisma.customer.upsert({
      where: { companyId_externalId: { companyId, externalId } },
      update: {
        name: customerData.name,
        phone: customerData.phone,
        currency: customerData.currency,
        totalBalance,
        updatedAt: new Date(),
      },
      create: {
        companyId,
        externalId,
        name: customerData.name,
        phone: customerData.phone,
        currency: customerData.currency,
        totalBalance,
      },
    });

    if (customer.createdAt.getTime() === customer.updatedAt.getTime()) {
      customersCreated++;
    } else {
      customersUpdated++;
    }

    // Upsert invoices
    for (const inv of customerData.invoices) {
      try {
        await prisma.invoice.upsert({
          where: { customerId_invoiceNumber: { customerId: customer.id, invoiceNumber: inv.invoice_number } },
          update: {
            invoiceDate: new Date(inv.invoice_date),
            dueDate: inv.due_date ? new Date(inv.due_date) : null,
            invoiceAmount: parseFloat(inv.invoice_amount),
            paidAmount: parseFloat(inv.paid_amount),
            remainingAmount: parseFloat(inv.remaining_amount),
            currency: inv.currency ?? 'USD',
            status: getInvoiceStatus(parseFloat(inv.remaining_amount), inv.due_date),
            importBatchId: batch.id,
          },
          create: {
            customerId: customer.id,
            importBatchId: batch.id,
            invoiceNumber: inv.invoice_number,
            invoiceDate: new Date(inv.invoice_date),
            dueDate: inv.due_date ? new Date(inv.due_date) : null,
            invoiceAmount: parseFloat(inv.invoice_amount),
            paidAmount: parseFloat(inv.paid_amount),
            remainingAmount: parseFloat(inv.remaining_amount),
            currency: inv.currency ?? 'USD',
            status: getInvoiceStatus(parseFloat(inv.remaining_amount), inv.due_date),
          },
        });
        invoicesCreated++;
      } catch (err) {
        console.error('Failed to upsert invoice', inv.invoice_number, err);
      }
    }
  }

  // Mark batch as completed
  await prisma.importBatch.update({
    where: { id: batchId },
    data: { status: 'completed' },
  });

  await createAuditLog({
    companyId,
    userId,
    action: 'import_accepted',
    entityType: 'import_batch',
    entityId: batchId,
    detail: `Imported ${customersCreated} new / ${customersUpdated} updated customers, ${invoicesCreated} invoices`,
  });

  return NextResponse.json({
    success: true,
    customersCreated,
    customersUpdated,
    invoicesCreated,
  });
}

function getInvoiceStatus(remaining: number, dueDateStr?: string): string {
  if (remaining <= 0) return 'paid';
  if (!dueDateStr) return 'pending';
  const due = new Date(dueDateStr);
  if (due < new Date()) return 'overdue';
  return 'pending';
}
