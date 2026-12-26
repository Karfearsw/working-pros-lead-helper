/* Group discovery ranking + join-answer bank + Pro/Reply Radar queues.
   Human always clicks Join / Submit / Post. Extension only prepares. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Rank candidate groups by yield with exploration (80/20), park 0-yield.
  function rankGroups(stats, slots, explore) {
    const list = (stats || []).map((g) => ({ ...g, yieldRate: ((g.leads || 0) + 1) / ((g.scans || 0) + 10) }))
      .sort((a, b) => b.yieldRate - a.yieldRate);
    const n = slots || 15, ex = Math.round(n * (explore == null ? 0.2 : explore));
    const exploit = list.slice(0, Math.max(1, n - ex));
    const rest = list.slice(exploit.length).sort((a, b) => (a.scans || 0) - (b.scans || 0));
    return { queue: exploit.concat(rest.slice(0, ex)), parked: list.filter((g) => (g.scans || 0) >= 20 && !(g.leads > 0)) };
  }
  function joinPlan(todayJoins, cap) {
    const c = Math.max(1, Math.min(25, cap || 8));
    return { cap: c, done: todayJoins || 0, remaining: Math.max(0, c - (todayJoins || 0)), humanSubmits: true };
  }
  // Reply Radar: hot first, one reply/thread, expire >7d. Pro Radar: same
  // shape for pro-side posts. Both prepare-only.
  function radarQueue(items, now) {
    return (items || []).filter((i) => !i.replied && (now - (i.firstSeenAt || now)) <= 7 * 24 * 3600 * 1000)
      .sort((a, b) => (b.total || 0) - (a.total || 0));
  }
  return { discovery: { rankGroups, joinPlan, radarQueue } };
});
