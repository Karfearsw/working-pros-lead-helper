/* Lead temperature by age. BUG FIX (boundary): exactly 7 / 14 / 21 days
   previously landed one band too cold (strict < comparisons). Bands are
   inclusive of their upper bound: <=7 hot, <=14 warm, <=21 cool, else cold. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function temperatureForAgeDays(days) {
    if (!Number.isFinite(days) || days < 0) return 'unknown';
    if (days <= 7) return 'hot';
    if (days <= 14) return 'warm';
    if (days <= 21) return 'cool';
    return 'cold';
  }
  function ageBucket(hoursOld) {
    if (!Number.isFinite(hoursOld)) return 'unknown';
    if (hoursOld <= 6) return '0-6h';
    if (hoursOld <= 24) return '6-24h';
    if (hoursOld <= 48) return '24-48h';
    if (hoursOld <= 24 * 7) return '2-7d';
    if (hoursOld <= 24 * 14) return '7-14d';
    if (hoursOld <= 24 * 21) return '14-21d';
    return '21d+';
  }
  return { temperature: { temperatureForAgeDays, ageBucket } };
});
