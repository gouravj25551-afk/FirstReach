# niche-outreach

A local tool that finds companies hiring in a niche and location, shows each
role with its apply link, drafts a short cold email with an AI model you
provide, and sends it only after you explicitly approve it.

> **Status:** v0.1 in progress — Phase 1 (plan/search/read/extract/verify/store + a basic
> search page) is done. This README is updated as phases land.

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
9. **send** — only approved emails go out, with a daily cap
10. **follow-up** — one follow-up scheduled ~7 days later, cancelled if you got a reply

🤖 = the three AI-backed steps — see "Setup" below for the two ways to answer them.

Steps 1–6 are built (Phase 1). Steps 7–10 land in later phases; the draft stage's AI plumbing
and its `/niche-draft` skill already exist, but the approval queue, sending, and follow-up UI
do not yet.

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
npm run dev   # starts the server on PORT (default 3000); open http://localhost:3000
```

## Tech stack

Node.js + TypeScript, Express, Zod, better-sqlite3, Cheerio, Google
Programmable Search, HN Algolia API, Gmail API (OAuth) / SMTP fallback,
node-cron, Vitest. See `.env.example` for configuration.

## License

MIT — see [LICENSE](LICENSE).
