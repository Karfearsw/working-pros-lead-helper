/* Group directory registry (v3.6): shared cloud-ready directory of
   Facebook groups ranked by real lead yield. Every operator/bot finds
   groups; entries merge into one directory so the team knows which
   groups produce. Anonymized counts + group metadata ONLY — poster
   names/text/PII never enter the registry or sync payload (whitelist
   enforced in buildSyncPayload). Human clicks Join themselves; the
   extension only opens the group page. Pure module: browser + node. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STATUSES = ['joined', 'pending', 'not-joined', 'unknown'];
  const SOURCES = ['watcher-seed', 'operator-found', 'lookalike', 'sync'];
  // Whitelist: the ONLY fields that may leave the machine in sync/export.
  const SYNC_FIELDS = ['slug', 'name', 'town', 'state', 'memberCount', 'status',
    'source', 'seed', 'historicalLeads', 'historicalScans', 'screened',
    'qualified', 'badges', 'hot', 'lastActiveAt', 'updatedAt'];
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
  const str = (v, max) => (v == null ? null : String(v).trim().slice(0, max || 160) || null);
  function entryKey(e) {
    if (e && e.slug) return 'slug:' + String(e.slug).toLowerCase();
    return 'name:' + String((e && e.name) || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function normalizeEntry(raw) {
    const r = raw || {};
    const slug = str(r.slug, 120);
    return {
      slug: slug && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug) ? slug : null,
      name: str(r.name) || slug || 'Unknown group',
      town: str(r.town, 80),
      state: r.state && /^(RI|MA|CT|NH|ME|VT)$/.test(r.state) ? r.state : null,
      memberCount: r.memberCount == null ? null : num(r.memberCount) || null,
      status: STATUSES.includes(r.status) ? r.status : 'unknown',
      source: SOURCES.includes(r.source) ? r.source : 'operator-found',
      seed: !!r.seed,
      historicalLeads: num(r.historicalLeads), historicalScans: num(r.historicalScans),
      screened: num(r.screened), qualified: num(r.qualified),
      badges: num(r.badges), hot: num(r.hot),
      lastActiveAt: str(r.lastActiveAt, 40), updatedAt: str(r.updatedAt, 40),
    };
  }
  // Yield score: live qualified rate dominates once we have screened
  // volume; watcher historical leads/scan carries seed entries until
  // live data exists. Laplace-smoothed so 1/1 doesn't beat 40/200.
  function yieldScore(e) {
    // One watcher scan ~ 10 screened posts of exposure. Smoothed so
    // 1/1 doesn't beat a proven producer; live volume overtakes seed.
    const leads = num(e.qualified) + num(e.historicalLeads);
    const exposure = num(e.screened) + num(e.historicalScans) * 10;
    return Math.round(((leads + 1) / (exposure + 20)) * 1000) / 10;
  }
  function groupUrl(e) {
    return e && e.slug ? 'https://www.facebook.com/groups/' + encodeURIComponent(e.slug) : null;
  }
  // Merge two entries for the same group: counts take max (sync peers
  // report cumulative counters; max avoids double-count on re-sync),
  // fresher metadata wins, joined status is sticky over unknown.
  function mergeEntry(a, b) {
    const x = normalizeEntry(a), y = normalizeEntry(b);
    const newer = String(y.updatedAt || '') >= String(x.updatedAt || '') ? y : x;
    const older = newer === y ? x : y;
    const statusRank = { joined: 3, pending: 2, 'not-joined': 1, unknown: 0 };
    return normalizeEntry({
      ...older, ...newer,
      slug: x.slug || y.slug,
      town: newer.town || older.town, state: newer.state || older.state,
      memberCount: newer.memberCount || older.memberCount,
      status: statusRank[x.status] >= statusRank[y.status] ? x.status : y.status,
      seed: x.seed || y.seed,
      source: x.seed || y.seed ? (newer.source === 'watcher-seed' ? older.source : newer.source) : newer.source,
      historicalLeads: Math.max(x.historicalLeads, y.historicalLeads),
      historicalScans: Math.max(x.historicalScans, y.historicalScans),
      screened: Math.max(x.screened, y.screened), qualified: Math.max(x.qualified, y.qualified),
      badges: Math.max(x.badges, y.badges), hot: Math.max(x.hot, y.hot),
      lastActiveAt: [x.lastActiveAt, y.lastActiveAt].filter(Boolean).sort().pop() || null,
      updatedAt: [x.updatedAt, y.updatedAt].filter(Boolean).sort().pop() || null,
    });
  }
  function mergeRegistry(existing, incoming) {
    const map = new Map();
    for (const e of [...(existing || []), ...(incoming || [])]) {
      const n = normalizeEntry(e), k = entryKey(n);
      map.set(k, map.has(k) ? mergeEntry(map.get(k), n) : n);
    }
    return [...map.values()];
  }
  // Record one screened post against a group (live yield tracking).
  function recordScreening(entries, slug, outcome, at) {
    const list = mergeRegistry(entries, []);
    let e = list.find((g) => g.slug && slug && g.slug.toLowerCase() === String(slug).toLowerCase());
    if (!e) { e = normalizeEntry({ slug, name: slug, source: 'operator-found' }); list.push(e); }
    e.screened += 1;
    if (outcome && (outcome.tier === 'hot' || outcome.tier === 'standard')) { e.qualified += 1; e.badges += 1; }
    if (outcome && outcome.tier === 'hot') e.hot += 1;
    if (outcome && outcome.town && !e.town) e.town = outcome.town;
    if (outcome && outcome.state && !e.state) e.state = outcome.state;
    e.lastActiveAt = at || new Date().toISOString();
    e.updatedAt = e.lastActiveAt;
    return list;
  }
  function rankDirectory(entries, opts) {
    const o = opts || {};
    let list = mergeRegistry(entries, []).map((e) => ({ ...e, yieldScore: yieldScore(e), url: groupUrl(e) }));
    if (o.state) list = list.filter((e) => e.state === o.state);
    if (o.status) list = list.filter((e) => e.status === o.status);
    if (o.query) {
      const q = String(o.query).toLowerCase();
      list = list.filter((e) => [e.name, e.town, e.state, e.slug].filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    const sorters = {
      yield: (a, b) => b.yieldScore - a.yieldScore || b.qualified + b.historicalLeads - (a.qualified + a.historicalLeads),
      leads: (a, b) => (b.qualified + b.historicalLeads) - (a.qualified + a.historicalLeads),
      members: (a, b) => (b.memberCount || 0) - (a.memberCount || 0),
      recent: (a, b) => String(b.lastActiveAt || '').localeCompare(String(a.lastActiveAt || '')),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    list.sort(sorters[o.sort] || sorters.yield);
    return o.limit ? list.slice(0, o.limit) : list;
  }
  // "45.1K members" / "12,345 members" / "1.2M members" -> number.
  function parseMemberCount(text) {
    const m = String(text || '').match(/([\d][\d,.]*)\s*([KM])?\s*members?\b/i);
    if (!m) return null;
    let n = parseFloat(m[1].replace(/,/g, ''));
    if (!Number.isFinite(n)) return null;
    if (m[2] && m[2].toUpperCase() === 'K') n *= 1000;
    if (m[2] && m[2].toUpperCase() === 'M') n *= 1000000;
    return Math.round(n);
  }
  // Capture a group from the page the operator is standing on.
  // groupContextFn = geo.groupContext (injected, optional).
  function parseGroupCapture(input, groupContextFn) {
    const { url, title, heading, bodyText } = input || {};
    const slug = (String(url || '').match(/facebook\.com\/groups\/([^/?#]+)/i) || [])[1] || null;
    if (!slug || ['feed', 'discover', 'joins', 'search'].includes(slug.toLowerCase())) return null;
    const name = str(heading) || str(String(title || '').replace(/\s*[|·-]\s*Facebook.*$/i, '')) || slug;
    const ctx = groupContextFn ? (groupContextFn(slug) || groupContextFn(name)) : null;
    const body = String(bodyText || '');
    const status = /\bjoin group\b/i.test(body) ? 'not-joined'
      : /\b(leave group|joined|you're a member|you are a member)\b/i.test(body) ? 'joined' : 'unknown';
    return normalizeEntry({
      slug, name, town: ctx && ctx.town, state: ctx && ctx.state,
      memberCount: parseMemberCount(body), status, source: 'operator-found',
      updatedAt: new Date().toISOString(),
    });
  }
  // Lookalike discovery: name-shape trends say Residents / Discussion /
  // Neighbors groups are hottest. Human runs the search, reviews, joins.
  const LOOKALIKE_PATTERNS = ['{town} Residents', '{town} Discussion', '{town} Neighbors', '{town} Community'];
  function lookalikeSearches(townsByState, perState) {
    const out = [];
    for (const [state, towns] of Object.entries(townsByState || {})) {
      for (const town of (towns || []).slice(0, perState || 10)) {
        for (const p of LOOKALIKE_PATTERNS.slice(0, 3)) {
          const query = p.replace('{town}', town);
          out.push({ state, town, query, url: 'https://www.facebook.com/groups/search/groups/?q=' + encodeURIComponent(query) });
        }
      }
    }
    return out;
  }
  function groupSearchUrl(query) {
    return 'https://www.facebook.com/groups/search/groups/?q=' + encodeURIComponent(String(query || ''));
  }
  // Sync payload: whitelist only. Anything else (names of posters,
  // post text, permalinks) is structurally unable to leave.
  function buildSyncPayload(entries, installId) {
    return {
      type: 'group-registry', version: 1,
      installId: installId ? String(installId).slice(0, 40) : null,
      sentAt: new Date().toISOString(),
      entries: mergeRegistry(entries, []).map((e) => {
        const out = {};
        for (const f of SYNC_FIELDS) out[f] = e[f] === undefined ? null : e[f];
        return out;
      }),
    };
  }
  function parseSyncPayload(payload) {
    if (!payload || payload.type !== 'group-registry' || !Array.isArray(payload.entries)) {
      return { ok: false, error: 'not_a_group_registry_payload' };
    }
    return { ok: true, entries: payload.entries.map(normalizeEntry) };
  }
  return { registry: { STATUSES, SOURCES, SYNC_FIELDS, entryKey, normalizeEntry, yieldScore, groupUrl, mergeEntry, mergeRegistry, recordScreening, rankDirectory, parseMemberCount, parseGroupCapture, LOOKALIKE_PATTERNS, lookalikeSearches, groupSearchUrl, buildSyncPayload, parseSyncPayload } };
});
