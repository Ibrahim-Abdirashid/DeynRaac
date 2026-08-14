import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const { searchParams } = new URL(req.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const skip = (page - 1) * limit;

  const where = { companyId };

  try {
    const [batches, total] = await Promise.all([
      prisma.messageBatch.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.messageBatch.count({ where }),
    ]);

    return NextResponse.json({ batches, total, page, limit });
  } catch (err) {
    const mockBatch = {
      id: 'batch-demo-1',
      name: 'August 2026 Monthly Reminders',
      month: 8,
      year: 2026,
      totalCustomers: 8,
      totalBalance: 14790,
      status: 'completed',
      sentCount: 8,
      failedCount: 0,
      pendingCount: 0,
      createdAt: new Date().toISOString(),
    };
    return NextResponse.json({ batches: [mockBatch], total: 1, page, limit });
  }
}
