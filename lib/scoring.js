/* V3 scoring: canonical 15 trades, hard gates, fit/timing (v3.1 proposal,
   versioned — not Benji/Gabriel-approved gates until replay passes).
   Hot = total>=75 AND fit>=30 AND timing>=35 AND gates pass.
   Pure module: same code in content script and node tests. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SCORE_VERSION = 'v3.1-proposal-1';
  const TRADES = ['Plumbing','Electrical','HVAC','Roofing & Exteriors','Painting & Drywall','Flooring & Tile','Kitchen & Bath','Handyman','Landscaping & Yard','Snow & Ice','Cleaning','Pest & Wildlife','Insulation & Energy','Pool & Spa','Hauling & Dumpsters'];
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
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TRADE_RES = Object.entries(TRADE_KEYWORDS).map(([trade, kws]) => [trade, new RegExp('\\b(?:' + kws.map(esc).join('|') + ')', 'i')]);
  const INTENT_RE = /\b(looking for|need(s)?\b.{0,30}\b(help|someone|a pro|recommend)|recommend(ations?)?|hiring|who can|get (a )?quote|estimate|anyone know|suggestions|referral|in need of)\b/i;
  const REJECT_RE = /\b(hire me|looking for work|join our (marketplace|network|platform)|registration (is )?required|commercial (property|building|lot)|for sale|dm me to (book|order)|now booking|licensed and insured, call)\b/i;
  const URGENCY_RE = /\b(asap|today|urgent|this week|no heat|no water|burst|flooding|emergency)\b/i;
  const DEADLINE_RE = /\b(by (monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|this weekend|next week)|before (winter|the holidays|closing))\b/i;
  const RESIDENTIAL_RE = /\b(house|home|apartment|condo|yard|driveway|garage|basement|kitchen|bathroom|roof|my place|our home)\b/i;

  function classifyTrades(text) {
    const t = String(text || '');
    return TRADE_RES.filter(([, re]) => re.test(t)).map(([trade]) => trade);
  }
  // c: {text, trade?, sourceYield(0-10), demandRouting(0-10), town, state,
  //     locationConfidence(0-10), hoursOld, verifiedExists, stillOpen,
  //     hasPermalink, kind}
  function hardGates(c) {
    const fails = [], t = String(c.text || '');
    const trades = classifyTrades(t).length ? classifyTrades(t) : (c.trade ? [c.trade] : []);
    if (!trades.length || !TRADES.includes(trades[0])) fails.push('no_canonical_trade');
    if (trades.length > 1) fails.push('multi_trade');
    if (!INTENT_RE.test(t)) fails.push('no_hiring_intent');
    if (REJECT_RE.test(t)) fails.push('reject_pattern');
    if (/working pros|workinpros/i.test(t)) fails.push('already_mentions_working_pros');
    if (t.trim().length < 15) fails.push('too_short');
    if ((c.kind || 'homeowner') === 'homeowner' && Number.isFinite(c.hoursOld) && c.hoursOld > 48) fails.push('stale_over_48h');
    if (!c.hasPermalink) fails.push('no_permalink');
    return fails;
  }
  function scoreCandidate(c) {
    const t = String(c.text || ''), reasons = [];
    const trades = c.trade ? [c.trade] : classifyTrades(t);
    const trade = trades[0] || null;
    // FIT 0-50
    let fit = 0;
    const demand = clamp(c.demandRouting, 0, 10, 5); fit += demand; reasons.push('demand_routing:' + demand);
    const src = clamp(c.sourceYield, 0, 10, 3); fit += src; reasons.push('source_yield:' + src);
    const loc = c.town ? clamp(c.locationConfidence, 0, 10, 7) : 0; fit += loc; reasons.push('location:' + loc);
    const intent = INTENT_RE.test(t) ? (URGENCY_RE.test(t) || DEADLINE_RE.test(t) ? 15 : 11) : 0; fit += intent; reasons.push('intent:' + intent);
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
    const gates = hardGates({ ...c, trade });
    let tier = 'skip';
    if (!gates.length && total >= 75 && fit >= 30 && timing >= 35) tier = 'hot';
    else if (!gates.length && total >= 55) tier = 'standard';
    return { trade, trades, fit, timing, total, tier, gates, reasons, scoreVersion: SCORE_VERSION };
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
  return { scoring: { SCORE_VERSION, TRADES, TRADE_KEYWORDS, classifyTrades, hardGates, scoreCandidate, claimCheck, CLAIM_RULES } };
});
