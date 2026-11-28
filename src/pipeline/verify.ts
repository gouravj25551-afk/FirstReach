import { isBlockedDomain } from './blocklist.js';
import { withRetry } from './retry.js';
import { VerifiedRoleSchema, type Role, type VerifiedRole } from './types.js';

export interface VerifyConfig {
  fetchImpl?: typeof fetch;
}

// Hosts where the apply_url points at a shared third-party platform, not
// the hiring company's own site — e.g. https://jobs.ashbyhq.com/oscilar and
// https://jobs.ashbyhq.com/prior-labs are two unrelated companies, both
// hosted on jobs.ashbyhq.com. Using the bare hostname as "the company's
// domain" would merge every company on that platform into one row (see
// companies.domain's UNIQUE constraint in store.ts) and feed the wrong
// domain to the Hunter/Apollo contact finders. For these hosts only, fold
// in the first path segment (the platform's own per-company slug) so each
// company keeps a distinct, stable identity.
const SHARED_APPLY_HOSTS = [
  'ashbyhq.com',
  'greenhouse.io',
  'lever.co',
  'ycombinator.com',
  'workable.com',
  'bamboohr.com',
  'breezy.hr',
  'smartrecruiters.com',
  'jobvite.com',
  'forms.gle',
  'docs.google.com',
  'typeform.com',
];

function companyIdentityDomain(applyUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(applyUrl);
  } catch {
    return null;
  }
  const hostname = url.hostname.toLowerCase();
  const isShared = SHARED_APPLY_HOSTS.some(
    (shared) => hostname === shared || hostname.endsWith(`.${shared}`),
  );
  if (!isShared) return hostname;

  // ycombinator.com job links are /companies/<slug>/jobs/<id> — the
  // company-identifying segment is the second one, not the first.
  const segments = url.pathname.split('/').filter(Boolean);
  const slug =
    hostname.endsWith('ycombinator.com') && segments[0] === 'companies' ? segments[1] : segments[0];
  return slug ? `${hostname}/${slug.toLowerCase()}` : hostname;
}

export async function verify(roles: Role[], config: VerifyConfig = {}): Promise<VerifiedRole[]> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const seenCompanyDomains = new Set<string>();
  const results: VerifiedRole[] = [];

  for (const role of roles) {
    const domain = companyIdentityDomain(role.apply_url);
    if (!domain) continue;

    const dedupeKey = `${normalizeCompanyName(role.company)}::${domain}`;
    if (seenCompanyDomains.has(dedupeKey)) continue;
    seenCompanyDomains.add(dedupeKey);

    // Never bulk-fetch blocked job boards, not even a liveness check.
    const manualApply = isBlockedDomain(domain);
    const verified = manualApply ? false : await pageLoads(role.apply_url, fetchImpl);

    if (!manualApply && !verified) continue;

    const parsed = VerifiedRoleSchema.safeParse({ ...role, domain, verified, manualApply });
    if (parsed.success) results.push(parsed.data);
  }

  return results;
}

function normalizeCompanyName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * 2 attempts (not the usual 3) — this runs once per unique role, so a
 * dead link shouldn't cost a long chain of retries, but one retry still
 * catches a merely-transient failure before the role is dropped for good.
 */
async function pageLoads(url: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    return await withRetry(
      `checking ${url}`,
      async () => {
        const head = await fetchImpl(url, { method: 'HEAD' });
        if (head.ok) return true;
        const get = await fetchImpl(url, { method: 'GET' });
        if (!get.ok) throw new Error(`HTTP ${get.status}`);
        return true;
      },
      { maxAttempts: 2, baseDelayMs: 200 },
    );
  } catch {
    return false;
  }
}
