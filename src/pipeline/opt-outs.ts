import type { Db } from './store.js';

export interface OptOut {
  email: string;
  reason: string | null;
  createdAt: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function addOptOut(db: Db, email: string, reason: string | null = null): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO opt_outs (email, reason, created_at) VALUES (?, ?, ?)
     ON CONFLICT(email) DO NOTHING`,
  ).run(normalizeEmail(email), reason, now);
}

export function isOptedOut(db: Db, email: string): boolean {
  const row = db.prepare(`SELECT 1 FROM opt_outs WHERE email = ?`).get(normalizeEmail(email));
  return row !== undefined;
}

interface OptOutRow {
  email: string;
  reason: string | null;
  created_at: string;
}

export function listOptOuts(db: Db): OptOut[] {
  const rows = db
    .prepare(`SELECT email, reason, created_at FROM opt_outs ORDER BY created_at DESC`)
    .all() as OptOutRow[];
  return rows.map((row) => ({ email: row.email, reason: row.reason, createdAt: row.created_at }));
}
