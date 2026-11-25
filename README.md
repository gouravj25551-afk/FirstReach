# niche-outreach

A local tool that finds companies hiring in a niche and location, shows each
role with its apply link, drafts a short cold email with an AI model you
provide, and sends it only after you explicitly approve it.

> **Status:** v0.1 in progress. This README is a stub updated as phases land.

## Why

Job search in a specific niche (e.g. "fintech internships" in "Bangalore")
usually means manually trawling job boards and company pages. This tool
automates the search and drafting, but never the sending — every email is
reviewed and approved by you before it goes out.

## How it works (planned pipeline)

1. **plan** — turn your niche + location into search queries
2. **search** — run those queries via Google Programmable Search and the HN "Who is hiring" API
3. **read** — fetch candidate pages (robots.txt respected, logins/CAPTCHAs skipped)
4. **extract** — AI turns each page into structured role data, validated with Zod
5. **verify** — confirm apply links load, drop duplicates
6. **store** — save to a local SQLite database
7. **draft** — AI writes a short cold email from the role + your profile
8. **approve** — review, edit, approve or reject each draft in the UI
9. **send** — only approved emails go out, with a daily cap
10. **follow-up** — one follow-up scheduled ~7 days later, cancelled if you got a reply

## Responsible use

This tool never scrapes LinkedIn, Internshala, Naukri, Indeed, or Wellfound in
bulk, never bypasses logins/CAPTCHAs/bot protection, never guesses email
addresses, and never sends anything without your explicit approval. See the
"Hard rules" section of the project spec (and later, `CONTRIBUTING.md`) for
details.

## Setup

Setup instructions land as each phase is built. For now:

```bash
npm install
cp .env.example .env   # fill in your own API keys
npm run lint
npm test
```

## Tech stack

Node.js + TypeScript, Express, Zod, better-sqlite3, Cheerio, Google
Programmable Search, HN Algolia API, Gmail API (OAuth) / SMTP fallback,
node-cron, Vitest. See `.env.example` for configuration.

## License

MIT — see [LICENSE](LICENSE).
