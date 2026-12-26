/* Drafts: matching-service voice, NO invented first-person claims.
   Human reviews/edits and clicks Post. No-pitch groups: helpful only. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TIPS = {
    'Plumbing': 'a photo of the problem area helps a plumber tell a quick fix from a bigger job before anyone comes out',
    'Roofing & Exteriors': 'ask whether the quote includes drip edge and flashing — that is where surprise add-ons hide',
    'HVAC': 'the unit brand, model, and age speed up every quote',
    'Electrical': 'whether it is one outlet or the whole circuit changes the quote completely',
    'Handyman': 'one list of every small job beats separate minimum-charge visits',
  };
  function buildDraft(opts) {
    const { trade, noPitch, tone } = opts || {};
    const tip = TIPS[trade] || 'get the quote in writing with the scope spelled out';
    if (noPitch) return 'Quick tip that helps with this: ' + tip + '. Hope it gets sorted quickly!';
    if (tone === 'concise') return 'Quick tip: ' + tip + '. Working Pros can also match you with a local pro if you want to skip cold-calling a list.';
    return 'Quick tip: ' + tip + '. If the recommendations here do not pan out, Working Pros matches homeowners with local pros for exactly this kind of job.';
  }
  return { drafts: { buildDraft, TIPS } };
});
