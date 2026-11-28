# Runbook: manual setup steps

A checklist for every step in niche-outreach that only you can do — API
keys, OAuth, the first real send. Each item has the exact command or click,
what you should see, and how to confirm it actually worked. Skip anything
you don't need yet (e.g. you don't need Gmail OAuth if you're using SMTP).

## 1. API keys

- [ ] **AI provider.** Decide `claude-code` (free, needs you present to
      answer each run) or `anthropic` (unattended, costs tokens).
  - Command: in `.env`, set `AI_PROVIDER=claude-code` (no key needed) or
    `AI_PROVIDER=anthropic` plus `AI_API_KEY=sk-ant-...`.
  - Expected result: `npm run dev` starts with no config error.
  - How to tell it worked: run one search. On `claude-code`, a file appears
    at `.queue/plan/plan-<uuid>.request.json` and the request hangs until
    you answer it (see README "First run"). On `anthropic`, the request
    completes on its own and the server prints a token/cost line.

- [ ] **Google Programmable Search key** (optional — adds a second search
      channel and the funding trust signal).
  - Command: get a key + search engine ID from
    [Google Programmable Search](https://programmablesearchengine.google.com/),
    set `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_ENGINE_ID` in `.env`.
  - Expected result: no error on startup (this key is optional and skipped
    silently if absent).
  - How to tell it worked: run a search and check `/runs.html` — the run
    detail should show results with `source: google` in addition to `hn`.

- [ ] **Hunter / Apollo keys** (optional — contact finders).
  - Command: set `HUNTER_API_KEY` and/or `APOLLO_API_KEY` in `.env`.
  - Expected result: no error on startup.
  - How to tell it worked: open a company card on the search page, click
    **Find contacts**. `GET /api/companies/:id/contacts` (or the card
    itself) should show `status: found` / `not_found` per provider instead
    of `skipped_no_key`.

## 2. Gmail OAuth (skip if using SMTP)

- [ ] Create or reuse a project in
      [Google Cloud Console](https://console.cloud.google.com).
  - Expected result: a project you can select in the top bar.
- [ ] **APIs & Services → Library** — enable the **Gmail API**.
  - How to tell it worked: the API's page shows a **Manage** button instead
    of **Enable**.
- [ ] **APIs & Services → OAuth consent screen** — choose **External**, fill
      required fields, add your own Gmail address under **Test users**.
  - How to tell it worked: your address is listed under Test users (the app
    stays "Testing" status, which is fine — you don't need to publish it).
- [ ] **APIs & Services → Credentials → Create Credentials → OAuth client
      ID**, type **Desktop app**.
  - Command: copy the client ID and secret into `.env` as `GMAIL_CLIENT_ID`
    / `GMAIL_CLIENT_SECRET`.
  - How to tell it worked: the credential appears in the Credentials list.
- [ ] Get a refresh token via
      [OAuth 2.0 Playground](https://developers.google.com/oauthplayground):
      gear icon → check "Use your own OAuth credentials" → paste
      ID/secret → request scopes `gmail.send` and `gmail.readonly` →
      authorize → exchange for tokens.
  - Command: copy the **refresh token** into `.env` as
    `GMAIL_REFRESH_TOKEN`; set `GMAIL_REDIRECT_URI` to
    `https://developers.google.com/oauthplayground`.
  - How to tell it worked: the Playground's step 2 shows a non-empty
    `refresh_token` field.
- [ ] Set `SEND_PROVIDER=gmail` and `SENDER_EMAIL` to that same Gmail
      address.
  - How to tell it worked: run `npm run doctor` — it should report the
    Gmail credentials as present and (if `DRY_RUN=false`) able to
    authenticate.

## 3. SMTP (skip if using Gmail)

- [ ] If your provider supports 2FA, create an **app password** for this
      tool specifically (don't use your real account password).
  - How to tell it worked: the provider shows the app password exactly
    once — save it immediately, you can't view it again.
- [ ] Set `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS / 465 implicit TLS),
      `SMTP_USER`, `SMTP_PASS` in `.env`.
- [ ] Set `SEND_PROVIDER=smtp` and `SENDER_EMAIL` to the same address as
      `SMTP_USER`.
  - How to tell it worked: run `npm run doctor` — it should report SMTP
    credentials present. Reply detection on this path is manual (no inbox
    API) — you'll click "Mark replied" yourself later.

## 4. Flip `DRY_RUN`

- [ ] Leave `DRY_RUN=true` until every other step here is checked off and
      you've reviewed at least one real draft end to end.
  - Expected result while `true`: clicking through to send prints the
    composed email (subject, body, footer) to the console — nothing
    leaves your machine, no SMTP/Gmail call is made.
  - How to tell it worked: check the console output right after a send
    attempt — you should see the full rendered email, not a "sent"
    confirmation.
- [ ] When ready, set `DRY_RUN=false` in `.env` and restart `npm run dev`.
  - How to tell it worked: `npm run doctor` shows `DRY_RUN: false`, and the
    send UI/CLI no longer labels the action "(dry run)".

## 5. First real test send

- [ ] Before sending to a real company, approve exactly **one** draft
      addressed to yourself (use your own email as the recipient) to see
      the whole flow once.
  - Command: on `/approvals.html`, set **Recipient email** to your own
    address, click **Save recipient**, then **Approve**.
  - Expected result: the draft's status changes to `approved`.
- [ ] Click **Preview send batch**, confirm the one draft is listed, then
      **Confirm & send 1** (or run `npm run send` and answer `yes`).
  - Expected result: a short delay (the randomized 30–60s per-email gap
    applies per send, not before the first one), then a success response.
  - How to tell it worked: the draft's status becomes `sent`, `/tracker.html`
    shows a `SENT` timestamp for that row, and the email actually arrives
    in your own inbox with the required footer (your name, contact line,
    opt-out notice).
- [ ] Reply to that email from your own inbox.
  - How to tell it worked (Gmail only): within a few minutes of the next
    reply-check cycle, the draft's `repliedAt` is set and any pending
    follow-up for that company is cancelled. On SMTP, click **Mark
    replied** yourself on the tracker page — this only ever happens
    manually on that path.

## 6. DPIIT / Startup India

There's no scrape-free public API for this, so it's a manual check every
time, by design — not something to "set up" once.

- [ ] On a company card, click **Open DPIIT**.
  - Expected result: opens startupindia.gov.in's search, pre-filled or not
    depending on what the link carries — you search for the company
    yourself.
  - How to tell it worked: you can personally confirm or refute DPIIT
    recognition; there's nothing to automate here, and the trust score
    correctly shows this signal as `manual_check` either way.

## 7. YC seed list

- [ ] Copy `yc-seed.example.csv` to `yc-seed.csv` (git-ignored) and fill in
      real companies you already know are YC-backed — columns `name`,
      `website`, `yc_page_url`. (`yc-seed.json` with the equivalent fields
      works too.)
  - Command: `cp yc-seed.example.csv yc-seed.csv`, then edit it.
- [ ] Load it.
  - Command: `npm run load-yc-seed -- yc-seed.csv` (or set `YC_SEED_PATH` in
    `.env` and run `npm run load-yc-seed` with no argument).
  - Expected result: a summary line printed to the console — how many rows
    were inserted/updated.
  - How to tell it worked: on the search page, expand **Browse stored
    companies & filters**, set **Source** to `yc-seed`, click **Apply
    filters** — every company you listed should appear (as "No roles yet"
    if the pipeline hasn't separately found a real role for them), and
    their trust card's YC-presence signal should read `found` instead of
    `unknown`.
