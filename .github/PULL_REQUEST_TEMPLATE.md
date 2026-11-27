## What this changes

A short description of the change and why.

## Checklist

- [ ] `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check` all pass locally
- [ ] No `.env`, `profile.md`, database files, or `node_modules` are included in this diff
- [ ] No real API keys, OAuth tokens, SMTP credentials, or real company/contact data were added, including in example files and fixtures
- [ ] This PR does not change pipeline behavior (if it does, say so explicitly below and explain why)
- [ ] README/CONTRIBUTING/docs were updated if this changes setup, configuration, or user-facing behavior

### If this adds a new data source or trust signal

- [ ] Respects `robots.txt`
- [ ] Ships with recorded fixtures (no live network calls in tests)
- [ ] Stores `source_url` and `checked_at` for everything it reports
- [ ] Never guesses or invents data — missing information is reported as unknown, not as a negative result
- [ ] Documents its terms-of-use status (see `docs/ADDING_A_SOURCE.md`)

## How this was tested

Describe the tests you added/ran, or the manual steps you took.
