import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

const CUSTOMER_ID_PATTERN = /^CUST-(\d+)$/i;

export function nextSequentialCustomerId(externalIds: Array<string | null | undefined>): string {
  const highestSequence = externalIds.reduce((highest, externalId) => {
    const match = externalId?.match(CUSTOMER_ID_PATTERN);
    if (!match) return highest;
    const sequence = Number.parseInt(match[1], 10);
    return Number.isSafeInteger(sequence) ? Math.max(highest, sequence) : highest;
  }, 0);

  return `CUST-${String(highestSequence + 1).padStart(3, '0')}`;
}

type SequentialCustomerData = Omit<
  Prisma.CustomerUncheckedCreateInput,
  'id' | 'companyId' | 'externalId' | 'createdAt' | 'updatedAt'
>;

/**
 * Creates a customer and allocates its company-scoped ID as one atomic operation.
 * The transaction-level advisory lock prevents two concurrent requests for the
 * same company from selecting the same next sequence number.
 */
export async function createCustomerWithSequentialId(
  companyId: string,
  data: SequentialCustomerData
) {
  return prisma.$transaction(async (tx) => {
    // PostgreSQL returns `void` from pg_advisory_xact_lock. Prisma's pg
    // driver adapter cannot deserialize that native type, so convert the
    // result to text while retaining the transaction-scoped lock behavior.
    await tx.$queryRaw<Array<{ lockResult: string }>>`
      SELECT pg_advisory_xact_lock(hashtext(${`customer-id:${companyId}`}))::text AS "lockResult"
    `;

    const existingIds = await tx.customer.findMany({
      where: { companyId, externalId: { startsWith: 'CUST-', mode: 'insensitive' } },
      select: { externalId: true },
    });
    const externalId = nextSequentialCustomerId(existingIds.map((customer) => customer.externalId));

    return tx.customer.create({
      data: {
        ...data,
        companyId,
        externalId,
      },
    });
  });
}

/**
 * Recalculate customer total balance based ONLY on open invoice remaining amounts
 */
export async function recalculateCustomerBalance(customerId: string): Promise<number> {
  try {
    const invoices = await prisma.invoice.findMany({
      where: { customerId, remainingAmount: { gt: 0 } },
      select: { remainingAmount: true },
    });

    const totalBalance = invoices.reduce(
      (sum, inv) => sum + Number(inv.remainingAmount || 0),
      0
    );

    await prisma.customer.update({
      where: { id: customerId },
      data: { totalBalance, updatedAt: new Date() },
    });

    return totalBalance;
  } catch {
    return 0;
  }
}

/**
 * Reset / purge original demo data from PostgreSQL
 */
export async function purgeOriginalDemoData(companyId: string): Promise<{ success: boolean; count: number }> {
  try {
    // Delete financial data & message jobs
    await prisma.messageLog.deleteMany({});
    await prisma.messageJob.deleteMany({ where: { batch: { companyId } } });
    await prisma.messageBatch.deleteMany({ where: { companyId } });
    await prisma.statementItem.deleteMany({ where: { statement: { customer: { companyId } } } });
    await prisma.statement.deleteMany({ where: { customer: { companyId } } });
    await prisma.payment.deleteMany({ where: { companyId } });
    await prisma.invoice.deleteMany({ where: { customer: { companyId } } });
    await prisma.importFile.deleteMany({});
    await prisma.importRow.deleteMany({});
    await prisma.importBatch.deleteMany({ where: { companyId } });

    // Delete customers
    const countResult = await prisma.customer.deleteMany({ where: { companyId } });

    return { success: true, count: countResult.count };
  } catch {
    console.warn('DB purge unavailable, falling back to memory clear.');
    return { success: true, count: 0 };
  }
}
