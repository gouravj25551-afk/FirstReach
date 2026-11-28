import * as cheerio from 'cheerio';
import { withRetry, RetryExhaustedError } from './retry.js';
import { SearchResultSchema, type SearchResult } from './types.js';

export interface SearchConfig {
  googleApiKey?: string;
  googleEngineId?: string;
  maxResultsPerQuery?: number;
  fetchImpl?: typeof fetch;
}

const HN_ALGOLIA_BASE = 'https://hn.algolia.com/api/v1/search_by_date';

export async function search(
  queries: string[],
  config: SearchConfig = {},
): Promise<SearchResult[]> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const maxResultsPerQuery = config.maxResultsPerQuery ?? 10;

  const all: SearchResult[] = [];
  for (const query of queries) {
    all.push(...(await searchGoogle(query, config, fetchImpl, maxResultsPerQuery)));
    all.push(...(await searchHackerNews(query, fetchImpl, maxResultsPerQuery)));
  }

  const seen = new Set<string>();
  return all.filter((result) => {
    if (seen.has(result.url)) return false;
    seen.add(result.url);
    return true;
  });
}

/**
 * Retries a transient network failure (3 attempts, exponential backoff)
 * before giving up — one flaky request shouldn't end a whole search when
 * trying again a moment later would likely succeed. A search channel that
 * still fails after retries is treated the same as it always was (no
 * results from that channel, the rest of the run continues), but the
 * clear final error is logged rather than silently swallowed.
 */
async function fetchWithRetry(
  label: string,
  url: string,
  fetchImpl: typeof fetch,
): Promise<Response | null> {
  try {
    return await withRetry(label, () => fetchImpl(url));
  } catch (error) {
    if (error instanceof RetryExhaustedError) {
      console.warn(error.message);
      return null;
    }
    throw error;
  }
}

async function searchGoogle(
  query: string,
  config: SearchConfig,
  fetchImpl: typeof fetch,
  maxResults: number,
): Promise<SearchResult[]> {
  if (!config.googleApiKey || !config.googleEngineId) return [];

  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', config.googleApiKey);
  url.searchParams.set('cx', config.googleEngineId);
  url.searchParams.set('q', query);
  url.searchParams.set('num', String(Math.min(maxResults, 10)));

  const response = await fetchWithRetry(`Google search for "${query}"`, url.toString(), fetchImpl);
  if (!response || !response.ok) return [];

  const body = (await response.json()) as {
    items?: Array<{ link?: string; title?: string; snippet?: string }>;
  };

  const results: SearchResult[] = [];
  for (const item of body.items ?? []) {
    if (!item.link || !item.title) continue;
    const parsed = SearchResultSchema.safeParse({
      url: item.link,
      title: item.title,
      snippet: item.snippet,
      source: 'google',
    });
    if (parsed.success) results.push(parsed.data);
  }
  return results;
}

async function searchHackerNews(
  query: string,
  fetchImpl: typeof fetch,
  maxResults: number,
): Promise<SearchResult[]> {
  const storyId = await findWhoIsHiringStoryId(fetchImpl);
  if (!storyId) return [];

  const url = new URL(HN_ALGOLIA_BASE);
  url.searchParams.set('tags', `comment,story_${storyId}`);
  url.searchParams.set('query', query);

  const response = await fetchWithRetry(`HN search for "${query}"`, url.toString(), fetchImpl);
  if (!response || !response.ok) return [];

  const body = (await response.json()) as {
    hits?: Array<{ objectID: string; comment_text?: string | null; author?: string }>;
  };

  const results: SearchResult[] = [];
  for (const hit of (body.hits ?? []).slice(0, maxResults)) {
    if (!hit.comment_text) continue;
    const text = cheerio.load(hit.comment_text).text().trim();
    if (!text) continue;

    const parsed = SearchResultSchema.safeParse({
      url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
      title: `HN "Who is hiring" comment by ${hit.author ?? 'unknown'}`,
      snippet: text.slice(0, 300),
      source: 'hn',
    });
    if (parsed.success) results.push(parsed.data);
  }
  return results;
}

async function findWhoIsHiringStoryId(fetchImpl: typeof fetch): Promise<string | null> {
  // Scope to the official "whoishiring" bot account, not just a title match —
  // other users occasionally post unofficial "who is hiring"-titled threads
  // (parodies, meta-discussion) that sort above the real monthly megathread
  // by date but have a handful of comments instead of hundreds.
  const url = new URL(HN_ALGOLIA_BASE);
  url.searchParams.set('tags', 'story,author_whoishiring');

  const response = await fetchWithRetry(
    'HN "Who is hiring" story lookup',
    url.toString(),
    fetchImpl,
  );
  if (!response || !response.ok) return null;

  const body = (await response.json()) as { hits?: Array<{ objectID: string; title?: string }> };
  const hit = (body.hits ?? []).find((h) =>
    h.title?.toLowerCase().startsWith('ask hn: who is hiring'),
  );
  return hit?.objectID ?? null;
}
