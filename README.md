# niche-outreach

[![CI](https://github.com/gouravj25551-afk/FirstReach/actions/workflows/ci.yml/badge.svg)](https://github.com/gouravj25551-afk/FirstReach/actions/workflows/ci.yml)

A local tool that finds companies hiring in a niche and location, drafts a
short cold email for each role with an AI model you provide, and sends it
only after you explicitly approve it. Searching, reading, and drafting are
automated; sending is never automatic — every email goes out one at a time,
after a human looks at it.

## Responsible use

This tool is built around a few hard rules, enforced in code, not just
policy:

- **No automated scraping of LinkedIn, job portals, or review/listing sites.**
  LinkedIn, Internshala, Naukri, Indeed, and Wellfound are hard-blocked by
  domain (`src/pipeline/blocklist.ts`) — the pipeline will never fetch a page
  from them, even if a search result points at one; roles that apply via
  those sites are left for you to apply to manually. More broadly, the
  pipeline only ever fetches pages reached through Google Programmable
  Search or the HN "Who is hiring" API, respects every site's `robots.txt`,
  and skips any page that looks like a login wall or CAPTCHA (`src/pipeline/read.ts`)
  — so sites like Glassdoor or AmbitionBox, which gate most content behind a
  login, are not scraped either, by construction rather than by name. The
  same rules apply to the Phase 6 career page reader (one company's own
  careers page, read only on request) — it respects `robots.txt`, refuses
  hard-blocked domains, and stops with a clear message instead of guessing
  when a page is client-rendered with nothing in the static HTML to read.
  If you find a site that slips through this and shouldn't be fetched,
  please [report it](.github/ISSUE_TEMPLATE/bug_report.md).
- **Contact lookups only ever report what a provider itself found.** The
  Hunter/Apollo contact finders (Phase 6) call those services' own APIs
  with your own key — this tool never pattern-guesses an email address
  (e.g. `firstname.lastname@domain`) itself, on this or any other page.
  Each result records the provider, a confidence, and when it was fetched.
- **The YC seed list is your own file, not a scrape.** `npm run
load-yc-seed` only ever reads a CSV/JSON file you maintain locally — it
  never fetches `ycombinator.com`. Because that list is inherently
  partial, a company's absence from it is treated as unknown, never as
  evidence the company isn't YC-backed.
- **Human approval before every send.** Nothing is emailed until you approve
  a draft in the UI and then explicitly confirm the send (clicking **Confirm
  & send N** or answering "yes" in `npm run send`). Approving a draft only
  changes its status — by itself it sends nothing.
- **A daily send cap.** `DAILY_SEND_LIMIT` (default 20) is enforced against
  real `sent_at` timestamps already in the database, by UTC calendar day. A
  batch stops the instant the cap is hit, mid-batch if necessary.
- **Opt-outs are permanent and checked before every send.** Mark an address
  opted out from the approvals page, the tracker page, or the API, and it is
  never sent to again — checked against the `opt_outs` table immediately
  before each individual send, not just at batch-build time.
- **You are responsible for complying with email law in your jurisdiction.**
  This tool does not send bulk/unsolicited marketing email and always
  includes a working opt-out mechanism, but it is a tool, not a compliance
  guarantee. Depending on where you and your recipients are, you may need to
  comply with **CAN-SPAM** (US), **GDPR** (EU/UK), and/or **India's Digital
  Personal Data Protection (DPDP) Act**, among others. Read up on what
  applies to your use case before sending anything.

## Features

| Capability                                                                    | Automated?                                                                                                 |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Turning a niche + location into search queries                                | Yes, by an AI step (`plan`)                                                                                |
| Searching Google Programmable Search and HN "Who is hiring"                   | Yes                                                                                                        |
| Fetching candidate pages (robots.txt-respecting, login/CAPTCHA pages skipped) | Yes                                                                                                        |
| Turning a fetched page into structured role data                              | Yes, by an AI step (`extract`), validated with Zod                                                         |
| Confirming apply links load, de-duplicating                                   | Yes                                                                                                        |
| Drafting a cold email from a role + your profile                              | Yes, by an AI step (`draft`)                                                                               |
| Reviewing, editing, approving, or rejecting a draft                           | **Manual** — you, in the approval queue                                                                    |
| Sending an approved email                                                     | **Manual trigger**, then automatic one-at-a-time delivery with a randomized 30–60s gap                     |
| Daily send cap, opt-out checks, required footer                               | Automatic, enforced in code and (for the approved-only rule) a DB trigger                                  |
| Follow-up draft after no reply                                                | Automatic _drafting_ (one per company, no new facts added) — sending it is manual, same as any other draft |
| Reply detection (Gmail)                                                       | Automatic — re-reads the sent thread for a new message                                                     |
| Reply detection (SMTP)                                                        | **Manual** — click "Mark replied" yourself; SMTP has no inbox API this tool uses                           |
| Website HTTPS trust signal                                                    | Automatic                                                                                                  |
| DPIIT/Startup India trust signal                                              | **Manual-link only** — no scrape-free public API exists; see "Data sources"                                |
| Funding trust signal                                                          | Automatic only if you set a Google Search API key; otherwise skipped (not guessed)                         |
| YC-presence trust signal                                                      | Reads your own YC seed list (`npm run load-yc-seed`) — see "Data sources"                                  |
| Contact lookup (Hunter, Apollo)                                               | **Manual trigger**, per company; each provider independently skipped if its key isn't set                  |
| Career page reader                                                            | **Manual trigger** — you supply one company's careers URL; AI-extracted like any other page                |
| YC seed list loading                                                          | **Manual** — `npm run load-yc-seed` against a file you maintain, never a live scrape                       |

Three UI pages beyond the search page: `/approvals.html` (review, approve,
send), `/tracker.html` (per-company status + today's cap usage), and
`/runs.html` (what each search did — queries run, pages read, roles found,
and every dropped role with why).

## Quick start

### Prerequisites

- Node.js 20 or later (see `engines` in `package.json`)
- An AI answer path: either an Anthropic API key, **or** a local
  [Claude Code](https://github.com/anthropics/claude-code) session (no key
  needed) — see "AI provider: Claude Code vs. API key" below
- Optional, only if you want them: a Google Programmable Search API key
  (search + funding signal), and either Gmail OAuth credentials or SMTP
  credentials (sending)

### Clone and install

```bash
git clone https://github.com/gouravj25551-afk/FirstReach.git niche-outreach
cd niche-outreach
npm install
```

### Set up your `.env`

```bash
cp .env.example .env
```

Open `.env` and fill in at least the AI provider section (see the
configuration reference below for every variable). Everything else has a
working default for local, dry-run use.

### Set up your profile

```bash
cp profile.example.md profile.md
```

Fill in your real name, a one-line pitch, one project, and a real way to
reach you (`Contact`). `profile.md` is git-ignored — only facts in this file
or on a role's own source page are allowed to appear in a drafted email.

### First run

```bash
npm run dev   # starts the server on PORT (default 3000)
```

Open `http://localhost:3000` — you'll see the search page with a **Niche**
and **Location** field. What happens next depends on `AI_PROVIDER`:

**If `AI_PROVIDER=anthropic`:** type a niche (e.g. `fintech internships`) and
a location (e.g. `Bangalore`), click **Search**, and wait — the request
blocks until the whole pipeline finishes, then the page refreshes with
whatever roles were found.

**If `AI_PROVIDER=claude-code`:** click **Search** and the request will
_appear_ to hang — this is normal. Behind the scenes the server just wrote a
file like `.queue/plan/plan-<uuid>.request.json` and is polling for a
response at the `responsePath` named inside it (every
`AI_QUEUE_POLL_INTERVAL_MS`, 15 minutes by default before it gives up). Open
a Claude Code session on this same project folder and either run
`/niche-plan <niche> <location>` (reads the one pending request and writes
the matching `.response.json`), or — if you're answering by hand — read that
`request.json`, and write a `response.json` next to it shaped exactly like
`{ "jobId": "<same id>", "data": { "queries": ["...", "..."] } }`. The
pipeline picks it up within a couple of seconds, runs the `search` and
`read` stages automatically (no AI needed for those), and then pauses again
with a new file in `.queue/extract/` — same dance, this time with
`/niche-extract` (or a hand-written response shaped like the schema in that
request's `responseSchemaDescription`). Once that's answered, `verify` and
`store` run automatically and the original request finally completes —
expand **Browse stored companies & filters** and click **Apply filters** to
see what landed in the database, including the source link and apply link
for every role.

From there: click **Create draft** on a role (same `.queue/draft/` dance if
you're on `claude-code`), open `/approvals.html` to see it sitting as
`status: draft` — nothing is sent yet — and review the subject/body against
the **Open source page** / **Open apply page** links before deciding
anything. With `DRY_RUN=true` (the default you copied from `.env.example`),
clicking through to send only ever prints the composed email to the
console; nothing leaves your machine until you flip that to `false` and
confirm a real send. `/runs.html` keeps a log of every search you've run —
queries, pages read, roles found, and every dropped role with the reason —
so you can always see exactly what the tool did and why a given page didn't
turn into a role.

## Configuration reference

### AI provider: Claude Code vs. API key

Three pipeline steps — **plan**, **extract**, **draft** — call an AI model.
`AI_PROVIDER` picks how they get answered; the rest of the pipeline (search,
read, verify, store, send) runs identically either way, with the same Zod
validation on whatever comes back.

- **`AI_PROVIDER=claude-code`** — no `AI_API_KEY` needed. The pipeline writes
  each request to a `.queue/` folder and waits for a response file. You
  answer those requests yourself, inside a Claude Code session opened on
  this project, using the built-in skills `/niche-plan <niche> <location>`,
  `/niche-extract`, and `/niche-draft <company-id>` (checked into
  `.claude/skills/`, so anyone who clones the repo gets them automatically).
  This costs nothing beyond your existing subscription, but it's synchronous
  — a run waits until you show up and answer it, so it doesn't suit
  unattended use.
- **`AI_PROVIDER=anthropic`** — set `AI_API_KEY` to your own key. The three
  steps call the Anthropic API directly with `AI_MODEL` (optionally
  overriding `AI_MODEL_EXTRACT`/`AI_MODEL_DRAFT`). Runs unattended and
  faster, but spends real tokens against your key; the server prints tokens
  used and an estimated cost after each run (`src/ai/rates.ts`).

### Every variable

Every variable lives in `.env` (copy from `.env.example`). "Required" means
the app will throw a readable validation error without it; "optional" means
it has a usable default.

| Variable                    | Default                        | Required?                                                                          |
| --------------------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| `PORT`                      | `3000`                         | Optional                                                                           |
| `AI_PROVIDER`               | `anthropic`                    | Optional — `anthropic` or `claude-code`                                            |
| `AI_MODEL`                  | `claude-sonnet-4-5`            | Optional                                                                           |
| `AI_API_KEY`                | —                              | **Required if `AI_PROVIDER=anthropic`**                                            |
| `AI_MODEL_EXTRACT`          | falls back to `AI_MODEL`       | Optional                                                                           |
| `AI_MODEL_DRAFT`            | falls back to `AI_MODEL`       | Optional                                                                           |
| `AI_QUEUE_DIR`              | `.queue`                       | Only used when `AI_PROVIDER=claude-code`                                           |
| `AI_QUEUE_TIMEOUT_MS`       | `900000` (15 min)              | Only used when `AI_PROVIDER=claude-code`                                           |
| `AI_QUEUE_POLL_INTERVAL_MS` | `2000`                         | Only used when `AI_PROVIDER=claude-code`                                           |
| `MAX_PAGES_PER_RUN`         | `25`                           | Optional                                                                           |
| `MAX_SEARCHES_PER_RUN`      | `5`                            | Optional                                                                           |
| `DB_PATH`                   | `./data/niche-outreach.sqlite` | Optional                                                                           |
| `PROFILE_PATH`              | `./profile.md`                 | Optional                                                                           |
| `TRUST_WEIGHTS_PATH`        | `./trust-weights.json`         | Optional                                                                           |
| `GOOGLE_SEARCH_API_KEY`     | —                              | Optional — needed for the `search` stage and the funding trust signal              |
| `GOOGLE_SEARCH_ENGINE_ID`   | —                              | Optional — same as above                                                           |
| `HUNTER_API_KEY`            | —                              | Optional — only needed for the Hunter contact-finder check                         |
| `APOLLO_API_KEY`            | —                              | Optional — only needed for the Apollo contact-finder check                         |
| `YC_SEED_PATH`              | —                              | Optional — default path for `npm run load-yc-seed` when run with no argument       |
| `GMAIL_CLIENT_ID`           | —                              | Only needed for `SEND_PROVIDER=gmail`                                              |
| `GMAIL_CLIENT_SECRET`       | —                              | Only needed for `SEND_PROVIDER=gmail`                                              |
| `GMAIL_REDIRECT_URI`        | —                              | Only needed for `SEND_PROVIDER=gmail`                                              |
| `GMAIL_REFRESH_TOKEN`       | —                              | Only needed for `SEND_PROVIDER=gmail`                                              |
| `SMTP_HOST`                 | —                              | Only needed for `SEND_PROVIDER=smtp`                                               |
| `SMTP_PORT`                 | `587`                          | Only needed for `SEND_PROVIDER=smtp`                                               |
| `SMTP_USER`                 | —                              | Only needed for `SEND_PROVIDER=smtp`                                               |
| `SMTP_PASS`                 | —                              | Only needed for `SEND_PROVIDER=smtp`                                               |
| `SEND_PROVIDER`             | `smtp`                         | Optional — `gmail` or `smtp`                                                       |
| `SENDER_EMAIL`              | —                              | **Required before any real send**                                                  |
| `DRY_RUN`                   | `false`                        | Optional — set `true` while testing; nothing sends, the composed email just prints |
| `DAILY_SEND_LIMIT`          | `20`                           | Optional                                                                           |
| `FOLLOW_UP_DELAY_DAYS`      | `7`                            | Optional                                                                           |
| `FOLLOW_UP_CRON_SCHEDULE`   | `0 9 * * *`                    | Optional                                                                           |

None of these need a real value for `npm test` to pass — the test suite
never calls a real external API.

## Sending setup

Pick one path via `SEND_PROVIDER` and set `SENDER_EMAIL` to the address mail
should come "From". Always try `DRY_RUN=true` first — nothing is sent, but
the exact composed email (including the required footer) prints to the
console.

### Gmail (OAuth) — step by step

1. In [Google Cloud Console](https://console.cloud.google.com), create a
   project (or reuse one).
2. **APIs & Services → Library** — enable the **Gmail API**.
3. **APIs & Services → OAuth consent screen** — choose **External**, fill in
   the required fields, and under **Test users** add your own Gmail address
   (while the app is unpublished, only test users can authorize it).
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID** —
   Application type **Desktop app**. Put the client ID and secret into
   `.env` as `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`.
5. Get a refresh token once, using those credentials — e.g. with
   [Google's OAuth 2.0 Playground](https://developers.google.com/oauthplayground):
   gear icon → check "Use your own OAuth credentials" → paste your client
   ID/secret → in step 1 request scope
   `https://www.googleapis.com/auth/gmail.send` and
   `https://www.googleapis.com/auth/gmail.readonly` (needed for reply
   detection) → authorize → in step 2 exchange for tokens → copy the
   **refresh token** into `.env` as `GMAIL_REFRESH_TOKEN`. Set
   `GMAIL_REDIRECT_URI` to whatever redirect URI you used (the Playground's
   `https://developers.google.com/oauthplayground` works fine).
6. Set `SEND_PROVIDER=gmail` and `SENDER_EMAIL` to that same Gmail address —
   for Gmail this **must** be the OAuth-authenticated account's own address
   or Gmail will reject the send.

The refresh token lives only in your `.env` (git-ignored from the first
commit) — it is never logged or committed.

### SMTP — step by step

1. If your provider supports 2-factor auth (Gmail, Outlook, etc.), create an
   **app password** for this tool specifically, rather than using your real
   account password.
2. Set `SMTP_HOST`, `SMTP_PORT` (587 for STARTTLS, 465 for implicit TLS),
   `SMTP_USER`, and `SMTP_PASS` (the app password) in `.env`.
3. Set `SEND_PROVIDER=smtp` and `SENDER_EMAIL` to the same address as
   `SMTP_USER`.

The app password lives only in `.env`, never logged or committed. SMTP has
no API this tool uses to read your inbox, so **reply detection is manual**
for this path — click "Mark replied" yourself on the approvals or tracker
page.

## Trust scores

### Signals

Four signals are checked per company, each stored with its own status,
detail, source URL (or a clear reason it has none), and timestamp:

| Signal          | What it checks                                        | Automatic?                                                 |
| --------------- | ----------------------------------------------------- | ---------------------------------------------------------- |
| `website_https` | A HEAD fetch on `https://{domain}` — live, over HTTPS | Yes, always (respects `robots.txt`)                        |
| `dpiit`         | DPIIT/Startup India recognition                       | **No — manual link only**                                  |
| `funding`       | A funding-related article, via Google Search          | Only if `GOOGLE_SEARCH_API_KEY` is set                     |
| `yc_presence`   | Presence in your own YC seed list                     | Only if you've loaded a seed list (`npm run load-yc-seed`) |

### Weighting

A score of 0–100 is a weighted percentage of only the signals that actually
resolved to `found`/`not_found`. Signals that are `unknown`, `skipped_no_key`,
or `manual_check` are excluded from the calculation entirely — not counted
as zero. If nothing was checkable, the score is `null` ("unknown"), never a
bare low number.

### Editing `trust-weights.json`

Edit the file at the repo root directly (path configurable via
`TRUST_WEIGHTS_PATH`) — it's read fresh on every request, no rebuild needed:

```json
{
  "website_https": 20,
  "dpiit": 20,
  "funding": 30,
  "yc_presence": 30
}
```

`dpiit`'s weight currently has no effect, since that signal is always
`manual_check` and therefore never contributes either way — it's left in the
file so a future real DPIIT integration can start using it without a config
change.

### What "unknown" means

"Unknown" (`status: unknown`, or an overall score of `null`) means the tool
genuinely could not determine the answer — robots.txt disallowed a fetch, a
request failed, no YC seed list has been loaded, or the company just isn't
in the (necessarily partial) seed list you loaded. It is never treated as
evidence against a company, and the UI never shows a bare number without the
breakdown that produced it.

## Data sources

| Source                                           | Status                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Programmable Search                       | Automatic — role search and the funding trust signal (needs `GOOGLE_SEARCH_API_KEY` / `GOOGLE_SEARCH_ENGINE_ID`)                                                                                                                                                                                                      |
| HN "Who is hiring" (Algolia API)                 | Automatic — role search                                                                                                                                                                                                                                                                                               |
| Company website (HTTPS check)                    | Automatic, cached per domain per day                                                                                                                                                                                                                                                                                  |
| DPIIT / Startup India                            | **Manual-link only.** There is no public, scrape-free API — only a search UI on startupindia.gov.in, which this tool will not scrape. Every company card shows an "Open DPIIT" link so you can check yourself                                                                                                         |
| YC directory                                     | **No live adapter.** `ycombinator.com/companies` is a client-rendered app (Algolia-backed) with no company data in the static HTML — not a "fragile markup" problem, there's nothing in the HTTP response to parse. Instead, `yc_presence` reads a **user-maintained seed list** (see below) — `npm run load-yc-seed` |
| Career page (one company)                        | **Manual, per company.** You supply the URL; robots.txt-respecting, same-day cached, stops instead of guessing on a client-rendered page — see "Career page reader" below                                                                                                                                             |
| Contact finders (Hunter, Apollo)                 | **Manual, per company.** Each independently skipped (not an error) if its own key isn't set — see "Contact finders" below                                                                                                                                                                                             |
| LinkedIn, Internshala, Naukri, Indeed, Wellfound | **Never scraped** — hard-blocked by domain; roles may still link to them as "apply via X", but this tool never fetches their pages                                                                                                                                                                                    |

Every company card always shows three manual-check links — **Open DPIIT**,
**Open website**, **Open funding search** — regardless of what the automated
check found, so you can verify or double-check anything yourself.

### Career page reader

On the search page, each company card has a "Company's careers page URL"
field — paste a URL and click **Read page**. Under the hood that calls
`POST /api/companies/:id/career-page` with `{ "url": "<careers page URL>" }`,
which reads that one page (never automatic, never a crawl of the whole site) and
runs it through the same AI `extract` → `verify` → store pipeline as the
main search, so roles found this way get the same link-verification and
de-duplication. It responds with a `status` instead of guessing when there's
nothing safe to extract:

| `status`            | Meaning                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ok`                | Roles extracted (could be zero if the AI found none on the page)                                                       |
| `client_rendered`   | Under ~200 characters of static text — almost certainly a JS app with nothing server-rendered; check the page yourself |
| `blocked_by_robots` | `robots.txt` disallows this path                                                                                       |
| `blocked_domain`    | This is one of the hard-blocked domains (LinkedIn, Naukri, etc.)                                                       |
| `login_or_captcha`  | The page looks like a login wall or CAPTCHA                                                                            |
| `fetch_failed`      | Network error, non-2xx response, or not a valid URL                                                                    |

### Contact finders

Click **Find contacts** on a company card (next to "Check trust signals")
to run this. Under the hood that calls
`POST /api/companies/:id/contacts/check`, which calls both Hunter.io (domain
search) and Apollo.io (people search, filtered to recruiting/HR/founder
titles) for that company's domain, using **your own** `HUNTER_API_KEY` /
`APOLLO_API_KEY` from `.env`. Either is independently skipped — not an
error — if its key isn't set. Each result is stored with its `provider`,
`status` (`found` / `not_found` / `unknown` / `skipped_no_key`), the
`email` (only ever what the provider reported — this tool never invents
one), a `confidence` (0–100, provider-reported, when available), and
`fetchedAt`. `GET /api/companies/:id/contacts` reads whatever's already
stored, with no network call.

### YC seed list

There's no scrape-free way to query YC's own directory (see "Data sources"
above), so `yc_presence` instead reads a list **you** maintain:

1. Copy `yc-seed.example.csv` to `yc-seed.csv` (git-ignored) and fill in
   real companies you already know are on YC — `name`, `website`,
   `yc_page_url`. A JSON array of `{ "name", "website", "ycPageUrl" }`
   objects works too (`yc-seed.json`).
2. Run `npm run load-yc-seed -- path/to/yc-seed.csv`, or set `YC_SEED_PATH`
   in `.env` and run with no argument.
3. Each entry is upserted (by domain — re-running the same file is safe)
   into both the main companies table, tagged `source: 'yc-seed'`, and the
   lookup `checkYcPresence()` reads.

Because this list is whatever you chose to put in it, **absence from it is
always `unknown`, never `not_found`** — it would be unfair to score a
company down just because your personal list doesn't happen to include it.

## Design system

The UI (`public/`) is plain HTML/CSS/JS — no framework. One shared
stylesheet, `public/ui.css`, defines the design tokens every page builds on:

| Token group  | Examples                                                                           | Purpose                                                                         |
| ------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Color        | `--color-bg`, `--color-text`, `--color-accent`, `--color-border`                   | Neutral palette + one accent (blue); re-defined for dark mode                   |
| Status color | `--color-success-bg` / `-text`, `-danger-*`, `-warning-*`, `-info-*`, `-neutral-*` | Badge backgrounds/text — always paired with a text label, never the only signal |
| Spacing      | `--space-1` (0.25rem) … `--space-8` (3rem)                                         | A consistent scale instead of one-off margins                                   |
| Type         | `--font-sans` (system font stack), `--text-xs` … `--text-2xl`                      | Readable, no webfont to load                                                    |
| Radius       | `--radius-sm/md/lg/full`                                                           | Buttons, cards, badges                                                          |
| Shadow       | `--shadow-sm`, `--shadow-md`                                                       | Used sparingly — cards and toasts only                                          |

**Themes:** light is the default; dark applies automatically via
`prefers-color-scheme`, and can also be forced either way with
`data-theme="light"` / `data-theme="dark"` on `<html>` — the nav's theme
toggle button sets this and remembers your choice in `localStorage`.

**Base components** in `ui.css`: buttons (`.btn-primary`, `.btn-danger`,
`.btn-ghost`, and the plain default), inputs/labels, `.card`, `.badge-*`,
tables, the top nav (`.topbar`), toasts, and `.skeleton` loading
placeholders. All interactive elements get a visible focus ring
(`:focus-visible`) — never suppressed.

### Screenshots

Search, with a company's trust breakdown expanded:

| Light                                                          | Dark                                                         |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| ![Search page, light theme](docs/screenshots/search-light.png) | ![Search page, dark theme](docs/screenshots/search-dark.png) |

Approval queue — the two-column layout (draft on the left, source/role
details on the right) stacks to one column under 760px:

![Approval queue](docs/screenshots/approvals-light.png)

Tracker, with sortable columns and today's send count at the top:

![Tracker](docs/screenshots/tracker-light.png)

Phone width (390px):

<img src="docs/screenshots/search-phone.png" alt="Search page at phone width" width="360" />

## Development

```bash
npm run dev           # start the server with auto-reload
npm run build          # compile TypeScript to dist/
npm start              # run the compiled build
npm run send           # interactive send: lists what's approved and ready, asks before sending
npm run load-yc-seed   # load yc-seed.csv/.json into the database (see "YC seed list")
npm test               # run the test suite (vitest, 300+ tests, no real network calls)
npm run test:watch     # same, in watch mode
npm run lint           # eslint .
npm run format         # prettier --write .
npm run format:check   # prettier --check . (what CI runs)
npm run typecheck      # tsc --noEmit
```

The full check suite CI runs on every push/PR is:

```bash
npm run lint && npm run typecheck && npm test && npm run build && npm run format:check
```

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, branch/commit
conventions, and the rule for adding new data sources.

## Roadmap

**Done (v0.1):**

- Phase 1 — plan/search/read/extract/verify/store pipeline + the search page
- Phase 2 — drafting and the approval queue
- Phase 3 — sending, the daily cap, opt-outs, follow-ups, reply detection
  (Gmail automatic, SMTP manual), and the tracker page
- Phase 4 — trust scores, `trust-weights.json`, and SQL-level filters
- Phase 5 — open-source polish: license, security policy, issue/PR
  templates, documentation, and CI
- UI polish pass: design tokens, light/dark themes, responsive layout,
  toasts, and accessible focus/labels across all three pages

**Done (v0.2):**

- Phase 6 — contact finders (Hunter, Apollo) and the career page reader,
  each with a UI entry point on the company card ("Find contacts" /
  paste-a-careers-URL, next to "Check trust signals"); the user-maintained
  YC seed list (`yc_presence` reads it instead of always reporting
  `unknown`, and a seed-list company with no role yet still shows up in
  "Browse stored companies" as "No roles yet", trust-checkable like any
  other company)
- Phase 7 — reliability and quality: retry-with-backoff for search and
  fetch, a last-run log (`/runs.html` — queries, pages read, roles
  found/dropped and why), idempotent draft creation (re-requesting a draft
  for a role returns the existing one), and `npm run doctor`

**Planned:**

- A real, scrape-free YC directory adapter, if one ever exists (the seed
  list is a deliberate stand-in, not a replacement — see "YC seed list"
  above)
- A real DPIIT/Startup India lookup, if a public API ever exists
- Additional trust signals and data sources, following the checklist in
  [`docs/ADDING_A_SOURCE.md`](docs/ADDING_A_SOURCE.md)

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for how to set up, the branch and
commit conventions, and how to run the full check suite. Adding a new data
source or trust signal? Start with
[`docs/ADDING_A_SOURCE.md`](docs/ADDING_A_SOURCE.md).

## License

MIT — see [LICENSE](LICENSE).
