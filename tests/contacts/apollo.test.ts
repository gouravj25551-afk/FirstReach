import { describe, expect, it } from 'vitest';
import { findContactApollo } from '../../src/contacts/apollo.js';
import { jsonResponse, loadFixtureJson } from '../helpers/fixtures.js';

describe('findContactApollo', () => {
  it('skips with a clear message when no key is set', async () => {
    const result = await findContactApollo('example.test', {});
    expect(result).toMatchObject({ provider: 'apollo', status: 'skipped_no_key', email: null });
    expect(result.detail).toMatch(/APOLLO_API_KEY/);
  });

  it('reports found with a confidence derived from email_status', async () => {
    const fixture = loadFixtureJson('apollo/people-search-found.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactApollo('demo-ledger.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('found');
    expect(result.email).toBe('jordan@demo-ledger.test');
    expect(result.confidence).toBe(95);
    expect(result.name).toBe('Jordan Example');
    expect(result.title).toBe('Talent Acquisition Lead');
  });

  it('reports unknown (never guesses) when Apollo matches someone but locks the email', async () => {
    const fixture = loadFixtureJson('apollo/people-search-locked.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactApollo('demo-ledger.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('unknown');
    expect(result.email).toBeNull();
    expect(result.detail).toMatch(/did not reveal/);
  });

  it('reports not_found when Apollo has no matching contact at all', async () => {
    const fixture = loadFixtureJson('apollo/people-search-empty.json');
    const fetchImpl = (async () => jsonResponse(fixture)) as typeof fetch;

    const result = await findContactApollo('nobody.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('not_found');
  });

  it('reports unknown (not an error) when the request fails', async () => {
    const fetchImpl = (async () => new Response('server error', { status: 500 })) as typeof fetch;

    const result = await findContactApollo('example.test', { apiKey: 'test-key' }, fetchImpl);

    expect(result.status).toBe('unknown');
    expect(result.detail).toMatch(/500/);
  });
});
