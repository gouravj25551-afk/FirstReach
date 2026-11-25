import { randomUUID } from 'node:crypto';
import type { AiProvider, CompletionUsage } from '../ai/types.js';
import { ExtractEnvelopeSchema, RoleSchema, type FetchedPage, type Role } from './types.js';

export interface ExtractOutcome {
  roles: Role[];
  droppedCount: number;
  usage: CompletionUsage;
}

export async function extract(pages: FetchedPage[], provider: AiProvider): Promise<ExtractOutcome> {
  if (pages.length === 0) {
    return { roles: [], droppedCount: 0, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  }

  const jobId = `extract-${randomUUID()}`;
  const { data, usage } = await provider.complete({
    stage: 'extract',
    jobId,
    prompt: buildExtractPrompt(pages),
    schema: ExtractEnvelopeSchema,
    responseSchemaDescription:
      '[{ "company": string, "title": string, "location": string|null, "apply_url": string, ' +
      '"date_posted": string|null, "source_url": string }, ...] — flat array across all pages, can be empty',
    context: { pages: pages.map((p) => ({ url: p.url, title: p.title, text: p.text })) },
  });

  const roles: Role[] = [];
  let droppedCount = 0;
  for (const item of data) {
    const parsed = RoleSchema.safeParse(item);
    if (parsed.success) {
      roles.push(parsed.data);
    } else {
      droppedCount += 1;
    }
  }

  return { roles, droppedCount, usage };
}

function buildExtractPrompt(pages: FetchedPage[]): string {
  const pageBlocks = pages
    .map(
      (p, i) =>
        `--- PAGE ${i + 1}: ${p.url} ---\nTitle: ${p.title ?? '(none)'}\n${p.text.slice(0, 6000)}`,
    )
    .join('\n\n');

  return (
    'You are extracting hiring information from already-fetched web pages. ' +
    'For each page, find any job roles that are explicitly and literally described on that page. ' +
    'Never invent a company, title, location, or apply link that is not actually present in the text below. ' +
    'If a page has no hiring information, contribute nothing for it. ' +
    'Every role you emit MUST set "source_url" to the exact URL of the page it came from, and MUST have a ' +
    'real "apply_url" found on that page — skip the role entirely if there is no clear apply link.\n\n' +
    pageBlocks
  );
}
