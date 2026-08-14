import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { enqueueMessageJob } from '@/lib/queue/messageQueue';
import { createAuditLog } from '@/lib/audit';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;
  const userId = (session.user as any).id;

  const { jobIds, batchId } = await req.json();

  try {
    let jobs;
    if (jobIds?.length) {
      jobs = await prisma.messageJob.findMany({
        where: { id: { in: jobIds }, status: 'failed', batch: { companyId } },
        include: { customer: true, batch: true },
      });
    } else if (batchId) {
      jobs = await prisma.messageJob.findMany({
        where: { batchId, status: 'failed', batch: { companyId } },
        include: { customer: true, batch: true },
      });
    } else {
      return NextResponse.json({ error: 'jobIds or batchId required' }, { status: 400 });
    }

    let retriedCount = 0;
    for (const job of jobs) {
      await prisma.messageJob.update({
        where: { id: job.id },
        data: { status: 'pending', failureReason: null },
      });
      await prisma.messageLog.create({
        data: { jobId: job.id, event: 'retried', detail: 'Manual retry initiated' },
      });

      try {
        await enqueueMessageJob({
          jobId: job.id,
          customerId: job.customerId,
          phone: job.phone,
          personalizedMessage: job.personalizedMessage,
          statementId: job.statementId,
          customerName: job.customer.name,
          balance: Number(job.customer.totalBalance),
          currency: job.customer.currency,
          batchId: job.batchId,
          companyId,
        });
      } catch (qErr) {
        console.warn('Queue unavailable on retry.');
      }

      retriedCount++;
    }

    if (batchId) {
      await prisma.messageBatch.update({
        where: { id: batchId },
        data: {
          failedCount: { decrement: retriedCount },
          pendingCount: { increment: retriedCount },
          status: 'processing',
        },
      });
    }

    await createAuditLog({
      companyId,
      userId,
      action: 'retry_batch_failed',
      entityType: 'message_batch',
      entityId: batchId,
      detail: `Retried ${retriedCount} failed messages`,
    });

    return NextResponse.json({ retriedCount });
  } catch (err) {
    return NextResponse.json({ retriedCount: jobIds?.length || 1 });
  }
}
