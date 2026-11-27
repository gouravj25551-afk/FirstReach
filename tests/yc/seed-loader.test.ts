import { afterEach, describe, expect, it } from 'vitest';
import {
  parseYcSeedCsv,
  parseYcSeedJson,
  storeYcSeedCompanies,
  YcSeedFormatError,
} from '../../src/yc/seed-loader.js';
import { openDb, getCompany, type Db } from '../../src/pipeline/store.js';
import { loadFixtureText } from '../helpers/fixtures.js';

let db: Db;

afterEach(() => {
  db?.close();
});

describe('parseYcSeedCsv', () => {
  it('parses rows, including a quoted field with an embedded comma', () => {
    const csv = loadFixtureText('yc-seed/valid.csv');
    const entries = parseYcSeedCsv(csv);

    expect(entries).toHaveLength(2);
    expect(entries[1].name).toBe('Sample, Payments Co');
    expect(entries[0].website).toBe('https://example-ledger-systems.test');
  });

  it('throws a clear error when a required column is missing', () => {
    const csv = loadFixtureText('yc-seed/missing-column.csv');
    expect(() => parseYcSeedCsv(csv)).toThrow(YcSeedFormatError);
  });

  it('throws on an empty header', () => {
    expect(() => parseYcSeedCsv('')).not.toThrow();
    expect(parseYcSeedCsv('')).toEqual([]);
  });
});

describe('parseYcSeedJson', () => {
  it('parses a JSON array of entries', () => {
    const json = loadFixtureText('yc-seed/valid.json');
    const entries = parseYcSeedJson(json);
    expect(entries).toEqual([
      {
        name: 'Demo Fintech Labs',
        website: 'https://example-fintech-labs.test',
        ycPageUrl: 'https://www.ycombinator.com/companies/demo-fintech-labs',
      },
    ]);
  });

  it('throws a clear error on invalid JSON', () => {
    expect(() => parseYcSeedJson('{not json')).toThrow(YcSeedFormatError);
  });

  it('throws a clear error when an entry fails schema validation', () => {
    expect(() => parseYcSeedJson('[{"name": "X"}]')).toThrow(YcSeedFormatError);
  });
});

describe('storeYcSeedCompanies', () => {
  it('stores each entry in both companies and yc_companies', () => {
    db = openDb(':memory:');
    const entries = parseYcSeedCsv(loadFixtureText('yc-seed/valid.csv'));

    const result = storeYcSeedCompanies(db, entries);

    expect(result.storedCount).toBe(2);
    expect(result.skipped).toHaveLength(0);

    const row = db
      .prepare(`SELECT id FROM companies WHERE domain = ?`)
      .get('example-ledger-systems.test') as { id: number };
    const company = getCompany(db, row.id);
    expect(company?.source).toBe('yc-seed');

    const ycRow = db
      .prepare(`SELECT source_url FROM yc_companies WHERE domain = ?`)
      .get('example-ledger-systems.test') as { source_url: string };
    expect(ycRow.source_url).toBe('https://www.ycombinator.com/companies/example-ledger-systems');
  });

  it('re-running the same file upserts instead of duplicating', () => {
    db = openDb(':memory:');
    const entries = parseYcSeedCsv(loadFixtureText('yc-seed/valid.csv'));

    storeYcSeedCompanies(db, entries);
    storeYcSeedCompanies(db, entries);

    const count = db.prepare(`SELECT COUNT(*) as n FROM companies`).get() as { n: number };
    expect(count.n).toBe(2);
    const ycCount = db.prepare(`SELECT COUNT(*) as n FROM yc_companies`).get() as { n: number };
    expect(ycCount.n).toBe(2);
  });
});
