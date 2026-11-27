import { afterEach, describe, expect, it } from 'vitest';
import { listFilteredRoles } from '../../src/pipeline/roles-query.js';
import { createDraft } from '../../src/pipeline/drafts.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';

let db: Db;

afterEach(() => {
  db?.close();
});

function role(overrides: Partial<VerifiedRole>): VerifiedRole {
  return {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    source_url: 'https://acme-fintech.example.com/careers',
    domain: 'acme-fintech.example.com',
    verified: true,
    manualApply: false,
    ...overrides,
  };
}

function seedMixedRoles(): void {
  db = openDb(':memory:');
  storeRoles(db, [
    role({
      company: 'Acme Fintech',
      domain: 'acme-fintech.example.com',
      apply_url: 'https://acme-fintech.example.com/apply/1',
      location: 'Bangalore, India',
      verified: true,
      source: 'google',
    }),
    role({
      company: 'Beta Health',
      domain: 'beta-health.example.com',
      apply_url: 'https://beta-health.example.com/apply/1',
      location: 'Mumbai, India',
      verified: false,
      manualApply: true,
      source: 'hn',
    }),
    role({
      company: 'Gamma YC Co',
      domain: 'gamma-yc.example.com',
      apply_url: 'https://gamma-yc.example.com/apply/1',
      location: 'Bangalore, India',
      verified: true,
      source: 'yc',
    }),
  ]);
}

describe('listFilteredRoles', () => {
  it('returns everything when no filters are given', () => {
    seedMixedRoles();
    expect(listFilteredRoles(db, {})).toHaveLength(3);
  });

  it('filters by hiring status (verified column)', () => {
    seedMixedRoles();
    const verified = listFilteredRoles(db, { hiringStatus: 'verified' });
    expect(verified.map((r) => r.companyName).sort()).toEqual(['Acme Fintech', 'Gamma YC Co']);

    const unverified = listFilteredRoles(db, { hiringStatus: 'unverified' });
    expect(unverified.map((r) => r.companyName)).toEqual(['Beta Health']);
  });

  it('filters by source', () => {
    seedMixedRoles();
    expect(listFilteredRoles(db, { source: 'yc' }).map((r) => r.companyName)).toEqual([
      'Gamma YC Co',
    ]);
    expect(listFilteredRoles(db, { source: 'hn' }).map((r) => r.companyName)).toEqual([
      'Beta Health',
    ]);
  });

  it('filters by location, case-insensitively, as a substring match', () => {
    seedMixedRoles();
    const results = listFilteredRoles(db, { location: 'bangalore' });
    expect(results.map((r) => r.companyName).sort()).toEqual(['Acme Fintech', 'Gamma YC Co']);
  });

  it('filters by trust score range, excluding companies with an unknown (null) score', () => {
    seedMixedRoles();
    const acme = listFilteredRoles(db, {}).find((r) => r.companyName === 'Acme Fintech')!;
    db.prepare(`UPDATE companies SET trust_score = 80 WHERE id = ?`).run(acme.companyId);

    const highTrust = listFilteredRoles(db, { trustMin: 50 });
    expect(highTrust.map((r) => r.companyName)).toEqual(['Acme Fintech']); // others still null

    const lowTrust = listFilteredRoles(db, { trustMax: 10 });
    expect(lowTrust).toEqual([]); // nothing scores that low, and null isn't "<= 10" either
  });

  it('filters by whether a draft exists for the role', () => {
    seedMixedRoles();
    const acme = listFilteredRoles(db, {}).find((r) => r.companyName === 'Acme Fintech')!;
    createDraft(db, {
      companyId: acme.companyId,
      roleId: acme.id,
      subject: 'Hi',
      body: 'a\nb\nc\nd\ne',
    });

    const withDraft = listFilteredRoles(db, { hasDraft: true });
    expect(withDraft.map((r) => r.companyName)).toEqual(['Acme Fintech']);
    expect(withDraft[0]?.hasDraft).toBe(true);

    const withoutDraft = listFilteredRoles(db, { hasDraft: false });
    expect(withoutDraft.map((r) => r.companyName).sort()).toEqual(['Beta Health', 'Gamma YC Co']);
  });

  it('combines multiple filters with AND semantics', () => {
    seedMixedRoles();
    const results = listFilteredRoles(db, {
      hiringStatus: 'verified',
      location: 'bangalore',
      source: 'yc',
    });
    expect(results.map((r) => r.companyName)).toEqual(['Gamma YC Co']);
  });

  it('combines filters to a result of zero rows without erroring', () => {
    seedMixedRoles();
    expect(listFilteredRoles(db, { source: 'yc', hiringStatus: 'unverified' })).toEqual([]);
  });
});
