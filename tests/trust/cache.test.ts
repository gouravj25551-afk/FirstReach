import { afterEach, describe, expect, it } from 'vitest';
import { getCached, setCached } from '../../src/trust/cache.js';
import { openDb, type Db } from '../../src/pipeline/store.js';

let db: Db;

afterEach(() => {
  db?.close();
});

describe('fetch_cache', () => {
  it('returns null for a key that was never cached', () => {
    db = openDb(':memory:');
    expect(getCached(db, 'nope')).toBeNull();
  });

  it('returns what was cached, round-tripped through JSON', () => {
    db = openDb(':memory:');
    setCached(db, 'website:acme.example.com', {
      status: 'found',
      sourceUrl: 'https://acme.example.com',
    });
    expect(getCached(db, 'website:acme.example.com')).toEqual({
      status: 'found',
      sourceUrl: 'https://acme.example.com',
    });
  });

  it('keeps separate keys separate', () => {
    db = openDb(':memory:');
    setCached(db, 'a', { v: 1 });
    setCached(db, 'b', { v: 2 });
    expect(getCached(db, 'a')).toEqual({ v: 1 });
    expect(getCached(db, 'b')).toEqual({ v: 2 });
  });

  it('overwrites a stale value for the same key', () => {
    db = openDb(':memory:');
    setCached(db, 'k', { v: 1 });
    setCached(db, 'k', { v: 2 });
    expect(getCached(db, 'k')).toEqual({ v: 2 });
  });

  it('does not return a value cached on a different calendar day', () => {
    db = openDb(':memory:');
    setCached(db, 'k', { v: 1 });
    // Simulate "yesterday" by rewriting cached_at directly — the cache
    // itself has no way to backdate, which is the point.
    db.prepare(`UPDATE fetch_cache SET cached_at = ? WHERE cache_key = ?`).run(
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      'k',
    );
    expect(getCached(db, 'k')).toBeNull();
  });
});
