import { afterEach, describe, expect, it } from 'vitest';
import { addOptOut, isOptedOut, listOptOuts } from '../../src/pipeline/opt-outs.js';
import { openDb, type Db } from '../../src/pipeline/store.js';

let db: Db;

afterEach(() => {
  db?.close();
});

describe('opt-outs', () => {
  it('is case- and whitespace-insensitive', () => {
    db = openDb(':memory:');
    addOptOut(db, '  Hiring@Acme-Fintech.example.com  ');
    expect(isOptedOut(db, 'hiring@acme-fintech.example.com')).toBe(true);
    expect(isOptedOut(db, 'HIRING@ACME-FINTECH.EXAMPLE.COM')).toBe(true);
  });

  it('returns false for an email never opted out', () => {
    db = openDb(':memory:');
    expect(isOptedOut(db, 'nobody@example.com')).toBe(false);
  });

  it('does not duplicate an email opted out twice', () => {
    db = openDb(':memory:');
    addOptOut(db, 'hiring@acme-fintech.example.com', 'replied STOP');
    addOptOut(db, 'hiring@acme-fintech.example.com', 'again');
    expect(listOptOuts(db)).toHaveLength(1);
  });

  it('lists opt-outs with their reason', () => {
    db = openDb(':memory:');
    addOptOut(db, 'hiring@acme-fintech.example.com', 'replied STOP');
    expect(listOptOuts(db)[0]).toMatchObject({
      email: 'hiring@acme-fintech.example.com',
      reason: 'replied STOP',
    });
  });
});
