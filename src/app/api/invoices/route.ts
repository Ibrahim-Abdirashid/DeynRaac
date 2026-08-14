import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recalculateCustomerBalance } from '@/lib/customerHelper';
import { DEMO_CUSTOMERS_LIST } from '@/lib/demoData';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { customerId, invoiceNumber, invoiceDate, dueDate, invoiceAmount, paidAmount, currency } = await req.json();

    if (!customerId) return NextResponse.json({ error: 'customerId is required' }, { status: 400 });
    if (!invoiceNumber) return NextResponse.json({ error: 'invoiceNumber is required' }, { status: 400 });

    const invAmt = parseFloat(String(invoiceAmount ?? 0));
    const pdAmt = parseFloat(String(paidAmount ?? 0));
    const remAmt = Math.max(0, invAmt - pdAmt);
    const curr = currency || 'USD';

    const invDate = invoiceDate ? new Date(invoiceDate) : new Date();
    const dDate = dueDate ? new Date(dueDate) : null;
    const isOverdue = dDate ? dDate < new Date() && remAmt > 0 : false;
    const invStatus = remAmt <= 0 ? 'paid' : isOverdue ? 'overdue' : 'pending';

    try {
      const invoice = await prisma.invoice.create({
        data: {
          customerId,
          invoiceNumber,
          invoiceDate: invDate,
          dueDate: dDate,
          invoiceAmount: invAmt,
          paidAmount: pdAmt,
          remainingAmount: remAmt,
          currency: curr,
          status: invStatus,
        },
      });

      const newBalance = await recalculateCustomerBalance(customerId);

      return NextResponse.json({ success: true, invoice, newBalance });
    } catch (dbErr: any) {
      // Memory fallback for demo mode
      const cust = DEMO_CUSTOMERS_LIST.find((c) => c.id === customerId || c.externalId === customerId);
      if (cust) {
        cust.totalBalance = (cust.totalBalance || 0) + remAmt;
        if (!cust._count) cust._count = { invoices: 0, statements: 0, messageJobs: 0 };
        cust._count.invoices = (cust._count.invoices || 0) + 1;
      }

      return NextResponse.json({
        success: true,
        invoice: {
          id: `inv-${Date.now()}`,
          customerId,
          invoiceNumber,
          invoiceDate: invDate.toISOString(),
          dueDate: dDate ? dDate.toISOString() : null,
          invoiceAmount: invAmt,
          paidAmount: pdAmt,
          remainingAmount: remAmt,
          currency: curr,
          status: invStatus,
        },
        newBalance: cust?.totalBalance ?? remAmt,
      });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create invoice' }, { status: 500 });
  }
}
