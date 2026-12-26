/* Egress queue logic (pure): batching, retry/backoff, Discord 429 honor.
   Service worker persists queue so MV3 30s idle-kill loses nothing. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function backoffMs(attempt, retryAfterSec) {
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) return Math.min(retryAfterSec * 1000, 15 * 60 * 1000);
    return Math.min(1000 * Math.pow(2, attempt), 5 * 60 * 1000);
  }
  function nextBatch(queue, now, batchSize) {
    const due = [], rest = [];
    for (const item of queue || []) {
      if (due.length < (batchSize || 10) && (!item.nextRetryAt || item.nextRetryAt <= now)) due.push(item);
      else rest.push(item);
    }
    return { due, rest };
  }
  function markFailed(item, now, retryAfterSec) {
    const attempts = (item.attempts || 0) + 1;
    return { ...item, attempts, nextRetryAt: now + backoffMs(attempts, retryAfterSec), dead: attempts >= 8 };
  }
  // #v2-intake card format (structured-only; permalink stays local)
  function intakeCard(r) {
    return ['**NEW LEAD — unassigned (for Flipstackk AI numbering)**',
      'WP-ID: ' + (r.wpId || 'pending'), 'Trade: ' + (r.trade || 'unknown'),
      'Area: ' + ([r.town, r.state].filter(Boolean).join(' ') || 'not stated'),
      'Tier: ' + (r.tier || 'standard') + ' (fit ' + r.fit + ' / timing ' + r.timing + ' / total ' + r.total + ')',
      'Age: ' + (r.ageBucket || 'unknown') + ' · Temp: ' + (r.temperature || 'unknown'),
      'Source: ' + (r.sourceCategory || 'facebook-group'),
      'Score: ' + (r.scoreVersion || '')].join('\n');
  }
  return { egress: { backoffMs, nextBatch, markFailed, intakeCard } };
});
