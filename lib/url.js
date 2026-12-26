/* Permalink validation. BUG FIX (bare-group-URL, ~45 leads dropped):
   V2's postUrl() fell back to window.location.href — the bare group URL —
   which downstream treated as a lead link. A bare /groups/<id> URL is
   NEVER a permalink. No permalink => gate fail, never logged as a lead. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function parse(u, base) { try { return new URL(u, base || 'https://www.facebook.com'); } catch (e) { return null; } }
  function isBareGroupUrl(u, base) {
    const url = parse(u, base); if (!url) return false;
    return /^\/groups\/[^/]+\/?$/.test(url.pathname);
  }
  function isPermalink(u, base) {
    const url = parse(u, base); if (!url) return false;
    if (/^\/groups\/[^/]+\/?$/.test(url.pathname) && url.searchParams.get('multi_permalinks')) return true;
    if (isBareGroupUrl(u, base)) return false;
    if (/^\/groups\/[^/]+\/(posts|permalink)\/[^/]+/.test(url.pathname)) return true;
    if (/^\/permalink\.php$/.test(url.pathname) && url.searchParams.get('story_fbid')) return true;
    if (url.searchParams.get('story_fbid') && url.searchParams.get('id')) return true;
    if (/^\/(photo|watch|reel)\//.test(url.pathname)) return false; // media, not post trace
    return false;
  }
  function canonicalPermalink(u, base) {
    if (!isPermalink(u, base)) return null;
    const url = parse(u, base);
    const multi = url.searchParams.get('multi_permalinks');
    url.search = ''; url.hash = '';
    if (multi && /^\/groups\/[^/]+\/?$/.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/?$/, '/posts/' + multi + '/');
    }
    return url.href;
  }
  return { url: { isBareGroupUrl, isPermalink, canonicalPermalink } };
});
