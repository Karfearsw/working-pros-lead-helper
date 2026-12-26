/* Config: settable in Options AND from backend remote-config.
   Precedence: local Options override > remote config > defaults.
   NO secrets in defaults. Webhook empty. Link-maker key NEVER here. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DEFAULT_CONFIG = {
    configVersion: 3,
    detectionEnabled: true,
    backendUrl: '',            // e.g. https://bridge.example.com (operator sets)
    discordWebhookUrl: '',     // optional, per-install only, local storage only
    outreachApproved: false,   // Benji+Gabriel gate: links/outreach OFF until both say go
    thresholds: { hotTotal: 75, hotFit: 30, hotTiming: 35, standardTotal: 55 },
    targetGroups: ['OurNK','BiggestTownSmallestState','eastbayri','middletownriresidents','towniebusiness','WalthamResidents','swampscottnest','somerville.ma.community','DavisSquare','QuirkyRoslindaleMessageBoard','WatertownStrong','welcometospringfield','FoxboroDiscussion','maldenneighborshelping','TatnuckNewtonSqWorc','Rochdale.Mass'],
    noPitchGroups: ['DavisSquare'],
    joinDailyCap: 8,           // cautious 5-10/day default; 25 hard ceiling
    joinAnswers: {},           // groupVanity -> [answers] human submits
    egressBatchSize: 10,
    egressFlushSeconds: 30,
  };
  const REMOTE_KEYS = ['detectionEnabled','thresholds','targetGroups','noPitchGroups','joinDailyCap','egressBatchSize','egressFlushSeconds'];
  function mergeConfig(remote, local) {
    const out = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    for (const src of [remote, local]) {
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src)) {
        if (src === remote && !REMOTE_KEYS.includes(k)) continue; // remote can't set urls/gates
        if (k === 'outreachApproved' && src === remote) continue; // gate is local owner only
        out[k] = v;
      }
    }
    out.joinDailyCap = Math.max(1, Math.min(25, Number(out.joinDailyCap) || 8));
    return out;
  }
  return { config: { DEFAULT_CONFIG, REMOTE_KEYS, mergeConfig } };
});
