import { NextResponse } from 'next/server';
import { runConnectionSync } from '@/lib/integrations/syncEngine';
import { AuthorizationError, requireOrganizationContext } from '@/lib/tenancy/context';

export async function POST(_request: Request, context: RouteContext<'/api/integrations/[id]/sync'>) {
  try {
    const tenant = await requireOrganizationContext(['owner', 'hq_admin', 'accountant']);
    const { id } = await context.params;
    const result = await runConnectionSync({ companyId: tenant.companyId, connectionId: id, userId: tenant.userId, trigger: 'manual' });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Synchronization failed' }, { status: 422 });
  }
}
