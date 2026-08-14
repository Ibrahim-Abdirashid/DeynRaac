import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { encryptCredentials } from '@/lib/integrations/credentials';
import { OdooConnector } from '@/lib/integrations/odoo/OdooConnector';
import { AuthorizationError, requireOrganizationContext } from '@/lib/tenancy/context';

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  provider: z.literal('odoo'),
  baseUrl: z.string().trim().url(),
  databaseName: z.string().trim().min(1).max(120),
  apiKey: z.string().min(8),
  username: z.string().trim().min(1).optional(),
  password: z.string().optional(),
  syncIntervalMinutes: z.number().int().min(5).max(1440).default(15),
});

export async function GET() {
  try {
    const context = await requireOrganizationContext();
    const connections = await prisma.integrationConnection.findMany({
      where: { companyId: context.companyId },
      select: {
        id: true, name: true, provider: true, status: true, baseUrl: true, databaseName: true,
        providerVersion: true, syncMode: true, syncIntervalMinutes: true, lastSyncedAt: true,
        lastSuccessfulAt: true, lastError: true, isActive: true, createdAt: true,
        _count: { select: { branchMappings: true, syncRuns: true } },
        branchMappings: {
          select: { id: true, externalId: true, externalName: true, branchId: true, branch: { select: { code: true, name: true, type: true } } },
          orderBy: { externalName: 'asc' },
        },
        syncRuns: {
          select: { id: true, status: true, trigger: true, startedAt: true, completedAt: true, customersWritten: true, invoicesWritten: true, paymentsWritten: true, errorCount: true },
          orderBy: { startedAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json({ connections });
  } catch (error) { return routeError(error); }
}

export async function POST(request: Request) {
  try {
    const context = await requireOrganizationContext(['owner', 'hq_admin']);
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'Invalid integration settings', issues: parsed.error.flatten() }, { status: 400 });
    const input = parsed.data;
    const connector = new OdooConnector({
      baseUrl: input.baseUrl, database: input.databaseName,
      credentials: { apiKey: input.apiKey, username: input.username, password: input.password },
    });
    const test = await connector.testConnection();
    const discoveredBranches = await connector.discoverBranches();
    const encryptedCredentials = encryptCredentials({
      apiKey: input.apiKey,
      ...(input.username ? { username: input.username } : {}),
      ...(input.password ? { password: input.password } : {}),
    });

    const connection = await prisma.$transaction(async (tx) => {
      const saved = await tx.integrationConnection.create({ data: {
        companyId: context.companyId, name: input.name, provider: input.provider, status: 'connected',
        baseUrl: input.baseUrl, databaseName: input.databaseName, providerVersion: test.providerVersion,
        encryptedCredentials, syncMode: 'incremental', syncIntervalMinutes: input.syncIntervalMinutes,
      } });
      for (let index = 0; index < discoveredBranches.length; index += 1) {
        const external = discoveredBranches[index];
        const code = uniqueBranchCode(external.code ?? external.name, external.externalId);
        const branch = await tx.branch.upsert({
          where: { companyId_code: { companyId: context.companyId, code } },
          update: { name: external.name },
          create: { companyId: context.companyId, code, name: external.name, type: index === 0 ? 'headquarters' : 'branch' },
        });
        await tx.integrationBranchMapping.create({ data: { connectionId: saved.id, branchId: branch.id, externalId: external.externalId, externalName: external.name } });
      }
      await tx.auditLog.create({ data: { companyId: context.companyId, userId: context.userId, action: 'integration_connected', entityType: 'integration_connection', entityId: saved.id, detail: `${input.provider} connection ${input.name} created with ${discoveredBranches.length} branch mappings` } });
      return saved;
    });
    return NextResponse.json({ connection: safeConnection(connection), test, discoveredBranches }, { status: 201 });
  } catch (error) { return routeError(error); }
}

function safeConnection(connection: { id: string; name: string; provider: string; status: string; providerVersion: string | null }) {
  return { id: connection.id, name: connection.name, provider: connection.provider, status: connection.status, providerVersion: connection.providerVersion };
}
function uniqueBranchCode(name: string, externalId: string): string {
  const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'BRANCH';
  return `${base}-${externalId}`.slice(0, 48);
}
function routeError(error: unknown) {
  if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const message = error instanceof Error ? error.message : 'Integration request failed';
  const status = /credential|authentication|permission/i.test(message) ? 400 : 500;
  return NextResponse.json({ error: message }, { status });
}
