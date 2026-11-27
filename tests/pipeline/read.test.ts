import { describe, expect, it } from 'vitest';
import { readPages } from '../../src/pipeline/read.js';
import {
  htmlResponse,
  loadFixtureText,
  notFoundResponse,
  textResponse,
} from '../helpers/fixtures.js';

const careersHtml = loadFixtureText('pages/acme-careers.html');
const blankHtml = loadFixtureText('pages/blank-page.html');
const loginWallHtml = loadFixtureText('pages/login-wall.html');
const disallowCareersRobots = loadFixtureText('robots/disallow-careers.txt');
const disallowAllRobots = loadFixtureText('robots/disallow-all.txt');

// Assertions never belong inside the mock itself: readPages wraps the page
// fetch in a try/catch, so a thrown `expect()` failure in here would just be
// swallowed as an ordinary "skip this page" outcome instead of failing loudly.
// Record what was sent and assert on it after readPages returns instead.
function fakeFetch(
  robotsTxtByOrigin: Record<string, string | null>,
  recordedHeaders: HeadersInit[] = [],
): typeof fetch {
  return (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input.toString());

    if (url.pathname === '/robots.txt') {
      const robotsTxt = robotsTxtByOrigin[url.origin];
      return robotsTxt === undefined || robotsTxt === null
        ? notFoundResponse()
        : textResponse(robotsTxt);
    }

    if (init?.headers) recordedHeaders.push(init.headers);

    if (url.pathname === '/careers') return htmlResponse(careersHtml);
    if (url.pathname === '/about') return htmlResponse(blankHtml);
    if (url.pathname === '/login') return htmlResponse(loginWallHtml);
    return notFoundResponse();
  }) as typeof fetch;
}

describe('readPages', () => {
  it('fetches an allowed page and extracts clean text + title', async () => {
    const recordedHeaders: HeadersInit[] = [];
    const { pages, skipped } = await readPages(['https://acme-fintech.example.com/careers'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl: fakeFetch({ 'https://acme-fintech.example.com': null }, recordedHeaders),
    });

    expect(skipped).toEqual([]);
    expect(pages).toHaveLength(1);
    expect(recordedHeaders).toEqual([
      { 'User-Agent': expect.stringContaining('niche-outreach-bot') },
    ]);
    expect(pages[0]?.title).toBe('Careers at Acme Fintech');
    expect(pages[0]?.text).toContain('Fintech Backend Intern');
    expect(pages[0]?.text).not.toContain('<h1>');
  });

  it('skips pages blocked by robots.txt', async () => {
    const { pages, skipped } = await readPages(['https://acme-fintech.example.com/careers'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl: fakeFetch({ 'https://acme-fintech.example.com': disallowAllRobots }),
    });

    expect(pages).toEqual([]);
    expect(skipped[0]?.reason).toMatch(/robots/);
  });

  it('skips a path under a disallowed robots.txt prefix even when a narrower Allow exists elsewhere', async () => {
    // disallow-careers.txt disallows /careers/ broadly but allows /careers/apply/ — this path
    // falls under the broad disallow and isn't covered by that narrower allow.
    const { skipped } = await readPages(['https://acme-fintech.example.com/careers/details'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl: fakeFetch({ 'https://acme-fintech.example.com': disallowCareersRobots }),
    });
    expect(skipped[0]?.reason).toMatch(/robots/);
  });

  it('never fetches a blocked job-board domain', async () => {
    let fetchCalled = false;
    const fetchImpl = (async () => {
      fetchCalled = true;
      return notFoundResponse();
    }) as typeof fetch;

    const { pages, skipped } = await readPages(['https://www.linkedin.com/jobs/123'], {
      maxPages: 10,
      fetchImpl,
    });

    expect(fetchCalled).toBe(false);
    expect(pages).toEqual([]);
    expect(skipped[0]?.reason).toMatch(/blocked domain/);
  });

  it('skips pages that look like a login/CAPTCHA wall', async () => {
    const { pages, skipped } = await readPages(['https://acme-fintech.example.com/login'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl: fakeFetch({ 'https://acme-fintech.example.com': null }),
    });

    expect(pages).toEqual([]);
    expect(skipped[0]?.reason).toMatch(/login\/CAPTCHA/);
  });

  it('caps the number of pages fetched per run', async () => {
    const { pages, skipped } = await readPages(
      ['https://acme-fintech.example.com/careers', 'https://acme-fintech.example.com/about'],
      {
        maxPages: 1,
        minDelayMsPerDomain: 0,
        fetchImpl: fakeFetch({ 'https://acme-fintech.example.com': null }),
      },
    );

    expect(pages).toHaveLength(1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]?.reason).toMatch(/max pages per run/);
  });

  it('retries a transient fetch failure and still returns the page', async () => {
    let attempts = 0;
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      attempts += 1;
      if (attempts === 1) throw new Error('ECONNRESET');
      return htmlResponse(careersHtml);
    }) as typeof fetch;

    const { pages, skipped } = await readPages(['https://acme-fintech.example.com/careers'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl,
    });

    expect(skipped).toEqual([]);
    expect(pages).toHaveLength(1);
    expect(attempts).toBe(2);
  });

  it('skips with a clear, attempt-counted error after retries are exhausted', async () => {
    const fetchImpl = (async (input: string | URL) => {
      const url = new URL(input.toString());
      if (url.pathname === '/robots.txt') return notFoundResponse();
      throw new Error('ECONNRESET');
    }) as typeof fetch;

    const { pages, skipped } = await readPages(['https://acme-fintech.example.com/careers'], {
      maxPages: 10,
      minDelayMsPerDomain: 0,
      fetchImpl,
    });

    expect(pages).toEqual([]);
    expect(skipped[0]?.reason).toMatch(/failed after 3 attempts/);
    expect(skipped[0]?.reason).toMatch(/ECONNRESET/);
  });
});
