import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });
  const sessionUserId = session.user.id;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const [customerSummary, invoiceSummary, auditUser] = await Promise.all([
        tx.customer.aggregate({
          where: { companyId, totalBalance: { gt: 0 } },
          _count: { id: true },
          _sum: { totalBalance: true },
        }),
        tx.invoice.count({
          where: { customer: { companyId }, remainingAmount: { not: 0 } },
        }),
        sessionUserId
          ? tx.user.findFirst({ where: { id: sessionUserId, companyId }, select: { id: true } })
          : Promise.resolve(null),
      ]);

      await tx.invoice.updateMany({
        where: { customer: { companyId }, remainingAmount: { not: 0 } },
        data: { remainingAmount: 0, status: 'paid' },
      });
      await tx.customer.updateMany({
        where: { companyId, totalBalance: { not: 0 } },
        data: { totalBalance: 0 },
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId: auditUser?.id ?? null,
          action: 'clear_all_customer_outstanding',
          entityType: 'company',
          entityId: companyId,
          detail: `Testing reset: cleared ${customerSummary._count.id} customers and ${invoiceSummary} open invoices; prior total ${customerSummary._sum.totalBalance ?? 0}`,
        },
      });

      return {
        customersCleared: customerSummary._count.id,
        invoicesCleared: invoiceSummary,
        previousTotal: Number(customerSummary._sum.totalBalance ?? 0),
      };
    });

    return NextResponse.json({ success: true, ...result, totalOutstanding: 0 });
  } catch (error: unknown) {
    console.error('Clear all customer outstanding failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to clear all outstanding balances' },
      { status: 500 },
    );
  }
}
