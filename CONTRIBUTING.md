# Contributing to niche-outreach

Thanks for considering a contribution. This is a small, single-maintainer
project — please read this file before opening a PR so review goes quickly.

## Setup

```bash
git clone https://github.com/gouravj25551-afk/FirstReach.git niche-outreach
cd niche-outreach
npm install
cp .env.example .env
cp profile.example.md profile.md
```

You don't need real API keys, OAuth credentials, or SMTP credentials to
build, lint, typecheck, or run the test suite — none of those steps make a
real network call. You only need real credentials to actually run a search,
draft, or send against live services.

## Branch and commit conventions

- Branch off `main`; name branches `<area>/<short-description>` (e.g.
  `trust/add-crunchbase-signal`, `docs/fix-typo`).
- One logical change per commit. Don't mix an unrelated refactor, a doc
  update, and a bug fix in the same commit — split them.
- Commit messages: a short imperative summary line (what changed, not what
  file), optionally followed by a blank line and more detail on _why_. Look
  at `git log` for examples of the tone this project uses.
- Open a PR against `main` using the PR template — fill in the checklist
  honestly, including the "no pipeline behavior change" box if that's true
  of your change.

## Running the full check suite

Before pushing, run everything CI runs:

```bash
npm run lint && npm run typecheck && npm test && npm run build && npm run format:check
```

All five must pass. `npm run format` (without `:check`) will auto-fix
formatting issues for you.

## Adding a new data source or trust signal

This is the one rule enforced beyond "tests pass": **every new data source
must ship with:**

1. **A `robots.txt` check.** If the source is a website you fetch yourself
   (not an official API), the adapter must check and respect `robots.txt`
   before fetching anything — see `src/pipeline/robots.ts` and
   `src/pipeline/read.ts` for the existing pattern.
2. **Recorded fixtures.** Tests for the new source must run against saved
   fixture files (HTML/JSON responses), never against the live site or a
   live API. See `tests/fixtures/` for the existing ones and how they're
   wired into tests via `tests/helpers/fixtures.ts`.
3. **`source_url` and `checked_at` on everything it reports.** No signal or
   extracted fact may be stored without where it came from and when it was
   checked — see `SignalResult` in `src/trust/signals.ts`.
4. **No guessing.** If the source can't determine something, the result is
   `unknown` (or an equivalent "couldn't check" status) — never a guess, and
   never treated as a negative result.
5. **A documented terms-of-use status.** State in the PR description, and in
   a code comment near the adapter, whether the source has terms that
   permit this kind of automated access, and link to what you checked.

See [`docs/ADDING_A_SOURCE.md`](docs/ADDING_A_SOURCE.md) for a full
step-by-step walkthrough using the existing trust signals as examples. A PR
that adds a source without satisfying all five of the above will be asked to
rework before merge.

## Proposing a larger change

If you're proposing a pipeline behavior change (not docs/CI/hygiene), open
an issue first to discuss it before investing time in a PR.
