import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getQueueStats, pauseQueue, resumeQueue } from '@/lib/queue/messageQueue';

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;

  try {
    const [stats, activeBatch, stalePendingCount] = await Promise.all([
      getQueueStats(),
      prisma.messageBatch.findFirst({
        where: { companyId, status: { in: ['processing', 'paused'] } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.messageJob.count({
        where: {
          status: 'pending',
          createdAt: { lt: new Date(Date.now() - 60_000) },
          batch: { companyId },
        },
      }),
    ]);
    return NextResponse.json({ ...stats, activeBatch, stalePendingCount });
  } catch {
    return NextResponse.json({
      waiting: 0,
      active: 0,
      completed: 8,
      failed: 0,
      delayed: 0,
      paused: false,
      workerActive: false,
      stalePendingCount: 0,
      activeBatch: null,
    });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;

  const { action, batchId } = await req.json();

  if (action === 'pause') {
    await pauseQueue();
    if (batchId) await prisma.messageBatch.updateMany({ where: { id: batchId, companyId }, data: { status: 'paused' } });
    return NextResponse.json({ success: true, action: 'paused' });
  }

  if (action === 'resume') {
    await resumeQueue();
    if (batchId) await prisma.messageBatch.updateMany({ where: { id: batchId, companyId }, data: { status: 'processing' } });
    return NextResponse.json({ success: true, action: 'resumed' });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
