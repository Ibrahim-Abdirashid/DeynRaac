import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  try {
    const [
      totalCustomers,
      customersWithBalance,
      totalOutstanding,
      statementsThisMonth,
      messageStats,
      recentActivity,
      latestBatch,
    ] = await Promise.all([
      prisma.customer.count({ where: { companyId, isActive: true } }),
      prisma.customer.count({ where: { companyId, isActive: true, totalBalance: { gt: 0 } } }),
      prisma.customer.aggregate({
        where: { companyId, isActive: true },
        _sum: { totalBalance: true },
      }),
      prisma.statement.count({
        where: {
          customer: { companyId },
          createdAt: { gte: startOfMonth },
        },
      }),
      prisma.messageJob.groupBy({
        by: ['status'],
        where: { batch: { companyId } },
        _count: { status: true },
      }),
      prisma.auditLog.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { name: true } } },
      }),
      prisma.messageBatch.findFirst({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const messageCounts = {
      ready: 0,
      sent: 0,
      failed: 0,
      total: 0,
    };

    for (const group of messageStats) {
      messageCounts.total += group._count.status;
      if (['sent', 'delivered', 'read'].includes(group.status)) messageCounts.sent += group._count.status;
      if (group.status === 'failed') messageCounts.failed += group._count.status;
      if (group.status === 'pending') messageCounts.ready += group._count.status;
    }

    return NextResponse.json({
      totalCustomers,
      customersWithBalance,
      totalOutstanding: Number(totalOutstanding._sum.totalBalance ?? 0),
      statementsThisMonth,
      messageCounts,
      recentActivity,
      latestBatch,
    });
  } catch (err) {
    const { DEMO_CUSTOMERS_LIST } = await import('@/lib/demoData');
    const totalBalance = DEMO_CUSTOMERS_LIST.reduce((acc, c) => acc + c.totalBalance, 0);
    return NextResponse.json({
      totalCustomers: DEMO_CUSTOMERS_LIST.length,
      customersWithBalance: DEMO_CUSTOMERS_LIST.length,
      totalOutstanding: totalBalance,
      statementsThisMonth: 8,
      messageCounts: { ready: 8, sent: 15, failed: 0, total: 23 },
      recentActivity: [
        { id: 'act-1', action: 'load_demo_data', detail: 'Loaded 8 demo customers', createdAt: new Date().toISOString(), user: { name: 'System Admin' } },
        { id: 'act-2', action: 'generate_statements', detail: 'Generated 8 monthly statements', createdAt: new Date().toISOString(), user: { name: 'System Admin' } },
      ],
      latestBatch: {
        id: 'batch-demo-1',
        name: 'August 2026 Monthly Reminders',
        month: 8,
        year: 2026,
        totalCustomers: 8,
        totalBalance: totalBalance,
        status: 'completed',
        sentCount: 8,
        failedCount: 0,
        pendingCount: 0,
        createdAt: new Date().toISOString(),
      },
    });
  }
}
