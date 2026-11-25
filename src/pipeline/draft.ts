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

  return { draft: data, usage };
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
