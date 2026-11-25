---
name: niche-plan
description: Answer the niche-outreach pipeline's "plan" stage by reading the pending request in .queue/plan/ and writing search queries back. Explicit use only — invoke as /niche-plan <niche> <location>.
disable-model-invocation: true
allowed-tools: Read, Write, Glob
argument-hint: <niche> <location>
---

The niche-outreach pipeline (running separately, in a terminal with `npm run dev`) is paused
waiting on you. When `AI_PROVIDER=claude-code`, it never calls an API for the "plan" stage —
it writes a request file into `.queue/plan/` and polls for a response file at the same path.
You are the model answering that request, on your own subscription.

**Steps:**

1. List `.queue/plan/*.request.json`. For each request file `<jobId>.request.json`, check
   whether a sibling `<jobId>.response.json` already exists next to it — skip any that already
   have one (already answered).
2. The arguments after `/niche-plan` are `<niche> <location>`, e.g.
   `/niche-plan fintech internships Bangalore` → niche = `"fintech internships"`,
   location = `"Bangalore"` (the location is normally the last word or two; use judgment if the
   niche itself contains multiple words). Among the still-pending requests, prefer the one whose
   `context.niche` and `context.location` fields match what was typed. If none match, or no
   arguments were given, use the single pending request, or the most recently created one
   (`createdAt`) if there are several.
3. Read that request file fully. Its `prompt` field contains the actual task instructions —
   follow them. It will ask for 3 to 5 realistic search queries for finding companies hiring in
   that niche/location.
4. Do not invent company names or facts — queries should be the kind of search string a human
   recruiter-researcher would actually type.
5. Write your answer to the exact path in the request's `responsePath` field (do not guess a
   different path), as JSON shaped exactly like:
   ```json
   {
     "jobId": "<same jobId as the request>",
     "data": { "queries": ["query one", "query two", "..."] }
   }
   ```
6. Leave the `.request.json` file alone — do not edit or delete it.
7. Tell the user, in one short sentence, that the response was written and the pipeline should
   pick it up automatically within a couple of seconds.
