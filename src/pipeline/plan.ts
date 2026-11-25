import { randomUUID } from 'node:crypto';
import type { AiProvider, CompletionUsage } from '../ai/types.js';
import { PlanResultSchema, type PlanResult } from './types.js';

export interface PlanOutcome {
  result: PlanResult;
  usage: CompletionUsage;
}

export async function plan(
  niche: string,
  location: string,
  provider: AiProvider,
): Promise<PlanOutcome> {
  const jobId = `plan-${randomUUID()}`;
  const prompt =
    `A job seeker wants to find companies hiring for the niche "${niche}" in "${location}". ` +
    'Produce 3 to 5 distinct, realistic search engine queries a recruiter-researcher would type to find ' +
    'companies actually hiring for this right now — favor phrasing likely to surface real job postings or ' +
    '"we are hiring" pages over generic news coverage. Do not invent company names.';

  const { data, usage } = await provider.complete({
    stage: 'plan',
    jobId,
    prompt,
    schema: PlanResultSchema,
    responseSchemaDescription: '{ "queries": string[] } — 3 to 5 search query strings',
    context: { niche, location },
  });

  return { result: data, usage };
}
