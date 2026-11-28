import { describe, expect, it } from 'vitest';
import { findContactHunter } from '../../src/contacts/hunter.js';
import { jsonResponse, loadFixtureJson } from '../helpers/fixtures.js';

describe('findContactHunter', () => {
  it('skips with a clear message when no key is set', async () => {
    const result = await findContactHunter('example.test', {});
    expect(result).toMatchObject({ provider: 'hunter', status: 'skipped_no_key', email: null });
    expect(result.detail).toMatch(/HUNTER_API_KEY/);
  });

  it('prefers the generic company email over a personal one, with no name attached', async () => {
    const fixture = loadFixtureJson('hunter/domain-search-found.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactHunter(
      'example-fintech-labs.test',
      { apiKey: 'test-key' },
      fetchImpl,
    );

    expect(result.status).toBe('found');
    expect(result.email).toBe('info@example-fintech-labs.test');
    expect(result.confidence).toBe(97);
    expect(result.name).toBeNull();
    expect(result.title).toBeNull();
  });

  it("captures the matched person's name and title when only a personal address is on file", async () => {
    const fixture = loadFixtureJson('hunter/domain-search-personal-only.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactHunter('demo-ledger.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('found');
    expect(result.email).toBe('sam.example@demo-ledger.test');
    expect(result.name).toBe('Sam Example');
    expect(result.title).toBe('Talent Acquisition Lead');
  });

  it('reports not_found when Hunter has no emails for the domain', async () => {
    const fixture = loadFixtureJson('hunter/domain-search-empty.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactHunter(
      'sample-payments.test',
      { apiKey: 'test-key' },
      fetchImpl,
    );

    expect(result.status).toBe('not_found');
    expect(result.email).toBeNull();
  });

  it('reports unknown (not an error) when the request fails', async () => {
    const fetchImpl = (async () => new Response('server error', { status: 500 })) as typeof fetch;

    const result = await findContactHunter('example.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('unknown');
    expect(result.detail).toMatch(/500/);
  });
});
