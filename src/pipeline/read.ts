import * as cheerio from 'cheerio';
import { isBlockedDomain } from './blocklist.js';
import { isAllowedByRobots } from './robots.js';
import { withRetry } from './retry.js';
import { FetchedPageSchema, type FetchedPage } from './types.js';

export interface ReadConfig {
  maxPages: number;
  minDelayMsPerDomain?: number;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

export interface SkippedPage {
  url: string;
  reason: string;
}

export interface ReadOutcome {
  pages: FetchedPage[];
  skipped: SkippedPage[];
}

const LOGIN_OR_CAPTCHA_MARKERS = [
  'captcha',
  'verify you are human',
  'sign in to continue',
  'enter your password',
];

export async function readPages(urls: string[], config: ReadConfig): Promise<ReadOutcome> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const minDelayMs = config.minDelayMsPerDomain ?? 2000;
  const userAgent = config.userAgent ?? 'niche-outreach-bot/0.1 (+local tool; respects robots.txt)';

  const pages: FetchedPage[] = [];
  const skipped: SkippedPage[] = [];
  const lastFetchAtByDomain = new Map<string, number>();
  const robotsCache = new Map<string, string | null>();

  for (const rawUrl of Array.from(new Set(urls))) {
    if (pages.length >= config.maxPages) {
      skipped.push({ url: rawUrl, reason: 'max pages per run reached' });
      continue;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      skipped.push({ url: rawUrl, reason: 'not a valid URL' });
      continue;
    }

    if (isBlockedDomain(parsedUrl.hostname)) {
      skipped.push({ url: rawUrl, reason: 'blocked domain — manual apply only' });
      continue;
    }

    const robotsTxt = await getRobotsTxt(parsedUrl, fetchImpl, robotsCache);
    if (robotsTxt !== null && !isAllowedByRobots(robotsTxt, parsedUrl.pathname)) {
      skipped.push({ url: rawUrl, reason: 'disallowed by robots.txt' });
      continue;
    }

    await respectRateLimit(parsedUrl.hostname, lastFetchAtByDomain, minDelayMs);

    let response: Response;
    try {
      // 3 attempts, exponential backoff — a transient failure shouldn't
      // drop a page that would have loaded fine a moment later.
      response = await withRetry(`fetching ${rawUrl}`, () =>
        fetchImpl(rawUrl, { headers: { 'User-Agent': userAgent } }),
      );
    } catch (error) {
      skipped.push({ url: rawUrl, reason: (error as Error).message });
      continue;
    }
    lastFetchAtByDomain.set(parsedUrl.hostname, Date.now());

    if (!response.ok) {
      skipped.push({ url: rawUrl, reason: `HTTP ${response.status}` });
      continue;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType && !contentType.includes('text/html')) {
      skipped.push({ url: rawUrl, reason: `unsupported content-type: ${contentType}` });
      continue;
    }

    const html = await response.text();
    if (looksLikeLoginOrCaptcha(html)) {
      skipped.push({ url: rawUrl, reason: 'looks like a login/CAPTCHA page' });
      continue;
    }

    const $ = cheerio.load(html);
    $('script, style, noscript').remove();
    const text = $('body').text().replace(/\s+/g, ' ').trim();
    const title = $('title').first().text().trim() || undefined;

    const parsed = FetchedPageSchema.safeParse({
      url: rawUrl,
      title,
      text,
      fetchedAt: new Date().toISOString(),
    });

    if (parsed.success) {
      pages.push(parsed.data);
    } else {
      skipped.push({ url: rawUrl, reason: 'failed page shape validation' });
    }
  }

  return { pages, skipped };
}

async function getRobotsTxt(
  url: URL,
  fetchImpl: typeof fetch,
  cache: Map<string, string | null>,
): Promise<string | null> {
  const origin = url.origin;
  if (cache.has(origin)) return cache.get(origin) ?? null;

  try {
    const response = await fetchImpl(`${origin}/robots.txt`);
    const text = response.ok ? await response.text() : null;
    cache.set(origin, text);
    return text;
  } catch {
    cache.set(origin, null);
    return null;
  }
}

async function respectRateLimit(
  hostname: string,
  lastFetchAtByDomain: Map<string, number>,
  minDelayMs: number,
): Promise<void> {
  const last = lastFetchAtByDomain.get(hostname);
  if (last === undefined) return;
  const elapsed = Date.now() - last;
  if (elapsed < minDelayMs) {
    await new Promise((resolve) => setTimeout(resolve, minDelayMs - elapsed));
  }
}

export function looksLikeLoginOrCaptcha(html: string): boolean {
  const lower = html.toLowerCase();
  return LOGIN_OR_CAPTCHA_MARKERS.some((marker) => lower.includes(marker));
}
