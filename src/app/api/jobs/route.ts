import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status');
  const batchId = searchParams.get('batchId');
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const skip = (page - 1) * limit;

  const where: any = {
    batch: { companyId },
  };

  if (status) where.status = status;
  if (batchId) where.batchId = batchId;

  try {
    const [jobs, total] = await Promise.all([
      prisma.messageJob.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { name: true } },
          batch: { select: { name: true } },
        },
      }),
      prisma.messageJob.count({ where }),
    ]);

    return NextResponse.json({ jobs, total, page, limit });
  } catch (err) {
    return NextResponse.json({ jobs: [], total: 0, page, limit });
  }
}
