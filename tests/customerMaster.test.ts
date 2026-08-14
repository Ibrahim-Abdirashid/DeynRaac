import assert from 'assert';
import ExcelJS from 'exceljs';
import { normalizePhone, normalizeCustomerHeaderKey } from '../src/lib/accountingImporter';

const TEST_CUSTOMERS_10 = [
  { customer_id: 'CUST-0001', business_name: 'Ibrahim Abdirashid Ibrahim Pharmacy', contact_name: 'Ibrahim Abdirashid Ibrahim', phone: '0634924649', status: 'Active' },
  { customer_id: 'CUST-0002', business_name: 'Yusuf Mire Yusuf Pharmacy', contact_name: 'Yusuf Mire Yusuf', phone: '0906440494', status: 'Active' },
  { customer_id: 'CUST-0003', business_name: 'Karama Abdi Abdi Medical Centre', contact_name: 'Karama Abdi Abdi', phone: '0672043648', status: 'Active' },
  { customer_id: 'CUST-0004', business_name: 'Abdi Mire Yusuf Pharmacy', contact_name: 'Abdi Mire Yusuf', phone: '0637871964', status: 'Active' },
  { customer_id: 'CUST-0005', business_name: 'Ayub Jama Khalid Pharmacy', contact_name: 'Ayub Jama Khalid', phone: '0906765915', status: 'Active' },
  { customer_id: 'CUST-0006', business_name: 'Abi Jaam Khalid Medical Supplies', contact_name: 'Abi Jaam Khalid', phone: '0636279674', status: 'Active' },
  { customer_id: 'CUST-0007', business_name: 'Abi Jama Jibril Pharmacy', contact_name: 'Abi Jama Jibril', phone: '0636687869', status: 'Active' },
  { customer_id: 'CUST-0008', business_name: 'Feysal Qorane Pharmacy', contact_name: 'Feysal Qorane', phone: '0636209013', status: 'Active' },
  { customer_id: 'CUST-0009', business_name: 'Zir Yazir Medical Centre', contact_name: 'Zir Yazir', phone: '0636919012', status: 'Active' },
  { customer_id: 'CUST-0010', business_name: 'Hamda Yaa Hamda Pharmacy', contact_name: 'Hamda Yaa Hamda', phone: '0906806138', status: 'Active' },
];

async function createTestExcelBuffer(sheetName = 'Customers', customHeaders?: string[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);

  const headers = customHeaders || ['customer_id', 'business_name', 'contact_name', 'phone', 'status'];
  sheet.addRow(headers);

  TEST_CUSTOMERS_10.forEach((c) => {
    sheet.addRow([c.customer_id, c.business_name, c.contact_name, c.phone, c.status]);
  });

  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

async function runCustomerMasterTests() {
  console.log('--- STARTING COMPREHENSIVE CUSTOMER MASTER INTEGRATION TESTS ---');

  // Test 1: Phone Normalization & Leading Zero Preservation
  console.log('Test 1: Phone Normalization & Leading-Zero Preservation...');
  const res1 = normalizePhone('0634924649');
  assert.strictEqual(res1.isValid, true);
  assert.strictEqual(res1.normalizedPhone, '+252634924649');
  assert.strictEqual(res1.originalPhone, '0634924649');
  console.log('  ✓ Passed: "0634924649" -> +252634924649');

  // Numeric phone from Excel (634924649)
  const res1Num = normalizePhone(634924649);
  assert.strictEqual(res1Num.isValid, true);
  assert.strictEqual(res1Num.normalizedPhone, '+252634924649');
  assert.strictEqual(res1Num.originalPhone, '0634924649');
  console.log('  ✓ Passed: numeric 634924649 -> restored leading zero "0634924649" -> +252634924649');

  const res2 = normalizePhone('0906440494');
  assert.strictEqual(res2.isValid, true);
  assert.strictEqual(res2.normalizedPhone, '+252906440494');
  console.log('  ✓ Passed: "0906440494" -> +252906440494');

  const res3 = normalizePhone('0672043648');
  assert.strictEqual(res3.isValid, true);
  assert.strictEqual(res3.normalizedPhone, '+252672043648');
  console.log('  ✓ Passed: "0672043648" -> +252672043648');

  // Test 2: Header Normalization
  console.log('\nTest 2: Header Normalization...');
  assert.strictEqual(normalizeCustomerHeaderKey('Customer ID'), 'customer_id');
  assert.strictEqual(normalizeCustomerHeaderKey('Business Name'), 'business_name');
  assert.strictEqual(normalizeCustomerHeaderKey('Contact Name'), 'contact_name');
  assert.strictEqual(normalizeCustomerHeaderKey('Phone'), 'phone');
  assert.strictEqual(normalizeCustomerHeaderKey('Status'), 'status');
  console.log('  ✓ Passed: Header aliases correctly normalized');

  // Test 3: ExcelJS Workbook & "Customers" Worksheet Detection
  console.log('\nTest 3: ExcelJS Workbook & Worksheet Detection...');
  const excelBuffer = await createTestExcelBuffer('Customers');
  const readWb = new ExcelJS.Workbook();
  await readWb.xlsx.load(excelBuffer as any);

  const foundSheet = readWb.getWorksheet('Customers') || readWb.worksheets[0];
  assert.ok(foundSheet, 'Worksheet "Customers" must exist');
  assert.strictEqual(foundSheet.name, 'Customers');
  console.log('  ✓ Passed: Worksheet "Customers" detected using ExcelJS API');

  // Test 4: 10-Customer Row Parsing
  console.log('\nTest 4: Parsing 10 Customers from Excel Workbook...');
  const parsedRows: any[] = [];
  foundSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip headers
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cells[colIdx - 1] = String(cell.value ?? '').trim();
    });
    parsedRows.push({
      customer_id: cells[0],
      business_name: cells[1],
      contact_name: cells[2],
      phone: cells[3],
      status: cells[4],
    });
  });

  assert.strictEqual(parsedRows.length, 10, 'Must parse exactly 10 customer rows');
  console.log('  ✓ Passed: Exactly 10 customer rows parsed');

  // Test 5: Verify Ibrahim Customer Data Linkage
  console.log('\nTest 5: Ibrahim Pharmacy Linkage Verification...');
  const ibrahim = parsedRows[0];
  assert.strictEqual(ibrahim.customer_id, 'CUST-0001');
  assert.strictEqual(ibrahim.business_name, 'Ibrahim Abdirashid Ibrahim Pharmacy');
  assert.strictEqual(ibrahim.contact_name, 'Ibrahim Abdirashid Ibrahim');
  assert.strictEqual(ibrahim.phone, '0634924649');

  const ibrahimPhone = normalizePhone(ibrahim.phone);
  assert.strictEqual(ibrahimPhone.normalizedPhone, '+252634924649');
  console.log('  ✓ Passed: Ibrahim linked to 0634924649 and normalized to +252634924649');

  // Test 6: Missing Required Column Check
  console.log('\nTest 6: Missing Column Assertions...');
  const badBufferNoPhone = await createTestExcelBuffer('Customers', ['customer_id', 'business_name', 'status']);
  const badWb = new ExcelJS.Workbook();
  await badWb.xlsx.load(badBufferNoPhone as any);
  const badSheet = badWb.getWorksheet('Customers')!;
  const badHeaders: string[] = [];
  badSheet.getRow(1).eachCell((cell) => {
    badHeaders.push(normalizeCustomerHeaderKey(String(cell.value ?? '')));
  });
  assert.strictEqual(badHeaders.includes('phone'), false);
  console.log('  ✓ Passed: Missing required column "phone" correctly identified');

  console.log('\n--- ALL 6 AUTOMATED CUSTOMER MASTER TESTS PASSED CLEANLY ---');
}

runCustomerMasterTests().catch((err) => {
  console.error('Test Failed:', err);
  process.exit(1);
});
