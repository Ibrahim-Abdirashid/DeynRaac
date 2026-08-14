import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decryptCredentials, encryptCredentials } from '../src/lib/integrations/credentials';
import { OdooConnector } from '../src/lib/integrations/odoo/OdooConnector';

async function testCredentialEncryption() {
  process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const encrypted = encryptCredentials({ apiKey: 'secret-api-key', username: 'sync-bot' });
  assert(!encrypted.includes('secret-api-key'));
  assert.deepEqual(decryptCredentials(encrypted), { apiKey: 'secret-api-key', username: 'sync-bot' });
  const parts = encrypted.split('.');
  parts[3] = `${parts[3][0] === 'a' ? 'b' : 'a'}${parts[3].slice(1)}`;
  const tampered = parts.join('.');
  assert.throws(() => decryptCredentials(tampered));
}

async function testOdooJson2Mapping() {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  global.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/web/version')) return Response.json({ version: 'saas~19.4+e', version_info: ['saas~19', 4, 0, 'final', 0, 'e'] });
    if (url.includes('/res.users/context_get')) return Response.json({ uid: 7 });
    if (url.includes('/res.users/search_read')) return Response.json([{ id: 7, name: 'DeynRaac Bot', login: 'sync@example.com' }]);
    if (url.includes('/res.company/search_read')) return Response.json([{ id: 1, name: 'Shaafici HQ' }, { id: 2, name: 'Shaafici Hargeisa' }]);
    if (url.includes('/res.partner/search_read')) return Response.json([{
      id: 42, name: 'Barwaaqo Pharmacy', mobile: '+252630000000', email: 'accounts@example.com',
      company_id: [2, 'Shaafici Hargeisa'], write_date: '2026-08-14 10:00:00',
    }]);
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof fetch;

  try {
    const connector = new OdooConnector({ baseUrl: 'http://localhost:8069', database: 'shaafici', credentials: { apiKey: 'test-api-key' }, pageSize: 50 });
    const test = await connector.testConnection();
    assert.equal(test.ok, true);
    assert.equal(test.providerVersion, 'saas~19.4+e');
    assert.equal(test.identity, 'DeynRaac Bot');
    const branches = await connector.discoverBranches();
    assert.equal(branches.length, 2);
    assert.equal(branches[0].isHeadquarters, true);
    const customers = await connector.getCustomers();
    assert.equal(customers.records[0].externalId, '42');
    assert.equal(customers.records[0].branchExternalId, '2');
    assert.equal(customers.records[0].phone, '+252630000000');
    const authenticatedCall = calls.find((call) => call.url.includes('/json/2/'));
    assert.equal(new Headers(authenticatedCall?.init?.headers).get('authorization'), 'bearer test-api-key');
    assert.equal(new Headers(authenticatedCall?.init?.headers).get('x-odoo-database'), 'shaafici');
  } finally {
    global.fetch = originalFetch;
  }
}

async function main() {
  await testCredentialEncryption();
  await testOdooJson2Mapping();
  console.log('Integration core tests passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
