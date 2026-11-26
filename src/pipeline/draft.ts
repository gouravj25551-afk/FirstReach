import { randomUUID } from 'node:crypto';
import type { AiProvider, CompletionUsage } from '../ai/types.js';
import {
  EmailDraftSchema,
  type EmailDraft,
  type Profile,
  type Project,
  type Role,
} from './types.js';

export interface DraftOutcome {
  draft: EmailDraft;
  usage: CompletionUsage;
}

export type DraftableRole = Pick<
  Role,
  'company' | 'title' | 'location' | 'apply_url' | 'source_url'
>;

export const MIN_DRAFT_LINES = 5;
export const MAX_DRAFT_LINES = 7;

export class DraftValidationError extends Error {}

// Phrases that only make sense if the sender actually had the interaction —
// an AI drafting from role/profile data alone has no basis for any of these,
// so their presence is a strong signal of an invented fact, not a style choice.
const INVENTED_RELATIONSHIP_PHRASES = [
  'mutual connection',
  'mutual friend',
  'we met',
  'we spoke',
  'nice meeting you',
  'great meeting you',
  'lovely to meet you',
  'referred by',
  'referred me',
  'recommended me to you',
  'your assistant',
  'spoke with you at',
  'saw your profile on linkedin',
  'we have a connection',
];

function countContentLines(body: string): number {
  return body.split('\n').filter((line) => line.trim() !== '').length;
}

/**
 * Structural + best-effort fact checks the Zod schema alone can't express.
 * This can't prove a claim is true — only a human reading the source_url can
 * do that, which is exactly why the approval queue shows it. This catches
 * the cheap, mechanical cases: too long/short, missing subject, and the most
 * common hallucinated-relationship phrasing.
 */
export function assertValidDraftContent(draft: EmailDraft, role: DraftableRole): void {
  if (draft.subject.trim() === '') {
    throw new DraftValidationError('Draft is missing a subject line.');
  }

  const lineCount = countContentLines(draft.body);
  if (lineCount > MAX_DRAFT_LINES) {
    throw new DraftValidationError(
      `Draft body has ${lineCount} lines, which is over the ${MAX_DRAFT_LINES}-line limit.`,
    );
  }
  if (lineCount < MIN_DRAFT_LINES) {
    throw new DraftValidationError(
      `Draft body has ${lineCount} lines, which is under the ${MIN_DRAFT_LINES}-line minimum.`,
    );
  }

  const lowerBody = draft.body.toLowerCase();
  const inventedPhrase = INVENTED_RELATIONSHIP_PHRASES.find((phrase) => lowerBody.includes(phrase));
  if (inventedPhrase) {
    throw new DraftValidationError(
      `Draft body contains "${inventedPhrase}", which implies a relationship not given in the profile or role data.`,
    );
  }

  if (!lowerBody.includes(role.company.toLowerCase())) {
    throw new DraftValidationError(
      `Draft body never mentions the company name ("${role.company}") it's supposedly about.`,
    );
  }
}

export async function draft(
  companyId: string | number,
  role: DraftableRole,
  profile: Profile,
  project: Project,
  provider: AiProvider,
): Promise<DraftOutcome> {
  const jobId = `draft-${companyId}-${randomUUID()}`;

  const { data, usage } = await provider.complete({
    stage: 'draft',
    jobId,
    prompt: buildDraftPrompt(role, profile, project),
    schema: EmailDraftSchema,
    responseSchemaDescription: '{ "subject": string, "body": string } — a 5-7 line cold email',
    context: { companyId, role, profile, project },
  });

  assertValidDraftContent(data, role);

  return { draft: data, usage };
}

export interface OriginalEmail {
  subject: string;
  body: string;
}

/**
 * A brief nudge referencing the original email, through the same provider
 * channel (and the same structural/invented-fact checks) as the first
 * draft. The prompt hands over the exact original text and forbids adding
 * anything beyond it — there is no new role/profile/project data to draw
 * from here on purpose.
 */
export async function followUpDraft(
  companyId: string | number,
  role: DraftableRole,
  profile: Profile,
  original: OriginalEmail,
  provider: AiProvider,
): Promise<DraftOutcome> {
  const jobId = `draft-followup-${companyId}-${randomUUID()}`;

  const { data, usage } = await provider.complete({
    stage: 'draft',
    jobId,
    prompt: buildFollowUpPrompt(role, profile, original),
    schema: EmailDraftSchema,
    responseSchemaDescription: '{ "subject": string, "body": string } — a brief 5-7 line follow-up',
    context: { companyId, role, profile, original, followUp: true },
  });

  assertValidDraftContent(data, role);

  return { draft: data, usage };
}

function buildFollowUpPrompt(
  role: DraftableRole,
  profile: Profile,
  original: OriginalEmail,
): string {
  return (
    `You (${profile.name}) emailed ${role.company} about the "${role.title}" role and got no reply. ` +
    'Write a brief, polite follow-up (5-7 lines) nudging them, referencing that you wrote before.\n\n' +
    'The exact email you already sent:\n' +
    `"""\nSubject: ${original.subject}\n\n${original.body}\n"""\n\n` +
    'Rules:\n' +
    '- Do NOT introduce any new facts, projects, or claims beyond what is in the original email above.\n' +
    '- Keep it short and low-pressure — a brief nudge, not a new pitch.\n' +
    '- Reference the specific role and company by name.\n' +
    '- Friendly, concise, no generic filler ("I hope this email finds you well").\n' +
    '- End with a clear, low-friction ask.\n\n' +
    'Respond with a subject line and the email body.'
  );
}

function buildDraftPrompt(role: DraftableRole, profile: Profile, project: Project): string {
  return (
    `Write a short, specific cold email (5-7 lines in the body) from ${profile.name} to ${role.company} ` +
    `about the "${role.title}" role${role.location ? ` in ${role.location}` : ''}.\n\n` +
    `About the sender: ${profile.pitch}\n` +
    `One relevant project to mention: "${project.name}" — ${project.description}` +
    `${project.url ? ` (${project.url})` : ''}\n\n` +
    'Rules:\n' +
    '- Only state facts given above. Never invent a mutual connection, a referral, prior interaction with ' +
    'the company, or any detail about the company not given here.\n' +
    '- Reference the specific role and company by name.\n' +
    '- Friendly, concise, no generic filler ("I hope this email finds you well").\n' +
    '- End with a clear, low-friction ask (e.g. a quick chat, or to be considered for the role).\n\n' +
    'Respond with a subject line and the email body.'
  );
}
