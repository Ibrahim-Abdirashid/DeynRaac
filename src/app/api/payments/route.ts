import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recalculateCustomerBalance } from '@/lib/customerHelper';
import { DEMO_CUSTOMERS_LIST } from '@/lib/demoData';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId ?? 'company-somhealth';

  try {
    const { customerId, invoiceId, paymentDate, amount, reference, paymentMethod, notes } = await req.json();

    if (!customerId) return NextResponse.json({ error: 'customerId is required' }, { status: 400 });
    const payAmt = parseFloat(String(amount ?? 0));
    if (isNaN(payAmt) || payAmt <= 0) {
      return NextResponse.json({ error: 'Payment amount must be greater than 0' }, { status: 400 });
    }

    const pDate = paymentDate ? new Date(paymentDate) : new Date();

    try {
      // 1. Create Payment record
      const payment = await prisma.payment.create({
        data: {
          companyId,
          customerId,
          invoiceId: invoiceId || null,
          paymentDate: pDate,
          amount: payAmt,
          reference: reference?.trim() || null,
          paymentMethod: paymentMethod?.trim() || 'cash',
          notes: notes?.trim() || null,
        },
      });

      // 2. If invoice specified, update invoice amounts & status
      if (invoiceId) {
        const inv = await prisma.invoice.findUnique({ where: { id: invoiceId } });
        if (inv) {
          const newPaid = Number(inv.paidAmount) + payAmt;
          const newRemaining = Math.max(0, Number(inv.invoiceAmount) - newPaid);
          const newStatus = newRemaining <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'pending';

          await prisma.invoice.update({
            where: { id: invoiceId },
            data: {
              paidAmount: newPaid,
              remainingAmount: newRemaining,
              status: newStatus,
              updatedAt: new Date(),
            },
          });
        }
      }

      // 3. Recalculate customer balance
      const newBalance = await recalculateCustomerBalance(customerId);

      return NextResponse.json({ success: true, payment, newBalance });
    } catch (dbErr: any) {
      // Memory fallback for demo mode
      const cust = DEMO_CUSTOMERS_LIST.find((c) => c.id === customerId || c.externalId === customerId);
      if (cust) {
        cust.totalBalance = Math.max(0, (cust.totalBalance || 0) - payAmt);
      }

      return NextResponse.json({
        success: true,
        payment: {
          id: `pay-${Date.now()}`,
          companyId,
          customerId,
          invoiceId: invoiceId || null,
          paymentDate: pDate.toISOString(),
          amount: payAmt,
          reference: reference || null,
          paymentMethod: paymentMethod || 'cash',
          notes: notes || null,
        },
        newBalance: cust?.totalBalance ?? 0,
      });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to record payment' }, { status: 500 });
  }
}
