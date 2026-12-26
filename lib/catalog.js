/* Service catalog matcher (v3.2): loads data/services.json — all 106
   canonical WorkinPros services by exact name + mapped candidate
   specifics — and matches homeowner post language to services via
   per-service keywords. Minting resolves ONLY to an exact canonical
   name (mintType exact / near-duplicate-approved / broad-category,
   Gabriel approved Dec 26, 2026); unmapped or below the confidence
   floor = NO MINT, logged, never guessed.
   Pure module: same code in content script, service worker, node tests. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CATALOG_VERSION = 'services-v2-2026-12-26';
  // Below this confidence the picker must not auto-mint: the human picks
  // in the panel (override is audit-logged) or no mint happens.
  const CONFIDENCE_FLOOR = 0.6;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function keywordRe(kw) {
    // Word-boundary start; allow plural/verb suffixes (mover -> movers,
    // plow -> plowing) without matching inside unrelated words.
    return new RegExp('\\b' + esc(String(kw).toLowerCase()) + '(?:s|es|ing|ed)?(?![a-z])', 'i');
  }
  function buildIndex(catalog) {
    const services = (catalog && catalog.services) || [];
    return {
      version: (catalog && catalog.catalogVersion) || CATALOG_VERSION,
      trades: (catalog && catalog.canonicalTrades) || [],
      entries: services.map((s) => ({
        service: s.service,
        trade: s.trade,
        canonical: !!s.canonical,
        linkServiceName: s.linkServiceName || null,
        mintAllowed: !!s.mintAllowed,
        mintType: s.mintType || null,
        keywords: s.keywords || [String(s.service).toLowerCase()],
        res: (s.keywords || [String(s.service).toLowerCase()]).map(keywordRe),
      })),
    };
  }
  // Specificity: longer phrases are stronger evidence than single words.
  function keywordScore(kw) {
    const words = String(kw).trim().split(/\s+/).length;
    return Math.min(1, 0.45 + 0.18 * (words - 1) + Math.min(0.2, String(kw).length / 100));
  }
  function matchServices(text, catalogOrIndex, opts) {
    const idx = catalogOrIndex && catalogOrIndex.entries ? catalogOrIndex : buildIndex(catalogOrIndex);
    const t = ' ' + String(text || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
    const byMintName = new Map();
    for (const e of idx.entries) {
      let best = null;
      e.keywords.forEach((kw, i) => {
        if (e.res[i].test(t)) {
          const score = keywordScore(kw) + (kw === e.service.toLowerCase() ? 0.1 : 0);
          if (!best || score > best.score) best = { keyword: kw, score: Math.min(1, score) };
        }
      });
      if (!best) continue;
      const m = {
        service: e.service, trade: e.trade, canonical: e.canonical,
        linkServiceName: e.linkServiceName, mintAllowed: e.mintAllowed,
        mintType: e.mintType, keyword: best.keyword,
        confidence: Math.round(best.score * 100) / 100,
      };
      // One row per mint target: exact canonical entry beats a candidate
      // specific that broad-maps to the same name at equal confidence.
      const key = e.linkServiceName || ('unmapped:' + e.service);
      const prev = byMintName.get(key);
      if (!prev || m.confidence > prev.confidence
          || (m.confidence === prev.confidence && m.canonical && !prev.canonical)) {
        byMintName.set(key, m);
      }
    }
    const limit = (opts && opts.limit) || 8;
    return [...byMintName.values()]
      .sort((a, b) => b.confidence - a.confidence || a.service.localeCompare(b.service))
      .slice(0, limit);
  }
  // Resolve a match (or operator-picked service entry) to the exact
  // canonical name to mint. Fail-closed: anything unmapped, not
  // mint-allowed, or below the floor without a human pick = no mint.
  function resolveMint(match, opts) {
    const humanPicked = !!(opts && opts.humanPicked);
    if (!match || !match.mintAllowed || !match.linkServiceName) {
      return { ok: false, error: 'unmapped_service_no_mint', logged: true };
    }
    if (!humanPicked && Number.isFinite(match.confidence) && match.confidence < CONFIDENCE_FLOOR) {
      return { ok: false, error: 'below_confidence_floor_no_mint', logged: true, confidence: match.confidence, floor: CONFIDENCE_FLOOR };
    }
    return {
      ok: true, service: match.linkServiceName, mintType: match.mintType,
      confidence: match.confidence, floor: CONFIDENCE_FLOOR,
      humanOverride: humanPicked && Number.isFinite(match.confidence) && match.confidence < CONFIDENCE_FLOOR,
      catalogVersion: CATALOG_VERSION,
    };
  }
  // Service-worker side guard: a mint request is honored only if the
  // requested name is a mint-allowed exact canonical name in the catalog.
  function isMintableName(name, catalogOrIndex) {
    const idx = catalogOrIndex && catalogOrIndex.entries ? catalogOrIndex : buildIndex(catalogOrIndex);
    return idx.entries.some((e) => e.canonical && e.mintAllowed && e.linkServiceName === name);
  }
  return { catalog: { CATALOG_VERSION, CONFIDENCE_FLOOR, buildIndex, matchServices, resolveMint, isMintableName, keywordScore } };
});
