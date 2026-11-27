import { isAllowedByRobots } from '../pipeline/robots.js';
import type { Db } from '../pipeline/store.js';
import { getCached, setCached } from './cache.js';

export type SignalType = 'website_https' | 'dpiit' | 'funding' | 'yc_presence';
export type SignalStatus = 'found' | 'not_found' | 'unknown' | 'skipped_no_key' | 'manual_check';

export interface SignalResult {
  signalType: SignalType;
  status: SignalStatus;
  /** Always present — hard rule: never show a bare status, always say why. */
  detail: string;
  sourceUrl: string | null;
}

async function fetchRobotsTxt(origin: string, fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const response = await fetchImpl(`${origin}/robots.txt`);
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

/**
 * A fetch check, nothing more: does the site respond, and is the final URL
 * https? Respects robots.txt on the homepage path and is cached per domain
 * per day, so re-checking a company later today doesn't refetch it.
 */
export async function checkWebsiteHttps(
  db: Db,
  domain: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SignalResult> {
  const cacheKey = `trust:website:${domain}`;
  const cached = getCached<SignalResult>(db, cacheKey);
  if (cached) return cached;

  const url = `https://${domain}`;
  let result: SignalResult;

  const robotsTxt = await fetchRobotsTxt(url, fetchImpl);
  if (robotsTxt !== null && !isAllowedByRobots(robotsTxt, '/')) {
    result = {
      signalType: 'website_https',
      status: 'unknown',
      detail: 'robots.txt disallows fetching the homepage, so this could not be checked.',
      sourceUrl: null,
    };
  } else {
    try {
      const response = await fetchImpl(url, { method: 'HEAD' });
      const finalUrl = response.url || url;
      const isHttps = finalUrl.startsWith('https://');
      result =
        response.ok && isHttps
          ? {
              signalType: 'website_https',
              status: 'found',
              detail: `Responded over HTTPS (HTTP ${response.status}).`,
              sourceUrl: url,
            }
          : {
              signalType: 'website_https',
              status: 'not_found',
              detail: response.ok
                ? 'Responded, but not over HTTPS.'
                : `Website responded with HTTP ${response.status}.`,
              sourceUrl: url,
            };
    } catch (error) {
      result = {
        signalType: 'website_https',
        status: 'not_found',
        detail: `Could not reach the website: ${(error as Error).message}`,
        sourceUrl: url,
      };
    }
  }

  setCached(db, cacheKey, result);
  return result;
}

/**
 * DPIIT/Startup India recognition has no public, scrape-free lookup API —
 * only a search UI on startupindia.gov.in that this tool will not scrape.
 * This signal is therefore always a manual-check link, never found/not_found,
 * which also means it never contributes to the trust score (see score.ts) —
 * it's genuinely unknown to us, not evidence either way.
 */
export function checkDpiit(): SignalResult {
  return {
    signalType: 'dpiit',
    status: 'manual_check',
    detail: 'No public API for DPIIT recognition — check the Startup India registry yourself.',
    sourceUrl: 'https://www.startupindia.gov.in/',
  };
}

const FUNDING_KEYWORDS = [
  'funding',
  'raises',
  'raised',
  'series a',
  'series b',
  'series c',
  'series d',
  'seed round',
  'seed funding',
  'investment',
  'valuation',
];

export interface FundingCheckEnv {
  GOOGLE_SEARCH_API_KEY?: string;
  GOOGLE_SEARCH_ENGINE_ID?: string;
}

/**
 * Looks for a funding-related article via the same Google Programmable
 * Search the pipeline already uses. Never calls out without a key the user
 * set themselves — missing key just skips this signal (and says so).
 */
export async function checkFunding(
  db: Db,
  env: FundingCheckEnv,
  companyName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SignalResult> {
  if (!env.GOOGLE_SEARCH_API_KEY || !env.GOOGLE_SEARCH_ENGINE_ID) {
    return {
      signalType: 'funding',
      status: 'skipped_no_key',
      detail: 'GOOGLE_SEARCH_API_KEY / GOOGLE_SEARCH_ENGINE_ID not set — funding check skipped.',
      sourceUrl: null,
    };
  }

  const cacheKey = `trust:funding:${companyName.toLowerCase()}`;
  const cached = getCached<SignalResult>(db, cacheKey);
  if (cached) return cached;

  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', env.GOOGLE_SEARCH_API_KEY);
  url.searchParams.set('cx', env.GOOGLE_SEARCH_ENGINE_ID);
  url.searchParams.set('q', `"${companyName}" funding raised`);
  url.searchParams.set('num', '5');

  let result: SignalResult;
  try {
    const response = await fetchImpl(url.toString());
    if (!response.ok) {
      result = {
        signalType: 'funding',
        status: 'unknown',
        detail: `Search request failed (HTTP ${response.status}).`,
        sourceUrl: null,
      };
    } else {
      const body = (await response.json()) as {
        items?: Array<{ link?: string; title?: string; snippet?: string }>;
      };
      const match = (body.items ?? []).find(
        (item) =>
          item.link &&
          FUNDING_KEYWORDS.some((kw) =>
            `${item.title ?? ''} ${item.snippet ?? ''}`.toLowerCase().includes(kw),
          ),
      );
      result = match
        ? {
            signalType: 'funding',
            status: 'found',
            detail: match.title ?? 'Funding-related article found.',
            sourceUrl: match.link ?? null,
          }
        : {
            signalType: 'funding',
            status: 'not_found',
            detail: 'No funding-related article found in search results.',
            sourceUrl: null,
          };
    }
  } catch (error) {
    result = {
      signalType: 'funding',
      status: 'unknown',
      detail: `Search failed: ${(error as Error).message}`,
      sourceUrl: null,
    };
  }

  setCached(db, cacheKey, result);
  return result;
}

/**
 * Looks up the company in the local yc_companies table. There is still no
 * live YC directory adapter (YC's own directory is a client-rendered app
 * with no static HTML to scrape — see README); instead this table is
 * populated by the user's own YC seed list (`npm run load-yc-seed`, Phase
 * 6) — a list of companies *they* already know are YC-backed, not a
 * complete directory. That changes what "not in the table" can mean: an
 * empty table is "never loaded" (unknown). A non-empty table that simply
 * doesn't contain this domain is still unknown, not "not found" — a
 * user-maintained seed list is inherently partial, so its absence is not
 * evidence the company isn't YC-backed, only that this particular list
 * doesn't happen to include it.
 */
export function checkYcPresence(db: Db, domain: string): SignalResult {
  const { n } = db.prepare(`SELECT COUNT(*) as n FROM yc_companies`).get() as { n: number };
  if (n === 0) {
    return {
      signalType: 'yc_presence',
      status: 'unknown',
      detail: 'No YC seed list loaded yet — see yc-seed.example.csv and `npm run load-yc-seed`.',
      sourceUrl: null,
    };
  }

  const match = db.prepare(`SELECT source_url FROM yc_companies WHERE domain = ?`).get(domain) as
    { source_url: string } | undefined;

  return match
    ? {
        signalType: 'yc_presence',
        status: 'found',
        detail: 'Found in your YC seed list.',
        sourceUrl: match.source_url,
      }
    : {
        signalType: 'yc_presence',
        status: 'unknown',
        detail:
          "Not in your YC seed list — but that list is necessarily incomplete, so this isn't " +
          'evidence the company is not YC-backed.',
        sourceUrl: null,
      };
}

export interface CheckableCompany {
  id: number;
  name: string;
  domain: string;
}

export async function checkAllSignals(
  db: Db,
  env: FundingCheckEnv,
  company: CheckableCompany,
  fetchImpl: typeof fetch = fetch,
): Promise<SignalResult[]> {
  const results = [
    await checkWebsiteHttps(db, company.domain, fetchImpl),
    checkDpiit(),
    await checkFunding(db, env, company.name, fetchImpl),
    checkYcPresence(db, company.domain),
  ];
  storeSignals(db, company.id, results);
  return results;
}

export function storeSignals(db: Db, companyId: number, results: SignalResult[]): void {
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO trust_signals (company_id, signal_type, status, detail, source_url, checked_at)
    VALUES (@companyId, @signalType, @status, @detail, @sourceUrl, @checkedAt)
    ON CONFLICT(company_id, signal_type) DO UPDATE SET
      status = excluded.status, detail = excluded.detail, source_url = excluded.source_url, checked_at = excluded.checked_at
  `);

  const run = db.transaction((items: SignalResult[]) => {
    for (const item of items) {
      upsert.run({
        companyId,
        signalType: item.signalType,
        status: item.status,
        detail: item.detail,
        sourceUrl: item.sourceUrl,
        checkedAt: now,
      });
    }
  });
  run(results);
}

interface SignalRow {
  signal_type: SignalType;
  status: SignalStatus;
  detail: string;
  source_url: string | null;
  checked_at: string;
}

export interface StoredSignal extends SignalResult {
  checkedAt: string;
}

export function getStoredSignals(db: Db, companyId: number): StoredSignal[] {
  const rows = db
    .prepare(
      `SELECT signal_type, status, detail, source_url, checked_at FROM trust_signals WHERE company_id = ?`,
    )
    .all(companyId) as SignalRow[];

  return rows.map((row) => ({
    signalType: row.signal_type,
    status: row.status,
    detail: row.detail,
    sourceUrl: row.source_url,
    checkedAt: row.checked_at,
  }));
}
