# Roadmap: a hosted version (sketch only)

This is a sketch of what a multi-user, hosted niche-outreach would need —
not a spec, not something being built now. Nothing here is implemented.
The point is to separate what's genuinely tied to "runs on your own
machine, for you" from what's just an implementation detail that would
carry over unchanged.

## What stays the same

- **The pipeline itself.** plan → search → read → extract → verify → store
  is unchanged. Same Zod validation on every AI response, same
  "skip rather than guess" rule for missing apply links, same blocklist for
  LinkedIn/Internshala/Naukri/Indeed/Wellfound, same robots.txt and
  login/CAPTCHA checks before fetching any page.
- **Human approval before every send.** This is the one rule that shouldn't
  bend for a hosted product — if anything, it needs to be _harder_ to
  bypass with many users sending at once, not easier. A draft's status only
  ever changes via an explicit action by the person who owns it.
- **No invented contact data.** Contact finders still only report what
  Hunter/Apollo actually return; this tool still never pattern-guesses an
  email address.
- **Trust signal semantics.** `unknown` still means "couldn't check," never
  "assume the worst" — that doesn't change just because it's hosted.
- **The opt-out and daily-cap logic.** Still enforced at the moment of send
  against real data, not at batch-build time — this just becomes per-user
  (or per-sending-identity) scoped instead of a single global counter.

## What would change

### Auth

Today there's no login — it's one person, one machine, one `.env`. Hosted
needs real accounts: email/password or OAuth sign-in, sessions, and a way
to reset access. Every API route currently assumes "the one user" and
would need a user ID threaded through it, with authorization checks (a
user can only see/edit/approve/send their own data) added at the route
layer, not left to the frontend to enforce.

### Multi-user data

The database is currently one SQLite file per install, implicitly scoped
to one person. Hosted needs:

- A `user_id` column (or equivalent) on every table that's currently
  implicitly single-tenant: companies, roles, drafts, contacts, trust
  signals, run logs, opt-outs. Likely a real move to Postgres at that
  point — SQLite's single-writer model doesn't suit concurrent multi-user
  traffic the way it's fine for one person's local dev server.
- A decision on **company/role de-duplication across users**: today a
  company+domain collision is a bug (two users' searches don't talk to
  each other at all right now). Hosted could either keep per-user isolation
  entirely (simplest, matches today's "your own data" model) or share a
  global company/role index that multiple users' approvals/drafts attach
  to independently — the latter is more useful (shared verified-apply-link
  data) but a bigger design change, including who "owns" a shared trust
  score.
- `profile.md` and `yc-seed.csv`/`.json` stop being local files and become
  per-user rows — still user-authored, still never scraped, just stored
  instead of read off disk.
- Opt-outs likely need to be **global, not per-user** — if someone opts out
  of outreach from this tool, that should probably hold across every user's
  campaigns targeting them, not just the one who sent first. This is a
  real product/legal decision, not just an engineering one.

### Managed sending

Today you bring your own Gmail OAuth app or SMTP credentials — you are the
sender of record, and deliverability is your Gmail/SMTP provider's problem.
Hosted sending on behalf of many users needs:

- A sending domain (or domains) the platform controls, with SPF, DKIM, and
  DMARC set up and maintained — not each user configuring their own.
- Deliverability/reputation management: shared sending infrastructure means
  one user's complaints or bounces can hurt every other user's deliverability.
  Needs per-user and aggregate bounce/complaint tracking, and a way to
  suspend a user's sending without touching anyone else's.
- Either users still authorize their own Gmail/SMTP (keeps "sends from your
  own identity," keeps per-user deliverability isolated, but is more setup
  friction) or the platform sends on their behalf from a shared domain with
  a per-user "From" display name/reply-to — a real product decision with
  different trust and compliance implications either way.

### Rate limits

Today `DAILY_SEND_LIMIT` is one number in `.env`. Hosted needs limits at
multiple layers:

- Per-user send caps (same idea, now enforced per `user_id` not globally).
- Platform-wide send-rate limits per sending domain/IP, independent of any
  one user's cap, to protect shared deliverability.
- Rate limits on the AI-provider path — `claude-code` mode's one-request-
  at-a-time queue model doesn't scale to concurrent users at all; a hosted
  version realistically needs `AI_PROVIDER=anthropic` (or another real API)
  exclusively, with its own per-user and platform-wide request/cost caps so
  one user can't exhaust a shared API budget.
- Rate limits on outbound fetches (search/read stages) so many concurrent
  users' pipelines don't collectively look like a scraping burst to any one
  target site.

### Legal review

This is the section that most needs an actual lawyer, not an engineering
guess — flagged here, not answered:

- **Who is the sender of record** for CAN-SPAM/GDPR/DPDP purposes — the
  platform operator, or each individual user? This changes who needs a
  registered business address in the footer, who handles opt-out requests
  at scale, and who's liable for a user who sends something non-compliant.
- **Data retention and deletion.** Hosted, multi-user storage of real
  contact emails and message content is a different liability surface than
  one person's local SQLite file — needs a real retention policy, export,
  and deletion (GDPR right-to-erasure, DPDP equivalent) path per user.
- **Terms of service and acceptable use**, specifically prohibiting exactly
  the things this tool already refuses to do by construction (scraping
  blocked sites, bulk/spam sending, inventing contact data) — so the policy
  and the code agree, and a user can't route around the code's limits by
  going straight to the platform's shared sending infrastructure.
- **A privacy policy** covering what's stored (profile data, found contact
  emails, sent message content) and shared with which third parties (AI
  provider, Hunter/Apollo, the sending infrastructure).
- **Abuse handling.** A reporting path for someone who received an email
  from this tool and wants it stopped platform-wide, independent of any
  single user's opt-out list.

None of the above changes the core premise — find real roles, draft from
real facts, send only what a human approved. It just adds the accounts,
isolation, shared infrastructure, and legal scaffolding that "many people
using one shared deployment" requires on top of that.
