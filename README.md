# Working Pros Lead Helper V3

MV3 Chrome extension. Spots homeowner service-request posts in Facebook
groups, scores fit/timing, badges hot/standard, drafts a claim-checked reply.
**Human clicks Post / Join / Submit — always.** Never auto-posts, auto-joins,
or auto-messages. One reply per thread. No-pitch groups get helpful-only drafts.

## Standing rules (override any spec summary)
- **Benji + Gabriel approval gate remains:** no links, no outreach until both
  say go. `outreachApproved` defaults false; backend `/link-mint` 403s until
  `OUTREACH_APPROVED=true` server-side.
- **No webhook in the zip.** Discord webhook is empty by default, per-install
  in Options, stored in `chrome.storage.local` only. Rotate the old V2 webhook
  in Discord — it shipped hardcoded in V2.
- **Link-maker key never in the extension.** Server-side only (`backend/`).
- **Structured-only egress, fail-closed scrubber.** Raw text, permalink, and
  names stay local. Anything leaving the browser passes an allowlist scrubber;
  PII-pattern matches drop the field, never send.
- Map-only found leads. Personal info only after WorkinPros post + consent.

## Install (developer mode)
1. Unzip `working-pros-extension-v3.zip`.
2. `chrome://extensions` → Developer mode → Load unpacked → select folder.
3. Options: optionally set backend bridge URL and/or Discord webhook
   (host permission is requested from the Save click). Leave both empty for
   local-only mode.
4. Open a Facebook group; badges appear on scored posts. Click a badge,
   review/edit the draft, insert, then click Facebook's Post yourself.

## Config
Settable in Options and from backend `GET /config`
(`config/remote-config.schema.json`). Precedence: Options > remote > defaults
(`config/defaults.json`). Remote config can never set URLs or the outreach gate.

## Architecture
- `lib/` pure modules (scoring, scrubber, url, temperature, config, drafts,
  egress, discovery) — same code in browser and node tests.
- `content/` incremental MutationObserver (added nodes only), idle-slice
  queue, auth-wall pause, claim-blocked insert.
- `background/` IndexedDB timestamped seen-log (every evaluated post:
  screened/qualified/junk separable by date), persisted egress queue with
  batching + backoff (Discord 429 `retry_after` honored), alarms flush/config.
- `data/services.json` 120 services under the 15 canonical trades.
- `backend/server.mjs` reference bridge: `/config`, `/bridge/leads` (ledger
  JSONL), `/link-mint` proxy (gate-closed by default). Secrets via env only.
- Discord card = #v2-intake structured format (WP-ID, trade, area, tier,
  age/temp, source, score version). No snippet, no permalink.

## Bug fixes
- **Bare-group-URL:** bare `/groups/<id>` is never a permalink; no permalink
  = gate fail, never logged as a lead.
- **Temperature boundary:** exactly 7/14/21 days land in the warmer band
  (inclusive upper bounds).

## Tests
`node --test tests/v3.test.mjs` — scoring tiers/boundaries, gates, per-claim
checks, scrubber canaries, URL/temperature bug fixes, config gate, catalog.

## Risks
Facebook's terms bar automated data collection; the FB lane is cuttable at
any time (Dec 21–24 wall). Human-present, human-posts design is the
mitigation; Craigslist lane stays primary. DOM selectors will churn — popup
stats + "0 posts detected" is the loud-failure signal. Join cap default
8/day (cautious 5–10 guidance, 25 ceiling; FB publishes no daily limit,
6,000-group profile cap documented).
