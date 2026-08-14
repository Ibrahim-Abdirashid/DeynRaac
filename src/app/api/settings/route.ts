import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  try {
    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });

    const templates = await prisma.messageTemplate.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ company, templates });
  } catch (err) {
    const { DEMO_COMPANY, DEMO_TEMPLATES_LIST } = await import('@/lib/demoData');
    return NextResponse.json({ company: DEMO_COMPANY, templates: DEMO_TEMPLATES_LIST });
  }
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const body = await req.json();
  const { name, phone, email, address, currency, paymentInstructions } = body;

  const company = await prisma.company.update({
    where: { id: companyId },
    data: { name, phone, email, address, currency, paymentInstructions },
  });

  return NextResponse.json({ company });
}
