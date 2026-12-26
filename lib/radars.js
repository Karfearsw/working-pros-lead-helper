/* Three radars, human-operated (Dec 26, 2026 full-flow system):
   - Lead Radar: homeowner service-request posts.
   - Reply Radar: scored leads with a claim-checked draft + minted
     per-person link slot. Human reviews and clicks Post. Never auto-post,
     never auto-DM, one reply per thread.
   - Pro Radar: public business ads only (pros advertising publicly).
     No private-person data; business name/trade/area as publicly posted.
   Pure module: browser + node tests. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Public business-ad signals (pro advertising themselves).
  const PRO_AD_RE = /\b(now booking|licensed and insured|free estimates|call (us|today)|serving the|family[- ]owned|years of experience|dm (me|us) to (book|order)|book now|special offer|% off|discount)\b/i;
  const HOMEOWNER_RE = /\b(looking for|in search of|seeking|need(s|ed)?\b.{0,30}\b(help|someone|a pro|recommend|a|an)\b|recommend(ations?|ed)?|hiring|who can|who do you (recommend|use|call)|get (a )?quote|anyone know|does anyone know|help (fixing|repairing|removing|with)|suggestions|referral|in need of)\b/i;

  function classifyRadar(item) {
    const t = String((item && item.text) || '');
    if (PRO_AD_RE.test(t) && !HOMEOWNER_RE.test(t)) return 'pro';
    if (item && item.tier && item.tier !== 'skip' && item.hasDraft) return 'reply';
    return 'lead';
  }
  // Reply Radar item: draft + link slot. The minted link is inserted by the
  // human's click in the panel; nothing here sends anything.
  function buildReplyItem(lead, draft) {
    return {
      wpId: lead.wpId, trade: lead.trade, tier: lead.tier, total: lead.total,
      town: lead.town || null, state: lead.state || null,
      sourceCategory: lead.sourceCategory || 'facebook-group',
      draft: draft || '', link: null, linkService: lead.linkServiceName || lead.subneed || null, // exact canonical name only; null = no mint
      humanPosts: true, autoPost: false, autoDm: false, onePerThread: true,
      firstSeenAt: lead.firstSeenAt || Date.now(),
    };
  }
  function attachLink(replyItem, link) {
    if (!replyItem || !/^https:\/\//.test(String(link || ''))) return replyItem;
    const draft = replyItem.draft.includes(link) ? replyItem.draft
      : (replyItem.draft.replace(/\s+$/, '') + ' ' + link);
    return { ...replyItem, link, draft };
  }
  // Pro Radar item: public ad fields only. Contact details are kept ONLY as
  // publicly posted business contact (never scraped private data), and the
  // scrubber still gates anything that egresses.
  function buildProItem(ad) {
    return {
      wpId: ad.wpId, trade: ad.trade, town: ad.town || null, state: ad.state || null,
      sourceCategory: ad.sourceCategory || 'facebook-group',
      publicAd: true, humanPosts: true, autoDm: false,
      firstSeenAt: ad.firstSeenAt || Date.now(),
    };
  }
  function splitRadars(items, now) {
    const out = { lead: [], reply: [], pro: [] };
    for (const i of items || []) out[classifyRadar(i)].push(i);
    for (const k of Object.keys(out)) {
      out[k] = out[k].filter((i) => !i.replied && (now - (i.firstSeenAt || now)) <= 7 * 24 * 3600 * 1000)
        .sort((a, b) => (b.total || 0) - (a.total || 0));
    }
    return out;
  }
  return { radars: { PRO_AD_RE, HOMEOWNER_RE, classifyRadar, buildReplyItem, attachLink, buildProItem, splitRadars } };
});
