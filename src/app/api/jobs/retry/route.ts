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

  const { jobIds } = await req.json();
  if (!jobIds || !Array.isArray(jobIds) || jobIds.length === 0) {
    return NextResponse.json({ error: 'jobIds array is required' }, { status: 400 });
  }

  // Find the jobs that belong to this company and are failed
  const jobsToRetry = await prisma.messageJob.findMany({
    where: {
      id: { in: jobIds },
      status: 'failed',
      batch: { companyId },
    },
    include: {
      customer: true,
      batch: true,
    },
  });

  if (jobsToRetry.length === 0) {
    return NextResponse.json({ error: 'No valid failed jobs found to retry' }, { status: 400 });
  }

  let requeuedCount = 0;

  for (const job of jobsToRetry) {
    // Reset status to pending
    await prisma.messageJob.update({
      where: { id: job.id },
      data: {
        status: 'pending',
        attemptCount: 0,
        failureReason: null,
      },
    });

    // Enqueue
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

    // Update batch counts
    await prisma.messageBatch.update({
      where: { id: job.batchId },
      data: {
        failedCount: { decrement: 1 },
        pendingCount: { increment: 1 },
        status: 'processing',
      },
    });

    requeuedCount++;
  }

  await createAuditLog({
    companyId,
    userId,
    action: 'retry_message',
    detail: `Retried ${requeuedCount} failed messages`,
  });

  return NextResponse.json({ success: true, retriedCount: requeuedCount });
}
