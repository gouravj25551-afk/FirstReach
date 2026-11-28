import type { Db } from '../pipeline/store.js';
import { findContactApollo } from './apollo.js';
import { findContactHunter } from './hunter.js';
import type { ContactResult } from './types.js';

// Named after the env vars, not after each adapter's internal config shape
// (both happen to call their key "apiKey" — mapping explicitly here means
// a mistake can't silently send one provider's key to the other).
export interface ContactFinderEnv {
  HUNTER_API_KEY?: string;
  APOLLO_API_KEY?: string;
}

export interface CheckableCompany {
  id: number;
  domain: string;
}

/**
 * Runs every configured contact finder for a company and stores the
 * result of each — never automatic, only run when explicitly asked (same
 * posture as trust signal checks), so this never makes an API call the
 * user didn't trigger.
 */
export async function findAllContacts(
  db: Db,
  env: ContactFinderEnv,
  company: CheckableCompany,
  fetchImpl: typeof fetch = fetch,
): Promise<ContactResult[]> {
  const results = [
    await findContactHunter(company.domain, { apiKey: env.HUNTER_API_KEY }, fetchImpl),
    await findContactApollo(company.domain, { apiKey: env.APOLLO_API_KEY }, fetchImpl),
  ];
  storeContacts(db, company.id, results);
  return results;
}

export function storeContacts(db: Db, companyId: number, results: ContactResult[]): void {
  const upsert = db.prepare(`
    INSERT INTO contacts (company_id, provider, status, email, name, title, confidence, detail, fetched_at)
    VALUES (@companyId, @provider, @status, @email, @name, @title, @confidence, @detail, @fetchedAt)
    ON CONFLICT(company_id, provider) DO UPDATE SET
      status = excluded.status, email = excluded.email, name = excluded.name, title = excluded.title,
      confidence = excluded.confidence, detail = excluded.detail, fetched_at = excluded.fetched_at
  `);

  const run = db.transaction((items: ContactResult[]) => {
    for (const item of items) {
      upsert.run({
        companyId,
        provider: item.provider,
        status: item.status,
        email: item.email,
        name: item.name,
        title: item.title,
        confidence: item.confidence,
        detail: item.detail,
        fetchedAt: item.fetchedAt,
      });
    }
  });
  run(results);
}

interface ContactRow {
  provider: 'hunter' | 'apollo';
  status: ContactResult['status'];
  email: string | null;
  name: string | null;
  title: string | null;
  confidence: number | null;
  detail: string;
  fetched_at: string;
}

export function getStoredContacts(db: Db, companyId: number): ContactResult[] {
  const rows = db
    .prepare(
      `SELECT provider, status, email, name, title, confidence, detail, fetched_at FROM contacts WHERE company_id = ?`,
    )
    .all(companyId) as ContactRow[];

  return rows.map((row) => ({
    provider: row.provider,
    status: row.status,
    email: row.email,
    name: row.name,
    title: row.title,
    confidence: row.confidence,
    detail: row.detail,
    fetchedAt: row.fetched_at,
  }));
}
