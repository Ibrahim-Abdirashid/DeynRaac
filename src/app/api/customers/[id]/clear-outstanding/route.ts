import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const userId = session.user.id;
  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });
  const { id } = await params;

  try {
    const customer = await prisma.customer.findFirst({
      where: { companyId, OR: [{ id }, { externalId: id }] },
      select: { id: true, name: true, externalId: true, totalBalance: true },
    });
    if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

    const result = await prisma.$transaction(async (tx) => {
      const auditUser = userId
        ? await tx.user.findFirst({ where: { id: userId, companyId }, select: { id: true } })
        : null;
      const cleared = await tx.invoice.updateMany({
        where: { customerId: customer.id, remainingAmount: { not: 0 } },
        data: { remainingAmount: 0, status: 'paid' },
      });
      await tx.customer.update({
        where: { id: customer.id },
        data: { totalBalance: 0 },
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId: auditUser?.id ?? null,
          action: 'clear_customer_outstanding',
          entityType: 'customer',
          entityId: customer.id,
          detail: `Testing reset: cleared ${cleared.count} open invoices; prior balance ${customer.totalBalance}`,
        },
      });
      return cleared;
    });

    return NextResponse.json({
      success: true,
      customerId: customer.id,
      customerName: customer.name,
      externalId: customer.externalId,
      clearedInvoices: result.count,
      totalBalance: 0,
    });
  } catch (error: unknown) {
    console.error('Clear customer outstanding failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to clear outstanding balance' },
      { status: 500 },
    );
  }
}
