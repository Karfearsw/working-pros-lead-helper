# Working Pros Relay

Minimal Node (stdlib-only) relay between the Lead Helper extension and
Discord / the link-maker. **Zero secrets in this repo** — everything is
environment variables on the server.

Dec 26, 2026 decisions baked in: both approval gates removed (Benji +
Gabriel "Full go — no conditions"), market = all of New England
(RI MA CT NH ME VT), `#hs-hot-leads` covers all six states. Standing
rules unchanged: the bot never posts for anyone (a person clicks Post),
no lead names/emails/phones into Meta ads, anonymized/map-only leads.

## Run

```sh
INSTALL_TOKENS=wp3_<token-from-extension-options> \
DISCORD_WEBHOOK_INTAKE=<webhook-url> \
DISCORD_WEBHOOK_HOT=<webhook-url> \
LINK_MAKER_KEY=<gabriel-key> \
node relay/server.mjs
```

## Environment

| Var | Purpose |
|---|---|
| `PORT` | Listen port (default 8787) |
| `INSTALL_TOKENS` | Comma-separated per-install tokens from extension Options. Required — authed endpoints fail closed without it. |
| `DISCORD_WEBHOOK_INTAKE` | Webhook for `#v2-intake` |
| `DISCORD_WEBHOOK_HOT` | Webhook for `#hs-hot-leads` |
| `DISCORD_WEBHOOK_<ST>` | Optional per-state webhook (`_RI _MA _CT _NH _ME _VT`) |
| `DISCORD_BOT_TOKEN` + `DISCORD_GUILD_ID` | Optional; enables auto-creating `#<state>-leads` channels (+ webhook) the first time a new state appears |
| `LINK_MAKER_KEY` | Gabriel's link-maker key. Server-side only, never in the extension. |
| `LINK_MAKER_URL` | Default `https://www.workinpros.com/api/link-drafts` |
| `RELAY_DATA_PATH` | JSON state file: imported webhooks + auto-created channels (server-side only, gitignore it) |
| `LEDGER_PATH` | Append-only JSONL lead ledger |
| `OUTREACH_DISABLED` | `true` = kill-switch for `/link-mint` only |

## Endpoints

| Route | Auth | What |
|---|---|---|
| `GET /health` | — | Liveness + market states |
| `GET /config` | — | Remote config (extension filters keys; can never set URLs/tokens) |
| `POST /relay/leads` | install token | Structured lead record → scrub re-check → route to `#v2-intake` + `#<state>-leads` (+ `#hs-hot-leads` if hot NE) → ledger |
| `POST /link-mint` | install token | `{service, budget?}` → proxies to link-maker with server-side key |
| `POST /relay/config/webhook` | install token | Setup import: `{webhookUrl, channel}` stored in relay state file, cleared from the extension |
| `POST /intake/craigslist-email` | install token | Craigslist email-alert lane (see `docs/intake-contracts.md`) |
| `POST /intake/nextdoor-digest` | install token | Nextdoor digest lane, batch `{records:[…]}` (see `docs/intake-contracts.md`) |

## Routing contract

Every lead → `#v2-intake`. NE lead → also `#<state>-leads`. Hot NE lead →
also `#hs-hot-leads` (all six states). Non-NE lead → also
`#nationwide-leads`. When a state channel has no webhook and a bot token
is configured, the relay creates the channel and its webhook on first
use and persists them in `RELAY_DATA_PATH`; without a bot token the lead
still lands in `#v2-intake` and the response reports `channelSetup.pending`.

## Webhook handling

No rotation required by this design: the operator pastes the existing
webhook once in extension Options → "Import webhook into relay" → it is
stored server-side and cleared from the extension. It never appears in
source, the zip, or this repo.
