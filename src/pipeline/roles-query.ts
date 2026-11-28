import type { Db } from './store.js';

export interface RoleFilters {
  /** Maps to the existing `verified` column — "verified" means the apply link was confirmed live. */
  hiringStatus?: 'verified' | 'unverified';
  trustMin?: number;
  trustMax?: number;
  source?: 'google' | 'hn' | 'yc' | 'career-page' | 'yc-seed';
  location?: string;
  hasDraft?: boolean;
}

export interface FilteredRoleRow {
  id: number;
  companyId: number;
  companyName: string;
  title: string;
  location: string | null;
  /** Null only for a roleless YC-seed company row (hasRole: false) — there is no apply link to show. */
  applyUrl: string | null;
  /** Null only for a roleless YC-seed company row (hasRole: false). */
  sourceUrl: string | null;
  verified: boolean;
  manualApply: boolean;
  source: string | null;
  trustScore: number | null;
  hasDraft: boolean;
  /** False for a company loaded via the YC seed list that has no stored role yet — shown as "No roles yet" rather than omitted. */
  hasRole: boolean;
}

interface FilteredRoleDbRow {
  id: number;
  company_id: number;
  company_name: string;
  title: string;
  location: string | null;
  apply_url: string;
  source_url: string;
  verified: number;
  manual_apply: number;
  source_type: string | null;
  trust_score: number | null;
  has_draft: number;
}

/**
 * Every filter is applied as a SQL WHERE clause, not by fetching everything
 * and filtering in JS/the browser. A trust range filter naturally excludes
 * companies with an "unknown" (NULL) score — NULL >= N is NULL, not true —
 * which is the right behavior: you can't place "unknown" inside a numeric
 * range. Roleless YC-seed companies (see queryGhostCompanyRows) are
 * queried and filtered separately, then appended — this is still SQL-side
 * filtering, just across two queries instead of one UNION, which keeps
 * each query's WHERE clause simple to read.
 */
export function listFilteredRoles(db: Db, filters: RoleFilters): FilteredRoleRow[] {
  return [...queryRoleRows(db, filters), ...queryGhostCompanyRows(db, filters)];
}

function queryRoleRows(db: Db, filters: RoleFilters): FilteredRoleRow[] {
  const conditions: string[] = [];
  const params: Record<string, unknown> = {};

  if (filters.hiringStatus === 'verified') conditions.push('r.verified = 1');
  if (filters.hiringStatus === 'unverified') conditions.push('r.verified = 0');

  if (filters.source) {
    conditions.push('r.source_type = @source');
    params.source = filters.source;
  }

  if (filters.location) {
    conditions.push('r.location LIKE @location COLLATE NOCASE');
    params.location = `%${filters.location}%`;
  }

  if (filters.trustMin !== undefined) {
    conditions.push('c.trust_score >= @trustMin');
    params.trustMin = filters.trustMin;
  }
  if (filters.trustMax !== undefined) {
    conditions.push('c.trust_score <= @trustMax');
    params.trustMax = filters.trustMax;
  }

  if (filters.hasDraft === true) {
    conditions.push('EXISTS (SELECT 1 FROM drafts d WHERE d.role_id = r.id)');
  } else if (filters.hasDraft === false) {
    conditions.push('NOT EXISTS (SELECT 1 FROM drafts d WHERE d.role_id = r.id)');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT r.id, r.company_id, c.name AS company_name, r.title, r.location, r.apply_url,
              r.source_url, r.verified, r.manual_apply, r.source_type, c.trust_score,
              EXISTS (SELECT 1 FROM drafts d WHERE d.role_id = r.id) AS has_draft
       FROM roles r
       JOIN companies c ON c.id = r.company_id
       ${whereClause}
       ORDER BY r.created_at DESC`,
    )
    .all(params) as FilteredRoleDbRow[];

  return rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    companyName: row.company_name,
    title: row.title,
    location: row.location,
    applyUrl: row.apply_url,
    sourceUrl: row.source_url,
    verified: row.verified === 1,
    manualApply: row.manual_apply === 1,
    source: row.source_type,
    trustScore: row.trust_score,
    hasDraft: row.has_draft === 1,
    hasRole: true,
  }));
}

interface GhostCompanyDbRow {
  company_id: number;
  company_name: string;
  trust_score: number | null;
}

/**
 * Companies loaded via `npm run load-yc-seed` that have never had a role
 * stored for them (e.g. the normal search pipeline hasn't found one yet)
 * would otherwise never appear anywhere in the UI — `yc_companies` is a
 * lookup table for the trust signal only, not something the browse table
 * reads. This surfaces them with a synthetic row (negative id, no
 * apply/source link) so they're at least visible and trust-checkable.
 *
 * Filters that are inherently role-scoped (hiring status, location, has a
 * draft) can't meaningfully apply to a company with no role — rather than
 * guess, these roleless rows are simply excluded whenever one of those
 * filters is in play. A source filter other than 'yc-seed' also excludes
 * them, since that's not their source.
 */
function queryGhostCompanyRows(db: Db, filters: RoleFilters): FilteredRoleRow[] {
  if (filters.hiringStatus || filters.location || filters.hasDraft !== undefined) return [];
  if (filters.source && filters.source !== 'yc-seed') return [];

  const conditions: string[] = [
    `c.source = 'yc-seed'`,
    `NOT EXISTS (SELECT 1 FROM roles r WHERE r.company_id = c.id)`,
  ];
  const params: Record<string, unknown> = {};

  if (filters.trustMin !== undefined) {
    conditions.push('c.trust_score >= @trustMin');
    params.trustMin = filters.trustMin;
  }
  if (filters.trustMax !== undefined) {
    conditions.push('c.trust_score <= @trustMax');
    params.trustMax = filters.trustMax;
  }

  const rows = db
    .prepare(
      `SELECT c.id AS company_id, c.name AS company_name, c.trust_score
       FROM companies c
       WHERE ${conditions.join(' AND ')}
       ORDER BY c.created_at DESC`,
    )
    .all(params) as GhostCompanyDbRow[];

  return rows.map((row) => ({
    id: -row.company_id,
    companyId: row.company_id,
    companyName: row.company_name,
    title: 'No roles yet',
    location: null,
    applyUrl: null,
    sourceUrl: null,
    verified: false,
    manualApply: false,
    source: 'yc-seed',
    trustScore: row.trust_score,
    hasDraft: false,
    hasRole: false,
  }));
}
