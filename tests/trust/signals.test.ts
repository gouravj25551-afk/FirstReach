import { afterEach, describe, expect, it } from 'vitest';
import {
  checkAllSignals,
  checkDpiit,
  checkFunding,
  checkWebsiteHttps,
  checkYcPresence,
  getStoredSignals,
  storeSignals,
} from '../../src/trust/signals.js';
import { openDb, type Db } from '../../src/pipeline/store.js';
import { jsonResponse, notFoundResponse, textResponse } from '../helpers/fixtures.js';

let db: Db;

afterEach(() => {
  db?.close();
});

describe('checkWebsiteHttps', () => {
  function fakeFetch(opts: { robotsTxt?: string | null; home?: Response }): typeof fetch {
    return (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') {
        return opts.robotsTxt === undefined || opts.robotsTxt === null
          ? notFoundResponse()
          : textResponse(opts.robotsTxt);
      }
      return opts.home ?? new Response(null, { status: 200 });
    }) as typeof fetch;
  }

  it('reports "found" for a live HTTPS site', async () => {
    db = openDb(':memory:');
    const result = await checkWebsiteHttps(db, 'acme-fintech.example.com', fakeFetch({}));
    expect(result).toMatchObject({ signalType: 'website_https', status: 'found' });
    expect(result.sourceUrl).toBe('https://acme-fintech.example.com');
  });

  it('reports "not_found" when the site errors', async () => {
    db = openDb(':memory:');
    const result = await checkWebsiteHttps(
      db,
      'dead.example.com',
      fakeFetch({ home: new Response(null, { status: 500 }) }),
    );
    expect(result.status).toBe('not_found');
  });

  it('reports "not_found" when the final URL is not https', async () => {
    db = openDb(':memory:');
    // Response's .url is only settable by a real fetch, not the constructor
    // — a plain object with the same shape is enough to exercise the logic.
    const downgraded = {
      ok: true,
      status: 200,
      url: 'http://acme-fintech.example.com/',
    } as Response;
    const result = await checkWebsiteHttps(
      db,
      'acme-fintech.example.com',
      fakeFetch({ home: downgraded }),
    );
    expect(result.status).toBe('not_found');
    expect(result.detail).toMatch(/not over https/i);
  });

  it('reports "unknown" (not a low score) when robots.txt disallows the homepage', async () => {
    db = openDb(':memory:');
    const result = await checkWebsiteHttps(
      db,
      'acme-fintech.example.com',
      fakeFetch({ robotsTxt: 'User-agent: *\nDisallow: /\n' }),
    );
    expect(result.status).toBe('unknown');
  });

  it('caches the result and does not refetch the same domain twice in a day', async () => {
    db = openDb(':memory:');
    let fetchCount = 0;
    const countingFetch = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      fetchCount += 1;
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    await checkWebsiteHttps(db, 'acme-fintech.example.com', countingFetch);
    await checkWebsiteHttps(db, 'acme-fintech.example.com', countingFetch);
    expect(fetchCount).toBe(1);
  });
});

describe('checkDpiit', () => {
  it('is always a manual-check link, never found/not_found', () => {
    const result = checkDpiit();
    expect(result.status).toBe('manual_check');
    expect(result.sourceUrl).toBeTruthy();
  });
});

describe('checkFunding', () => {
  it('skips (and says so) when no Google Search API key is configured', async () => {
    db = openDb(':memory:');
    const result = await checkFunding(db, {}, 'Acme Fintech');
    expect(result.status).toBe('skipped_no_key');
    expect(result.detail).toMatch(/not set/i);
  });

  it('finds a funding article and records its URL', async () => {
    db = openDb(':memory:');
    const fetchImpl = (async () =>
      jsonResponse({
        items: [
          { link: 'https://example.com/unrelated', title: 'Unrelated', snippet: 'nothing here' },
          {
            link: 'https://techcrunch.example.com/acme-raises-series-a',
            title: 'Acme Fintech raises $10M Series A',
            snippet: 'funding round led by...',
          },
        ],
      })) as typeof fetch;

    const result = await checkFunding(
      db,
      { GOOGLE_SEARCH_API_KEY: 'key', GOOGLE_SEARCH_ENGINE_ID: 'cx' },
      'Acme Fintech',
      fetchImpl,
    );
    expect(result.status).toBe('found');
    expect(result.sourceUrl).toBe('https://techcrunch.example.com/acme-raises-series-a');
  });

  it('reports not_found when nothing funding-related turns up', async () => {
    db = openDb(':memory:');
    const fetchImpl = (async () =>
      jsonResponse({
        items: [{ link: 'https://example.com/x', title: 'Acme hires new CTO', snippet: '' }],
      })) as typeof fetch;

    const result = await checkFunding(
      db,
      { GOOGLE_SEARCH_API_KEY: 'key', GOOGLE_SEARCH_ENGINE_ID: 'cx' },
      'Acme Fintech',
      fetchImpl,
    );
    expect(result.status).toBe('not_found');
  });

  it('caches per company and does not call search twice in a day', async () => {
    db = openDb(':memory:');
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ items: [] });
    }) as typeof fetch;

    await checkFunding(
      db,
      { GOOGLE_SEARCH_API_KEY: 'k', GOOGLE_SEARCH_ENGINE_ID: 'cx' },
      'Acme Fintech',
      fetchImpl,
    );
    await checkFunding(
      db,
      { GOOGLE_SEARCH_API_KEY: 'k', GOOGLE_SEARCH_ENGINE_ID: 'cx' },
      'Acme Fintech',
      fetchImpl,
    );
    expect(calls).toBe(1);
  });
});

describe('checkYcPresence', () => {
  it('is "unknown" (not "not_found") when the YC directory has never been checked', () => {
    db = openDb(':memory:');
    const result = checkYcPresence(db, 'acme-fintech.example.com');
    expect(result.status).toBe('unknown');
  });

  it('is still "unknown" (never "not_found") when the seed list has entries but none match — the list is inherently partial', () => {
    db = openDb(':memory:');
    db.prepare(
      `INSERT INTO yc_companies (name, domain, source_url, fetched_at) VALUES (?, ?, ?, ?)`,
    ).run(
      'Some Other Co',
      'other.example.com',
      'https://ycombinator.com/companies/some-other-co',
      new Date().toISOString(),
    );

    const result = checkYcPresence(db, 'acme-fintech.example.com');
    expect(result.status).toBe('unknown');
  });

  it('is "found" with the YC page URL when the domain matches', () => {
    db = openDb(':memory:');
    db.prepare(
      `INSERT INTO yc_companies (name, domain, source_url, fetched_at) VALUES (?, ?, ?, ?)`,
    ).run(
      'Acme Fintech',
      'acme-fintech.example.com',
      'https://ycombinator.com/companies/acme-fintech',
      new Date().toISOString(),
    );

    const result = checkYcPresence(db, 'acme-fintech.example.com');
    expect(result.status).toBe('found');
    expect(result.sourceUrl).toBe('https://ycombinator.com/companies/acme-fintech');
  });
});

describe('storeSignals / getStoredSignals', () => {
  it('round-trips and upserts on recheck', () => {
    db = openDb(':memory:');
    const company = db
      .prepare(`INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?) RETURNING id`)
      .get('Acme Fintech', 'acme-fintech.example.com', new Date().toISOString()) as { id: number };

    storeSignals(db, company.id, [
      {
        signalType: 'website_https',
        status: 'found',
        detail: 'ok',
        sourceUrl: 'https://acme-fintech.example.com',
      },
    ]);
    expect(getStoredSignals(db, company.id)).toHaveLength(1);

    storeSignals(db, company.id, [
      { signalType: 'website_https', status: 'not_found', detail: 'changed', sourceUrl: null },
    ]);
    const signals = getStoredSignals(db, company.id);
    expect(signals).toHaveLength(1); // same signal_type, overwritten not duplicated
    expect(signals[0]).toMatchObject({ status: 'not_found', detail: 'changed' });
  });
});

describe('checkAllSignals', () => {
  it('checks and stores all four signals for a company', async () => {
    db = openDb(':memory:');
    const company = db
      .prepare(`INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?) RETURNING id`)
      .get('Acme Fintech', 'acme-fintech.example.com', new Date().toISOString()) as { id: number };

    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      if (url.hostname === 'www.googleapis.com') return jsonResponse({ items: [] });
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const results = await checkAllSignals(
      db,
      {},
      { id: company.id, name: 'Acme Fintech', domain: 'acme-fintech.example.com' },
      fetchImpl,
    );
    expect(results).toHaveLength(4);
    expect(getStoredSignals(db, company.id)).toHaveLength(4);
  });
});
