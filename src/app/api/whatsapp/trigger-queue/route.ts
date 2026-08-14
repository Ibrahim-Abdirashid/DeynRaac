import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { triggerCompanyPendingJobs } from '@/lib/queue/messageQueue';

export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId;
  if (!companyId) return NextResponse.json({ error: 'No company is associated with this user' }, { status: 400 });

  try {
    const result = await triggerCompanyPendingJobs(companyId);
    await createAuditLog({
      companyId,
      userId: session.user.id,
      action: 'retry_message',
      entityType: 'message_queue',
      detail: `Queue triggered: ${result.requeued} restored, ${result.promoted} promoted, ${result.alreadyQueued} already queued`,
    });
    return NextResponse.json({ success: true, workerActive: true, ...result });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to trigger queue' }, { status: 500 });
  }
}
