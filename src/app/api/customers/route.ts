import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { DEMO_CUSTOMERS_LIST, getDemoInvoicesForCustomer } from '@/lib/demoData';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const companyId = (session.user as any).companyId ?? 'company-somhealth';
  const { searchParams } = new URL(req.url);
  const search = searchParams.get('search') ?? '';
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const skip = (page - 1) * limit;

  const hasBalance = searchParams.get('hasBalance') === 'true';

  const where: any = {
    companyId,
    isActive: true,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search } },
            { externalId: { contains: search } },
          ],
        }
      : {}),
  };

  if (hasBalance) {
    where.totalBalance = { gt: 0 };
  }

  try {
    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: 'asc' },
        include: {
          _count: { select: { invoices: true, statements: true, messageJobs: true } },
        },
      }),
      prisma.customer.count({ where }),
    ]);

    return NextResponse.json({ customers, total, page, limit });
  } catch (err) {
    let filtered = DEMO_CUSTOMERS_LIST;
    if (search) {
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) ||
          c.phone.includes(search) ||
          c.externalId.toLowerCase().includes(search.toLowerCase())
      );
    }
    if (hasBalance) {
      filtered = filtered.filter((c) => Number(c.totalBalance || 0) > 0);
    }
    const paginated = filtered.slice(skip, skip + limit).map((c) => {
      const invoices = getDemoInvoicesForCustomer(c.id);
      return {
        ...c,
        _count: {
          invoices: invoices.length,
          statements: 0,
          messageJobs: 0,
        },
      };
    });

    return NextResponse.json({ customers: paginated, total: filtered.length, page, limit });
  }
}
