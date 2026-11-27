import { describe, expect, it } from 'vitest';
import {
  describeRunError,
  emptyStateMessage,
  signalStatusBadge,
  sortRows,
  statusBadge,
  trustScoreBadge,
} from '../../public/ui-utils.js';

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

describe('trustScoreBadge', () => {
  it('shows "Unknown" as neutral, never a warning color, for null', () => {
    expect(trustScoreBadge(null)).toEqual({ label: 'Unknown', className: 'badge-neutral' });
  });

  it('shows "Unknown" as neutral for undefined too', () => {
    expect(trustScoreBadge(undefined)).toEqual({ label: 'Unknown', className: 'badge-neutral' });
  });

  it('is success-colored at and above 70', () => {
    expect(trustScoreBadge(70)).toEqual({ label: '70/100', className: 'badge-success' });
    expect(trustScoreBadge(100)).toEqual({ label: '100/100', className: 'badge-success' });
  });

  it('is warning-colored from 40 up to 69', () => {
    expect(trustScoreBadge(40)).toEqual({ label: '40/100', className: 'badge-warning' });
    expect(trustScoreBadge(69)).toEqual({ label: '69/100', className: 'badge-warning' });
  });

  it('is danger-colored below 40', () => {
    expect(trustScoreBadge(39)).toEqual({ label: '39/100', className: 'badge-danger' });
    expect(trustScoreBadge(0)).toEqual({ label: '0/100', className: 'badge-danger' });
  });
});

describe('signalStatusBadge', () => {
  it('is success-colored for found', () => {
    expect(signalStatusBadge('found')).toEqual({ label: 'found', className: 'badge-success' });
  });

  it('is danger-colored for not_found', () => {
    expect(signalStatusBadge('not_found')).toEqual({
      label: 'not found',
      className: 'badge-danger',
    });
  });

  it.each(['unknown', 'skipped_no_key', 'manual_check'])(
    'is neutral, never a warning color, for %s',
    (status) => {
      expect(signalStatusBadge(status).className).toBe('badge-neutral');
    },
  );

  it('humanizes underscores in the label', () => {
    expect(signalStatusBadge('skipped_no_key').label).toBe('skipped no key');
  });
});

describe('statusBadge', () => {
  it.each([
    ['draft', 'badge-info'],
    ['approved', 'badge-success'],
    ['rejected', 'badge-danger'],
    ['sent', 'badge-neutral'],
    ['replied', 'badge-info'],
    ['followed_up', 'badge-warning'],
    ['opted_out', 'badge-neutral'],
  ])('maps %s to %s', (status, className) => {
    expect(statusBadge(status).className).toBe(className);
  });

  it('humanizes underscores in the label', () => {
    expect(statusBadge('followed_up').label).toBe('followed up');
  });

  it('falls back to neutral for an unrecognized status', () => {
    expect(statusBadge('something-new').className).toBe('badge-neutral');
  });
});

describe('sortRows', () => {
  const rows = [
    { name: 'Charlie', sentAt: '2026-01-03' },
    { name: 'Alice', sentAt: null },
    { name: 'Bob', sentAt: '2026-01-01' },
  ];

  it('sorts strings ascending by default', () => {
    expect(sortRows(rows, 'name', 'asc').map((r) => r.name)).toEqual(['Alice', 'Bob', 'Charlie']);
  });

  it('sorts strings descending', () => {
    expect(sortRows(rows, 'name', 'desc').map((r) => r.name)).toEqual(['Charlie', 'Bob', 'Alice']);
  });

  it('always puts rows missing the sort key last, ascending', () => {
    expect(sortRows(rows, 'sentAt', 'asc').map((r) => r.name)).toEqual(['Bob', 'Charlie', 'Alice']);
  });

  it('always puts rows missing the sort key last, descending too', () => {
    expect(sortRows(rows, 'sentAt', 'desc').map((r) => r.name)).toEqual([
      'Charlie',
      'Bob',
      'Alice',
    ]);
  });

  it('does not mutate the original array', () => {
    const original = [...rows];
    sortRows(rows, 'name', 'asc');
    expect(rows).toEqual(original);
  });
});
