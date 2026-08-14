import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizePhone } from '@/lib/accountingImporter';
import { createCustomerWithSequentialId } from '@/lib/customerHelper';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as { companyId?: string }).companyId ?? 'company-somhealth';

  try {
    const body = await req.json();
    const name = String(body.name ?? '').trim();
    const rawPhone = String(body.phone ?? '').trim();

    if (!name) return NextResponse.json({ error: 'Business name is required' }, { status: 400 });
    if (!rawPhone) return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });

    const phoneResult = normalizePhone(rawPhone);
    if (!phoneResult.isValid) {
      return NextResponse.json({ error: 'Invalid phone number format' }, { status: 400 });
    }

    const normalizedPhone = phoneResult.normalizedPhone;
    try {
      // Check duplicate phone warning / conflict check
      const existingPhone = await prisma.customer.findFirst({
        where: { companyId, phone: normalizedPhone },
      });

      const customer = await createCustomerWithSequentialId(companyId, {
        name,
        contactPerson: body.contactPerson?.trim() || null,
        phone: normalizedPhone,
        originalPhone: phoneResult.originalPhone,
        email: body.email?.trim() || null,
        address: body.address?.trim() || null,
        city: body.city?.trim() || null,
        paymentTerms: body.paymentTerms?.trim() || null,
        creditLimit: body.creditLimit ? parseFloat(String(body.creditLimit)) : null,
        notes: body.notes?.trim() || null,
        status: body.status || 'active',
        currency: body.currency || 'USD',
        totalBalance: 0,
        isActive: true,
      });

      return NextResponse.json({
        success: true,
        customer,
        warning: existingPhone ? `Note: Phone number ${normalizedPhone} is also used by ${existingPhone.name}` : undefined,
      });
    } catch (dbError: unknown) {
      if (dbError instanceof Prisma.PrismaClientKnownRequestError && dbError.code === 'P2002') {
        return NextResponse.json({ error: 'Could not allocate a unique customer ID. Please retry.' }, { status: 409 });
      }
      console.error('Customer database create failed:', dbError);
      return NextResponse.json(
        { error: 'Customer-ka database-ka laguma save-gareyn. Hubi in app iyo database-ku socdaan, kadib mar kale isku day.' },
        { status: 503 }
      );
    }
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create customer' },
      { status: 500 }
    );
  }
}
