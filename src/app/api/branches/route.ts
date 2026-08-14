import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, requireOrganizationContext } from '@/lib/tenancy/context';

export async function GET() {
  try {
    const context = await requireOrganizationContext();
    const branches = await prisma.branch.findMany({
      where: {
        companyId: context.companyId,
        isActive: true,
        ...(!context.allBranches ? { id: { in: context.branchIds } } : {}),
      },
      select: { id: true, code: true, name: true, type: true, parentId: true },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
    return NextResponse.json({ branches });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Unable to load branches' }, { status: 500 });
  }
}
