import * as cheerio from 'cheerio';
import { getCached, setCached } from '../trust/cache.js';
import { isBlockedDomain } from './blocklist.js';
import { looksLikeLoginOrCaptcha } from './read.js';
import { withRetry } from './retry.js';
import { isAllowedByRobots } from './robots.js';
import type { FetchedPage } from './types.js';
import type { Db } from './store.js';

export type CareerPageStatus =
  | 'ok'
  | 'blocked_domain'
  | 'blocked_by_robots'
  | 'login_or_captcha'
  | 'client_rendered'
  | 'fetch_failed';

export interface CareerPageOutcome {
  status: CareerPageStatus;
  /** Only set when status is "ok" — ready to hand to extract()/verify()/storeRoles(), the same as any other fetched page. */
  page: FetchedPage | null;
  detail: string;
}

// Below this many characters of visible body text, a page is treated as
// "nothing here to parse" rather than attempting extraction on whatever
// scraps of boilerplate (nav/footer) happen to be server-rendered. This is
// a deliberate "stop and report" threshold, not a guess at the content —
// see README/docs/ADDING_A_SOURCE.md: never extract from a page that looks
// client-rendered.
const CLIENT_RENDERED_TEXT_THRESHOLD = 200;

const userAgent = 'niche-outreach-bot/0.1 (+local tool; respects robots.txt)';

/**
 * Fetches a single company's careers/jobs page for the career-page reader
 * (distinct from the general search pipeline's readPages — one URL, the
 * user chose it, always worth a cache-and-detect pass rather than being
 * silently skipped as one of many search results).
 */
export async function readCareerPage(
  db: Db,
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CareerPageOutcome> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { status: 'fetch_failed', page: null, detail: 'Not a valid URL.' };
  }

  if (isBlockedDomain(parsedUrl.hostname)) {
    return {
      status: 'blocked_domain',
      page: null,
      detail: 'This domain is hard-blocked — this tool never fetches its pages.',
    };
  }

  const cacheKey = `career-page:${url}`;
  const cached = getCached<CareerPageOutcome>(db, cacheKey);
  if (cached) return cached;

  const robotsTxt = await fetchRobotsTxt(parsedUrl.origin, fetchImpl);
  if (robotsTxt !== null && !isAllowedByRobots(robotsTxt, parsedUrl.pathname)) {
    const result: CareerPageOutcome = {
      status: 'blocked_by_robots',
      page: null,
      detail: 'robots.txt disallows fetching this page.',
    };
    setCached(db, cacheKey, result);
    return result;
  }

  let response: Response;
  try {
    response = await withRetry(`fetching ${url}`, () =>
      fetchImpl(url, { headers: { 'User-Agent': userAgent } }),
    );
  } catch (error) {
    // Fetch failures are not cached — a transient network error today
    // shouldn't block a retry later the same day.
    return {
      status: 'fetch_failed',
      page: null,
      detail: (error as Error).message,
    };
  }

  if (!response.ok) {
    return { status: 'fetch_failed', page: null, detail: `HTTP ${response.status}.` };
  }

  const html = await response.text();

  if (looksLikeLoginOrCaptcha(html)) {
    const result: CareerPageOutcome = {
      status: 'login_or_captcha',
      page: null,
      detail: 'This page looks like a login wall or CAPTCHA — not read.',
    };
    setCached(db, cacheKey, result);
    return result;
  }

  const $ = cheerio.load(html);
  $('script, style, noscript').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  const title = $('title').first().text().trim() || undefined;

  if (text.length < CLIENT_RENDERED_TEXT_THRESHOLD) {
    const result: CareerPageOutcome = {
      status: 'client_rendered',
      page: null,
      detail:
        `Only ${text.length} characters of visible text in the static HTML — this page is almost ` +
        'certainly client-rendered (a JS app with no server-rendered content). Extracting roles from ' +
        'it would mean guessing; stopping instead. Open the page yourself to check for roles.',
    };
    setCached(db, cacheKey, result);
    return result;
  }

  const result: CareerPageOutcome = {
    status: 'ok',
    page: { url, title, text, fetchedAt: new Date().toISOString() },
    detail: `Read ${text.length} characters of visible text.`,
  };
  setCached(db, cacheKey, result);
  return result;
}

async function fetchRobotsTxt(origin: string, fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const response = await fetchImpl(`${origin}/robots.txt`);
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}
