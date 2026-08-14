import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get('search') ?? '';
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const skip = (page - 1) * limit;

  const where = {
    customer: {
      companyId,
      isActive: true,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    },
  };

  try {
    const [statements, total] = await Promise.all([
      prisma.statement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { statementDate: 'desc' },
        include: {
          customer: { select: { name: true, phone: true, externalId: true } },
        },
      }),
      prisma.statement.count({ where }),
    ]);

    return NextResponse.json({ statements, total, page, limit });
  } catch (err) {
    const { DEMO_STATEMENTS_LIST } = await import('@/lib/demoData');
    let filtered = DEMO_STATEMENTS_LIST;
    if (search) {
      filtered = filtered.filter(
        (s) =>
          s.customer.name.toLowerCase().includes(search.toLowerCase()) ||
          s.customer.phone.includes(search) ||
          s.customer.externalId.toLowerCase().includes(search.toLowerCase())
      );
    }
    const paginated = filtered.slice(skip, skip + limit);
    return NextResponse.json({ statements: paginated, total: filtered.length, page, limit });
  }
}
