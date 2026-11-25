import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

export function loadFixtureText(relativePath: string): string {
  return readFileSync(path.join(fixturesDir, relativePath), 'utf8');
}

export function loadFixtureJson<T = unknown>(relativePath: string): T {
  return JSON.parse(loadFixtureText(relativePath)) as T;
}

export function jsonResponse(body: unknown, init: { status?: number } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json' },
  });
}

export function htmlResponse(html: string, init: { status?: number } = {}): Response {
  return new Response(html, {
    status: init.status ?? 200,
    headers: { 'content-type': 'text/html' },
  });
}

export function textResponse(text: string, init: { status?: number } = {}): Response {
  return new Response(text, {
    status: init.status ?? 200,
    headers: { 'content-type': 'text/plain' },
  });
}

export function notFoundResponse(): Response {
  return new Response('not found', { status: 404 });
}
