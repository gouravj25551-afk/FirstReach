import express, { type Express, type Response } from 'express';
import { z } from 'zod';
import type { Env } from './config/env.js';
import type { Providers } from './ai/provider-factory.js';
import { getStoredRole, type Db } from './pipeline/store.js';
import { runPipeline, type RunResult } from './pipeline/run.js';
import { draft, DraftValidationError } from './pipeline/draft.js';
import { loadProfile } from './pipeline/profile.js';
import type { CompletionUsage } from './ai/types.js';
import {
  approveDraft,
  createDraft,
  DraftNotFoundError,
  editDraftContent,
  getDraft,
  listDrafts,
  regenerateDraftContent,
  rejectDraft,
  StatusTransitionError,
} from './pipeline/drafts.js';

function logStageUsage(label: string, stage: string, usage: CompletionUsage): void {
  const cost = usage.costUsd === null ? 'unknown' : `$${usage.costUsd.toFixed(4)}`;
  console.log(
    `[${label}] ${stage}: ${usage.inputTokens} in / ${usage.outputTokens} out tokens, est. cost ${cost}`,
  );
}

function logUsage(result: RunResult): void {
  logStageUsage(`run ${result.runId}`, 'plan', result.usage.plan);
  logStageUsage(`run ${result.runId}`, 'extract', result.usage.extract);
}

export interface ServerDeps {
  env: Env;
  providers: Providers;
  db: Db;
}

const RunRequestSchema = z.object({
  niche: z.string().trim().min(1),
  location: z.string().trim().min(1),
});

const CreateDraftRequestSchema = z.object({
  roleId: z.coerce.number().int().positive(),
});

const EditDraftRequestSchema = z.object({
  subject: z.string().trim().min(1),
  body: z.string().trim().min(1),
});

const DraftIdParamSchema = z.coerce.number().int().positive();

/** Maps the pipeline's typed errors to the right HTTP status; anything else is a 500. */
function handleDraftError(error: unknown, res: Response): void {
  if (error instanceof DraftValidationError) {
    res.status(422).json({ error: error.message });
    return;
  }
  if (error instanceof StatusTransitionError) {
    res.status(409).json({ error: error.message });
    return;
  }
  if (error instanceof DraftNotFoundError) {
    res.status(404).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: (error as Error).message });
}

export function createServer(deps: ServerDeps): Express {
  const app = express();

  app.use(express.json());
  app.use(express.static('public'));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/runs', async (req, res) => {
    const parsedRequest = RunRequestSchema.safeParse(req.body);
    if (!parsedRequest.success) {
      res.status(400).json({ error: parsedRequest.error.message });
      return;
    }

    try {
      const result = await runPipeline(
        parsedRequest.data.niche,
        parsedRequest.data.location,
        deps.env,
        deps.providers,
        deps.db,
      );
      logUsage(result);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  app.get('/api/drafts', (_req, res) => {
    res.json(listDrafts(deps.db));
  });

  app.get('/api/drafts/:id', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid draft id' });
      return;
    }
    const found = getDraft(deps.db, id.data);
    if (!found) {
      res.status(404).json({ error: `No draft with id ${id.data}` });
      return;
    }
    res.json(found);
  });

  // Generates a fresh draft for a role and stores it with status "draft".
  app.post('/api/drafts', async (req, res) => {
    const parsedRequest = CreateDraftRequestSchema.safeParse(req.body);
    if (!parsedRequest.success) {
      res.status(400).json({ error: parsedRequest.error.message });
      return;
    }

    const role = getStoredRole(deps.db, parsedRequest.data.roleId);
    if (!role) {
      res.status(404).json({ error: `No role with id ${parsedRequest.data.roleId}` });
      return;
    }

    try {
      const { profile, project } = await loadProfile(deps.env.PROFILE_PATH);
      const outcome = await draft(
        role.companyId,
        {
          company: role.companyName,
          title: role.title,
          location: role.location,
          apply_url: role.applyUrl,
          source_url: role.sourceUrl,
        },
        profile,
        project,
        deps.providers.draft,
      );
      logStageUsage(`draft role ${role.id}`, 'draft', outcome.usage);

      const stored = createDraft(deps.db, {
        companyId: role.companyId,
        roleId: role.id,
        subject: outcome.draft.subject,
        body: outcome.draft.body,
      });
      res.status(201).json(stored);
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  app.patch('/api/drafts/:id', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    const body = EditDraftRequestSchema.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(400).json({ error: 'Invalid draft id or body' });
      return;
    }

    try {
      const updated = editDraftContent(deps.db, id.data, body.data);
      res.json(updated);
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  app.post('/api/drafts/:id/approve', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid draft id' });
      return;
    }
    try {
      res.json(approveDraft(deps.db, id.data));
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  app.post('/api/drafts/:id/reject', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid draft id' });
      return;
    }
    try {
      res.json(rejectDraft(deps.db, id.data));
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  // Asks the AI for a new subject/body for the same role and overwrites the
  // draft's content, resetting its status back to "draft" for re-review.
  app.post('/api/drafts/:id/regenerate', async (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid draft id' });
      return;
    }

    const existing = getDraft(deps.db, id.data);
    if (!existing) {
      res.status(404).json({ error: `No draft with id ${id.data}` });
      return;
    }

    const role = getStoredRole(deps.db, existing.roleId);
    if (!role) {
      res.status(404).json({ error: `No role with id ${existing.roleId}` });
      return;
    }

    try {
      const { profile, project } = await loadProfile(deps.env.PROFILE_PATH);
      const outcome = await draft(
        role.companyId,
        {
          company: role.companyName,
          title: role.title,
          location: role.location,
          apply_url: role.applyUrl,
          source_url: role.sourceUrl,
        },
        profile,
        project,
        deps.providers.draft,
      );
      logStageUsage(`regenerate draft ${id.data}`, 'draft', outcome.usage);

      const updated = regenerateDraftContent(deps.db, id.data, outcome.draft);
      res.json(updated);
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  return app;
}
