import type { ContactResult } from './types.js';

export interface ApolloConfig {
  apiKey?: string;
}

// Hiring-relevant titles only — this tool looks for a recruiting/people
// contact at the company, never a guess at who a specific person is.
const CANDIDATE_TITLES = ['Recruiter', 'Talent Acquisition', 'HR', 'Founder', 'CEO'];

interface ApolloPerson {
  email?: string | null;
  email_status?: string;
  title?: string;
  name?: string;
}

interface ApolloSearchResponse {
  people?: ApolloPerson[];
}

const EMAIL_STATUS_CONFIDENCE: Record<string, number> = {
  verified: 95,
  guessed: 50,
  likely_to_engage: 70,
};

/**
 * Apollo.io's people-search endpoint (v1 "Mixed People Search"), filtered to
 * this one domain and a short list of hiring-relevant titles. Apollo often
 * returns a matched person without a revealed email (locked behind their
 * own credits) — that's reported honestly as "unknown", never guessed at
 * here. Field names follow Apollo's documented v1 shape; this adapter has
 * not been exercised against a live account (no key in this environment) —
 * recheck Apollo's current API docs if responses don't parse as expected.
 */
export async function findContactApollo(
  domain: string,
  config: ApolloConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<ContactResult> {
  const fetchedAt = new Date().toISOString();

  if (!config.apiKey) {
    return {
      provider: 'apollo',
      status: 'skipped_no_key',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: 'APOLLO_API_KEY not set — Apollo contact lookup skipped.',
      fetchedAt,
    };
  }

  let response: Response;
  try {
    response = await fetchImpl('https://api.apollo.io/v1/mixed_people/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: config.apiKey,
        q_organization_domains: domain,
        person_titles: CANDIDATE_TITLES,
        page: 1,
      }),
    });
  } catch (error) {
    return {
      provider: 'apollo',
      status: 'unknown',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: `Apollo request failed: ${(error as Error).message}`,
      fetchedAt,
    };
  }

  if (!response.ok) {
    return {
      provider: 'apollo',
      status: 'unknown',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: `Apollo responded with HTTP ${response.status}.`,
      fetchedAt,
    };
  }

  const body = (await response.json()) as ApolloSearchResponse;
  const people = body.people ?? [];

  if (people.length === 0) {
    return {
      provider: 'apollo',
      status: 'not_found',
      email: null,
      name: null,
      title: null,
      confidence: null,
      detail: 'Apollo found no recruiting/HR/founder contact for this domain.',
      fetchedAt,
    };
  }

  const withEmail = people.find((p) => Boolean(p.email));
  if (!withEmail?.email) {
    return {
      provider: 'apollo',
      status: 'unknown',
      email: null,
      name: withEmail?.name ?? null,
      title: withEmail?.title ?? null,
      confidence: null,
      detail: `Apollo matched ${people.length} contact(s) but did not reveal an email address.`,
      fetchedAt,
    };
  }

  const confidence = withEmail.email_status
    ? (EMAIL_STATUS_CONFIDENCE[withEmail.email_status] ?? null)
    : null;

  return {
    provider: 'apollo',
    status: 'found',
    email: withEmail.email,
    name: withEmail.name ?? null,
    title: withEmail.title ?? null,
    confidence,
    detail: `Apollo found ${withEmail.email}${withEmail.title ? ` (${withEmail.title})` : ''}.`,
    fetchedAt,
  };
}
