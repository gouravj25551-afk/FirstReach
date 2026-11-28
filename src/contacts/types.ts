export type ContactStatus = 'found' | 'not_found' | 'unknown' | 'skipped_no_key';

export interface ContactResult {
  provider: 'hunter' | 'apollo';
  status: ContactStatus;
  /** Never guessed by this tool — only ever what the provider itself reported. */
  email: string | null;
  /** The matched person's name, when the provider gives one. Null for a generic/company address (e.g. info@) with no associated person. */
  name: string | null;
  /** The matched person's role/title, when the provider gives one. */
  title: string | null;
  /** 0-100, as reported by the provider. Null when not applicable (no email, or the provider gives none). */
  confidence: number | null;
  /** Always present — hard rule: never show a bare status, always say why. */
  detail: string;
  fetchedAt: string;
}

export interface ContactFinder {
  readonly name: 'hunter' | 'apollo';
  findContact(domain: string, fetchImpl?: typeof fetch): Promise<ContactResult>;
}
