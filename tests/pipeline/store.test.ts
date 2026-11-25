import { afterEach, describe, expect, it } from 'vitest';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';

function verifiedRole(overrides: Partial<VerifiedRole>): VerifiedRole {
  return {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    date_posted: '2026-11-01',
    source_url: 'https://acme-fintech.example.com/careers',
    domain: 'acme-fintech.example.com',
    verified: true,
    manualApply: false,
    ...overrides,
  };
}

let db: Db;

afterEach(() => {
  db?.close();
});

describe('storeRoles', () => {
  it('stores a company and role, returning ids and the source link', () => {
    db = openDb(':memory:');
    const [stored] = storeRoles(db, [verifiedRole({})]);

    expect(stored?.companyName).toBe('Acme Fintech');
    expect(stored?.sourceUrl).toBe('https://acme-fintech.example.com/careers');
    expect(stored?.applyUrl).toBe('https://acme-fintech.example.com/apply/1');
    expect(stored?.id).toBeGreaterThan(0);
  });

  it('upserts the same company across runs instead of duplicating it', () => {
    db = openDb(':memory:');
    storeRoles(db, [verifiedRole({ apply_url: 'https://acme-fintech.example.com/apply/1' })]);
    const second = storeRoles(db, [
      verifiedRole({ apply_url: 'https://acme-fintech.example.com/apply/2' }),
    ]);

    const companyCount = db.prepare('SELECT COUNT(*) as n FROM companies').get() as { n: number };
    expect(companyCount.n).toBe(1);
    expect(second[0]?.companyId).toBe(1);
  });

  it('does not insert the same role twice for the same company + apply_url', () => {
    db = openDb(':memory:');
    const role = verifiedRole({});
    const first = storeRoles(db, [role]);
    const second = storeRoles(db, [role]);

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0); // already stored — ON CONFLICT DO NOTHING

    const roleCount = db.prepare('SELECT COUNT(*) as n FROM roles').get() as { n: number };
    expect(roleCount.n).toBe(1);
  });

  it('persists manual-apply roles with the flag set', () => {
    db = openDb(':memory:');
    const [stored] = storeRoles(db, [verifiedRole({ manualApply: true, verified: false })]);
    expect(stored?.manualApply).toBe(true);
    expect(stored?.verified).toBe(false);
  });
});
