---
name: niche-extract
description: Answer the niche-outreach pipeline's "extract" stage by reading pending fetched pages in .queue/extract/ and writing structured role JSON back. Explicit use only — invoke as /niche-extract.
disable-model-invocation: true
allowed-tools: Read, Write, Glob
---

The niche-outreach pipeline has already fetched and cleaned a batch of candidate web pages
(robots.txt respected, blocked job boards never fetched) and is waiting for you to pull job-role
data out of them, instead of calling an API.

**Steps:**

1. List `.queue/extract/*.request.json`. Skip any that already have a sibling
   `<jobId>.response.json`. If more than one is pending, process the most recently created one
   (`createdAt`) — one run at a time.
2. Read that request file. Its `context.pages` field is an array of `{ url, title, text }` — the
   already-fetched text of each candidate page. Its `prompt` field has the exact extraction
   instructions; follow them.
3. For each page, look only for hiring information that is **explicitly and literally present**
   in that page's `text`: company name, job title, role location, the apply link, and date
   posted if stated. If a page has no role information, contribute nothing for it — do not force
   a match. Never invent, guess, or infer a company name, title, or apply link that isn't
   actually written on the page.
4. Every item you emit MUST set `source_url` to exactly the `url` of the page it came from, and
   MUST have a real `apply_url` found on that same page. If a page describes a role but gives no
   clear apply link, skip that role entirely rather than guessing one (e.g. don't default to the
   page's own URL as the apply link unless the page explicitly says to apply there).
5. Write your answer to the request's `responsePath`, as JSON shaped exactly like:
   ```json
   {
     "jobId": "<same jobId as the request>",
     "data": [
       {
         "company": "...",
         "title": "...",
         "location": "...",
         "apply_url": "...",
         "date_posted": "...",
         "source_url": "..."
       }
     ]
   }
   ```
   `data` is a flat array across all pages in this batch — it can be an empty array `[]` if
   nothing qualified.
6. Leave the `.request.json` file alone.
7. Tell the user, in one short sentence, how many roles you found and from how many pages.
