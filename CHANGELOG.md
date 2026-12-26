# Changelog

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
