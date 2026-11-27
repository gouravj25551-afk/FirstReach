import express, { type Express, type Response } from 'express';
import { z } from 'zod';
import type { Env } from './config/env.js';
import type { Providers } from './ai/provider-factory.js';
import { getCompany, getStoredRole, storeRoles, type Db } from './pipeline/store.js';
import { runPipeline, type RunResult } from './pipeline/run.js';
import { readCareerPage } from './pipeline/career-page.js';
import { extract } from './pipeline/extract.js';
import { verify } from './pipeline/verify.js';
import { draft, DraftValidationError } from './pipeline/draft.js';
import { loadProfile } from './pipeline/profile.js';
import type { CompletionUsage } from './ai/types.js';
import {
  approveDraft,
  createDraft,
  DraftNotFoundError,
  editDraftContent,
  getDraft,
  getDraftByRoleId,
  InvalidRecipientError,
  listDrafts,
  markReplied,
  regenerateDraftContent,
  rejectDraft,
  setRecipientEmail,
  StatusTransitionError,
} from './pipeline/drafts.js';
import { addOptOut, listOptOuts } from './pipeline/opt-outs.js';
import { runFollowUpCheck } from './pipeline/follow-up-job.js';
import { listFilteredRoles } from './pipeline/roles-query.js';
import { buildTrackerData } from './pipeline/tracker.js';
import { createSendProvider } from './send/provider-factory.js';
import { checkGmailReplies, checkSmtpRepliesStub } from './send/reply-detection.js';
import { buildSendPreview, sendApprovedDrafts } from './send/send-service.js';
import { getCompanyTrust, refreshCompanyTrust } from './trust/company-trust.js';
import { loadWeights } from './trust/score.js';
import { findAllContacts, getStoredContacts } from './contacts/store.js';
import { getRunLog, listRunLogs } from './pipeline/run-log.js';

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

const CareerPageRequestSchema = z.object({
  url: z.string().trim().url(),
});

const EditDraftRequestSchema = z.object({
  subject: z.string().trim().min(1),
  body: z.string().trim().min(1),
});

const DraftIdParamSchema = z.coerce.number().int().positive();
const CompanyIdParamSchema = z.coerce.number().int().positive();

const RoleFiltersQuerySchema = z.object({
  hiringStatus: z.enum(['verified', 'unverified']).optional(),
  trustMin: z.coerce.number().int().min(0).max(100).optional(),
  trustMax: z.coerce.number().int().min(0).max(100).optional(),
  source: z.enum(['google', 'hn', 'yc', 'career-page', 'yc-seed']).optional(),
  location: z.string().trim().min(1).optional(),
  hasDraft: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const SetRecipientRequestSchema = z.object({
  recipientEmail: z.string().trim().min(1),
});

const OptOutRequestSchema = z.object({
  email: z.string().trim().min(1),
  reason: z.string().trim().min(1).optional(),
});

const SendConfirmRequestSchema = z.object({
  draftIds: z.array(z.coerce.number().int().positive()).min(1),
});

/** Maps the pipeline's typed errors to the right HTTP status; anything else is a 500. */
function handleDraftError(error: unknown, res: Response): void {
  if (error instanceof DraftValidationError || error instanceof InvalidRecipientError) {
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

    // Idempotent: re-requesting a draft for a role that already has one
    // returns it as-is rather than spending another AI call to create a
    // duplicate. Regenerate (a separate, explicit action) is still how you
    // get fresh content for the same role.
    const existing = getDraftByRoleId(deps.db, role.id);
    if (existing) {
      res.json(existing);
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

  // The ONLY two legitimate sources for a recipient address: a page the
  // tool read (handled upstream in the pipeline) or the user typing it in
  // right here. Never the AI.
  app.patch('/api/drafts/:id/recipient', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    const body = SetRecipientRequestSchema.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(400).json({ error: 'Invalid draft id or body' });
      return;
    }
    try {
      res.json(setRecipientEmail(deps.db, id.data, body.data.recipientEmail));
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  app.get('/api/opt-outs', (_req, res) => {
    res.json(listOptOuts(deps.db));
  });

  app.post('/api/opt-outs', (req, res) => {
    const body = OptOutRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    addOptOut(deps.db, body.data.email, body.data.reason ?? null);
    res
      .status(201)
      .json(listOptOuts(deps.db).find((o) => o.email === body.data.email.toLowerCase()));
  });

  // Exactly what "npm run send" shows too: every approved draft, whether
  // it's actually ready to send right now, and today's cap usage.
  app.get('/api/send/preview', async (_req, res) => {
    try {
      const { profile } = await loadProfile(deps.env.PROFILE_PATH);
      res.json(buildSendPreview(deps.db, deps.env, profile));
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Sends exactly the draftIds the caller saw in the preview — never an
  // implicit "send everything approved".
  app.post('/api/send/confirm', async (req, res) => {
    const body = SendConfirmRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    try {
      const { profile } = await loadProfile(deps.env.PROFILE_PATH);
      const provider = createSendProvider(deps.env);
      const results = await sendApprovedDrafts(
        deps.db,
        deps.env,
        profile,
        provider,
        body.data.draftIds,
      );
      res.json({ results });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // The same check node-cron runs once a day — exposed manually so it can be
  // exercised without waiting a real day. Never sends anything; it only
  // creates follow-up drafts for the user to review like any other draft.
  app.post('/api/follow-ups/check', async (_req, res) => {
    try {
      const { profile } = await loadProfile(deps.env.PROFILE_PATH);
      const result = await runFollowUpCheck(deps.db, deps.env, deps.providers, profile);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Gmail: actually checks the thread. SMTP: a documented no-op — see
  // README "Reply detection". Either way, replying cancels any pending
  // follow-up for that company.
  app.post('/api/replies/check', async (_req, res) => {
    try {
      const result =
        deps.env.SEND_PROVIDER === 'gmail' && !deps.env.DRY_RUN
          ? await checkGmailReplies(deps.db, deps.env)
          : checkSmtpRepliesStub();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // The manual fallback for everyone — the only path at all for SMTP users,
  // and a backstop for Gmail if automatic detection ever misses one.
  app.post('/api/drafts/:id/mark-replied', (req, res) => {
    const id = DraftIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid draft id' });
      return;
    }
    try {
      const result = markReplied(deps.db, id.data, new Date().toISOString());
      res.json(result);
    } catch (error) {
      handleDraftError(error, res);
    }
  });

  app.get('/api/tracker', (_req, res) => {
    res.json(buildTrackerData(deps.db, deps.env));
  });

  // Reads whatever signals are already stored — no network calls, safe on
  // every page load. "unknown" (null score) is returned as-is, never a bare
  // number with nothing behind it.
  app.get('/api/companies/:id/trust', async (req, res) => {
    const id = CompanyIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid company id' });
      return;
    }
    const company = getCompany(deps.db, id.data);
    if (!company) {
      res.status(404).json({ error: `No company with id ${id.data}` });
      return;
    }
    try {
      const weights = await loadWeights(deps.env.TRUST_WEIGHTS_PATH);
      const trust = getCompanyTrust(deps.db, id.data, weights);
      res.json({ company, trust });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Actually runs the checks (a website fetch, a search API call) — only
  // ever triggered by this explicit request, never automatically.
  app.post('/api/companies/:id/trust/check', async (req, res) => {
    const id = CompanyIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid company id' });
      return;
    }
    const company = getCompany(deps.db, id.data);
    if (!company) {
      res.status(404).json({ error: `No company with id ${id.data}` });
      return;
    }
    try {
      const weights = await loadWeights(deps.env.TRUST_WEIGHTS_PATH);
      const trust = await refreshCompanyTrust(deps.db, deps.env, company, weights);
      res.json({ company: getCompany(deps.db, id.data), trust });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Reads whatever contacts are already stored — no network calls.
  app.get('/api/companies/:id/contacts', (req, res) => {
    const id = CompanyIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid company id' });
      return;
    }
    const company = getCompany(deps.db, id.data);
    if (!company) {
      res.status(404).json({ error: `No company with id ${id.data}` });
      return;
    }
    res.json({ company, contacts: getStoredContacts(deps.db, id.data) });
  });

  // Actually calls Hunter/Apollo — only ever triggered by this explicit
  // request, never automatically. Each provider is independently skipped
  // (not an error) if its own key isn't set.
  app.post('/api/companies/:id/contacts/check', async (req, res) => {
    const id = CompanyIdParamSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid company id' });
      return;
    }
    const company = getCompany(deps.db, id.data);
    if (!company) {
      res.status(404).json({ error: `No company with id ${id.data}` });
      return;
    }
    try {
      const contacts = await findAllContacts(deps.db, deps.env, company);
      res.json({ company, contacts });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Reads one company's careers page on request (never automatic), caches
  // the fetch for a day, and stops with a clear status instead of guessing
  // if the page is client-rendered, robots-disallowed, or a blocked
  // domain. Any roles found go through the exact same verify/store stages
  // as the main search pipeline, so they're deduplicated the same way.
  app.post('/api/companies/:id/career-page', async (req, res) => {
    const id = CompanyIdParamSchema.safeParse(req.params.id);
    const body = CareerPageRequestSchema.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(400).json({ error: 'Invalid company id or url' });
      return;
    }
    const company = getCompany(deps.db, id.data);
    if (!company) {
      res.status(404).json({ error: `No company with id ${id.data}` });
      return;
    }

    try {
      const outcome = await readCareerPage(deps.db, body.data.url);
      if (outcome.status !== 'ok' || !outcome.page) {
        res.json({ status: outcome.status, detail: outcome.detail, roles: [] });
        return;
      }

      const extractOutcome = await extract([outcome.page], deps.providers.extract);
      logStageUsage(`career page for company ${id.data}`, 'extract', extractOutcome.usage);
      const verifiedRoles = await verify(extractOutcome.roles);
      const stored = storeRoles(
        deps.db,
        verifiedRoles.map((role) => ({ ...role, source: 'career-page' as const })),
      );

      res.json({
        status: 'ok',
        detail: outcome.detail,
        roles: stored,
        droppedCount: extractOutcome.droppedCount,
      });
    } catch (error) {
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Lightweight summaries of recent runs, newest first — what each search
  // did at a glance. Full per-run detail (every query, every skipped page
  // and why, every dropped role and why) is a separate request below so
  // this list stays small even with a long run history.
  app.get('/api/runs', (req, res) => {
    const limit = z.coerce
      .number()
      .int()
      .positive()
      .max(100)
      .default(20)
      .safeParse(req.query.limit);
    if (!limit.success) {
      res.status(400).json({ error: 'Invalid limit' });
      return;
    }
    res.json(listRunLogs(deps.db, limit.data));
  });

  app.get('/api/runs/:runId', (req, res) => {
    const log = getRunLog(deps.db, req.params.runId);
    if (!log) {
      res.status(404).json({ error: `No run with id ${req.params.runId}` });
      return;
    }
    res.json(log);
  });

  // Every filter here is applied in SQL (see roles-query.ts), never by
  // fetching everything and filtering in the browser.
  app.get('/api/roles', (req, res) => {
    const parsedQuery = RoleFiltersQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: parsedQuery.error.message });
      return;
    }
    res.json(listFilteredRoles(deps.db, parsedQuery.data));
  });

  return app;
}
