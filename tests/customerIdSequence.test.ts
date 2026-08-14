import assert from 'assert';
import { nextSequentialCustomerId } from '../src/lib/customerHelper';

assert.strictEqual(nextSequentialCustomerId([]), 'CUST-001');
assert.strictEqual(nextSequentialCustomerId(['CUST-001', 'CUST-009']), 'CUST-010');
assert.strictEqual(nextSequentialCustomerId(['CUST-0009', 'CUST-010']), 'CUST-011');
assert.strictEqual(nextSequentialCustomerId(['ODOO-99', null, '', 'cust-120']), 'CUST-121');
assert.strictEqual(nextSequentialCustomerId(['CUST-999']), 'CUST-1000');

console.log('Customer ID sequence tests passed.');
