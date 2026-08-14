import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { DEFAULT_TEMPLATE } from '@/lib/templates/messageTemplate';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  try {
    const templates = await prisma.messageTemplate.findMany({
      where: { companyId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    return NextResponse.json({ templates });
  } catch (err) {
    const { DEMO_TEMPLATES_LIST } = await import('@/lib/demoData');
    return NextResponse.json({ templates: DEMO_TEMPLATES_LIST });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const { name, body, isDefault } = await req.json();
  if (!name || !body) return NextResponse.json({ error: 'name and body are required' }, { status: 400 });

  if (isDefault) {
    await prisma.messageTemplate.updateMany({ where: { companyId }, data: { isDefault: false } });
  }

  const template = await prisma.messageTemplate.create({
    data: { companyId, name, body, isDefault: !!isDefault },
  });

  return NextResponse.json({ template });
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;

  const { id, name, body, isDefault } = await req.json();
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  if (isDefault) {
    await prisma.messageTemplate.updateMany({ where: { companyId }, data: { isDefault: false } });
  }

  const template = await prisma.messageTemplate.update({
    where: { id },
    data: { name, body, isDefault: !!isDefault },
  });

  return NextResponse.json({ template });
}
