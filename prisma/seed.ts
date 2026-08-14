import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Seeding database...');

  const company = await prisma.company.upsert({
    where: { id: 'company-somhealth' },
    update: {},
    create: {
      id: 'company-somhealth',
      name: 'SomHealth Pharmaceutical Supplies',
      phone: '+252611234567',
      email: 'accounts@somhealth.com',
      address: 'Mogadishu, Somalia',
      currency: 'USD',
      paymentInstructions:
        'Please pay to:\nSalaam Bank – Account: 1001234567\nPremier Bank – Account: 2009876543\nEVC Plus: +252611234567\n\nInclude your customer ID in the reference.',
    },
  });
  console.log('Company:', company.name);

  const passwordHash = await bcrypt.hash(
    process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234',
    12,
  );
  const user = await prisma.user.upsert({
    where: { email: 'admin@somhealth.com' },
    update: {},
    create: {
      email: 'admin@somhealth.com',
      name: 'System Admin',
      password: passwordHash,
      role: 'admin',
      companyId: company.id,
    },
  });
  console.log('Admin user:', user.email);

  const headquarters = await prisma.branch.upsert({
    where: { companyId_code: { companyId: company.id, code: 'HQ' } },
    update: {},
    create: {
      companyId: company.id,
      code: 'HQ',
      name: `${company.name} Headquarters`,
      type: 'headquarters',
      address: company.address,
    },
  });
  await prisma.organizationMembership.upsert({
    where: { companyId_userId: { companyId: company.id, userId: user.id } },
    update: { role: 'owner', status: 'active' },
    create: { companyId: company.id, userId: user.id, role: 'owner', status: 'active' },
  });
  console.log('Headquarters:', headquarters.name);

  await prisma.messageTemplate.upsert({
    where: { id: 'template-default' },
    update: {},
    create: {
      id: 'template-default',
      companyId: company.id,
      name: 'Standard Balance Reminder',
      body: `Dear {{customer_name}},\n\nYour account statement for {{month}} {{year}} is ready.\n\nOutstanding Balance: {{currency}} {{balance}}\n\nPlease review the attached PDF statement.\n\nThank you for your business with {{company_name}}.\n\n{{company_phone}}`,
      isDefault: true,
    },
  });
  console.log('Default template created');
  console.log('Seed complete.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); await pool.end(); });
