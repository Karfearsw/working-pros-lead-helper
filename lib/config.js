/* Config: settable in Options AND from relay remote-config.
   Precedence: local Options override > remote config > defaults.
   NO secrets in defaults. Webhook + link-maker key NEVER here — they live
   server-side in the relay. The per-install token is generated at setup
   and stored in chrome.storage.local only.
   Dec 26, 2026: Benji + Gabriel removed both approval gates ("Full go —
   no conditions"); outreachApproved defaults true and remains only as a
   local kill-switch. Remote config can never set URLs, tokens, or it. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DEFAULT_CONFIG = {
    configVersion: 4,
    detectionEnabled: true,
    relayUrl: '',              // e.g. https://relay.example.com (operator sets)
    installToken: '',          // per-install, generated at setup, local only
    backendUrl: '',            // legacy bridge URL (relay supersedes)
    discordWebhookUrl: '',     // setup-import staging only; sent to relay, then cleared
    outreachApproved: true,    // gates removed Dec 26, 2026; local kill-switch only
    sourceMode: 'all',         // facebook | craigslist | nextdoor | all
    operatorTown: '',          // operator's own town, for honest join answers
    operatorState: '',         // operator's own state (NE)
    marketStates: ['RI', 'MA', 'CT', 'NH', 'ME', 'VT'],
    thresholds: { hotTotal: 75, hotFit: 30, hotTiming: 35, standardTotal: 55 },
    targetGroups: ['OurNK','BiggestTownSmallestState','eastbayri','middletownriresidents','towniebusiness','WalthamResidents','swampscottnest','somerville.ma.community','DavisSquare','QuirkyRoslindaleMessageBoard','WatertownStrong','welcometospringfield','FoxboroDiscussion','maldenneighborshelping','TatnuckNewtonSqWorc','Rochdale.Mass'],
    noPitchGroups: ['DavisSquare'],
    joinDailyCap: 8,           // cautious default; 25 hard ceiling
    joinAnswers: {},           // groupVanity -> [answers] human submits
    egressBatchSize: 10,
    egressFlushSeconds: 30,
  };
  const REMOTE_KEYS = ['detectionEnabled','thresholds','targetGroups','noPitchGroups','joinDailyCap','egressBatchSize','egressFlushSeconds','marketStates'];
  const SOURCE_MODES = ['facebook', 'craigslist', 'nextdoor', 'all'];
  function mergeConfig(remote, local) {
    const out = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    for (const src of [remote, local]) {
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src)) {
        if (src === remote && !REMOTE_KEYS.includes(k)) continue; // remote can't set urls/tokens/gates
        out[k] = v;
      }
    }
    out.joinDailyCap = Math.max(1, Math.min(25, Number(out.joinDailyCap) || 8));
    if (!SOURCE_MODES.includes(out.sourceMode)) out.sourceMode = 'all';
    if (!Array.isArray(out.marketStates) || !out.marketStates.length) out.marketStates = [...DEFAULT_CONFIG.marketStates];
    return out;
  }
  return { config: { DEFAULT_CONFIG, REMOTE_KEYS, SOURCE_MODES, mergeConfig } };
});
