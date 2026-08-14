import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const customers = await prisma.customer.findMany({
    where: { companyId, isActive: true, totalBalance: { gt: 0 } },
    orderBy: { name: 'asc' },
    include: {
      messageJobs: {
        where: {
          status: { in: ['sent', 'delivered', 'read'] },
          batch: { companyId, month, year },
        },
        orderBy: { sentAt: 'desc' },
        take: 1,
        select: { status: true, sentAt: true, deliveredAt: true, updatedAt: true },
      },
    },
  });

  return NextResponse.json({
    month,
    year,
    customers: customers.map(({ messageJobs, ...customer }) => ({
      id: customer.id,
      externalId: customer.externalId,
      name: customer.name,
      phone: customer.phone,
      currency: customer.currency,
      totalBalance: Number(customer.totalBalance),
      alreadySent: messageJobs.length > 0,
      deliveryStatus: messageJobs[0]?.status ?? null,
      lastSentAt: messageJobs[0]?.deliveredAt ?? messageJobs[0]?.sentAt ?? messageJobs[0]?.updatedAt ?? null,
    })),
  });
}
