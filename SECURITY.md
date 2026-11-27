# Security Policy

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report it privately using one of these two channels:

1. **GitHub private vulnerability reporting** — go to the
   [Security tab](https://github.com/gouravj25551-afk/FirstReach/security/advisories/new)
   of this repository and click "Report a vulnerability". This opens a private
   advisory visible only to the maintainer.
2. **Email** — if you'd rather not use GitHub, email the maintainer directly
   (see the GitHub profile at
   [gouravj25551-afk](https://github.com/gouravj25551-afk) for a contact
   address) with a subject line starting `SECURITY:`.

Please include:

- A description of the vulnerability and its potential impact.
- Steps to reproduce it (a minimal example is ideal).
- The version/commit you tested against.

## What counts as a security issue here

This is a local, single-user tool that reads credentials from a git-ignored
`.env` file and talks to Gmail/SMTP/Google Search/Anthropic on your behalf.
Security-relevant reports include (but aren't limited to):

- Anything that could leak `.env` contents, OAuth tokens, or SMTP credentials.
- Anything that could cause an email to be sent without explicit approval,
  bypass the daily send cap, or bypass an opt-out.
- Anything that could execute arbitrary code from fetched page content
  (the pipeline only ever reads and parses pages, never executes them).
- Dependency vulnerabilities in the supply chain (`package-lock.json`).

## Response

This project is maintained by a single person in their spare time. There is
no formal SLA, but reports will be acknowledged as soon as possible and a fix
or mitigation will be prioritized over other work.
