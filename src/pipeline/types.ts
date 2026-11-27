import { z } from 'zod';

// Role/search data is scraped or AI-extracted from pages we don't control.
// z.string().url() alone accepts any scheme, including "javascript:" — which
// the UI would later set as a link's href. Restrict every externally-sourced
// URL field to http(s) so a malicious page can never smuggle in a script URI.
const httpUrl = () =>
  z.string().refine(
    (value) => {
      try {
        const protocol = new URL(value).protocol;
        return protocol === 'http:' || protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'must be an http(s) URL' },
  );

export const PlanResultSchema = z.object({
  queries: z.array(z.string().min(1)).min(1).max(5),
});
export type PlanResult = z.infer<typeof PlanResultSchema>;

export const SearchResultSchema = z.object({
  url: httpUrl(),
  title: z.string(),
  snippet: z.string().optional(),
  source: z.enum(['google', 'hn']),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

export const FetchedPageSchema = z.object({
  url: httpUrl(),
  title: z.string().optional(),
  text: z.string(),
  fetchedAt: z.string(),
});
export type FetchedPage = z.infer<typeof FetchedPageSchema>;

// Top-level shape the AI must return for the extract stage. Deliberately
// loose — per-item strictness (and the "drop anything that fails" rule) is
// enforced by RoleSchema below, applied item-by-item in extract.ts.
export const ExtractEnvelopeSchema = z.array(z.record(z.string(), z.unknown()));

export const RoleSchema = z.object({
  company: z.string().min(1),
  title: z.string().min(1),
  location: z.string().min(1).nullable().optional(),
  apply_url: httpUrl(),
  date_posted: z.string().nullable().optional(),
  // Hard rule: every role must carry the source page it came from.
  source_url: httpUrl(),
});
export type Role = z.infer<typeof RoleSchema>;

export const VerifiedRoleSchema = RoleSchema.extend({
  domain: z.string().min(1),
  verified: z.boolean(),
  manualApply: z.boolean(),
  // Which channel this role came from — optional so Phase 1-3 code and
  // tests that never set it keep working unchanged. 'yc' predates the
  // Phase 6 seed list (Phase 4 deferred a real YC directory adapter — see
  // README); 'career-page' is a single company's careers page, read on
  // request (Phase 6); 'yc-seed' is the user-maintained YC seed list.
  source: z.enum(['google', 'hn', 'yc', 'career-page', 'yc-seed']).optional(),
});
export type VerifiedRole = z.infer<typeof VerifiedRoleSchema>;

export const CompanySchema = z.object({
  name: z.string().min(1),
  domain: z.string().min(1),
});
export type Company = z.infer<typeof CompanySchema>;

export const ProfileSchema = z.object({
  name: z.string().min(1),
  pitch: z.string().min(1),
  // A physical address or another real contact method, required in every
  // sent email's footer (e.g. CAN-SPAM-style compliance, or just so a
  // recipient has somewhere to reach you besides "reply").
  contactLine: z.string().min(1),
});
export type Profile = z.infer<typeof ProfileSchema>;

// Deliberately not zod's built-in `.email()` (its exact behavior has shifted
// across zod versions) — a plain, predictable regex check instead.
export const EmailAddressSchema = z
  .string()
  .trim()
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
    message: 'must look like an email address',
  });

export const ProjectSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  url: httpUrl().optional(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const EmailDraftSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
});
export type EmailDraft = z.infer<typeof EmailDraftSchema>;
