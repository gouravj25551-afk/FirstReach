import type { Db } from '../pipeline/store.js';

/**
 * Generic same-calendar-day (UTC) cache, keyed by an arbitrary string the
 * caller picks (a URL, a search query, whatever). This is what satisfies
 * the hard rule "cache so the same page isn't fetched twice in a day" for
 * every trust-signal check, not just one of them.
 */
export function getCached<T>(db: Db, key: string): T | null {
  const row = db
    .prepare(`SELECT value FROM fetch_cache WHERE cache_key = ? AND date(cached_at) = date('now')`)
    .get(key) as { value: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.value) as T;
}

export function setCached(db: Db, key: string, value: unknown): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO fetch_cache (cache_key, value, cached_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET value = excluded.value, cached_at = excluded.cached_at`,
  ).run(key, JSON.stringify(value), now);
}
