# Adding a new source or trust signal

This is a step-by-step guide for adding either:

- a **role/job source** (like Google Programmable Search or the HN "Who is
  hiring" API, in `src/pipeline/search.ts`), or
- a **trust signal** (like the website HTTPS check or the funding check, in
  `src/trust/signals.ts`).

Read [`CONTRIBUTING.md`](../CONTRIBUTING.md) first for the five
non-negotiable requirements this guide walks through in detail.

## 1. Decide: real API, or page fetch?

- **If the source has a real, documented API** (like Google Programmable
  Search or HN's Algolia search API), call it directly — no `robots.txt`
  check is needed for an API endpoint you're an authorized client of. See
  `searchGoogle` / `searchHackerNews` in `src/pipeline/search.ts` for the
  pattern: build the URL, `fetch`, validate the JSON shape, map to the
  domain type.
- **If the source means fetching an arbitrary web page yourself** (like the
  website HTTPS trust signal), you must respect `robots.txt`. Use
  `isAllowedByRobots` from `src/pipeline/robots.ts` the same way
  `checkWebsiteHttps` does in `src/trust/signals.ts`: fetch
  `{origin}/robots.txt` first, and if it disallows the path you need, report
  `unknown` — don't fetch anyway, and don't fall back to a guess.
- **If the source requires a login, CAPTCHA, or is one of the explicitly
  blocked domains** (LinkedIn, Internshala, Naukri, Indeed, Wellfound — see
  `src/pipeline/blocklist.ts`), don't build an adapter for it. This project
  does not scrape sites like that; point users at a manual-check link
  instead (see step 5).

## 2. Write the result type honestly

Every signal/result must be able to express "I don't know" distinctly from
"no" — see `SignalStatus` in `src/trust/signals.ts`:

```ts
export type SignalStatus = 'found' | 'not_found' | 'unknown' | 'skipped_no_key' | 'manual_check';
```

- `found` / `not_found` — you actually checked and got a definite answer.
- `unknown` — you tried and couldn't tell (e.g. `robots.txt` disallowed it,
  the request failed).
- `skipped_no_key` — the source needs a credential the user hasn't set; see
  `checkFunding`'s guard clause for the pattern.
- `manual_check` — there is no automatable way to check this at all; see
  `checkDpiit` for the pattern (always returns `manual_check`, never
  attempts a fetch).

Reuse `SignalResult` if you're adding a trust signal; if you're adding a
role source, follow the existing `SearchResult`/`FetchedPage` shapes in
`src/pipeline/types.ts` instead.

## 3. Always store `source_url` and `checked_at`

Every `SignalResult` carries a `detail` string (explain _why_, even for
`unknown`/`manual_check`) and a `sourceUrl` (or `null` with a reason in
`detail`). `storeSignals()` in `src/trust/signals.ts` stamps `checked_at`
for you — call it (or follow its pattern) rather than inventing your own
storage path. Never store a fact without where it came from.

## 4. Never guess

If your source can't determine something, return `unknown` (or
`skipped_no_key` / `manual_check` as appropriate) — never default to
`not_found` or a made-up value. `computeTrustScore()` in `src/trust/score.ts`
already excludes anything not `found`/`not_found` from the score, so an
honest `unknown` costs the company nothing; a guessed `not_found` would
unfairly penalize them. See `checkYcPresence`'s empty-table case for the
pattern — no data ever reports as `unknown`, not `not_found`.

## 5. Add a manual-check link if you can't fully automate it

If the source can only be checked by a human (`manual_check`, like DPIIT),
or only conditionally (`skipped_no_key`, like funding without a search key),
make sure the UI still gives the user a link to check it themselves — see
the "Open DPIIT" / "Open funding search" links on the company card
(`public/` + the relevant API route) for the existing pattern. The hard rule
from the README: every company card always shows its manual-check links,
regardless of what the automated check found.

## 6. Add fixtures — no live network calls in tests

Save a real (or realistic, hand-built) response under `tests/fixtures/`,
following the existing layout:

```
tests/fixtures/google/cse-response.json
tests/fixtures/hn/story-search.json
tests/fixtures/robots/disallow-careers.txt
tests/fixtures/pages/acme-careers.html
```

Load fixtures with the helpers in `tests/helpers/fixtures.ts`
(`loadFixtureJson`, `loadFixtureText`) and build fake `fetch` implementations
that return them via `jsonResponse` / `htmlResponse` / `textResponse` /
`notFoundResponse` — see `tests/trust/signals.test.ts`'s `fakeFetch` helper
for the pattern every existing adapter test follows. **Never point a test at
the real internet.**

Make sure your fixtures and any example values in them are fictional —
no real company names, real contact info, or anything that looks like a
real credential, even in a "this is just test data" fixture.

## 7. Document terms-of-use status

In a short comment near your adapter (see the comment above `checkDpiit` and
`checkYcPresence` in `src/trust/signals.ts` for the tone) and in your PR
description, state:

- Whether the source has a public API with terms that permit this use, or
- Whether you're fetching pages yourself, and what you found when you
  checked `robots.txt` and the site's terms of service.

If a source can't clear this — no API, `robots.txt` disallows it, or the
terms prohibit automated access — don't build the adapter. Add a
manual-check link instead and leave the signal as `manual_check`, the same
way DPIIT is handled today.

## 8. Checklist before opening a PR

- [ ] Respects `robots.txt` (or doesn't need to, because it's a real API —
      say which in your PR)
- [ ] Ships with recorded fixtures; tests make zero live network calls
- [ ] Stores `source_url` and `checked_at` for everything it reports
- [ ] Never guesses — unknown stays `unknown`, not a guessed `not_found`
- [ ] Documents its terms-of-use status
- [ ] `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check` all pass
