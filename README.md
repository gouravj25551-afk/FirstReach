# niche-outreach

A local tool that finds companies hiring in a niche and location, shows each
role with its apply link, drafts a short cold email with an AI model you
provide, and sends it only after you explicitly approve it.

> **Status:** v0.1 complete — Phase 1 (plan/search/read/extract/verify/store + the search
> page), Phase 2 (drafting + the approval queue), Phase 3 (sending, the daily cap,
> follow-ups, reply detection, and the tracker page), and Phase 4 (trust scores and
> SQL-level filters) are all done.

## Why

Job search in a specific niche (e.g. "fintech internships" in "Bangalore")
usually means manually trawling job boards and company pages. This tool
automates the search and drafting, but never the sending — every email is
reviewed and approved by you before it goes out.

## How it works (pipeline)

1. **plan** 🤖 — turn your niche + location into search queries
2. **search** — run those queries via Google Programmable Search and the HN "Who is hiring" API
3. **read** — fetch candidate pages (robots.txt respected, logins/CAPTCHAs skipped)
4. **extract** 🤖 — AI turns each page into structured role data, validated with Zod
5. **verify** — confirm apply links load, drop duplicates
6. **store** — save to a local SQLite database
7. **draft** 🤖 — AI writes a short cold email from the role + your profile
8. **approve** — review, edit, approve or reject each draft in the UI
9. **send** — only approved emails go out, with a daily cap, one at a time, after you confirm
10. **follow-up** — one follow-up per company, ~7+ days later, cancelled if you got a reply

🤖 = the three AI-backed steps — see "Setup" below for the two ways to answer them.

All ten steps are built. Three UI pages: `/` (search), `/approvals.html` (review, approve,
send), `/tracker.html` (company-by-company status + today's cap usage).

## Responsible use

This tool never scrapes LinkedIn, Internshala, Naukri, Indeed, or Wellfound in
bulk, never bypasses logins/CAPTCHAs/bot protection, never guesses email
addresses, and never sends anything without your explicit approval. See the
"Hard rules" section of the project spec (and later, `CONTRIBUTING.md`) for
details.

## Setup

```bash
npm install
cp .env.example .env
```

Three of the ten pipeline steps — **plan**, **extract**, **draft** — call an AI model. You
choose how they get answered via `AI_PROVIDER` in `.env`. Either way the rest of the pipeline
(search, read, verify, store, send) runs exactly the same, with the same Zod validation on
whatever comes back.

### Path A — Claude Code (no API key)

Set `AI_PROVIDER=claude-code` in `.env`. No `AI_API_KEY` is needed — instead, the pipeline
writes each plan/extract/draft request to a `.queue/` folder in the project and waits for a
response file to appear there. You answer those requests yourself, inside a Claude Code
session opened on this same project, using the three built-in skills:

- `/niche-plan <niche> <location>` — answers a pending "plan" request (search queries)
- `/niche-extract` — answers a pending "extract" request (structured role JSON from fetched pages)
- `/niche-draft <company-id>` — answers a pending "draft" request (the cold email)

Typical flow: run `npm run dev` in one terminal, open Claude Code on the project in another,
start a search from the web UI, then run the matching `/niche-*` command when the pipeline is
waiting on you. The skills live in `.claude/skills/` and are checked into this repo, so anyone
who clones it gets them automatically — no separate install step.

### Path B — API key (pay per use)

Set `AI_PROVIDER=anthropic` and `AI_API_KEY=<your key>` in `.env`. The plan/extract/draft steps
call the Anthropic API directly with `AI_MODEL` (optionally overriding `AI_MODEL_EXTRACT` with a
cheaper model and `AI_MODEL_DRAFT` with a stronger one). After each run the server prints tokens
used and an estimated cost from `src/ai/rates.ts`.

### Trade-off

Claude Code mode costs nothing per run beyond your existing subscription, but it's synchronous
and manual — a run sits waiting until you show up and run the matching slash command, so it
doesn't suit unattended/background use. The API-key path runs unattended and faster (no human
in the loop), but each run spends real tokens against your key. Pick Claude Code for occasional,
supervised runs; pick an API key if you want the pipeline to run without you watching it.

```bash
npm run lint
npm test
npm run dev    # starts the server on PORT (default 3000); open http://localhost:3000
npm run send   # interactive: lists what's approved and ready, asks "yes" before sending
```

## Drafting and the approval queue (Phase 2)

Before drafting, copy `profile.example.md` to `profile.md` (git-ignored) and fill in your real
name, a one-line pitch, and one project — that's the only material a draft is allowed to use
beyond the role data the pipeline already fetched.

1. Run a search on the main page (`/`). Each role row gets a **Draft** button.
2. Click it. The `draft` stage builds a 5–7 line cold email from the role's title, its
   `source_url`, the company's name, your profile, and your one project — through whichever
   `AI_PROVIDER` you configured (Claude Code or an API key, same as plan/extract). It is
   instructed not to invent anything outside that material, and the result is rejected
   (never stored) if it's missing a subject line, outside the 5–7 line range, or contains
   phrasing implying a relationship that was never given to it (e.g. "we met", "mutual
   connection") — see `assertValidDraftContent` in `src/pipeline/draft.ts`. None of that is a
   substitute for reading it yourself; it only catches the mechanical cases.
3. Open the **approval queue** (`/approvals.html`, also linked from the main page). Every draft
   shows its company, role, subject, body, and its `source_url` + apply link side by side, so
   you can check every claim against where it came from before deciding anything.
4. From there:
   - **Edit** — rewrite the subject/body yourself, while still `draft`.
   - **Approve** — marks it `approved`. This is the only effect approving has in Phase 2 —
     **nothing is sent**; that's Phase 3.
   - **Reject** — marks it `rejected`.
   - **Regenerate** — asks the AI for a fresh subject/body on the same role and resets the
     draft to `draft` for another look. Works from `draft` or `rejected`, not from `approved`.

### Status meanings

| Status     | Meaning                                                               | Reachable from  |
| ---------- | --------------------------------------------------------------------- | --------------- |
| `draft`    | Generated (or regenerated), awaiting your decision                    | —               |
| `approved` | You approved it — ready to send, nothing has happened to it yet       | `draft`         |
| `rejected` | You rejected it — can still be regenerated back to `draft`            | `draft`         |
| `sent`     | Actually emailed — only reachable from `approved`, enforced by the DB | `approved` only |

`approved` and `rejected` are terminal with respect to the _approve/reject_ actions themselves
(you can't approve something twice, or reject something already approved) — the only way out
of `rejected` is **Regenerate**, back to `draft`. The tracker page (below) layers three more
derived states on top of `sent` — `replied`, `followed_up`, `opted_out` — which aren't separate
database values, just what the row shows once something has happened to a sent email.

## Sending, the daily cap, follow-ups, and replies (Phase 3)

### Setup

Pick one sending path in `.env` via `SEND_PROVIDER` (`gmail` or `smtp`), and set `SENDER_EMAIL`
to the address mail should come "From" — for Gmail this **must** be the OAuth-authenticated
account's own address or Gmail will reject the send. Always try `DRY_RUN=true` first: nothing
is sent, but the exact composed email (including the required footer) prints to the console.

#### Gmail (OAuth) — step by step

1. In [Google Cloud Console](https://console.cloud.google.com), create a project (or reuse one).
2. **APIs & Services → Library** — enable the **Gmail API**.
3. **APIs & Services → OAuth consent screen** — choose **External**, fill in the required
   fields, and under **Test users** add your own Gmail address (while the app is unpublished,
   only test users can authorize it).
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID** — Application type
   **Desktop app**. Download the client ID and client secret into `.env` as `GMAIL_CLIENT_ID`
   and `GMAIL_CLIENT_SECRET`.
5. Get a refresh token once, using those credentials — e.g. with
   [Google's OAuth 2.0 Playground](https://developers.google.com/oauthplayground): gear icon →
   check "Use your own OAuth credentials" → paste your client ID/secret → in step 1 request
   scope `https://www.googleapis.com/auth/gmail.send` and
   `https://www.googleapis.com/auth/gmail.readonly` (needed for reply detection) → authorize →
   in step 2 exchange for tokens → copy the **refresh token** into `.env` as
   `GMAIL_REFRESH_TOKEN`. Set `GMAIL_REDIRECT_URI` to whatever redirect URI you used (the
   Playground's `https://developers.google.com/oauthplayground` works fine).
6. Set `SEND_PROVIDER=gmail` and `SENDER_EMAIL` to that same Gmail address.

The refresh token lives only in your `.env` (git-ignored from the first commit) — it is never
logged or committed.

#### SMTP — step by step

1. If your provider supports 2-factor auth (Gmail, Outlook, etc.), create an **app password**
   for this tool specifically, rather than using your real account password.
2. Set `SMTP_HOST`, `SMTP_PORT` (587 for STARTTLS, 465 for implicit TLS), `SMTP_USER`, and
   `SMTP_PASS` (the app password) in `.env`.
3. Set `SEND_PROVIDER=smtp` and `SENDER_EMAIL` to the same address as `SMTP_USER`.

The app password lives only in `.env`, never logged or committed. SMTP has no way to read your
inbox, so **reply detection is manual** for this path — see below.

### Hard rules this phase enforces

- **Only `approved` drafts can be sent.** Checked in code, and by a real SQLite trigger on the
  `drafts` table that fails the `UPDATE` outright if the prior status wasn't `approved` —
  tested by hitting the trigger directly with raw SQL, bypassing the application layer.
- **Sending is never automatic.** Approving only changes status. You either click **Preview
  send batch** → **Confirm & send N** on `/approvals.html`, or run `npm run send` in a
  terminal — both show exactly what will go out (recipient, subject, the full composed text)
  before anything happens, and both ask for confirmation.
- **Daily cap** (`DAILY_SEND_LIMIT`, default 20) is counted from real `sent_at` timestamps
  already in the database, by UTC calendar day. A batch stops the moment the cap is hit, even
  mid-batch — anything after that point is left `approved`, untouched.
- **Opt-outs.** The `opt_outs` table is checked before every single send; a draft to an
  opted-out address is skipped, not sent. Mark someone opted out from the approvals page, the
  tracker page, or `POST /api/opt-outs`.
- **Recipient addresses are never guessed.** `recipient_email` has exactly one way to get set —
  you typing it into the draft's "Recipient email" field (`PATCH /api/drafts/:id/recipient`).
  Nothing in this tool infers or invents one.
- **The required footer.** Every sent email gets a footer appended by code (never left to the
  AI): your name, the `Contact` line from `profile.md`, and a fixed opt-out notice ("Reply STOP
  and I won't contact you again."). `assertHasRequiredFooter()` double-checks the composed text
  right before sending and refuses if any of the three is missing.
- A send that fails (bad SMTP creds, Gmail API error, etc.) leaves the draft `approved` with
  the error saved in `sendError` — never marked `sent`. You can just try again.
- **Random delay.** Multiple emails in one batch go out one at a time, 30–60 seconds apart
  (randomized), not back-to-back.

### Follow-ups

Once a day (`FOLLOW_UP_CRON_SCHEDULE`, default `0 9 * * *`), the server checks for drafts sent
`FOLLOW_UP_DELAY_DAYS` (default 7) or more days ago with no reply and no opt-out, and generates
one follow-up per eligible company — **never more than one, ever**, enforced both by the
eligibility query and a database unique index. The follow-up is written by the same AI channel
as the first email, handed the exact original subject/body, and explicitly instructed to add no
new facts. It lands in the same approval queue as any other draft (tagged "follow-up of #N")
and goes through the identical review/approve/send flow — nothing is ever auto-sent. Trigger
the check manually any time with `POST /api/follow-ups/check` (useful for testing, instead of
waiting a real week).

### Reply detection

- **Gmail:** automatic. Every send records a `threadId`; the daily check re-reads that thread,
  and if it now has more than one message, the extra one must be a reply (we only ever sent
  one message into it). This marks the draft `replied` and cancels (rejects) any follow-up
  still pending for that company.
- **SMTP: manual only.** SMTP has no API this tool uses to read your inbox, so there is no
  automatic check — `checkSmtpRepliesStub()` is a deliberate no-op. **If you're on SMTP, check
  your inbox yourself** and click **Mark replied** on the approvals or tracker page (or call
  `POST /api/drafts/:id/mark-replied`) when you see one. This is also a manual backstop for
  Gmail if automatic detection ever misses a reply.

### Tracker page

`/tracker.html` shows one row per company — status, recipient, sent/replied dates, whether a
follow-up exists, and today's cap usage — with **Mark replied** / **Mark opted out** buttons
right there.

## Trust scores and filters (Phase 4)

### How a trust score is calculated

For each company, four signals are checked and stored separately (each with its own source URL
or a clear reason it couldn't be checked, and when it was last checked):

| Signal          | What it checks                                        | Automatic?                             |
| --------------- | ----------------------------------------------------- | -------------------------------------- |
| `website_https` | A HEAD fetch on `https://{domain}` — live, over HTTPS | Yes, always (respects `robots.txt`)    |
| `dpiit`         | DPIIT/Startup India recognition                       | **No — manual link only** (see below)  |
| `funding`       | A funding-related article, via Google Search          | Only if `GOOGLE_SEARCH_API_KEY` is set |
| `yc_presence`   | Presence in the YC directory                          | Not yet — see "YC directory" below     |

A score of 0-100 is a weighted percentage of only the signals that were actually resolved to
found/not_found. Signals that are `unknown`, `skipped_no_key`, or `manual_check` are **excluded
from the calculation entirely** — not counted as zero — so a company the tool simply couldn't
check anything else for isn't penalized for it. If nothing was checkable at all, the score is
`null` ("unknown"), never a bare low number. The UI never shows a score without the breakdown
that produced it.

### Changing the weighting

Edit `trust-weights.json` at the repo root directly — no rebuild needed, it's read fresh on
every request (path configurable via `TRUST_WEIGHTS_PATH`):

```json
{
  "website_https": 20,
  "dpiit": 20,
  "funding": 30,
  "yc_presence": 30
}
```

`dpiit`'s weight currently has no effect — that signal is always `manual_check` (see below), so
it never contributes to the score either way. It's left in the file so a future, real DPIIT
integration can just start using it without a config change.

### Which sources are automatic vs. manual-link-only

- **Website HTTPS** — fully automatic, cached per domain per day (`fetch_cache` table) so a
  recheck today doesn't refetch it.
- **DPIIT** — **always manual**. There is no public, scrape-free API to check DPIIT/Startup
  India recognition — only a search UI on startupindia.gov.in, which this tool will not scrape.
  The company card always shows an "Open DPIIT" link so you can check yourself.
- **Funding** — automatic only if you've set `GOOGLE_SEARCH_API_KEY` /
  `GOOGLE_SEARCH_ENGINE_ID` in `.env` (the same key the search pipeline uses). Without it, the
  signal is `skipped_no_key` and says so — it never silently fails or calls out without your
  key. Cached per company per day. The card's "Open funding search" link works either way: the
  found article if there is one, otherwise a plain search link.
- **YC directory** — not automatic yet. `ycombinator.com/companies` was investigated and found
  to be a client-rendered app (Algolia-backed) with zero company data in the static HTML — not
  a "fragile markup" problem, there's simply nothing in the HTTP response to parse. Building a
  scraper against it would either find nothing or require extracting an undocumented API key
  from their JS bundle, which isn't in the spirit of "don't scrape". Per direction, this
  adapter is deferred: the `yc_companies` table exists and `yc` is a valid `source` value
  everywhere, ready to plug a real source into later, but it's empty for now — so `yc_presence`
  always reports `unknown`, never `not_found` (missing data isn't evidence against a company).

Trust checks are **never automatic** — viewing a company card only reads what's already stored;
actually running the checks (a real fetch, a real search API call) only happens when you click
**Check trust signals**.

### Manual check links

Every company card always shows three links — **Open DPIIT**, **Open website**, **Open funding
search** — regardless of what the automated check found, so you can verify anything the tool
couldn't (or disagree with what it did find). They're there even before you've ever run a check.

### Browsing and filtering

The search page's **Browse stored companies** section lists everything ever stored across all
runs (not just your last search), filterable by hiring status (the existing `verified` column),
trust score range, source (`google` / `hn` / `yc`), location, and whether a draft already
exists for the role. Every filter is a SQL `WHERE` clause (`src/pipeline/roles-query.ts`,
`GET /api/roles?...`) — never fetched-then-filtered in the browser. A trust range filter
naturally excludes companies with an unknown (`NULL`) score, since you can't place "unknown"
inside a numeric range.

## Tech stack

Node.js + TypeScript, Express, Zod, better-sqlite3, Cheerio, Google
Programmable Search, HN Algolia API, Gmail API (OAuth) / SMTP fallback,
node-cron, Vitest. See `.env.example` for configuration.

## License

MIT — see [LICENSE](LICENSE).
