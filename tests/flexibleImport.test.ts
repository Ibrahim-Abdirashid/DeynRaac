import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { analyzeFlexibleTable, type HeaderAliases } from '../src/lib/flexibleImport';

const aliases: HeaderAliases = {
  business_name: ['customer name', 'full name'],
  phone: ['phone', 'mobile'],
  balance: ['balance', 'amount due'],
};

async function run() {
  const messyCsv = Buffer.from([
    'ACCOUNTS RECEIVABLE REPORT,,',
    'Generated August 2026,,',
    'Full Name,Mobile,Amount Due',
    'Ahmed Pharmacy,0612345678,"1,250.00"',
    ',,',
    'Total,,"1,250.00"',
    'Summary,,',
  ].join('\n'));
  const csv = await analyzeFlexibleTable(messyCsv, 'customers.csv', aliases);
  assert.equal(csv.headerRow, 3);
  assert.deepEqual(csv.mapping, { business_name: 'Full Name', phone: 'Mobile', balance: 'Amount Due' });
  assert.equal(csv.rows.length, 1);
  assert.equal(csv.rows[0].business_name, 'Ahmed Pharmacy');

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Export');
  sheet.addRow(['Company report']);
  sheet.addRow([]);
  sheet.addRow(['Customer Name', 'Phone', 'Balance']);
  sheet.addRow(['Hodan Clinic', '0634567890', 900]);
  sheet.addRow(['Grand Total', '', 900]);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const excel = await analyzeFlexibleTable(buffer, 'customers.xlsx', aliases);
  assert.equal(excel.headerRow, 3);
  assert.equal(excel.rows.length, 1);
  assert.equal(excel.rows[0].phone, '0634567890');

  const opaqueHeaders = Buffer.from([
    'Column A,Column B,Column C',
    'Shafici Pharmacy,252611234567,1450.75',
    'Hodan Clinic,0634567890,900',
  ].join('\n'));
  const inferred = await analyzeFlexibleTable(opaqueHeaders, 'opaque.csv', aliases);
  assert.equal(inferred.mapping.business_name, 'Column A');
  assert.equal(inferred.mapping.phone, 'Column B');
  assert.equal(inferred.mapping.balance, 'Column C');
  assert.equal(inferred.rows[1].business_name, 'Hodan Clinic');

  const noHeaders = Buffer.from('Shafici Pharmacy,0612345678,1200\nHodan Clinic,0634567890,900');
  const headerless = await analyzeFlexibleTable(noHeaders, 'headerless.csv', aliases);
  assert.equal(headerless.headerRow, 0);
  assert.equal(headerless.rows.length, 2);
  assert.equal(headerless.rows[0].business_name, 'Shafici Pharmacy');
}

void run();
