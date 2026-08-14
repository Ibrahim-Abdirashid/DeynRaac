import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export type AuditAction =
  | 'login'
  | 'logout'
  | 'import_file'
  | 'import_accepted'
  | 'import_rejected'
  | 'import_odoo_confirmed'
  | 'delete_import'
  | 'generate_statements'
  | 'start_batch'
  | 'pause_batch'
  | 'resume_batch'
  | 'stop_batch'
  | 'send_message'
  | 'retry_message'
  | 'retry_batch_failed'
  | 'reset_message_history'
  | 'change_template'
  | 'update_settings'
  | 'load_demo_data'
  | 'create_customer'
  | 'update_customer'
  | 'delete_customer';

export async function createAuditLog(params: {
  companyId?: string;
  userId?: string;
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  detail?: string;
  ipAddress?: string;
}): Promise<void> {
  try {
    const [company, user] = await Promise.all([
      params.companyId
        ? prisma.company.findUnique({ where: { id: params.companyId }, select: { id: true } })
        : Promise.resolve(null),
      params.userId
        ? prisma.user.findUnique({ where: { id: params.userId }, select: { id: true } })
        : Promise.resolve(null),
    ]);

    const data: Prisma.AuditLogUncheckedCreateInput = {
      ...params,
      // Demo JWTs can contain synthetic IDs. Never submit an unverified value
      // to a PostgreSQL foreign-key column.
      companyId: company?.id ?? null,
      userId: user?.id ?? null,
    };

    try {
      await prisma.auditLog.create({ data });
    } catch (err: unknown) {
      // A verified row could still be deleted between the lookup and insert.
      // Retry without optional attribution so audit logging remains best-effort
      // and can never break the operation being audited.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        await prisma.auditLog.create({
          data: { ...data, companyId: null, userId: null },
        });
        return;
      }
      throw err;
    }
  } catch (err: unknown) {
    // Never let audit logging crash the main flow
    console.error('[AuditLog] Failed to write audit log:', err);
  }
}
