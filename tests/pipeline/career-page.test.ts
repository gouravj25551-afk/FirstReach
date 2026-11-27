import { afterEach, describe, expect, it } from 'vitest';
import { readCareerPage } from '../../src/pipeline/career-page.js';
import { openDb, type Db } from '../../src/pipeline/store.js';
import {
  htmlResponse,
  loadFixtureText,
  notFoundResponse,
  textResponse,
} from '../helpers/fixtures.js';

let db: Db;

afterEach(() => {
  db?.close();
});

function fakeFetch(opts: { robotsTxt?: string | null; page?: Response }): typeof fetch {
  return (async (input: string | URL) => {
    const url = new URL(input.toString());
    if (url.pathname === '/robots.txt') {
      return opts.robotsTxt === undefined || opts.robotsTxt === null
        ? notFoundResponse()
        : textResponse(opts.robotsTxt);
    }
    return opts.page ?? new Response(null, { status: 200 });
  }) as typeof fetch;
}

describe('readCareerPage', () => {
  it('extracts a real careers page into a FetchedPage', async () => {
    db = openDb(':memory:');
    const html = loadFixtureText('pages/acme-careers.html');
    const result = await readCareerPage(
      db,
      'https://acme-fintech.test/careers',
      fakeFetch({ page: htmlResponse(html) }),
    );

    expect(result.status).toBe('ok');
    expect(result.page?.text).toContain('Fintech Backend Intern');
  });

  it('stops and reports instead of guessing on a client-rendered page', async () => {
    db = openDb(':memory:');
    const html = loadFixtureText('pages/client-rendered-careers.html');
    const result = await readCareerPage(
      db,
      'https://spa-co.test/careers',
      fakeFetch({ page: htmlResponse(html) }),
    );

    expect(result.status).toBe('client_rendered');
    expect(result.page).toBeNull();
    expect(result.detail).toMatch(/client-rendered/);
  });

  it('respects robots.txt disallow', async () => {
    db = openDb(':memory:');
    const robotsTxt = loadFixtureText('robots/disallow-careers.txt');
    const result = await readCareerPage(
      db,
      'https://acme-fintech.test/careers/',
      fakeFetch({ robotsTxt }),
    );

    expect(result.status).toBe('blocked_by_robots');
  });

  it('never fetches a hard-blocked domain', async () => {
    db = openDb(':memory:');
    let calls = 0;
    const countingFetch = (async () => {
      calls += 1;
      return htmlResponse('<html></html>');
    }) as typeof fetch;

    const result = await readCareerPage(
      db,
      'https://www.linkedin.com/company/acme/jobs/',
      countingFetch,
    );

    expect(result.status).toBe('blocked_domain');
    expect(calls).toBe(0);
  });

  it('reports login_or_captcha without extracting', async () => {
    db = openDb(':memory:');
    const html = loadFixtureText('pages/login-wall.html');
    const result = await readCareerPage(
      db,
      'https://acme-fintech.test/careers',
      fakeFetch({ page: htmlResponse(html) }),
    );

    expect(result.status).toBe('login_or_captcha');
  });

  it('caches the result and does not refetch the same URL twice in a day', async () => {
    db = openDb(':memory:');
    const html = loadFixtureText('pages/acme-careers.html');
    let fetchCount = 0;
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      fetchCount += 1;
      return htmlResponse(html);
    }) as typeof fetch;

    await readCareerPage(db, 'https://acme-fintech.test/careers', fetchImpl);
    await readCareerPage(db, 'https://acme-fintech.test/careers', fetchImpl);

    expect(fetchCount).toBe(1);
  });

  it('retries a transient fetch failure and still extracts the page', async () => {
    db = openDb(':memory:');
    const html = loadFixtureText('pages/acme-careers.html');
    let attempts = 0;
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      attempts += 1;
      if (attempts === 1) throw new Error('ECONNRESET');
      return htmlResponse(html);
    }) as typeof fetch;

    const result = await readCareerPage(db, 'https://acme-fintech.test/careers', fetchImpl);

    expect(result.status).toBe('ok');
    expect(attempts).toBe(2);
  });

  it('reports fetch_failed with a clear, attempt-counted message once retries are exhausted', async () => {
    db = openDb(':memory:');
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      throw new Error('ECONNRESET');
    }) as typeof fetch;

    const result = await readCareerPage(db, 'https://acme-fintech.test/careers', fetchImpl);

    expect(result.status).toBe('fetch_failed');
    expect(result.detail).toMatch(/failed after 3 attempts/);
  });
});
