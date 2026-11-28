import Database from 'better-sqlite3';
import type { VerifiedRole } from './types.js';

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      domain TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id),
      title TEXT NOT NULL,
      location TEXT,
      apply_url TEXT NOT NULL,
      date_posted TEXT,
      source_url TEXT NOT NULL,
      manual_apply INTEGER NOT NULL DEFAULT 0,
      verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(company_id, apply_url)
    );

    CREATE TABLE IF NOT EXISTS drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id),
      role_id INTEGER NOT NULL REFERENCES roles(id),
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'approved', 'rejected', 'sent')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS opt_outs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      reason TEXT,
      created_at TEXT NOT NULL
    );

    -- Populated by a future YC directory adapter (deferred this phase — see
    -- README). Deliberately empty for now; checkYcPresence() treats an
    -- empty table as "not checked yet" (unknown), not "not found".
    CREATE TABLE IF NOT EXISTS yc_companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      domain TEXT UNIQUE,
      description TEXT,
      source_url TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    -- One current row per (company, signal type) — re-checking overwrites
    -- rather than accumulating history, but always keeps the source URL (or
    -- lack thereof) and when it was last checked.
    CREATE TABLE IF NOT EXISTS trust_signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id),
      signal_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('found', 'not_found', 'unknown', 'skipped_no_key', 'manual_check')),
      detail TEXT NOT NULL,
      source_url TEXT,
      checked_at TEXT NOT NULL,
      UNIQUE(company_id, signal_type)
    );

    -- Generic same-day cache so a repeated trust check doesn't refetch a
    -- page or re-call the search API twice in one calendar day (UTC).
    CREATE TABLE IF NOT EXISTS fetch_cache (
      cache_key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      cached_at TEXT NOT NULL
    );

    -- One current row per (company, provider) — re-checking overwrites,
    -- same convention as trust_signals. email is never guessed by this
    -- tool, only ever what the provider itself reported.
    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id),
      provider TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('found', 'not_found', 'unknown', 'skipped_no_key')),
      email TEXT,
      confidence INTEGER,
      detail TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      UNIQUE(company_id, provider)
    );

    -- One row per runPipeline() call — queries/pages_skipped/roles_dropped
    -- are JSON arrays (same convention as fetch_cache.value), so the full
    -- detail behind "what did this search do" is never lost, only ever
    -- appended to, never overwritten.
    CREATE TABLE IF NOT EXISTS run_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL UNIQUE,
      niche TEXT NOT NULL,
      location TEXT NOT NULL,
      queries TEXT NOT NULL,
      pages_read INTEGER NOT NULL,
      pages_skipped TEXT NOT NULL,
      roles_found INTEGER NOT NULL,
      roles_dropped TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );
  `);

  ensureColumn(db, 'drafts', 'recipient_email', 'TEXT');
  ensureColumn(db, 'drafts', 'sent_at', 'TEXT');
  ensureColumn(db, 'drafts', 'message_id', 'TEXT');
  ensureColumn(db, 'drafts', 'thread_id', 'TEXT');
  ensureColumn(db, 'drafts', 'send_error', 'TEXT');
  ensureColumn(db, 'drafts', 'follow_up_of', 'INTEGER REFERENCES drafts(id)');
  ensureColumn(db, 'drafts', 'replied_at', 'TEXT');
  ensureColumn(db, 'roles', 'source_type', 'TEXT');
  ensureColumn(db, 'companies', 'trust_score', 'INTEGER');
  ensureColumn(db, 'companies', 'trust_score_checked_at', 'TEXT');
  // Set for companies that entered the database some way other than
  // having a role stored (currently only the YC seed list — Phase 6).
  // Companies found via the normal pipeline stay NULL here; their
  // provenance is on each of their roles' source_type instead.
  ensureColumn(db, 'companies', 'source', 'TEXT');
  // The matched person's name/title, when a contact-finder provider gives
  // one — null for a generic/company address with no associated person.
  ensureColumn(db, 'contacts', 'name', 'TEXT');
  ensureColumn(db, 'contacts', 'title', 'TEXT');

  // Hard rule, enforced at the database level (not just in application
  // code): a draft can only ever be marked "sent" if it was "approved"
  // immediately beforehand. Any attempt otherwise fails the UPDATE outright.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS enforce_send_requires_approved
    BEFORE UPDATE OF status ON drafts
    WHEN NEW.status = 'sent' AND OLD.status != 'approved'
    BEGIN
      SELECT RAISE(FAIL, 'Only approved drafts can be marked sent');
    END;

    -- Hard rule: only one follow-up per company, ever. A partial unique
    -- index means this is enforced by SQLite itself, not just by the
    -- application code that checks before generating one.
    CREATE UNIQUE INDEX IF NOT EXISTS one_follow_up_per_company
      ON drafts(company_id) WHERE follow_up_of IS NOT NULL;
  `);
}

interface ColumnInfo {
  name: string;
}

function ensureColumn(db: Db, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export interface StoredRole {
  id: number;
  companyId: number;
  companyName: string;
  title: string;
  location: string | null;
  applyUrl: string;
  datePosted: string | null;
  sourceUrl: string;
  manualApply: boolean;
  verified: boolean;
  /** Which search channel this role came from — null for rows stored before Phase 4, or if it couldn't be matched. */
  source: string | null;
}

interface CompanyRow {
  id: number;
  name: string;
}

interface RoleIdRow {
  id: number;
}

export function storeRoles(db: Db, roles: VerifiedRole[]): StoredRole[] {
  const now = new Date().toISOString();

  const upsertCompany = db.prepare(`
    INSERT INTO companies (name, domain, created_at) VALUES (?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET name = excluded.name
    RETURNING id, name
  `);

  const upsertRole = db.prepare(`
    INSERT INTO roles (
      company_id, title, location, apply_url, date_posted, source_url, manual_apply, verified, source_type, created_at
    ) VALUES (@companyId, @title, @location, @applyUrl, @datePosted, @sourceUrl, @manualApply, @verified, @sourceType, @createdAt)
    ON CONFLICT(company_id, apply_url) DO NOTHING
    RETURNING id
  `);

  const stored: StoredRole[] = [];

  const run = db.transaction((items: VerifiedRole[]) => {
    for (const role of items) {
      const company = upsertCompany.get(role.company, role.domain, now) as CompanyRow;

      const insertedRole = upsertRole.get({
        companyId: company.id,
        title: role.title,
        location: role.location ?? null,
        applyUrl: role.apply_url,
        datePosted: role.date_posted ?? null,
        sourceUrl: role.source_url,
        manualApply: role.manualApply ? 1 : 0,
        verified: role.verified ? 1 : 0,
        sourceType: role.source ?? null,
        createdAt: now,
      }) as RoleIdRow | undefined;

      if (insertedRole) {
        stored.push({
          id: insertedRole.id,
          companyId: company.id,
          companyName: company.name,
          title: role.title,
          location: role.location ?? null,
          applyUrl: role.apply_url,
          datePosted: role.date_posted ?? null,
          sourceUrl: role.source_url,
          manualApply: role.manualApply,
          verified: role.verified,
          source: role.source ?? null,
        });
      }
    }
  });

  run(roles);
  return stored;
}

export function getStoredRole(db: Db, roleId: number): StoredRole | undefined {
  const row = db
    .prepare(
      `
      SELECT r.id, r.company_id, c.name AS company_name, r.title, r.location, r.apply_url,
             r.date_posted, r.source_url, r.manual_apply, r.verified, r.source_type
      FROM roles r
      JOIN companies c ON c.id = r.company_id
      WHERE r.id = ?
    `,
    )
    .get(roleId) as
    | {
        id: number;
        company_id: number;
        company_name: string;
        title: string;
        location: string | null;
        apply_url: string;
        date_posted: string | null;
        source_url: string;
        manual_apply: number;
        verified: number;
        source_type: string | null;
      }
    | undefined;

  if (!row) return undefined;

  return {
    id: row.id,
    companyId: row.company_id,
    companyName: row.company_name,
    title: row.title,
    location: row.location,
    applyUrl: row.apply_url,
    datePosted: row.date_posted,
    sourceUrl: row.source_url,
    manualApply: row.manual_apply === 1,
    verified: row.verified === 1,
    source: row.source_type,
  };
}

export interface StoredCompany {
  id: number;
  name: string;
  domain: string;
  trustScore: number | null;
  trustScoreCheckedAt: string | null;
  /** Non-null only for companies that entered the database some other way than a stored role (currently: 'yc-seed'). */
  source: string | null;
}

interface CompanyDetailRow {
  id: number;
  name: string;
  domain: string;
  trust_score: number | null;
  trust_score_checked_at: string | null;
  source: string | null;
}

export function getCompany(db: Db, companyId: number): StoredCompany | undefined {
  const row = db
    .prepare(
      `SELECT id, name, domain, trust_score, trust_score_checked_at, source FROM companies WHERE id = ?`,
    )
    .get(companyId) as CompanyDetailRow | undefined;

  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    trustScore: row.trust_score,
    trustScoreCheckedAt: row.trust_score_checked_at,
    source: row.source,
  };
}
