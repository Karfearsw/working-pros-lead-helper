/* Group discovery ranking + join-answer bank + radar queues.
   Human always clicks Join / Submit / Post. Extension only prepares.
   v3.1: candidate discovery across all six New England states; join
   answers prefilled honestly from the operator's own town/state —
   never an invented location. Join cap 8/day default, 25 ceiling. */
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
    return { cap: c, done: todayJoins || 0, remaining: Math.max(0, c - (todayJoins || 0)), humanSubmits: true, autoJoin: false };
  }
  // Reply/Pro Radar queue: hot first, one reply/thread, expire >7d.
  function radarQueue(items, now) {
    return (items || []).filter((i) => !i.replied && (now - (i.firstSeenAt || now)) <= 7 * 24 * 3600 * 1000)
      .sort((a, b) => (b.total || 0) - (a.total || 0));
  }
  // Candidate group search terms per NE state: town + community patterns.
  // The operator runs these searches by hand (or reviews surfaced groups);
  // nothing auto-joins. townsByState comes from lib/geo.js TOWNS.
  const GROUP_PATTERNS = ['{town} community', '{town} neighbors', '{town} residents', '{town} town talk', '{town} yard sale', '{town} moms', '{town} happenings'];
  function candidateSearches(townsByState, perState) {
    const out = [];
    for (const [state, towns] of Object.entries(townsByState || {})) {
      const picked = (towns || []).slice(0, perState || 12);
      for (const town of picked) {
        for (const p of GROUP_PATTERNS.slice(0, 3)) out.push({ state, town, query: p.replace('{town}', town) });
      }
    }
    return out;
  }
  // Honest join-answer prefill. Uses ONLY the operator's configured own
  // town/state. If unset, returns a prompt placeholder — never invents a
  // location or a reason. Human edits and submits.
  function prefillJoinAnswer(question, operator, groupTown) {
    const q = String(question || '').toLowerCase();
    const town = operator && operator.town ? String(operator.town).trim() : '';
    const state = operator && operator.state ? String(operator.state).trim() : '';
    if (!town) return { answer: '', needsOperatorLocation: true, humanSubmits: true };
    const where = state ? town + ', ' + state : town;
    if (/where.*(live|located|from)|what town|your (town|city|location)/.test(q)) {
      return { answer: 'I live in ' + where + '.', needsOperatorLocation: false, humanSubmits: true };
    }
    if (/why.*join|reason|interest/.test(q)) {
      const near = groupTown && groupTown.toLowerCase() !== town.toLowerCase()
        ? ' I follow ' + groupTown + ' too since it is nearby.' : '';
      return { answer: 'I live in ' + where + ' and want to keep up with local recommendations and community posts.' + near, needsOperatorLocation: false, humanSubmits: true };
    }
    if (/agree|rules|guidelines/.test(q)) {
      return { answer: 'Yes, I agree to the group rules.', needsOperatorLocation: false, humanSubmits: true };
    }
    return { answer: '', needsOperatorLocation: false, humanSubmits: true, unrecognizedQuestion: true };
  }
  return { discovery: { rankGroups, joinPlan, radarQueue, GROUP_PATTERNS, candidateSearches, prefillJoinAnswer } };
});
