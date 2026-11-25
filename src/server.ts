import express, { type Express } from 'express';
import { z } from 'zod';
import type { Env } from './config/env.js';
import type { Providers } from './ai/provider-factory.js';
import type { Db } from './pipeline/store.js';
import { runPipeline, type RunResult } from './pipeline/run.js';

function logUsage(result: RunResult): void {
  const stages = [
    ['plan', result.usage.plan],
    ['extract', result.usage.extract],
  ] as const;

  for (const [stage, usage] of stages) {
    const cost = usage.costUsd === null ? 'unknown' : `$${usage.costUsd.toFixed(4)}`;
    console.log(
      `[run ${result.runId}] ${stage}: ${usage.inputTokens} in / ${usage.outputTokens} out tokens, est. cost ${cost}`,
    );
  }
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

  return app;
}
