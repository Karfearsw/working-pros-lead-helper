/* Live-extraction helpers (v3.5, Dec 26, 2026). Fixtures scored clean
   message text; live FB articles are not clean. Whole-article
   textContent drags in author/header chrome, Like/Comment/Share, and
   COMMENTS — a comment mentioning another trade fired the multi_trade
   gate and a pro comment could fire reject_pattern, so real leads
   ("looking for a roof guy", leaking water heater) screened but never
   badged. Age labels live on the timestamp link as relative text
   ("2h") with an absolute aria-label ("December 26, 2026 at 12:03
   AM"); scanning every aria-label in the article could pick a comment
   age or nothing (NaN age drops total below the standard threshold).
   Pure module: content.js does DOM work and passes strings/candidates
   in, so this is node-testable with live-shaped fixtures. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const collapse = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // Message-node selectors, best first. FB organic posts have carried
  // data-ad-preview="message" and data-ad-comet-preview="message";
  // CL/Nextdoor keep their own. content.js queries these in order and
  // falls back to stripped article text.
  const MESSAGE_SELECTORS = [
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]',
    '[data-testid="post_message"]',
    '.cl-search-result .title',
    '.result-title',
    '#postingbody',
  ];

  function cleanMessageText(text) {
    let t = collapse(text);
    // FB truncation chrome: "… See more" / "See more" tail.
    t = t.replace(/(?:\.\.\.|…)?\s*see more$/i, '').trim();
    return t;
  }

  // Fallback when no message node matched: article text with nested
  // comment articles / composer / buttons already stripped by
  // content.js. Still cut the engagement chrome tail if present.
  function cleanArticleText(text) {
    let t = collapse(text);
    const chrome = t.search(/\bLike\s+Comment\s+Share\b/i);
    if (chrome > 0) t = t.slice(0, chrome).trim();
    t = t.replace(/\b\d+\s+comments?\b.*$/i, '').trim();
    return cleanMessageText(t);
  }

  // Prefer the message node; only fall back to article text.
  function pickMessageText(parts) {
    const msg = cleanMessageText(parts && parts.messageText);
    if (msg.length >= 15) return { text: msg, source: 'message-node' };
    const art = cleanArticleText(parts && parts.articleText);
    if (art) return { text: art, source: 'article-stripped' };
    return { text: msg, source: 'message-node' };
  }

  const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11, jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

  // One timestamp label -> hours old. Relative ("2h", "2 hours ago",
  // "Yesterday at 3:14 PM", "Just now") and absolute FB aria-labels
  // ("December 26, 2026 at 12:03 AM", "Dec 24 at 3:14 PM").
  function parseTimestampLabel(label, nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const t = collapse(label).toLowerCase();
    if (!t) return NaN;
    if (/^(just now|now)$/.test(t)) return 0.1;
    let m = t.match(/\b(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)\b/);
    if (m) return Number(m[1]) / 60;
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/);
    if (m) return Number(m[1]);
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(d|day|days)\b/);
    if (m) return Number(m[1]) * 24;
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(w|wk|wks|week|weeks)\b/);
    if (m) return Number(m[1]) * 24 * 7;
    const abs = t.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?(?:\s+at\s+(\d{1,2}):(\d{2})\s*(am|pm)?)?/);
    if (abs) {
      const nowDate = new Date(now);
      let year = abs[3] ? Number(abs[3]) : nowDate.getFullYear();
      let hour = abs[4] ? Number(abs[4]) : 12;
      const minute = abs[5] ? Number(abs[5]) : 0;
      if (abs[6] === 'pm' && hour < 12) hour += 12;
      if (abs[6] === 'am' && hour === 12) hour = 0;
      let when = new Date(year, MONTHS[abs[1]], Number(abs[2]), hour, minute).getTime();
      if (!abs[3] && when > now + 3600000) { // "Dec 24" seen in January
        year -= 1;
        when = new Date(year, MONTHS[abs[1]], Number(abs[2]), hour, minute).getTime();
      }
      return Math.max(0, (now - when) / 3600000);
    }
    if (/^yesterday\b/.test(t)) return 24;
    return NaN;
  }

  // Age from link candidates content.js harvested from the article.
  // Permalink (timestamp) links first, then links whose own text is an
  // age token; comment/reaction aria-labels are never scanned blind.
  // candidates: [{href, text, label, title, isPermalink}]
  function extractAgeHours(input, nowMs) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const cands = (input && input.candidates) || [];
    const ordered = [
      ...cands.filter((c) => c.isPermalink),
      ...cands.filter((c) => !c.isPermalink && /^\s*(just now|yesterday|\d+\s*(m|min|mins|h|hr|hrs|d|days?|w))\s*$/i.test(c.text || '')),
    ];
    for (const c of ordered) {
      for (const v of [c.text, c.label, c.title]) {
        const h = parseTimestampLabel(v, now);
        if (Number.isFinite(h)) return h;
      }
    }
    // Last resort: age token in the header chrome (first 300 chars,
    // before the message body can contain its own numbers).
    const header = collapse(input && input.headerText).slice(0, 300);
    const m = header.match(/\b(just now|yesterday|\d+\s*(?:m|min|mins|h|hr|hrs|d|days?))\b/i);
    return m ? parseTimestampLabel(m[1], now) : NaN;
  }

  return { extract: { MESSAGE_SELECTORS, cleanMessageText, cleanArticleText, pickMessageText, parseTimestampLabel, extractAgeHours } };
});
