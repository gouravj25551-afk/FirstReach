import type { ContactResult } from './types.js';

export interface HunterConfig {
  apiKey?: string;
}

interface HunterEmail {
  value: string;
  type?: string;
  confidence?: number;
  first_name?: string | null;
  last_name?: string | null;
  position?: string | null;
}

interface HunterDomainSearchResponse {
  data?: {
    emails?: HunterEmail[];
  };
  errors?: Array<{ details?: string }>;
}

function personName(email: HunterEmail): string | null {
  const parts = [email.first_name, email.last_name].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(' ') : null;
}

/**
 * Hunter.io's domain-search endpoint: given a domain, returns whatever
 * email addresses Hunter has already indexed for it (not a per-person
 * guess this tool makes — Hunter's own index, taken as-is). Prefers a
 * generic/company address (type "generic", e.g. info@, contact@) over a
 * named person's, since we're looking for a company contact, not a
 * specific individual we have no other reason to address. A generic
 * address has no associated person, so name/title are null for it.
 */
export async function findContactHunter(
  domain: string,
  config: HunterConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<ContactResult> {
  const fetchedAt = new Date().toISOString();

  if (!config.apiKey) {
    return {
      provider: 'hunter',
      status: 'skipped_no_key',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: 'HUNTER_API_KEY not set — Hunter contact lookup skipped.',
      fetchedAt,
    };
  }

  const url = new URL('https://api.hunter.io/v2/domain-search');
  url.searchParams.set('domain', domain);
  url.searchParams.set('api_key', config.apiKey);

  let response: Response;
  try {
    response = await fetchImpl(url.toString());
  } catch (error) {
    return {
      provider: 'hunter',
      status: 'unknown',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: `Hunter request failed: ${(error as Error).message}`,
      fetchedAt,
    };
  }

  if (!response.ok) {
    return {
      provider: 'hunter',
      status: 'unknown',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: `Hunter responded with HTTP ${response.status}.`,
      fetchedAt,
    };
  }

  const body = (await response.json()) as HunterDomainSearchResponse;
  const emails = body.data?.emails ?? [];
  const chosen = emails.find((e) => e.type === 'generic') ?? emails[0];

  if (!chosen) {
    return {
      provider: 'hunter',
      status: 'not_found',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: 'Hunter has no email on file for this domain.',
      fetchedAt,
    };
  }

  return {
    provider: 'hunter',
    status: 'found',
    email: chosen.value,
    name: personName(chosen),
    title: chosen.position ?? null,
    confidence: typeof chosen.confidence === 'number' ? chosen.confidence : null,
    detail: `Hunter found ${chosen.value}${chosen.type ? ` (${chosen.type})` : ''}.`,
    fetchedAt,
  };
}
