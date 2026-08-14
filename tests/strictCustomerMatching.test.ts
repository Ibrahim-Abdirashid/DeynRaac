import assert from 'node:assert/strict';
import { matchToExistingCustomer, type ExistingCustomerRecord } from '../src/lib/accountingImporter';

const customers: ExistingCustomerRecord[] = [
  { id: 'db-1', externalId: 'CUST-001', name: 'Alla-aamin (XERO AWR) 5', phone: '+252611111111' },
  { id: 'db-2', externalId: 'CUST-002', name: 'Hodan Pharmacy', phone: '+252622222222' },
];

const exactName = matchToExistingCustomer('', 'Alla-aamin (XERO AWR) 5', customers);
assert.equal(exactName.match?.id, 'db-1');
assert.equal(exactName.method, 'name');

const exactIdAndName = matchToExistingCustomer('CUST-001', 'Alla-aamin (XERO AWR) 5', customers);
assert.equal(exactIdAndName.match?.id, 'db-1');
assert.equal(exactIdAndName.method, 'customer_id');

assert.equal(matchToExistingCustomer('', 'alla-aamin (XERO AWR) 5', customers).match, null);
assert.equal(matchToExistingCustomer('', 'Alla-aamin', customers).match, null);
assert.equal(matchToExistingCustomer('CUST-002', 'Alla-aamin (XERO AWR) 5', customers).match, null);

const duplicateNames = [...customers, { id: 'db-3', externalId: 'CUST-003', name: 'Hodan Pharmacy', phone: '+252633333333' }];
assert.equal(matchToExistingCustomer('', 'Hodan Pharmacy', duplicateNames).match, null);
