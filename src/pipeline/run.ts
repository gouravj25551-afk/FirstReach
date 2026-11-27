import { randomUUID } from 'node:crypto';
import type { Env } from '../config/env.js';
import type { Providers } from '../ai/provider-factory.js';
import type { CompletionUsage } from '../ai/types.js';
import { plan } from './plan.js';
import { search } from './search.js';
import { readPages, type SkippedPage } from './read.js';
import { extract, type DroppedRole } from './extract.js';
import { verify } from './verify.js';
import { storeRunLog } from './run-log.js';
import { storeRoles, type Db, type StoredRole } from './store.js';

export interface RunResult {
  runId: string;
  niche: string;
  location: string;
  queries: string[];
  roles: StoredRole[];
  droppedRoleCount: number;
  droppedRoles: DroppedRole[];
  skippedPages: SkippedPage[];
  usage: { plan: CompletionUsage; extract: CompletionUsage };
}

export async function runPipeline(
  niche: string,
  location: string,
  env: Env,
  providers: Providers,
  db: Db,
  fetchImpl: typeof fetch = fetch,
): Promise<RunResult> {
  const runId = randomUUID();
  const startedAt = new Date().toISOString();

  const planOutcome = await plan(niche, location, providers.plan);
  const queries = planOutcome.result.queries.slice(0, env.MAX_SEARCHES_PER_RUN);

  const searchResults = await search(queries, {
    googleApiKey: env.GOOGLE_SEARCH_API_KEY,
    googleEngineId: env.GOOGLE_SEARCH_ENGINE_ID,
    fetchImpl,
  });

  const { pages, skipped } = await readPages(
    searchResults.map((result) => result.url),
    { maxPages: env.MAX_PAGES_PER_RUN, fetchImpl },
  );

  const extractOutcome = await extract(pages, providers.extract);

  // Best-effort: the AI is instructed to echo the page's own URL back as
  // source_url, so this usually matches exactly. If it doesn't, the role
  // just has no recorded source — never fatal, only affects the source filter.
  const sourceByUrl = new Map(searchResults.map((result) => [result.url, result.source]));
  const rolesWithSource = extractOutcome.roles.map((role) => ({
    ...role,
    source: sourceByUrl.get(role.source_url),
  }));

  const verifiedRoles = await verify(rolesWithSource, { fetchImpl });
  const stored = storeRoles(db, verifiedRoles);

  storeRunLog(db, {
    runId,
    niche,
    location,
    queries,
    pagesRead: pages.length,
    pagesSkipped: skipped,
    rolesFound: stored.length,
    rolesDropped: extractOutcome.droppedReasons,
    startedAt,
    finishedAt: new Date().toISOString(),
  });

  return {
    runId,
    niche,
    location,
    queries,
    roles: stored,
    droppedRoleCount: extractOutcome.droppedCount,
    droppedRoles: extractOutcome.droppedReasons,
    skippedPages: skipped,
    usage: { plan: planOutcome.usage, extract: extractOutcome.usage },
  };
}
