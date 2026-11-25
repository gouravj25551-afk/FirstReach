// Hard rule: never scrape these in bulk. Roles may still legitimately point
// an apply_url at one of these (e.g. "apply via LinkedIn") — we just never
// fetch/read their pages ourselves. The user applies manually.
const BLOCKED_DOMAIN_SUFFIXES = [
  'linkedin.com',
  'internshala.com',
  'naukri.com',
  'indeed.com',
  'wellfound.com',
];

export function isBlockedDomain(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return BLOCKED_DOMAIN_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}
