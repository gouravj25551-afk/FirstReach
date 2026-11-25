import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createServer, type ServerDeps } from '../src/server.js';
import { openDb } from '../src/pipeline/store.js';
import type { Env } from '../src/config/env.js';
import type { AiProvider } from '../src/ai/types.js';

function unusedProvider(name: string): AiProvider {
  return {
    name,
    complete: () => {
      throw new Error(`${name} provider should not be called in this test`);
    },
  };
}

function testDeps(): ServerDeps {
  return {
    env: { MAX_SEARCHES_PER_RUN: 5 } as Env,
    providers: {
      plan: unusedProvider('plan'),
      extract: unusedProvider('extract'),
      draft: unusedProvider('draft'),
    },
    db: openDb(':memory:'),
  };
}

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function listen(deps: ServerDeps): Promise<string> {
  const app = createServer(deps);
  server = app.listen(0);
  await new Promise((resolve) => server?.once('listening', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected a bound TCP address');
  }
  return `http://localhost:${address.port}`;
}

describe('createServer', () => {
  it('responds to /health with ok status', async () => {
    const baseUrl = await listen(testDeps());
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({ status: 'ok' });
  });

  it('rejects /api/runs requests missing niche or location', async () => {
    const baseUrl = await listen(testDeps());
    const response = await fetch(`${baseUrl}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ niche: '' }),
    });
    expect(response.status).toBe(400);
  });
});
