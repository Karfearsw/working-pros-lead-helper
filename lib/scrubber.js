/* Fail-closed scrubber: anything leaving the browser is structured-only.
   If a free-text field matches PII patterns, the field is DROPPED and the
   event logged — never sent, never partially redacted-and-sent. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PATTERNS = [
    ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
    ['phone', /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/],
    ['phone_compact', /\b\d{10}\b/],
    ['url', /https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}/i],
    ['handle', /(^|\s)@[a-z0-9_.]{2,}/i],
    ['zip_plus4', /\b\d{5}-\d{4}\b/],
    ['street_address', /\b\d{1,6}\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Blvd|Way|Pl|Place)\b/],
    ['webhook', /discord(?:app)?\.com\/api\/webhooks\//i],
    ['secret_like', /\b(?:sk|pk|api[_-]?key|token|secret)[_-]?[A-Za-z0-9]{12,}\b/i],
  ];
  function scanText(value) {
    if (typeof value !== 'string') return [];
    return PATTERNS.filter(([, re]) => re.test(value)).map(([name]) => name);
  }
  // Allowlist of structured fields that may egress. Everything else dropped.
  const EGRESS_FIELDS = ['wpId','tier','fit','timing','total','trade','subneed','urgency','timeline','town','state','confidence','sourceCategory','ageBucket','temperature','reasons','scoreVersion','gateOutcome','firstSeenAt','consentState','action'];
  function scrubEgress(record) {
    const clean = {}, dropped = [];
    for (const [k, v] of Object.entries(record || {})) {
      if (!EGRESS_FIELDS.includes(k)) { dropped.push({ field: k, reason: 'not_allowlisted' }); continue; }
      if (Array.isArray(v)) {
        const bad = v.flatMap((x) => scanText(String(x)));
        if (bad.length) { dropped.push({ field: k, reason: bad.join(',') }); continue; }
        clean[k] = v.map(String).slice(0, 12); continue;
      }
      if (typeof v === 'string') {
        const bad = scanText(v);
        if (bad.length) { dropped.push({ field: k, reason: bad.join(',') }); continue; }
        clean[k] = v.slice(0, 120); continue;
      }
      if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
      else if (typeof v === 'boolean' || v === null) clean[k] = v;
      else dropped.push({ field: k, reason: 'unsupported_type' });
    }
    return { clean, dropped, ok: dropped.length === 0 };
  }
  return { scrubber: { PATTERNS, scanText, scrubEgress, EGRESS_FIELDS } };
});
