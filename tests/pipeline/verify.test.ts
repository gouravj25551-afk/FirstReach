import { describe, expect, it } from 'vitest';
import { verify } from '../../src/pipeline/verify.js';
import type { Role } from '../../src/pipeline/types.js';

function role(overrides: Partial<Role>): Role {
  return {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    date_posted: '2026-11-01',
    source_url: 'https://acme-fintech.example.com/careers',
    ...overrides,
  };
}

function fetchReturning(okUrls: Set<string>): typeof fetch {
  return (async (input: string | URL) => {
    const url = input.toString();
    return new Response(null, { status: okUrls.has(url) ? 200 : 404 });
  }) as typeof fetch;
}

describe('verify', () => {
  it('keeps a role whose apply_url loads', async () => {
    const roles = [role({})];
    const result = await verify(roles, {
      fetchImpl: fetchReturning(new Set([roles[0]!.apply_url])),
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.verified).toBe(true);
    expect(result[0]?.manualApply).toBe(false);
    expect(result[0]?.domain).toBe('acme-fintech.example.com');
  });

  it('drops a role whose apply_url is dead', async () => {
    const roles = [role({})];
    const result = await verify(roles, { fetchImpl: fetchReturning(new Set()) });
    expect(result).toEqual([]);
  });

  it('dedupes by normalized company name + apply domain, keeping the first', async () => {
    const roles = [
      role({ title: 'First Posting', apply_url: 'https://acme-fintech.example.com/apply/1' }),
      role({ title: 'Duplicate Posting', apply_url: 'https://acme-fintech.example.com/apply/2' }),
    ];
    const result = await verify(roles, {
      fetchImpl: fetchReturning(
        new Set([
          'https://acme-fintech.example.com/apply/1',
          'https://acme-fintech.example.com/apply/2',
        ]),
      ),
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe('First Posting');
  });

  it('gives two different companies distinct domains even when both apply via the same shared ATS host', async () => {
    const roles = [
      role({
        company: 'Prior Labs',
        apply_url: 'https://jobs.ashbyhq.com/prior-labs',
      }),
      role({
        company: 'Oscilar',
        apply_url: 'https://jobs.ashbyhq.com/oscilar',
      }),
    ];
    const result = await verify(roles, {
      fetchImpl: fetchReturning(new Set(roles.map((r) => r.apply_url))),
    });

    expect(result).toHaveLength(2);
    const domains = result.map((r) => r.domain);
    expect(domains).toEqual(['jobs.ashbyhq.com/prior-labs', 'jobs.ashbyhq.com/oscilar']);
    expect(new Set(domains).size).toBe(2);
  });

  it('disambiguates ycombinator.com job links by the company slug, not the shared hostname', async () => {
    const roles = [
      role({
        company: 'MixRank',
        apply_url: 'https://www.ycombinator.com/companies/mixrank/jobs/abc123',
      }),
      role({
        company: 'Subimage',
        apply_url: 'https://www.ycombinator.com/companies/subimage/jobs/def456',
      }),
    ];
    const result = await verify(roles, {
      fetchImpl: fetchReturning(new Set(roles.map((r) => r.apply_url))),
    });

    expect(result.map((r) => r.domain)).toEqual([
      'www.ycombinator.com/mixrank',
      'www.ycombinator.com/subimage',
    ]);
  });

  it('never fetches a blocked domain, and marks it manual-apply instead of dropping it', async () => {
    let fetchCalled = false;
    const fetchImpl = (async () => {
      fetchCalled = true;
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const roles = [role({ apply_url: 'https://www.linkedin.com/jobs/view/123' })];
    const result = await verify(roles, { fetchImpl });

    expect(fetchCalled).toBe(false);
    expect(result).toHaveLength(1);
    expect(result[0]?.manualApply).toBe(true);
    expect(result[0]?.verified).toBe(false);
  });

  it('retries with GET when HEAD is not supported', async () => {
    const roles = [role({})];
    let headCalls = 0;
    let getCalls = 0;
    const fetchImpl = (async (_input: string | URL, init?: RequestInit) => {
      if (init?.method === 'HEAD') {
        headCalls += 1;
        return new Response(null, { status: 405 });
      }
      getCalls += 1;
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const result = await verify(roles, { fetchImpl });
    expect(headCalls).toBe(1);
    expect(getCalls).toBe(1);
    expect(result[0]?.verified).toBe(true);
  });
});
