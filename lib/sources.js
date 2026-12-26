/* Source switcher definitions: Facebook / Craigslist / Nextdoor.
   One capture pipeline, three per-source flows. Human operates every
   source; the extension only spots, scores, and drafts. Pure module. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SOURCES = {
    facebook: {
      id: 'facebook', label: 'Facebook Groups', category: 'facebook-group',
      hostRe: /(^|\.)facebook\.com$/i,
      pathRe: /^\/groups\//,
      // Best-effort selectors — unverified against live FB markup (owed).
      itemSelectors: ['div[role="article"]', 'div[data-pagelet^="FeedUnit"]', 'div[data-testid="fbfeed_story"]'],
      authWallRe: /log in to facebook|continue as|check your other device|confirm your identity/i,
      replyAction: 'Insert draft into comment box — human clicks Post',
    },
    craigslist: {
      id: 'craigslist', label: 'Craigslist', category: 'craigslist',
      hostRe: /(^|\.)craigslist\.org$/i,
      pathRe: /\/(search|d)\//,
      itemSelectors: ['li.cl-static-search-result', 'li.result-row', '.cl-search-result'],
      authWallRe: /please verify|are you a human|captcha/i,
      replyAction: 'Copy draft — human sends the reply email themselves',
    },
    nextdoor: {
      id: 'nextdoor', label: 'Nextdoor', category: 'nextdoor',
      hostRe: /(^|\.)nextdoor\.com$/i,
      pathRe: /^\/(news_feed|p|g|neighborhood)/,
      itemSelectors: ['[data-testid="post-card"]', 'article', '.post-card'],
      authWallRe: /log in to nextdoor|verify your address|confirm your neighborhood/i,
      replyAction: 'Insert draft into comment box — human clicks Post',
    },
  };
  function sourceForUrl(u) {
    let url; try { url = new URL(u); } catch (e) { return null; }
    for (const s of Object.values(SOURCES)) if (s.hostRe.test(url.hostname)) return s;
    return null;
  }
  // Per-source permalink rules. A listing/search page is never a permalink.
  function isSourcePermalink(sourceId, u) {
    let url; try { url = new URL(u, 'https://example.invalid'); } catch (e) { return false; }
    if (sourceId === 'craigslist') return /\/d\/[^/]+\/\d+\.html$/.test(url.pathname) || /\/\d{6,}\.html$/.test(url.pathname);
    if (sourceId === 'nextdoor') return /^\/p\/[A-Za-z0-9_-]+/.test(url.pathname);
    if (sourceId === 'facebook') return /^\/groups\/[^/]+\/(posts|permalink)\/[^/]+/.test(url.pathname);
    return false;
  }
  function canonicalSourcePermalink(sourceId, u) {
    if (!isSourcePermalink(sourceId, u)) return null;
    const url = new URL(u); url.search = ''; url.hash = '';
    return url.href;
  }
  // Craigslist site slug -> state, for the all-New-England sweep footprint.
  const CL_SITES = {
    boston: 'MA', worcester: 'MA', southcoast: 'MA', capecod: 'MA', westernmass: 'MA',
    providence: 'RI',
    hartford: 'CT', newhaven: 'CT', fairfield: 'CT', newlondon: 'CT',
    newhampshire: 'NH',
    maine: 'ME', portland: 'ME',
    vermont: 'VT', burlington: 'VT',
  };
  function clStateForHost(hostname) {
    const slug = String(hostname || '').split('.')[0].toLowerCase();
    return CL_SITES[slug] || null;
  }
  return { sources: { SOURCES, sourceForUrl, isSourcePermalink, canonicalSourcePermalink, CL_SITES, clStateForHost } };
});
