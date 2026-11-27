---
name: New data source request
about: Request support for a new job board, trust signal, or data source
title: '[Source] '
labels: enhancement, data-source
---

## Source

Name and URL of the site or API you'd like supported (e.g. a job board, a
company directory, a trust signal like DPIIT/YC).

## What kind of source is it?

- [ ] A role/job listing source (like Google Search or HN "Who is hiring")
- [ ] A trust signal (like website HTTPS, DPIIT, funding, YC presence)
- [ ] Other (describe below)

## Does it have a public API, or would this require scraping?

Describe what you've found. If scraping would be required, note whether
you've checked the site's `robots.txt` and what it allows.

## Terms of use

Have you checked the site's terms of service for anything that would prohibit
automated access? Link to what you found, if anything.

## Why this source

What gap does it fill that the existing sources (Google Search, HN, website
HTTPS check) don't cover?

---

Note: per [`CONTRIBUTING.md`](../../CONTRIBUTING.md) and
[`docs/ADDING_A_SOURCE.md`](../../docs/ADDING_A_SOURCE.md), any new source
added to this project must respect `robots.txt`, ship with recorded fixtures,
store `source_url` and `checked_at` for everything it reports, never guess
data, and document its terms-of-use status. A request that can't satisfy
those won't be implementable as-is.
