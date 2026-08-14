import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { runConnectionSync } from '@/lib/integrations/syncEngine';

export async function POST(request: Request) {
  if (!isAuthorized(request.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const now = Date.now();
  const candidates = await prisma.integrationConnection.findMany({
    where: { isActive: true, status: { not: 'disconnected' }, syncMode: { in: ['incremental', 'hybrid'] } },
    select: {
      id: true, companyId: true, syncIntervalMinutes: true, lastSyncedAt: true,
      syncRuns: { where: { status: 'running' }, select: { id: true }, take: 1 },
    },
    take: 100,
  });
  const due = candidates.filter((connection) => {
    if (connection.syncRuns.length) return false;
    const last = connection.lastSyncedAt?.getTime() ?? 0;
    return now - last >= connection.syncIntervalMinutes * 60_000;
  }).slice(0, 10);

  const results = [];
  for (const connection of due) {
    try {
      const result = await runConnectionSync({ companyId: connection.companyId, connectionId: connection.id, trigger: 'scheduled' });
      results.push({ connectionId: connection.id, ok: true, runId: result.runId, status: result.status });
    } catch (error) {
      results.push({ connectionId: connection.id, ok: false, error: error instanceof Error ? error.message : 'Sync failed' });
    }
  }
  return NextResponse.json({ checked: candidates.length, processed: results.length, results });
}

function isAuthorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header?.startsWith('Bearer ')) return false;
  const supplied = header.slice(7);
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}
