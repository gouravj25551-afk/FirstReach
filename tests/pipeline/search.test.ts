import { describe, expect, it } from 'vitest';
import { search } from '../../src/pipeline/search.js';
import { jsonResponse, loadFixtureJson, notFoundResponse } from '../helpers/fixtures.js';

const googleFixture = loadFixtureJson('google/cse-response.json');
const hnStoryFixture = loadFixtureJson('hn/story-search.json');
const hnCommentFixture = loadFixtureJson('hn/comment-search.json');

function fakeFetch(): typeof fetch {
  return (async (input: string | URL) => {
    const url = new URL(input.toString());

    if (url.hostname === 'www.googleapis.com') {
      return jsonResponse(googleFixture);
    }
    if (url.hostname === 'hn.algolia.com') {
      const tags = url.searchParams.get('tags') ?? '';
      if (tags === 'story') return jsonResponse(hnStoryFixture);
      if (tags.startsWith('comment,')) return jsonResponse(hnCommentFixture);
    }
    return notFoundResponse();
  }) as typeof fetch;
}

describe('search', () => {
  it('merges and dedupes Google and HN results', async () => {
    const results = await search(['fintech internship Bangalore'], {
      googleApiKey: 'key',
      googleEngineId: 'cx',
      fetchImpl: fakeFetch(),
    });

    const sources = results.map((r) => r.source);
    expect(sources).toContain('google');
    expect(sources).toContain('hn');
    expect(results.map((r) => r.url)).toEqual([...new Set(results.map((r) => r.url))]);
  });

  it('skips Google entirely when no API key/engine id is configured', async () => {
    const results = await search(['fintech internship Bangalore'], { fetchImpl: fakeFetch() });
    expect(results.every((r) => r.source !== 'google')).toBe(true);
  });

  it('turns an HN comment into a search result pointing at the HN item page', async () => {
    const results = await search(['fintech internship Bangalore'], { fetchImpl: fakeFetch() });
    const hnResult = results.find((r) => r.source === 'hn');
    expect(hnResult?.url).toBe('https://news.ycombinator.com/item?id=99999042');
    expect(hnResult?.snippet).toContain('FinWave Corp');
  });
});
