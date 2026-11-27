import { afterEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../../src/pipeline/store.js';
import { findAllContacts, getStoredContacts } from '../../src/contacts/store.js';
import { jsonResponse, loadFixtureJson } from '../helpers/fixtures.js';

let db: Db;

afterEach(() => {
  db?.close();
});

describe('findAllContacts / storeContacts / getStoredContacts', () => {
  it('runs both providers and stores one row per provider', async () => {
    db = openDb(':memory:');
    const companyId = db
      .prepare(`INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?)`)
      .run('Example Fintech Labs', 'example-fintech-labs.test', new Date().toISOString())
      .lastInsertRowid as number;

    const hunterFixture = loadFixtureJson('hunter/domain-search-found.json');
    const apolloFixture = loadFixtureJson('apollo/people-search-empty.json');

    const fetchImpl = (async (input: string | URL) => {
      const url = input.toString();
      return url.includes('hunter.io') ? jsonResponse(hunterFixture) : jsonResponse(apolloFixture);
    }) as typeof fetch;

    const results = await findAllContacts(
      db,
      { HUNTER_API_KEY: 'hunter-key', APOLLO_API_KEY: 'apollo-key' },
      { id: companyId, domain: 'example-fintech-labs.test' },
      fetchImpl,
    );

    expect(results).toHaveLength(2);

    const stored = getStoredContacts(db, companyId);
    expect(stored).toHaveLength(2);
    expect(stored.find((c) => c.provider === 'hunter')?.email).toBe(
      'info@example-fintech-labs.test',
    );
    expect(stored.find((c) => c.provider === 'apollo')?.status).toBe('not_found');
  });

  it('re-checking overwrites the same row instead of accumulating history', async () => {
    db = openDb(':memory:');
    const companyId = db
      .prepare(`INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?)`)
      .run('Example Fintech Labs', 'example-fintech-labs.test', new Date().toISOString())
      .lastInsertRowid as number;

    const fetchImpl = (async () => new Response('err', { status: 500 })) as typeof fetch;
    const env = { HUNTER_API_KEY: 'hunter-key', APOLLO_API_KEY: 'apollo-key' };

    await findAllContacts(
      db,
      env,
      { id: companyId, domain: 'example-fintech-labs.test' },
      fetchImpl,
    );
    await findAllContacts(
      db,
      env,
      { id: companyId, domain: 'example-fintech-labs.test' },
      fetchImpl,
    );

    const stored = getStoredContacts(db, companyId);
    expect(stored).toHaveLength(2); // one per provider, not four
  });
});
