# Intake contracts — Craigslist email alerts + Nextdoor digests

Both lanes feed the **same pipeline** as extension-captured leads:
relay scrub re-check (allowlist, fail-closed) → routing
(`#v2-intake` + `#<state>-leads` + `#hs-hot-leads` if hot) → ledger.
Market: all of New England (RI MA CT NH ME VT). Found leads stay
map-only: no names, emails, or phones in any payload, ever.

Auth for both: `Authorization: Bearer <per-install token>` (same token
family as the extension; issue a separate token per lane in
`INSTALL_TOKENS`).

## Shared lead record

```json
{
  "wpId": "WP-1A2B3C4D5E",
  "trade": "Plumbing",
  "subneed": "Drain cleaning",
  "tier": "hot",
  "fit": 40, "timing": 42, "total": 82,
  "town": "Hartford", "state": "CT",
  "ageBucket": "0-6h", "temperature": "hot",
  "sourceCategory": "craigslist-email",
  "scoreVersion": "v3.1-proposal-1",
  "consentState": "none",
  "action": "captured",
  "firstSeenAt": "2026-12-26T05:00:00Z"
}
```

Required: `wpId`, `trade` (one of the 15 canonical trades). Anything
outside the allowlist (raw text, permalinks, names, emails, phones) is
dropped server-side and reported in the response `dropped` list — send
structured fields only. Scoring happens upstream (sweep/digest parser
uses the same fit/timing rules); the relay never re-scores.

## Craigslist email alerts → `POST /intake/craigslist-email`

Craigslist saved-search email alerts land in an operator mailbox; a
forwarder/parser (operator-run) extracts structured fields and posts:

```json
{ "record": { "...shared lead record...", "sourceCategory": "craigslist-email" } }
```

Response `201`: `{ ok, wpId, channels, deliveries, channelSetup, dropped }`.
New-state leads trigger relay-side `#<state>-leads` auto-create when a
Discord bot token is configured (see `relay/README.md`).

All-NE Craigslist footprint (site slug → state): boston/worcester/
southcoast/capecod/westernmass → MA, providence → RI,
hartford/newhaven/fairfield/newlondon → CT, newhampshire → NH,
maine/portland → ME, vermont/burlington → VT.

## Nextdoor digests → `POST /intake/nextdoor-digest`

Nextdoor digest emails (or a verified resident's manual export) are
parsed into a batch (max 50 per call):

```json
{ "records": [ { "...shared lead record...", "sourceCategory": "nextdoor-digest" } ] }
```

Response `201`: `{ ok, count, results: [ per-record results ] }`.
Nextdoor requires a verified resident per neighborhood; digests only
cover neighborhoods that resident belongs to. No automated Nextdoor
scraping — digest/manual lanes only.

## Failure behavior

- `401` — missing/unknown install token (fail-closed).
- `400` — record missing `wpId`/`trade`; PII-shaped fields are dropped,
  not rejected wholesale, and listed in `dropped`.
- Channel without a configured webhook: lead still lands in
  `#v2-intake`; `deliveries[]` reports `no_webhook_configured` per
  channel and `channelSetup.pending` explains auto-create status.
