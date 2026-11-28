import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function schemaKeys(): string[] {
  const source = readFileSync(path.join(repoRoot, 'src/config/env.ts'), 'utf8');
  const matches = source.matchAll(/^\s{2}([A-Z][A-Z0-9_]*):/gm);
  return [...matches].map((m) => m[1]!);
}

function envExampleKeys(): Set<string> {
  const source = readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
  const matches = source.matchAll(/^([A-Z][A-Z0-9_]*)=/gm);
  return new Set([...matches].map((m) => m[1]!));
}

describe('.env.example stays in sync with the env schema', () => {
  it('lists every key defined in src/config/env.ts', () => {
    const keys = schemaKeys();
    expect(keys.length).toBeGreaterThan(10); // sanity check the regex actually matched something
    const exampleKeys = envExampleKeys();

    const missing = keys.filter((key) => !exampleKeys.has(key));
    expect(missing, `.env.example is missing: ${missing.join(', ')}`).toEqual([]);
  });
});
