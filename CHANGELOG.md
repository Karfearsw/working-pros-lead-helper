# Changelog

## 3.6.2 — 2026-12-26
Directory display limit raised 40 → 200: the 80-group seed (plus operator-found
groups) now shows in full; note reads "X of Y groups shown" with the real total.

## 3.6.1 — 2026-12-26
Hotfix: Chrome rejected the 3.6.0 manifest ("Too many shortcuts
specified for 'commands': The maximum is 4"). Only 4 commands carry
suggested_key now (Alt+L/N/G/S); add-group and copy-draft remain
bindable at chrome://extensions/shortcuts, in-page Alt+D/Alt+C
unchanged. Manifest validation test added.

## 3.6.0 — 2026-12-26
Group discovery directory + hotkeys (Benji: each bot/user finds
groups, all merge into one big directory ranked by leads; hotkeys so
the extension works even when its UI isn't visible).
- Group directory (popup tab): searchable/sortable, town/state,
  member count, screened/qualified, yield score, status
  (joined/pending/not-joined/unknown), source. Seeded with 80 watcher
  groups + historical yield (marked seed). Live per-group yield
  tracking from screening (counts only, no poster PII).
- Discovery: "Find groups" opens FB group search for lookalike
  patterns ([Town] Residents/Discussion/Neighbors/Community);
  "+ Add group to directory" button + Alt+D capture the group you're
  standing in (slug/name/town/state/members/status).
- "Join this group" opens the group page in a new tab — human clicks
  Join and answers questions (join-answer bank suggestions shown).
  Never auto-joins/posts/messages.
- Cloud-ready sync: export/import JSON + relay sync client
  (POST/GET /relay/registry, per-install token, whitelist payload —
  group metadata + anonymized counts only). Relay endpoint merges
  server-side (counts max, no double-count). Fully local until relay
  URL+token configured.
- Hotkeys: Chrome commands + in-page Alt+L panel, Alt+N next lead,
  Alt+G directory, Alt+S scan now, Alt+D add group, Alt+C copy draft.
  Remappable at chrome://extensions/shortcuts; never fire while
  typing; toast confirms each action.
- v3.5-test improvements: content-script heartbeat in popup (alive/
  source/group/badges/session counts — proves injection), resettable
  session counters. Scorer thresholds untouched (live debug owed).
- Tests: v3.6 suite. 78/78 pass.
## 3.5.0 — 2026-12-26
Live-diagnosis fix. v3.4 fixtures passed but live in Benji's Chrome
after reload: zero badges across eastbayri / somerville.ma.community
/ WalthamResidents (~80 posts), same near-misses not badging.
Simulated live extraction found the gaps (catalog load was NOT the
cause — web_accessible_resources already declared data/services.json,
and legacy keywords badge with catalog null):
- Message-node extraction first (data-ad-preview /
  data-ad-comet-preview / post_message); fallback strips nested
  comment articles, composer, buttons. Whole-article text dragged in
  comments whose other-trade mentions fired multi_trade (and pro
  comments could fire reject_pattern) on real leads.
- Permalink demoted from badge gate to egress gate: spotting a lead
  in-feed no longer requires a permalink the article may not expose;
  a bare group URL is still never logged to Discord. multi_permalinks
  URLs canonicalize to /posts/<id>/.
- Timestamp-link-first age extraction; absolute FB aria-labels
  ("December 26, 2026 at 5:00 AM") parse; comment ages never picked.
  NaN age was dropping totals under the standard threshold.
- Badge re-assert registry: FB React re-renders wipe foreign nodes
  inserted into articles; qualified badges now re-inject if removed.
  Seen set is text-hash based, so "See more" expansion re-scores.
- Auth-wall pause resets when the wall is gone (was permanent).
- Debug surface: popup shows last screened post (tier/score/trade/
  gate/age/permalink/text source), outcome histogram, and catalog
  load status — anonymized, no names or text.
- Tests: new v3.5 live-extraction suite. 69/69 pass. Guardrails
  unchanged: no auto-post/join/message, scrubber/PII, mint exact-name
  + 0.6 floor, one-reply, auth-wall pause.

## 3.4.0 — 2026-12-26
Benji approved: "Tune the scorer — badge real service posts." Live
evidence from his Chrome (v3.2.0): Screened 203 / Qualified 0, ~90
posts across WalthamResidents / eastbayri / somerville.ma.community /
swampscottnest, zero badges — "looking for a roof guy", leaking water
heater, siding repair, storm-damaged wall ASAP all skipped. Root
causes: in-feed fit capped ~24 (location 0 without in-text town,
demand/source defaults), FB age labels ("2 hrs") unparsed.
- Group town/state context counts as location (geo.groupContext parses
  group slug/name; in-text town still wins; CL host state and operator
  home town/state are fallbacks). locationConfidence populated.
- Demand derives from catalog match strength when routing data is not
  supplied; source yield populated per source (FB 6 / CL 7 / ND 6).
- Intent covers real homeowner phrasing ("help fixing", "who do you
  recommend", "anyone know"); a described home problem next to a real
  trade match counts as intent-adjacent. Gates unchanged in spirit:
  salon/tutor (no canonical trade), website-offer (reject pattern),
  and pro ads (no hiring intent → Pro Radar only) never badge as
  homeowner leads. Pro badge now requires an actual trade.
- Age parser handles FB labels: "2 hrs", "5h", "45m", "Yesterday",
  "Just now" (scoring.parseAgeHours).
- Catalog keywords added from live misses: "roof guy", "tree limbs",
  "fallen tree", "basement pipes", "loose siding", etc.
- Fixture results (before → after): roof guy 38 skip → 73 standard;
  water heater 51 skip → 80 hot; siding 38 skip → 69 standard;
  storm wall 65 standard → 81 hot; basement pipes 38 skip → 68
  standard; tree limbs gated → 67 standard; salon/tutor/website/
  pro-ad still skip/pro.
- Tests: new v3.4 live-fixture suite. 59/59 pass. Guardrails
  unchanged: no auto-post/join/message, scrubber/PII, mint exact-name
  + 0.6 floor, one-reply, auth-wall pause.

## 3.3.0 — 2026-12-26
Benji directive: "can we clean up the ui for the extension and ad some
images and icon". UI cleanup pass only — behavior, guardrails, mint
exact-name + confidence floor, scrubber/PII rules unchanged.
- One brand token system across popup, options, and injected panel:
  Karfear Lab orange on dark navy (from the real logo/icon), light +
  dark (prefers-color-scheme) readable on every surface.
- Popup: branded header with icon + All-NE badge, stat cards
  (Screened/Qualified/Egress queued), source/relay status row with
  status dot, auth-wall alert state.
- Options: Karfear Lab logo banner header, section cards
  (Detection / Relay / Operator) with icon chips, labeled fields,
  focus states. Every field id and options.js behavior unchanged.
- Panel/badges: dark branded header with inline SVG house-search mark,
  hot (red) / standard (amber) / pro (navy+orange) / replied (green)
  badge states, styled service picker + mint note + claim warnings
  (previously unstyled), sticky header.
- Icons: full set 16/32/48/128 (32 added, derived from the real
  128px icon); action.default_icon declared. Brand logo shipped at
  images/karfear-lab-logo.png. No external image loads anywhere.
- Tests: new v3.3 UI-structure suite. 46/46 pass.

## 3.2.0 — 2026-12-26
Benji directive: "Anything that we don't have, add all of it. Add all
of the missing services to it, so we'll have a more extensive search,
looking more for posts."
- Catalog expanded to all 106 canonical WorkinPros services by exact
  name: 85 exact entries added (72 wholly missing — moving/shipping/
  storage, appraisal/architectural/engineering, staging/photography/
  security/automation, etc. — plus 13 near-duplicate targets as exact
  entries). 205 total entries with the existing 120 candidates kept
  and their mapping intact (21 exact / 16 near-duplicate-approved /
  81 broad-category / 2 unmapped). Mintable coverage 106/106 exact.
- Homeowner post-language keywords per service; new `lib/catalog.js`
  matcher (confidence floor 0.6, human picker override logged,
  unmapped = no mint logged never guessed). Scoring consumes catalog
  matches; content script loads the catalog and shows a service
  picker; mint sends the exact canonical name (was: trade name);
  service worker re-validates exact name against the catalog
  fail-closed before calling the relay.
- Taxonomy: 15 original canonical trades + 5 added buckets (Moving &
  Storage; Construction & Remodeling; Design, Inspection &
  Professional; Restoration & Environmental; Home Systems & Security).
- service-mapping updated to v1.3. Tests: new v3.2 suite (106/106
  coverage, keyword matching, mint exactness, confidence floor).

## 3.1.0 — 2026-12-26
Decisions (Benji + Gabriel, Dec 26): both approval gates removed —
Gabriel via Courage: "Full go — no conditions, like Benny"; market
"All of New England now" (RI MA CT NH ME VT, #hs-hot-leads = all six).
No webhook rotation: webhook imported at setup into relay storage,
never hardcoded, never in the zip. Standing rules unchanged: bot never
posts for anyone, no lead PII into Meta, anonymized/map-only.
- Relay server (`relay/`, Node stdlib, env-only secrets): per-install
  token auth (fail-closed), structured-lead forwarding to Discord,
  `#<state>-leads` channel auto-create on first new-state lead (bot
  token permitting), link-mint proxy (Gabriel's key server-side only),
  webhook setup-import endpoint, Craigslist-email + Nextdoor-digest
  intake endpoints feeding the same pipeline.
- Source switcher: Facebook / Craigslist / Nextdoor modes with
  per-source capture flows, permalink rules, auth-wall pause.
- Three radars, human-operated: Lead (homeowner posts), Reply (draft +
  minted per-person link, human clicks Post, never auto-post/DM), Pro
  (public business ads only).
- /link-mint unlocked (extension panel button + relay proxy);
  outreachApproved is now only a local kill-switch, default on.
- Group discovery across all six NE states (candidate search terms per
  town) + honest join-answer prefill from operator's own town/state;
  human submits, 8/day cap / 25 ceiling. No auto-join/auto-submit.
- All-New-England geo: town/state detection, routing contract
  (#v2-intake + #<state>-leads + #hs-hot-leads when hot).
- Intake contracts documented (`docs/intake-contracts.md`).
- Kept intact: 120 services / 15 trades, fit/timing scorer,
  fail-closed scrubber (+ relay re-check), PII map-only, auth-wall
  pause, bare-group-URL + temperature boundary fixes.
- Legacy `backend/` bridge: link-mint gate removed (kill-switch env
  only); relay supersedes it.
- Tests: v3 suite updated for gate removal + new v3.1 suite (geo,
  sources, relay client + server, radars, discovery honesty).

## 3.0.0 — 2026-12-25
- New V3 folder built from V2 source; V2 original untouched.
- SECURITY: hardcoded Discord webhook default removed entirely (was in 3 V2
  files). Empty default, per-install Options, `storage.local` only.
  ACTION STILL OWED: rotate/delete the old webhook in Discord.
- Fit/timing scorer (v3.1 proposal, versioned): hot = total≥75 + fit≥30 +
  timing≥35 + gates; canonical 15 trades; hard gates (intent, reject
  self-promo/funnel/commercial/job-seeker, stale >48h, permalink required,
  multi-trade).
- Structured-only egress + fail-closed scrubber with canary tests. Raw
  snippet/permalink/name egress removed.
- Per-claim draft checker (fixes hunter_v3 one-verified-clears-all bug);
  matching-service drafts, no invented first-person claims; insert blocked
  on unverified claims.
- Incremental observer + idle-slice queue; 5s polling scan removed;
  auth-wall detector pauses FB lane.
- IndexedDB timestamped seen-log for every evaluated post (December
  denominator hole fix); persisted egress queue, batching, 429 backoff.
- Services catalog: 120 services / 15 canonical trades (`data/services.json`).
- Remote config (schema + defaults), Options-settable config; remote cannot
  set URLs or outreach gate.
- Reply/Pro Radar queue logic, group discovery ranking (80/20), join-answer
  bank; human submits Join/Post/Submit. Join cap 8/day default, 25 ceiling.
- Reference backend: bridge, config endpoint, ledger, link-maker proxy
  (server-side key, gate-closed by default).
- Bug fixes: bare-group-URL permalink, temperature 7/14/21-day boundaries.
- Narrowed host permissions; brand images stripped from bundle.
- Tests: 21 node tests, all passing at build.
