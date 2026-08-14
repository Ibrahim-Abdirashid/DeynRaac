import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export type OrganizationRole = 'owner' | 'hq_admin' | 'branch_manager' | 'collector' | 'accountant' | 'viewer';

export interface OrganizationContext {
  userId: string;
  companyId: string;
  role: OrganizationRole;
  allBranches: boolean;
  branchIds: string[];
}

export class AuthorizationError extends Error {
  constructor(message = 'Unauthorized', readonly status = 401) { super(message); }
}

export async function requireOrganizationContext(allowedRoles?: OrganizationRole[]): Promise<OrganizationContext> {
  const session = await auth();
  if (!session?.user?.id) throw new AuthorizationError();
  const legacyCompanyId = (session.user as { companyId?: string }).companyId;

  const membership = await prisma.organizationMembership.findFirst({
    where: {
      userId: session.user.id,
      status: 'active',
      ...(legacyCompanyId ? { companyId: legacyCompanyId } : {}),
    },
    include: { branchAccess: { select: { branchId: true } } },
  });
  const role = (membership?.role ?? normalizeLegacyRole((session.user as { role?: string }).role)) as OrganizationRole;
  const companyId = membership?.companyId ?? legacyCompanyId;
  if (!companyId) throw new AuthorizationError('No organization is associated with this user', 403);
  if (allowedRoles && !allowedRoles.includes(role)) throw new AuthorizationError('You do not have permission to perform this action', 403);
  const allBranches = role === 'owner' || role === 'hq_admin';
  return { userId: session.user.id, companyId, role, allBranches, branchIds: membership?.branchAccess.map((access) => access.branchId) ?? [] };
}

function normalizeLegacyRole(role?: string): OrganizationRole {
  if (role === 'admin') return 'owner';
  return 'viewer';
}
