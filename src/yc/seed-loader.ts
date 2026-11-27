import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Db } from '../pipeline/store.js';

const httpUrl = () =>
  z.string().refine(
    (value) => {
      try {
        const protocol = new URL(value).protocol;
        return protocol === 'http:' || protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'must be an http(s) URL' },
  );

export const YcSeedEntrySchema = z.object({
  name: z.string().trim().min(1),
  website: httpUrl(),
  ycPageUrl: httpUrl(),
});
export type YcSeedEntry = z.infer<typeof YcSeedEntrySchema>;

export class YcSeedFormatError extends Error {}

/**
 * A small RFC4180-ish parser — enough for a short, user-maintained file of
 * company name / website / YC page URL, including quoted fields with
 * embedded commas. No dependency pulled in for this; if your seed file
 * needs more than basic quoting, use the JSON format instead.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields.map((f) => f.trim());
}

export function parseYcSeedCsv(content: string): YcSeedEntry[] {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== '');
  const headerLine = lines[0];
  if (!headerLine) return [];

  const header = parseCsvLine(headerLine).map((h) => h.toLowerCase());
  const nameIdx = header.indexOf('name');
  const websiteIdx = header.indexOf('website');
  const ycPageIdx = header.findIndex((h) => h === 'yc_page_url' || h === 'yc page url');

  if (nameIdx === -1 || websiteIdx === -1 || ycPageIdx === -1) {
    throw new YcSeedFormatError(
      'CSV header must include "name", "website", and "yc_page_url" columns.',
    );
  }

  const entries: YcSeedEntry[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const fields = parseCsvLine(line);
    const parsed = YcSeedEntrySchema.safeParse({
      name: fields[nameIdx],
      website: fields[websiteIdx],
      ycPageUrl: fields[ycPageIdx],
    });
    if (!parsed.success) {
      throw new YcSeedFormatError(`Row ${i + 1}: ${parsed.error.message}`);
    }
    entries.push(parsed.data);
  }
  return entries;
}

export function parseYcSeedJson(content: string): YcSeedEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (cause) {
    throw new YcSeedFormatError(`Not valid JSON: ${(cause as Error).message}`);
  }

  const parsed = z.array(YcSeedEntrySchema).safeParse(raw);
  if (!parsed.success) {
    throw new YcSeedFormatError(`Invalid YC seed JSON: ${parsed.error.message}`);
  }
  return parsed.data;
}

export async function loadYcSeedEntries(filePath: string): Promise<YcSeedEntry[]> {
  const content = await readFile(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return parseYcSeedJson(content);
  if (ext === '.csv') return parseYcSeedCsv(content);
  throw new YcSeedFormatError(`Unrecognized seed file extension "${ext}" — use .csv or .json.`);
}

export interface YcSeedStoreResult {
  storedCount: number;
  skipped: Array<{ entry: YcSeedEntry; reason: string }>;
}

/**
 * Upserts each entry into both companies (so it's a real, checkable
 * company — trust/contacts work off a company id) and yc_companies (the
 * lookup checkYcPresence() reads). Re-running with the same file is safe:
 * both upserts are keyed by domain.
 */
export function storeYcSeedCompanies(db: Db, entries: YcSeedEntry[]): YcSeedStoreResult {
  const now = new Date().toISOString();
  const skipped: YcSeedStoreResult['skipped'] = [];
  let storedCount = 0;

  const upsertCompany = db.prepare(`
    INSERT INTO companies (name, domain, created_at, source) VALUES (@name, @domain, @now, 'yc-seed')
    ON CONFLICT(domain) DO UPDATE SET name = excluded.name, source = 'yc-seed'
  `);
  const upsertYcCompany = db.prepare(`
    INSERT INTO yc_companies (name, domain, source_url, fetched_at) VALUES (@name, @domain, @sourceUrl, @now)
    ON CONFLICT(domain) DO UPDATE SET name = excluded.name, source_url = excluded.source_url, fetched_at = excluded.fetched_at
  `);

  const run = db.transaction((items: YcSeedEntry[]) => {
    for (const entry of items) {
      let domain: string;
      try {
        domain = new URL(entry.website).hostname.toLowerCase();
      } catch {
        skipped.push({ entry, reason: 'Could not parse a domain from the website URL.' });
        continue;
      }

      upsertCompany.run({ name: entry.name, domain, now });
      upsertYcCompany.run({ name: entry.name, domain, sourceUrl: entry.ycPageUrl, now });
      storedCount += 1;
    }
  });
  run(entries);

  return { storedCount, skipped };
}
