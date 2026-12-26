/* V3 scoring: 15 original canonical trades + 5 added buckets (v3.2,
   Dec 26, 2026 — all 106 canonical services carried; buckets for
   services that do not honestly fit the original 15). Hard gates,
   fit/timing. When a service catalog is supplied, trade/service come
   from catalog keyword matching (lib/catalog.js) so every canonical
   service is searchable; legacy trade keywords remain the fallback.
   Hot = total>=75 AND fit>=30 AND timing>=35 AND gates pass.
   v3.4 scorer tune (Dec 26, 2026, live evidence: Screened 203 /
   Qualified 0, ~90 group posts, zero badges — "looking for a roof
   guy", leaking water heater, siding repair all skipped): fit no
   longer caps at ~24 in-feed. Group town/state context counts as
   location, demand derives from catalog match strength when not
   supplied, source yield is populated by the caller, intent covers
   real homeowner phrasing, and the age parser handles FB labels
   ("2 hrs", "5h", "Yesterday"). Gates unchanged in spirit: no
   canonical trade / no hiring intent / reject pattern still skip,
   so salon, tutor, website-offer and pro-ad posts never badge as
   homeowner leads.
   Pure module: same code in content script and node tests. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SCORE_VERSION = 'v3.5-live-1';
  const TRADES = ['Plumbing','Electrical','HVAC','Roofing & Exteriors','Painting & Drywall','Flooring & Tile','Kitchen & Bath','Handyman','Landscaping & Yard','Snow & Ice','Cleaning','Pest & Wildlife','Insulation & Energy','Pool & Spa','Hauling & Dumpsters','Moving & Storage','Construction & Remodeling','Design, Inspection & Professional','Restoration & Environmental','Home Systems & Security'];
  // keyword -> canonical trade (precompiled once)
  const TRADE_KEYWORDS = {
    'Plumbing': ['plumber','plumbing','leak','pipe','drain','sewer','water heater','toilet','faucet','sump pump','septic'],
    'Electrical': ['electrician','electrical','outlet','breaker','panel upgrade','wiring','ceiling fan','generator'],
    'HVAC': ['hvac','furnace','air conditioning','heat pump','no heat','boiler','ductwork','mini split'],
    'Roofing & Exteriors': ['roofer','roofing','roof','shingle','gutter','siding','flashing'],
    'Painting & Drywall': ['painter','painting','drywall','sheetrock','plaster'],
    'Flooring & Tile': ['flooring','hardwood','laminate','tile','vinyl plank','carpet install'],
    'Kitchen & Bath': ['kitchen remodel','bathroom remodel','shower remodel','cabinet','countertop','vanity'],
    'Handyman': ['handyman','odd jobs','honey do','drywall patch','door repair','fence repair'],
    'Landscaping & Yard': ['landscap','lawn','mowing','tree removal','yard cleanup','mulch','hedge'],
    'Snow & Ice': ['snow removal','snow plow','plowing','shoveling','ice dam'],
    'Cleaning': ['house cleaning','house cleaner','deep clean','move out clean','maid'],
    'Pest & Wildlife': ['pest control','exterminator','mice','ants','wasps','raccoon','bed bugs'],
    'Insulation & Energy': ['insulation','weatherization','energy audit','air sealing'],
    'Pool & Spa': ['pool cleaning','pool repair','hot tub','pool liner'],
    'Hauling & Dumpsters': ['junk removal','hauling','dumpster','dump run','debris removal','estate cleanout'],
    'Moving & Storage': ['movers','moving company','need a mover','storage unit','packing help'],
    'Construction & Remodeling': ['general contractor','home addition','build a deck','demolition','excavation','foundation repair'],
    'Design, Inspection & Professional': ['home inspector','interior designer','land survey','appraisal','home staging'],
    'Restoration & Environmental': ['mold remediation','water damage','fire damage','radon','basement waterproofing'],
    'Home Systems & Security': ['locksmith','appliance repair','security cameras','chimney sweep','garage door repair','solar panels'],
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TRADE_RES = Object.entries(TRADE_KEYWORDS).map(([trade, kws]) => [trade, new RegExp('\\b(?:' + kws.map(esc).join('|') + ')', 'i')]);
  // Homeowner hiring intent in the words people actually post.
  const INTENT_RE = /\b(looking for|in search of|seeking|iso|need(s|ed)?\b.{0,30}\b(help|someone|a pro|recommend|a|an|the)\b|recommend(ations?|ed)?|hiring|who can|who do you (recommend|use|call)|get (a )?quote|estimate|anyone know|does anyone know|can anyone recommend|help (fixing|repairing|removing|with)|suggestions|referral|in need of)\b/i;
  // A described home problem is intent-adjacent: "water heater is
  // leaking all over the basement" is a lead even without "looking
  // for". Only counts alongside a canonical trade match (hard gate),
  // so problem posts with no trade still skip.
  const PROBLEM_RE = /\b(leaking|leak|burst|flooding|flooded|no heat|no hot water|no water|backed up|clogged|broken|cracked|hanging loose|ripped off|fallen|fell down|storm[- ]damaged|water damage|not working|stopped working|won'?t (start|turn on|drain|flush)|strange (sound|noise|smell))\b/i;
  const REJECT_RE = /\b(hire me|looking for work|join our (marketplace|network|platform)|registration (is )?required|commercial (property|building|lot)|for sale|dm me to (book|order)|now booking|licensed and insured,? call|i build websites|book your)\b/i;
  const URGENCY_RE = /\b(asap|today|urgent|this week|no heat|no water|no hot water|burst|flooding|leaking|emergency|right away|as soon as possible)\b/i;
  const DEADLINE_RE = /\b(by (monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|this weekend|next week)|before (winter|the holidays|closing))\b/i;
  const RESIDENTIAL_RE = /\b(house|home|apartment|condo|yard|driveway|garage|basement|kitchen|bathroom|roof|siding|exterior wall|my place|our home)\b/i;

  // FB/CL/Nextdoor age labels -> hours. Handles "2 hrs", "1 hr", "5h",
  // "45m", "12 mins", "3d", "2 days", "Yesterday", "Just now".
  // Unknown stays NaN (timing ceiling, never assumed fresh).
  function parseAgeHours(label) {
    const t = String(label || '').trim().toLowerCase();
    if (!t) return NaN;
    if (/^(just now|now)$/.test(t)) return 0.1;
    if (/^yesterday\b/.test(t)) return 24;
    let m = t.match(/\b(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)\b/);
    if (m) return Number(m[1]) / 60;
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/);
    if (m) return Number(m[1]);
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(d|day|days)\b/);
    if (m) return Number(m[1]) * 24;
    m = t.match(/\b(\d+(?:\.\d+)?)\s*(w|wk|wks|week|weeks)\b/);
    if (m) return Number(m[1]) * 24 * 7;
    return NaN;
  }

  function classifyTrades(text) {
    const t = String(text || '');
    return TRADE_RES.filter(([, re]) => re.test(t)).map(([trade]) => trade);
  }
  // Catalog matches (lib/catalog.js) when a catalog/index is supplied:
  // every canonical service keyword is searchable, not just trade words.
  function catalogMatches(c) {
    const cat = (typeof self !== 'undefined' && self.WP3 && self.WP3.catalog)
      || (typeof globalThis !== 'undefined' && globalThis.WP3 && globalThis.WP3.catalog);
    if (!cat || !c.catalog) return null;
    return cat.matchServices(c.text, c.catalog, { limit: 8 });
  }
  // c: {text, trade?, sourceYield(0-10), demandRouting(0-10), town, state,
  //     locationConfidence(0-10), hoursOld, verifiedExists, stillOpen,
  //     hasPermalink, kind}
  function hardGates(c) {
    const fails = [], t = String(c.text || '');
    const matches = c.serviceMatches !== undefined ? c.serviceMatches : catalogMatches(c);
    let trades;
    if (matches && matches.length) {
      // Distinct trades among near-top matches; a clear winner is not
      // multi-trade just because a weaker keyword also fired.
      const top = matches[0].confidence;
      trades = [...new Set(matches.filter((m) => m.confidence >= top - 0.15).map((m) => m.trade))];
    } else {
      trades = classifyTrades(t).length ? classifyTrades(t) : (c.trade ? [c.trade] : []);
    }
    if (!trades.length || !TRADES.includes(trades[0])) fails.push('no_canonical_trade');
    if (trades.length > 1) fails.push('multi_trade');
    // Hiring intent, or a described home problem next to a real trade
    // match. No trade => already gated above, so salon/tutor posts
    // with intent language still skip.
    if (!INTENT_RE.test(t) && !(PROBLEM_RE.test(t) && trades.length)) fails.push('no_hiring_intent');
    if (REJECT_RE.test(t)) fails.push('reject_pattern');
    if (/working pros|workinpros/i.test(t)) fails.push('already_mentions_working_pros');
    if (t.trim().length < 15) fails.push('too_short');
    if ((c.kind || 'homeowner') === 'homeowner' && Number.isFinite(c.hoursOld) && c.hoursOld > 48) fails.push('stale_over_48h');
    // Permalink is an egress/logging requirement (a bare group URL is
    // never logged as a lead), not a spotting requirement: the
    // operator is looking at the post in-feed. Content script passes
    // requirePermalink:false for badge scoring; egress stays gated
    // in content.js logAction. Default true preserves old semantics.
    if (c.requirePermalink !== false && !c.hasPermalink) fails.push('no_permalink');
    return fails;
  }
  function scoreCandidate(c) {
    const t = String(c.text || ''), reasons = [];
    const matches = catalogMatches(c);
    const topMatch = matches && matches.length ? matches[0] : null;
    const trades = c.trade ? [c.trade] : (topMatch ? [topMatch.trade] : classifyTrades(t));
    const trade = trades[0] || null;
    if (topMatch) reasons.push('service_match:' + topMatch.service + '@' + topMatch.confidence);
    // FIT 0-50. Every component is populated in-feed (v3.4): demand
    // derives from catalog match strength when the caller does not
    // supply routing data, location comes from in-text town OR group
    // context (caller passes town/state/locationConfidence), source
    // yield is passed per source. Defaults no longer cap fit at ~24.
    let fit = 0;
    const demand = Number.isFinite(c.demandRouting)
      ? clamp(c.demandRouting, 0, 10, 5)
      : topMatch ? Math.round(topMatch.confidence * 10)
      : trade ? 4 : 0;
    fit += demand; reasons.push('demand_routing:' + demand);
    const src = clamp(c.sourceYield, 0, 10, 5); fit += src; reasons.push('source_yield:' + src);
    const loc = c.town ? clamp(c.locationConfidence, 0, 10, 8)
      : c.state ? clamp(c.locationConfidence, 0, 10, 5) : 0;
    fit += loc; reasons.push('location:' + loc + (c.locationSource ? ':' + c.locationSource : ''));
    const hasIntent = INTENT_RE.test(t);
    const intent = hasIntent
      ? (URGENCY_RE.test(t) || DEADLINE_RE.test(t) ? 16 : 14)
      : (PROBLEM_RE.test(t) && trade ? 10 : 0);
    fit += intent; reasons.push('intent:' + intent);
    const completeness = (RESIDENTIAL_RE.test(t) ? 3 : 0) + (t.length >= 80 ? 2 : t.length >= 40 ? 1 : 0); fit += completeness; reasons.push('completeness:' + completeness);
    // TIMING 0-50 (unknown age => ceiling, never assumed fresh)
    let timing = 0;
    const h = c.hoursOld;
    const recency = !Number.isFinite(h) ? 4 : h <= 2 ? 20 : h <= 6 ? 17 : h <= 12 ? 14 : h <= 24 ? 11 : h <= 48 ? 7 : h <= 24 * 7 ? 3 : 0;
    timing += recency; reasons.push('recency:' + recency);
    const urg = URGENCY_RE.test(t) ? 10 : 0; timing += urg; reasons.push('urgency:' + urg);
    const dl = DEADLINE_RE.test(t) ? 10 : 0; timing += dl; reasons.push('deadline:' + dl);
    const verif = c.verifiedExists ? 5 : 0; timing += verif; reasons.push('verified_exists:' + verif);
    const open = c.stillOpen ? 5 : 0; timing += open; reasons.push('still_open:' + open);
    const total = fit + timing;
    const gates = hardGates({ ...c, trade, serviceMatches: matches });
    let tier = 'skip';
    if (!gates.length && total >= 75 && fit >= 30 && timing >= 35) tier = 'hot';
    else if (!gates.length && total >= 55) tier = 'standard';
    return { trade, trades, fit, timing, total, tier, gates, reasons, scoreVersion: SCORE_VERSION,
      service: topMatch ? topMatch.service : null,
      linkServiceName: topMatch ? topMatch.linkServiceName : null,
      mintAllowed: topMatch ? topMatch.mintAllowed : false,
      mintType: topMatch ? topMatch.mintType : null,
      serviceConfidence: topMatch ? topMatch.confidence : null,
      serviceMatches: matches ? matches.slice(0, 5) : [] };
  }
  function clamp(v, lo, hi, dflt) { return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt; }

  /* Per-claim draft check. BUG FIX vs hunter_v3.py: each claim maps to its
     OWN verified-fact key; one verified fact never disables other flags. */
  const CLAIM_RULES = [
    ['availability', /\bi'?m available\b/i], ['can_do', /\bi can (do|get|handle|fix)\b/i],
    ['local', /\bi'?m local\b/i], ['licensed', /\blicensed\b/i], ['insured', /\binsured\b/i],
    ['experience_years', /\b\d+\s*years\b/i], ['has_tools', /\bi have (a truck|tools|a ladder)\b/i],
    ['used_service', /\bi (used|found my \w+ through) working pros\b/i],
    ['similar_at_home', /\bhad something similar at my place\b/i],
    ['neighbor_referred', /\ba neighbor (pointed|referred) me\b/i],
  ];
  function claimCheck(draft, verifiedFacts) {
    const verified = new Set(verifiedFacts || []);
    return CLAIM_RULES.filter(([key, re]) => re.test(String(draft || '')) && !verified.has(key)).map(([key]) => key);
  }
  return { scoring: { SCORE_VERSION, TRADES, TRADE_KEYWORDS, INTENT_RE, PROBLEM_RE, parseAgeHours, classifyTrades, hardGates, scoreCandidate, claimCheck, CLAIM_RULES } };
});
