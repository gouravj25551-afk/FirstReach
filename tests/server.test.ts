import { describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

describe('createServer', () => {
  it('responds to /health with ok status', async () => {
    const app = createServer();
    const server = app.listen(0);
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('expected a bound TCP address');
    }

    try {
      const response = await fetch(`http://localhost:${address.port}/health`);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toEqual({ status: 'ok' });
    } finally {
      server.close();
    }
  });
});
