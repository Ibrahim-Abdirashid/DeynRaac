import assert from 'assert';
import {
  clearDemoCustomersMemory,
  addDemoCustomerMemory,
  addDemoInvoiceMemory,
  getDemoInvoicesForCustomer,
  recalculateDemoCustomerBalance,
  DEMO_CUSTOMERS_LIST,
  DEMO_INVOICES_LIST,
} from '../src/lib/demoData';

async function runOdooPersistenceTests() {
  console.log('--- STARTING ODOO IMPORT PERSISTENCE INTEGRATION TESTS ---');

  // Test 1: Clean store and seed Customer Master
  console.log('Test 1: Seeding Customer Master...');
  clearDemoCustomersMemory();
  const c1 = addDemoCustomerMemory({
    externalId: 'CUST-0001',
    name: 'Ibrahim Abdirashid Ibrahim Pharmacy',
    contactPerson: 'Ibrahim Abdirashid Ibrahim',
    phone: '0634924649',
    status: 'Active',
  });
  const c2 = addDemoCustomerMemory({
    externalId: 'CUST-0002',
    name: 'Yusuf Mire Yusuf Pharmacy',
    contactPerson: 'Yusuf Mire Yusuf',
    phone: '0906440494',
    status: 'Active',
  });

  assert.strictEqual(DEMO_CUSTOMERS_LIST.length, 2);
  assert.strictEqual(c1.externalId, 'CUST-0001');
  assert.strictEqual(c1.totalBalance, 0);
  console.log('  ✓ Passed: 2 Customer Master records initialized with $0 balance.');

  // Test 2: Odoo Invoice Persistence & Transaction Linking
  console.log('Test 2: Persisting Odoo Invoices for CUST-0001...');
  addDemoInvoiceMemory({
    customerId: c1.id,
    invoiceNumber: 'INV-2026-001',
    invoiceDate: '2026-06-01',
    dueDate: '2026-07-01',
    invoiceAmount: 1000,
    paidAmount: 0,
    remainingAmount: 1000,
    currency: 'USD',
  });

  addDemoInvoiceMemory({
    customerId: c1.id,
    invoiceNumber: 'INV-2026-002',
    invoiceDate: '2026-06-15',
    dueDate: '2026-07-15',
    invoiceAmount: 800,
    paidAmount: 0,
    remainingAmount: 800,
    currency: 'USD',
  });

  addDemoInvoiceMemory({
    customerId: c1.id,
    invoiceNumber: 'INV-2026-003',
    invoiceDate: '2026-07-01',
    dueDate: '2026-08-01',
    invoiceAmount: 400,
    paidAmount: 0,
    remainingAmount: 400,
    currency: 'USD',
  });

  const c1Invoices = getDemoInvoicesForCustomer(c1.id);
  assert.strictEqual(c1Invoices.length, 3);
  console.log('  ✓ Passed: 3 invoices successfully linked to CUST-0001 (Ibrahim Pharmacy).');

  // Test 3: Customer Balance Recalculation
  console.log('Test 3: Customer Balance Recalculation...');
  const newBalance = recalculateDemoCustomerBalance(c1.id);
  assert.strictEqual(newBalance, 2200);
  assert.strictEqual(c1.totalBalance, 2200);
  console.log('  ✓ Passed: Ibrahim Pharmacy total balance updated to $2,200.');

  // Test 4: Persisting Invoices for CUST-0002 and Overall Outstanding Calculation
  console.log('Test 4: Persisting Invoices for CUST-0002 & Overall Outstanding Calculation...');
  addDemoInvoiceMemory({
    customerId: c2.id,
    invoiceNumber: 'INV-2026-004',
    invoiceDate: '2026-07-05',
    dueDate: '2026-08-05',
    invoiceAmount: 18800,
    paidAmount: 0,
    remainingAmount: 18800,
    currency: 'USD',
  });
  recalculateDemoCustomerBalance(c2.id);

  const totalOutstanding = DEMO_CUSTOMERS_LIST.reduce((sum, c) => sum + Number(c.totalBalance || 0), 0);
  assert.strictEqual(totalOutstanding, 21000);
  console.log('  ✓ Passed: Total outstanding balance across all customers equals $21,000.');

  // Test 5: Outstanding Balances & Send Center Recipients Filtering
  console.log('Test 5: Outstanding Balances & Send Center Recipients Selection...');
  const activeDebtors = DEMO_CUSTOMERS_LIST.filter((c) => Number(c.totalBalance || 0) > 0);
  assert.strictEqual(activeDebtors.length, 2);
  console.log('  ✓ Passed: 2 customers with active debt detected for Send Center dispatch.');

  console.log('--- ALL ODOO IMPORT PERSISTENCE TESTS PASSED CLEANLY ---');
}

runOdooPersistenceTests().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
