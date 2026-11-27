import type { DroppedRole } from './extract.js';
import type { SkippedPage } from './read.js';
import type { Db } from './store.js';

export interface RunLogEntry {
  runId: string;
  niche: string;
  location: string;
  queries: string[];
  pagesRead: number;
  pagesSkipped: SkippedPage[];
  rolesFound: number;
  rolesDropped: DroppedRole[];
  startedAt: string;
  finishedAt: string;
}

export interface RunLogSummary {
  runId: string;
  niche: string;
  location: string;
  pagesRead: number;
  rolesFound: number;
  rolesDroppedCount: number;
  startedAt: string;
  finishedAt: string;
}

export function storeRunLog(db: Db, entry: RunLogEntry): void {
  db.prepare(
    `INSERT INTO run_logs (
       run_id, niche, location, queries, pages_read, pages_skipped, roles_found, roles_dropped, started_at, finished_at
     ) VALUES (@runId, @niche, @location, @queries, @pagesRead, @pagesSkipped, @rolesFound, @rolesDropped, @startedAt, @finishedAt)`,
  ).run({
    runId: entry.runId,
    niche: entry.niche,
    location: entry.location,
    queries: JSON.stringify(entry.queries),
    pagesRead: entry.pagesRead,
    pagesSkipped: JSON.stringify(entry.pagesSkipped),
    rolesFound: entry.rolesFound,
    rolesDropped: JSON.stringify(entry.rolesDropped),
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
  });
}

interface RunLogRow {
  run_id: string;
  niche: string;
  location: string;
  queries: string;
  pages_read: number;
  pages_skipped: string;
  roles_found: number;
  roles_dropped: string;
  started_at: string;
  finished_at: string;
}

function rowToEntry(row: RunLogRow): RunLogEntry {
  return {
    runId: row.run_id,
    niche: row.niche,
    location: row.location,
    queries: JSON.parse(row.queries) as string[],
    pagesRead: row.pages_read,
    pagesSkipped: JSON.parse(row.pages_skipped) as SkippedPage[],
    rolesFound: row.roles_found,
    rolesDropped: JSON.parse(row.roles_dropped) as DroppedRole[],
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

const SELECT_FULL = `SELECT run_id, niche, location, queries, pages_read, pages_skipped, roles_found, roles_dropped, started_at, finished_at FROM run_logs`;

export function getLastRunLog(db: Db): RunLogEntry | undefined {
  const row = db.prepare(`${SELECT_FULL} ORDER BY id DESC LIMIT 1`).get() as RunLogRow | undefined;
  return row ? rowToEntry(row) : undefined;
}

export function getRunLog(db: Db, runId: string): RunLogEntry | undefined {
  const row = db.prepare(`${SELECT_FULL} WHERE run_id = ?`).get(runId) as RunLogRow | undefined;
  return row ? rowToEntry(row) : undefined;
}

interface RunLogSummaryRow {
  run_id: string;
  niche: string;
  location: string;
  pages_read: number;
  roles_found: number;
  roles_dropped: string;
  started_at: string;
  finished_at: string;
}

export function listRunLogs(db: Db, limit = 20): RunLogSummary[] {
  const rows = db
    .prepare(
      `SELECT run_id, niche, location, pages_read, roles_found, roles_dropped, started_at, finished_at
       FROM run_logs ORDER BY id DESC LIMIT ?`,
    )
    .all(limit) as RunLogSummaryRow[];

  return rows.map((row) => ({
    runId: row.run_id,
    niche: row.niche,
    location: row.location,
    pagesRead: row.pages_read,
    rolesFound: row.roles_found,
    rolesDroppedCount: (JSON.parse(row.roles_dropped) as unknown[]).length,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }));
}
