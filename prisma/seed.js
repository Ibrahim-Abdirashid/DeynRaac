/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const company = await prisma.company.upsert({
    where: { id: 'company-somhealth' },
    update: {},
    create: {
      id: 'company-somhealth',
      name: 'SomHealth Pharmaceutical Supplies',
      phone: '+252611234567',
      email: 'accounts@somhealth.com',
      currency: 'USD',
    },
  });

  const password = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || 'Admin@1234', 12);
  const user = await prisma.user.upsert({
    where: { email: 'admin@somhealth.com' },
    update: { companyId: company.id },
    create: {
      email: 'admin@somhealth.com',
      name: 'System Admin',
      password,
      role: 'admin',
      companyId: company.id,
    },
  });

  await prisma.branch.upsert({
    where: { companyId_code: { companyId: company.id, code: 'HQ' } },
    update: {},
    create: {
      companyId: company.id,
      code: 'HQ',
      name: `${company.name} Headquarters`,
      type: 'headquarters',
    },
  });
  await prisma.organizationMembership.upsert({
    where: { companyId_userId: { companyId: company.id, userId: user.id } },
    update: { role: 'owner', status: 'active' },
    create: { companyId: company.id, userId: user.id, role: 'owner', status: 'active' },
  });

  await prisma.messageTemplate.upsert({
    where: { id: 'template-default' },
    update: {},
    create: {
      id: 'template-default',
      companyId: company.id,
      name: 'Standard Balance Reminder',
      body: 'Dear {{customer_name}},\n\nYour account statement for {{month}} {{year}} is ready.\n\nOutstanding Balance: {{currency}} {{balance}}',
      isDefault: true,
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
