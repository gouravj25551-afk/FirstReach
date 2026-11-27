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
  applyUrl: string;
  sourceUrl: string;
  verified: boolean;
  manualApply: boolean;
  source: string | null;
  trustScore: number | null;
  hasDraft: boolean;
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
 * range.
 */
export function listFilteredRoles(db: Db, filters: RoleFilters): FilteredRoleRow[] {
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
  }));
}
