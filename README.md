# Working Pros Lead Helper V3.1

MV3 Chrome extension + relay server. Spots homeowner service-request
posts across **Facebook Groups, Craigslist, and Nextdoor** in **all of
New England (RI MA CT NH ME VT)**, scores fit/timing, badges
hot/standard, drafts a claim-checked reply with a minted per-person
link. **Human clicks Post / Join / Submit / Send — always.** Never
auto-posts, auto-joins, auto-messages, or auto-DMs. One reply per
thread. No-pitch groups get helpful-only drafts.

## Decisions in force (Dec 26, 2026)

- **Both approval gates removed.** Benji: full-flow system, pre-approved.
  Gabriel, via Courage: gate **"Full go — no conditions, like Benny"**;
  market **"All of New England now"** (`#hs-hot-leads` = all six states).
  `/link-mint` is unlocked; `outreachApproved` remains only as a local
  kill-switch in Options.
- **No webhook rotation.** The Discord webhook is imported at setup
  (Options → "Import webhook into relay"), stored server-side in the
  relay, and cleared from the extension. It is never hardcoded and
  never in the zip.
- **Link-maker key never in the extension.** Server-side only (`relay/`).
- **Standing product rules unchanged:** bot never posts for anyone (a
  person posts themselves); no lead names/emails/phones into Meta ads,
  anonymized/map-only; money/accounts/personal info out.
- **Structured-only egress, fail-closed scrubber** (extension + relay
  re-check). Raw text, permalink, and names stay local. Map-only found
  leads; personal info only after WorkinPros post + consent.

## What's new in 3.1.0

1. **Relay + per-install token** (`relay/server.mjs`, Node stdlib, env
   config only): extension authenticates with a token generated at
   setup; relay forwards structured leads to Discord, auto-creates
   `#<state>-leads` channels when a new state appears (bot token
   permitting), and proxies link-minting so Gabriel's key stays
   server-side.
2. **Source switcher**: Facebook / Craigslist / Nextdoor modes
   (Options), per-source capture flows and permalink rules.
3. **Three radars, human-operated**: Lead Radar (homeowner posts),
   Reply Radar (draft + minted link, human clicks Post), Pro Radar
   (public business ads only).
4. **`/link-mint` unlocked** through the relay (exact service name;
   key server-side only).
5. **Group discovery + join-answer bank** across all six NE states:
   candidate search terms per town, honest location-based join-answer
   prefill from the operator's own town/state, human submits, 8/day cap
   (25 ceiling). No auto-join, no auto-submission.
6. **All-New-England routing**: state detection RI/MA/CT/NH/ME/VT;
   every lead → `#v2-intake`, NE lead → `#<state>-leads`, hot NE lead →
   `#hs-hot-leads`.
7. **Intake contracts** for Craigslist email alerts and Nextdoor
   digests feeding the same pipeline (`docs/intake-contracts.md`,
   relay endpoints `/intake/craigslist-email`, `/intake/nextdoor-digest`).

Kept intact from 3.0: 120 services / 15 canonical trades, fit/timing
scorer, fail-closed scrubber, PII map-only rules, auth-wall pause
(never click through checkpoints), bare-group-URL and temperature
boundary bug fixes.

## Install (developer mode)

1. Unzip `working-pros-extension-v3.1.zip`.
2. `chrome://extensions` → Developer mode → Load unpacked → select folder.
3. Run the relay (see `relay/README.md`) with `INSTALL_TOKENS` set.
4. Options: set Relay URL, generate the install token (add it to the
   relay's `INSTALL_TOKENS`), paste the Discord webhook once and click
   "Import webhook into relay", set your own town/state, pick a source
   mode. Leave the relay empty for local-only mode.
5. Open a Facebook group / Craigslist search / Nextdoor feed; badges
   appear on scored posts. Click a badge, review/edit the draft, mint
   the link, insert, then click Post yourself.

## Config

Settable in Options and from relay `GET /config`. Precedence:
Options > remote > defaults (`config/defaults.json`). Remote config can
never set URLs, tokens, or the outreach kill-switch.

## Architecture

- `lib/` pure modules (scoring, scrubber, url, temperature, config,
  drafts, egress, discovery, geo, sources, radars, relay) — same code
  in browser and node tests.
- `content/` source-aware incremental MutationObserver (added nodes
  only), idle-slice queue, per-source auth-wall pause, claim-blocked
  insert, mint-link panel action.
- `background/` IndexedDB timestamped seen-log (every evaluated post),
  persisted egress queue with batching + backoff (429 `retry_after`
  honored), relay delivery with install-token auth, link-mint and
  webhook-import message handlers.
- `data/services.json` 120 services under the 15 canonical trades.
- `relay/server.mjs` relay: `/relay/leads`, `/link-mint`,
  `/relay/config/webhook`, `/intake/*`, `/config`, `/health`.
  Secrets via env only. `backend/` is the legacy bridge, superseded.
- Discord card = `#v2-intake` structured format (WP-ID, trade, area,
  tier, age/temp, source, score version). No snippet, no permalink.

## Tests

`node --test tests/v3.test.mjs tests/v31.test.mjs` — scoring tiers/boundaries, gates, per-claim
checks, scrubber canaries, URL/temperature bug fixes, config rules,
catalog, geo/routing all-six-states, source permalinks, relay payload
+ server behavior (auth fail-closed, routing, mint proxy, webhook
import, intake lanes), radars, join-answer honesty.

## Risks / unverified

Facebook/Nextdoor terms bar automated data collection; every lane is
human-operated and cuttable. Content-script selectors are best-effort
until verified against live Facebook/Craigslist/Nextdoor markup — a
live Chrome test is still owed. Relay channel auto-create needs a
Discord bot token + guild ID; without one, state leads still land in
`#v2-intake` and the response reports the pending channel.
