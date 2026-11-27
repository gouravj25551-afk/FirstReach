import type { Db } from '../pipeline/store.js';
import { computeTrustScore, type TrustScoreResult, type Weights } from './score.js';
import {
  checkAllSignals,
  getStoredSignals,
  type CheckableCompany,
  type FundingCheckEnv,
} from './signals.js';

/** Computes from whatever signals are already stored — no network calls, safe to call on every page load. */
export function getCompanyTrust(db: Db, companyId: number, weights: Weights): TrustScoreResult {
  return computeTrustScore(getStoredSignals(db, companyId), weights);
}

/**
 * Actually runs the checks (website fetch, funding search, ...) and caches
 * the resulting score on the company row so it can be filtered in SQL. This
 * is the one that costs a request/API call — call it only when the user
 * explicitly asks ("Check trust signals"), never implicitly on page load.
 */
export async function refreshCompanyTrust(
  db: Db,
  env: FundingCheckEnv,
  company: CheckableCompany,
  weights: Weights,
  fetchImpl: typeof fetch = fetch,
): Promise<TrustScoreResult> {
  const signals = await checkAllSignals(db, env, company, fetchImpl);
  const result = computeTrustScore(signals, weights);
  db.prepare(`UPDATE companies SET trust_score = ?, trust_score_checked_at = ? WHERE id = ?`).run(
    result.score,
    new Date().toISOString(),
    company.id,
  );
  return result;
}
