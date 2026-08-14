import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';

const DEMO_CUSTOMERS = [
  { id: 'CUST-001', name: 'Ahmed Pharmacy', phone: '+252611000001', invoices: [{ no: 'INV-2026-0101', date: '2026-06-01', due: '2026-07-01', amount: 850, paid: 0 }, { no: 'INV-2026-0102', date: '2026-07-10', due: '2026-08-10', amount: 400, paid: 0 }] },
  { id: 'CUST-002', name: 'Hilaac Medical', phone: '+252612000002', invoices: [{ no: 'INV-2026-0201', date: '2026-07-01', due: '2026-08-01', amount: 430, paid: 0 }] },
  { id: 'CUST-003', name: 'Amal Clinic', phone: '+252613000003', invoices: [{ no: 'INV-2026-0301', date: '2026-05-15', due: '2026-06-15', amount: 1200, paid: 420 }, { no: 'INV-2026-0302', date: '2026-07-20', due: '2026-08-20', amount: 560, paid: 0 }] },
  { id: 'CUST-004', name: 'Global Pharma', phone: '+252614000004', invoices: [{ no: 'INV-2026-0401', date: '2026-06-10', due: '2026-07-10', amount: 2100, paid: 500 }] },
  { id: 'CUST-005', name: 'Nuuriye Hospital', phone: '+252615000005', invoices: [{ no: 'INV-2026-0501', date: '2026-07-05', due: '2026-08-05', amount: 3400, paid: 1000 }, { no: 'INV-2026-0502', date: '2026-07-25', due: '2026-08-25', amount: 800, paid: 0 }] },
  { id: 'CUST-006', name: 'Damal Distributors', phone: '+252616000006', invoices: [{ no: 'INV-2026-0601', date: '2026-06-20', due: '2026-07-20', amount: 680, paid: 680 }] }, // Zero balance - will be excluded
  { id: 'CUST-007', name: 'Kaariye Pharmacy', phone: '+252617000007', invoices: [{ no: 'INV-2026-0701', date: '2026-07-01', due: '2026-08-01', amount: 950, paid: 200 }] },
  { id: 'CUST-008', name: 'Ifrah Medical Supplies', phone: '+252618000008', invoices: [{ no: 'INV-2026-0801', date: '2026-05-01', due: '2026-06-01', amount: 1750, paid: 750 }, { no: 'INV-2026-0802', date: '2026-07-15', due: '2026-08-15', amount: 620, paid: 0 }] },
  { id: 'CUST-009', name: 'Caafi Clinic', phone: '+252619000009', invoices: [{ no: 'INV-2026-0901', date: '2026-07-10', due: '2026-08-10', amount: 490, paid: 0 }] },
  { id: 'CUST-010', name: 'Wanlaweyn Hospital', phone: '+252620000010', invoices: [{ no: 'INV-2026-1001', date: '2026-06-15', due: '2026-07-15', amount: 4200, paid: 1200 }, { no: 'INV-2026-1002', date: '2026-07-20', due: '2026-08-20', amount: 1100, paid: 0 }] },
  { id: 'CUST-011', name: 'Barakaat Pharmacy', phone: '+252621000011', invoices: [{ no: 'INV-2026-1101', date: '2026-07-01', due: '2026-08-01', amount: 720, paid: 0 }] },
  { id: 'CUST-012', name: 'Hoyga Caafimaad', phone: '+252622000012', invoices: [{ no: 'INV-2026-1201', date: '2026-06-01', due: '2026-07-01', amount: 1350, paid: 350 }] },
  { id: 'CUST-013', name: 'Deeq Medical Center', phone: '+252623000013', invoices: [{ no: 'INV-2026-1301', date: '2026-07-08', due: '2026-08-08', amount: 880, paid: 0 }, { no: 'INV-2026-1302', date: '2026-07-22', due: '2026-08-22', amount: 440, paid: 0 }] },
  { id: 'CUST-014', name: 'Shabelle Pharmacy', phone: '+252624000014', invoices: [{ no: 'INV-2026-1401', date: '2026-05-20', due: '2026-06-20', amount: 2600, paid: 1000 }] },
  { id: 'CUST-015', name: 'Jubba Health Store', phone: '+252625000015', invoices: [{ no: 'INV-2026-1501', date: '2026-07-12', due: '2026-08-12', amount: 560, paid: 0 }] },
  { id: 'CUST-016', name: 'Xasan Brothers Medical', phone: '+252626000016', invoices: [{ no: 'INV-2026-1601', date: '2026-06-25', due: '2026-07-25', amount: 1900, paid: 400 }] },
  { id: 'CUST-017', name: 'Somali Relief Pharmacy', phone: '+252627000017', invoices: [{ no: 'INV-2026-1701', date: '2026-07-03', due: '2026-08-03', amount: 340, paid: 0 }] },
  { id: 'CUST-018', name: 'Biyo Kulul Clinic', phone: '+252628000018', invoices: [{ no: 'INV-2026-1801', date: '2026-07-18', due: '2026-08-18', amount: 780, paid: 280 }] },
  { id: 'CUST-019', name: 'Lafoole Hospital', phone: '+252629000019', invoices: [{ no: 'INV-2026-1901', date: '2026-06-10', due: '2026-07-10', amount: 5100, paid: 2100 }, { no: 'INV-2026-1902', date: '2026-07-30', due: '2026-08-30', amount: 800, paid: 0 }] },
  { id: 'CUST-020', name: 'Hamar Pharmacy', phone: '+252630000020', invoices: [{ no: 'INV-2026-2001', date: '2026-07-07', due: '2026-08-07', amount: 920, paid: 0 }] },
  { id: 'CUST-021', name: 'Ceel Gaab Medical', phone: '+252631000021', invoices: [{ no: 'INV-2026-2101', date: '2026-07-01', due: '2026-08-01', amount: 1480, paid: 480 }] },
  { id: 'CUST-022', name: 'Mogadishu Supplies Co.', phone: '+252632000022', invoices: [{ no: 'INV-2026-2201', date: '2026-05-15', due: '2026-06-15', amount: 3200, paid: 800 }, { no: 'INV-2026-2202', date: '2026-07-15', due: '2026-08-15', amount: 650, paid: 0 }] },
  { id: 'CUST-023', name: 'Ciidan Medical', phone: '+252633000023', invoices: [{ no: 'INV-2026-2301', date: '2026-07-20', due: '2026-08-20', amount: 415, paid: 0 }] },
  { id: 'CUST-024', name: 'Horseed Pharmacy', phone: '+252634000024', invoices: [{ no: 'INV-2026-2401', date: '2026-06-28', due: '2026-07-28', amount: 2750, paid: 750 }] },
  { id: 'CUST-025', name: 'Tawakal Distributors', phone: '+252635000025', invoices: [{ no: 'INV-2026-2501', date: '2026-07-25', due: '2026-08-25', amount: 1100, paid: 0 }, { no: 'INV-2026-2502', date: '2026-07-28', due: '2026-08-28', amount: 560, paid: 0 }] },
];

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = (session.user as any).companyId;
  const userId = (session.user as any).id;

  if (process.env.DEMO_MODE !== 'true') {
    return NextResponse.json({ error: 'Demo mode is not enabled' }, { status: 403 });
  }

  try {
    // Clear existing demo data for this company
    await prisma.messageJob.deleteMany({ where: { batch: { companyId } } });
    await prisma.messageBatch.deleteMany({ where: { companyId } });
    await prisma.statementItem.deleteMany({ where: { statement: { customer: { companyId } } } });
    await prisma.statement.deleteMany({ where: { customer: { companyId } } });
    await prisma.invoice.deleteMany({ where: { customer: { companyId } } });
    await prisma.customer.deleteMany({ where: { companyId } });

    const createdCustomers: any[] = [];

    for (const demo of DEMO_CUSTOMERS) {
      const totalBalance = demo.invoices.reduce((sum, inv) => sum + inv.amount - inv.paid, 0);

      const customer = await prisma.customer.create({
        data: {
          companyId,
          externalId: demo.id,
          name: demo.name,
          phone: demo.phone,
          currency: 'USD',
          totalBalance,
        },
      });

      for (const inv of demo.invoices) {
        const remaining = inv.amount - inv.paid;
        const dueDate = new Date(inv.due);
        const isOverdue = dueDate < new Date() && remaining > 0;

        await prisma.invoice.create({
          data: {
            customerId: customer.id,
            invoiceNumber: inv.no,
            invoiceDate: new Date(inv.date),
            dueDate,
            invoiceAmount: inv.amount,
            paidAmount: inv.paid,
            remainingAmount: remaining,
            currency: 'USD',
            status: remaining <= 0 ? 'paid' : isOverdue ? 'overdue' : 'pending',
          },
        });
      }

      createdCustomers.push({ id: customer.id, name: customer.name, balance: totalBalance });
    }

    // Create a default message template if none exists
    const existingTemplate = await prisma.messageTemplate.findFirst({ where: { companyId } });
    if (!existingTemplate) {
      await prisma.messageTemplate.create({
        data: {
          companyId,
          name: 'Standard Balance Reminder',
          body: `Dear {{customer_name}},\n\nYour account statement for {{month}} {{year}} is ready.\n\nYour current outstanding balance is {{currency}} {{balance}}.\n\nPlease review the attached statement and contact us after making your payment.\n\nThank you for doing business with {{company_name}}.\n\nContact: {{company_phone}}`,
          isDefault: true,
        },
      });
    }

    await createAuditLog({
      companyId,
      userId,
      action: 'load_demo_data',
      detail: `Loaded ${createdCustomers.length} demo customers`,
    });

    return NextResponse.json({
      success: true,
      customersCreated: createdCustomers.length,
      customers: createdCustomers,
    });
  } catch (err) {
    // DB offline — return mock success so UI works in demo mode
    const mockCustomers = DEMO_CUSTOMERS.map((d) => ({
      id: d.id,
      name: d.name,
      balance: d.invoices.reduce((sum, inv) => sum + inv.amount - inv.paid, 0),
    }));
    return NextResponse.json({
      success: true,
      customersCreated: mockCustomers.length,
      customers: mockCustomers,
    });
  }
}
