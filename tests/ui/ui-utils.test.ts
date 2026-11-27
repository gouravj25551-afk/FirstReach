import { describe, expect, it } from 'vitest';
import { describeRunError, emptyStateMessage } from '../../public/ui-utils.js';

describe('describeRunError', () => {
  it('attaches a hint for an AI shape-mismatch error', () => {
    const result = describeRunError(
      'Anthropic response for stage "plan" did not match the expected shape: invalid',
    );
    expect(result.hint).toMatch(/AI_MODEL/);
  });

  it('attaches a hint for a Claude Code queue timeout', () => {
    const result = describeRunError(
      'Timed out after 900000ms waiting for a response to plan job "abc"',
    );
    expect(result.hint).toMatch(/AI_QUEUE_TIMEOUT_MS/);
  });

  it('attaches a hint for an Anthropic auth error', () => {
    const result = describeRunError('401 authentication_error: invalid x-api-key');
    expect(result.hint).toMatch(/AI_API_KEY/);
  });

  it('returns no hint for an unrecognized error, never a guess', () => {
    const result = describeRunError('ECONNRESET: socket hang up');
    expect(result.hint).toBeNull();
    expect(result.message).toBe('ECONNRESET: socket hang up');
  });
});

describe('emptyStateMessage', () => {
  it('explains a plain no-results search with no skipped/dropped detail', () => {
    const message = emptyStateMessage('noSearchResults', {});
    expect(message).toMatch(/No roles found\./);
    expect(message).toMatch(/broader niche/);
  });

  it('mentions skipped pages when some were skipped', () => {
    const message = emptyStateMessage('noSearchResults', { skippedCount: 3 });
    expect(message).toMatch(/3 pages skipped/);
  });

  it('uses singular wording for exactly one skipped page', () => {
    const message = emptyStateMessage('noSearchResults', { skippedCount: 1 });
    expect(message).toMatch(/1 page skipped/);
  });

  it('mentions dropped roles when some were dropped', () => {
    const message = emptyStateMessage('noSearchResults', { droppedCount: 2 });
    expect(message).toMatch(/2 roles dropped for invalid data/);
  });

  it('combines skipped and dropped counts in one parenthetical', () => {
    const message = emptyStateMessage('noSearchResults', { skippedCount: 2, droppedCount: 1 });
    expect(message).toBe(
      'No roles found (2 pages skipped, 1 role dropped for invalid data). Try a broader niche, ' +
        'a nearby location, or check "Browse stored companies & filters" below for earlier results.',
    );
  });

  it('describes an empty filtered-companies result', () => {
    const message = emptyStateMessage('noFilteredResults');
    expect(message).toMatch(/No stored companies match these filters/);
  });

  it('falls back to a generic message for an unknown kind', () => {
    expect(emptyStateMessage('something-else')).toBe('Nothing here yet.');
  });
});
