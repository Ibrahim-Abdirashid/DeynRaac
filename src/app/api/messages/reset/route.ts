import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { removeMessageQueueJobs } from '@/lib/queue/messageQueue';

interface ResetRequest {
  batchId?: string;
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });

  const { batchId } = await request.json() as ResetRequest;
  const batchWhere = batchId ? { id: batchId, companyId } : { companyId };

  try {
    if (batchId) {
      const batch = await prisma.messageBatch.findFirst({ where: batchWhere, select: { id: true } });
      if (!batch) return NextResponse.json({ error: 'Message batch not found' }, { status: 404 });
    }

    const jobs = await prisma.messageJob.findMany({
      where: { batch: batchWhere },
      select: { id: true },
    });
    const jobIds = jobs.map((job) => job.id);
    const redisJobsRemoved = await removeMessageQueueJobs(jobIds);

    const result = await prisma.$transaction(async (tx) => {
      const deletedJobs = await tx.messageJob.deleteMany({ where: { batch: batchWhere } });
      const deletedBatches = await tx.messageBatch.deleteMany({ where: batchWhere });
      return { deletedJobs: deletedJobs.count, deletedBatches: deletedBatches.count };
    });

    await createAuditLog({
      companyId,
      userId: session.user.id,
      action: 'reset_message_history',
      entityType: batchId ? 'message_batch' : 'message_history',
      entityId: batchId,
      detail: `Removed ${result.deletedBatches} batches, ${result.deletedJobs} delivery records, and ${redisJobsRemoved} Redis jobs`,
    });

    return NextResponse.json({ success: true, ...result, redisJobsRemoved });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to reset message history';
    const status = message.startsWith('Cannot reset history') ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
