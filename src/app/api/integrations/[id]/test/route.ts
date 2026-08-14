import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createConnector } from '@/lib/integrations/factory';
import { AuthorizationError, requireOrganizationContext } from '@/lib/tenancy/context';

export async function POST(_request: Request, context: RouteContext<'/api/integrations/[id]/test'>) {
  try {
    const tenant = await requireOrganizationContext(['owner', 'hq_admin']);
    const { id } = await context.params;
    const connection = await prisma.integrationConnection.findFirst({ where: { id, companyId: tenant.companyId } });
    if (!connection) return NextResponse.json({ error: 'Integration connection not found' }, { status: 404 });
    const result = await createConnector(connection).testConnection();
    await prisma.integrationConnection.update({ where: { id }, data: { status: 'connected', providerVersion: result.providerVersion, lastError: null } });
    return NextResponse.json({ result });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Connection test failed' }, { status: 422 });
  }
}
