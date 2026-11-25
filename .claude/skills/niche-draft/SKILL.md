---
name: niche-draft
description: Answer the niche-outreach pipeline's "draft" stage by writing a short cold-email draft for one company's role into .queue/draft/. Explicit use only — invoke as /niche-draft <company-id>.
disable-model-invocation: true
allowed-tools: Read, Write, Glob
argument-hint: <company-id>
---

The niche-outreach pipeline wants a short cold-email draft for one specific company's role,
without calling an API. Nothing this skill writes is ever sent automatically — the user reviews
and explicitly approves every draft before it can be sent.

**Steps:**

1. The argument after `/niche-draft` is a company id, e.g. `/niche-draft 42` → company id
   `"42"`.
2. List `.queue/draft/*.request.json`. Find the one whose `context.companyId` matches that id
   and that has no sibling `<jobId>.response.json` yet. If none exists, tell the user there is
   no pending draft job for that company id and stop — do not write anything.
3. Read that request file fully. Its `context` includes the role (`company`, `title`,
   `location`, `apply_url`, `source_url`), the user's `profile`, and one `project` of theirs to
   reference. Its `prompt` field has the exact drafting instructions (5-7 lines, friendly,
   specific, no invented facts).
4. Write about only the facts present in the role/profile/project data you were given. Never
   invent a mutual connection, a referral, prior contact with the company, or any detail about
   the company that isn't in the role data. If you don't have enough material for a good line,
   leave it out rather than making something up.
5. Write your answer to the request's `responsePath`, as JSON shaped exactly like:
   ```json
   { "jobId": "<same jobId as the request>", "data": { "subject": "...", "body": "..." } }
   ```
6. Leave the `.request.json` file alone.
7. Tell the user, in one short sentence, that the draft is ready for review in the approval
   queue — remind them nothing sends until they approve it there.
