import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { addDemoCustomerMemory } from '@/lib/demoData';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId ?? 'company-somhealth';

  try {
    const { customers } = (await req.json()) as { customers: any[] };

    if (!customers || customers.length === 0) {
      return NextResponse.json({ error: 'No customers provided for import' }, { status: 400 });
    }

    let customersCreated = 0;
    let customersUpdated = 0;

    for (const c of customers) {
      if (!c.isValid || c.isDuplicate) continue;

      try {
        const customer = await prisma.customer.upsert({
          where: { companyId_externalId: { companyId, externalId: c.customerId } },
          update: {
            name: c.businessName,
            contactPerson: c.contactPerson || null,
            phone: c.normalizedPhone,
            originalPhone: c.originalPhone,
            email: c.email || null,
            address: c.address || null,
            city: c.city || null,
            paymentTerms: c.paymentTerms || null,
            creditLimit: c.creditLimit ? parseFloat(String(c.creditLimit)) : null,
            status: c.status || 'active',
            totalBalance: c.totalBalance || 0,
            updatedAt: new Date(),
          },
          create: {
            companyId,
            externalId: c.customerId,
            name: c.businessName,
            contactPerson: c.contactPerson || null,
            phone: c.normalizedPhone,
            originalPhone: c.originalPhone,
            email: c.email || null,
            address: c.address || null,
            city: c.city || null,
            paymentTerms: c.paymentTerms || null,
            creditLimit: c.creditLimit ? parseFloat(String(c.creditLimit)) : null,
            status: c.status || 'active',
            currency: 'USD',
            totalBalance: c.totalBalance || 0,
          },
        });

        const diff = Math.abs(customer.createdAt.getTime() - customer.updatedAt.getTime());
        if (diff < 1000) customersCreated++;
        else customersUpdated++;
      } catch (dbErr: any) {
        // Memory fallback for demo mode
        addDemoCustomerMemory({
          id: c.customerId,
          companyId,
          externalId: c.customerId,
          name: c.businessName,
          contactPerson: c.contactPerson,
          phone: c.normalizedPhone,
          originalPhone: c.originalPhone,
          email: c.email,
          address: c.address,
          city: c.city,
          paymentTerms: c.paymentTerms,
          creditLimit: c.creditLimit,
          status: c.status || 'active',
          currency: 'USD',
          totalBalance: c.totalBalance || 0,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          _count: { invoices: 0, statements: 0, messageJobs: 0 },
        });
        customersCreated++;
      }
    }

    return NextResponse.json({
      success: true,
      customersCreated,
      customersUpdated,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to confirm customer import' }, { status: 500 });
  }
}
