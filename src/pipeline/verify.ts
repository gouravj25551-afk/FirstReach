import { isBlockedDomain } from './blocklist.js';
import { VerifiedRoleSchema, type Role, type VerifiedRole } from './types.js';

export interface VerifyConfig {
  fetchImpl?: typeof fetch;
}

export async function verify(roles: Role[], config: VerifyConfig = {}): Promise<VerifiedRole[]> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const seenCompanyDomains = new Set<string>();
  const results: VerifiedRole[] = [];

  for (const role of roles) {
    let domain: string;
    try {
      domain = new URL(role.apply_url).hostname.toLowerCase();
    } catch {
      continue;
    }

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

async function pageLoads(url: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const head = await fetchImpl(url, { method: 'HEAD' });
    if (head.ok) return true;
    const get = await fetchImpl(url, { method: 'GET' });
    return get.ok;
  } catch {
    return false;
  }
}
