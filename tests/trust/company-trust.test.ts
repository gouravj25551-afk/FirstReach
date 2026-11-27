import { afterEach, describe, expect, it } from 'vitest';
import { getCompanyTrust, refreshCompanyTrust } from '../../src/trust/company-trust.js';
import { openDb, type Db } from '../../src/pipeline/store.js';
import { jsonResponse, notFoundResponse } from '../helpers/fixtures.js';

const WEIGHTS = { website_https: 20, dpiit: 20, funding: 30, yc_presence: 30 };

let db: Db;

afterEach(() => {
  db?.close();
});

function insertCompany(): { id: number; name: string; domain: string } {
  const now = new Date().toISOString();
  const row = db
    .prepare(`INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?) RETURNING id`)
    .get('Acme Fintech', 'acme-fintech.example.com', now) as { id: number };
  return { id: row.id, name: 'Acme Fintech', domain: 'acme-fintech.example.com' };
}

describe('getCompanyTrust', () => {
  it('is "unknown" for a company with no signals checked yet', () => {
    db = openDb(':memory:');
    const company = insertCompany();
    const result = getCompanyTrust(db, company.id, WEIGHTS);
    expect(result.score).toBeNull();
    expect(result.breakdown).toEqual([]);
  });
});

describe('refreshCompanyTrust', () => {
  it('runs the checks, stores signals, and caches the score on the company row', async () => {
    db = openDb(':memory:');
    const company = insertCompany();

    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      if (url.hostname === 'www.googleapis.com') return jsonResponse({ items: [] });
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const result = await refreshCompanyTrust(db, {}, company, WEIGHTS, fetchImpl);

    expect(result.breakdown).toHaveLength(4);
    // website_https found, funding/yc unknown-ish (no key / empty directory), dpiit manual
    expect(result.score).toBe(100);

    const row = db
      .prepare(`SELECT trust_score, trust_score_checked_at FROM companies WHERE id = ?`)
      .get(company.id) as {
      trust_score: number | null;
      trust_score_checked_at: string | null;
    };
    expect(row.trust_score).toBe(100);
    expect(row.trust_score_checked_at).toBeTruthy();

    // Re-reading via getCompanyTrust (no network) should match what was just computed.
    expect(getCompanyTrust(db, company.id, WEIGHTS).score).toBe(100);
  });

  it('scores 0 (not null) when the only checkable signal is a dead website', async () => {
    db = openDb(':memory:');
    const company = insertCompany();

    // Website unreachable (counts as checked, "not_found"); funding has no
    // key (skipped, uncounted); YC directory empty (unknown, uncounted).
    const fetchImpl = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    const result = await refreshCompanyTrust(db, {}, company, WEIGHTS, fetchImpl);

    expect(result.breakdown.find((b) => b.signalType === 'website_https')).toMatchObject({
      status: 'not_found',
      countedTowardScore: true,
    });
    expect(result.breakdown.find((b) => b.signalType === 'dpiit')?.countedTowardScore).toBe(false);
    expect(result.breakdown.find((b) => b.signalType === 'funding')?.status).toBe('skipped_no_key');
    expect(result.breakdown.find((b) => b.signalType === 'yc_presence')?.status).toBe('unknown');
    expect(result.score).toBe(0);

    const row = db.prepare(`SELECT trust_score FROM companies WHERE id = ?`).get(company.id) as {
      trust_score: number | null;
    };
    expect(row.trust_score).toBe(0);
  });

  it('caches trust_score as NULL on the company row when no signal was checkable at all', async () => {
    db = openDb(':memory:');
    const company = insertCompany();

    // robots.txt disallows the homepage -> website_https becomes "unknown"
    // (uncounted) instead of "not_found", so nothing here is checkable.
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') {
        return new Response('User-agent: *\nDisallow: /\n', { status: 200 });
      }
      return notFoundResponse();
    }) as typeof fetch;

    const result = await refreshCompanyTrust(db, {}, company, WEIGHTS, fetchImpl);
    expect(result.score).toBeNull();

    const row = db.prepare(`SELECT trust_score FROM companies WHERE id = ?`).get(company.id) as {
      trust_score: number | null;
    };
    expect(row.trust_score).toBeNull();
  });
});
