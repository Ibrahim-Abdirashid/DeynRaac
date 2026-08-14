import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, requireOrganizationContext } from '@/lib/tenancy/context';

const mappingSchema = z.object({
  mappings: z.array(z.object({ mappingId: z.string().cuid(), branchId: z.string().cuid() })).min(1).max(100),
});

export async function PATCH(request: Request, route: { params: Promise<{ id: string }> }) {
  try {
    const context = await requireOrganizationContext(['owner', 'hq_admin']);
    const { id } = await route.params;
    const parsed = mappingSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'Invalid branch mappings', issues: parsed.error.flatten() }, { status: 400 });
    const connection = await prisma.integrationConnection.findFirst({ where: { id, companyId: context.companyId }, select: { id: true } });
    if (!connection) return NextResponse.json({ error: 'Integration connection not found' }, { status: 404 });
    const branchIds = [...new Set(parsed.data.mappings.map((mapping) => mapping.branchId))];
    const branches = await prisma.branch.count({ where: { companyId: context.companyId, id: { in: branchIds }, isActive: true } });
    if (branches !== branchIds.length) return NextResponse.json({ error: 'One or more branches do not belong to this organization' }, { status: 400 });
    const mappings = await prisma.integrationBranchMapping.findMany({ where: { connectionId: id, id: { in: parsed.data.mappings.map((mapping) => mapping.mappingId) } }, select: { id: true } });
    if (mappings.length !== parsed.data.mappings.length) return NextResponse.json({ error: 'One or more integration mappings are invalid' }, { status: 400 });
    await prisma.$transaction(parsed.data.mappings.map((mapping) => prisma.integrationBranchMapping.update({ where: { id: mapping.mappingId }, data: { branchId: mapping.branchId } })));
    await prisma.auditLog.create({ data: { companyId: context.companyId, userId: context.userId, action: 'integration_branches_mapped', entityType: 'integration_connection', entityId: id, detail: `Updated ${parsed.data.mappings.length} branch mappings` } });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to update branch mappings' }, { status: 500 });
  }
}
