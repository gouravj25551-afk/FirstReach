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
  `);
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
      company_id, title, location, apply_url, date_posted, source_url, manual_apply, verified, created_at
    ) VALUES (@companyId, @title, @location, @applyUrl, @datePosted, @sourceUrl, @manualApply, @verified, @createdAt)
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
        });
      }
    }
  });

  run(roles);
  return stored;
}
