import { afterEach, describe, expect, it } from 'vitest';
import { getLastRunLog, getRunLog, listRunLogs, storeRunLog } from '../../src/pipeline/run-log.js';
import { openDb, type Db } from '../../src/pipeline/store.js';

let db: Db;

afterEach(() => {
  db?.close();
});

function entry(overrides: Partial<Parameters<typeof storeRunLog>[1]> = {}) {
  return {
    runId: 'run-1',
    niche: 'fintech internships',
    location: 'Bangalore',
    queries: ['fintech internship Bangalore'],
    pagesRead: 3,
    pagesSkipped: [{ url: 'https://dead.example.com', reason: 'HTTP 404' }],
    rolesFound: 2,
    rolesDropped: [{ raw: { company: 'X' }, reason: 'apply_url: must be an http(s) URL' }],
    startedAt: '2026-11-27T10:00:00.000Z',
    finishedAt: '2026-11-27T10:00:05.000Z',
    ...overrides,
  };
}

describe('storeRunLog / getLastRunLog / getRunLog', () => {
  it('round-trips every field, including the JSON-serialized arrays', () => {
    db = openDb(':memory:');
    storeRunLog(db, entry());

    const last = getLastRunLog(db);
    expect(last).toEqual(entry());

    const byId = getRunLog(db, 'run-1');
    expect(byId).toEqual(entry());
  });

  it('getLastRunLog returns undefined when no run has ever been logged', () => {
    db = openDb(':memory:');
    expect(getLastRunLog(db)).toBeUndefined();
  });

  it('getRunLog returns undefined for an unknown run id', () => {
    db = openDb(':memory:');
    storeRunLog(db, entry());
    expect(getRunLog(db, 'nonexistent')).toBeUndefined();
  });

  it('getLastRunLog returns the most recently stored run', () => {
    db = openDb(':memory:');
    storeRunLog(db, entry({ runId: 'run-1', niche: 'first' }));
    storeRunLog(db, entry({ runId: 'run-2', niche: 'second' }));

    expect(getLastRunLog(db)?.runId).toBe('run-2');
  });
});

describe('listRunLogs', () => {
  it('returns lightweight summaries, newest first, with a dropped count not the full detail', () => {
    db = openDb(':memory:');
    storeRunLog(db, entry({ runId: 'run-1' }));
    storeRunLog(db, entry({ runId: 'run-2' }));

    const summaries = listRunLogs(db);
    expect(summaries.map((s) => s.runId)).toEqual(['run-2', 'run-1']);
    expect(summaries[0]?.rolesDroppedCount).toBe(1);
  });

  it('respects the limit', () => {
    db = openDb(':memory:');
    for (let i = 0; i < 5; i += 1) {
      storeRunLog(db, entry({ runId: `run-${i}` }));
    }
    expect(listRunLogs(db, 2)).toHaveLength(2);
  });
});
