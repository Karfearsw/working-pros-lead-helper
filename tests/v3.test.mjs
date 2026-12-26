import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { scoring } = require('../lib/scoring.js');
const { scrubber } = require('../lib/scrubber.js');
const { url } = require('../lib/url.js');
const { temperature } = require('../lib/temperature.js');
const { config } = require('../lib/config.js');
const { drafts } = require('../lib/drafts.js');
const { egress } = require('../lib/egress.js');
const { discovery } = require('../lib/discovery.js');

const HOT = { text: 'Looking for a plumber ASAP, burst pipe flooding my basement, need help today in our house, recommendations please', hoursOld: 1, hasPermalink: true, verifiedExists: true, stillOpen: true, town: 'Providence', state: 'RI', locationConfidence: 10, demandRouting: 10, sourceYield: 10 };

test('hot tier: total>=75 fit>=30 timing>=35 gates pass', () => {
  const r = scoring.scoreCandidate(HOT);
  assert.equal(r.trade, 'Plumbing'); assert.equal(r.tier, 'hot');
  assert.ok(r.total >= 75 && r.fit >= 30 && r.timing >= 35); assert.deepEqual(r.gates, []);
});
test('boundary: stale 49h homeowner gated out', () => {
  assert.ok(scoring.scoreCandidate({ ...HOT, hoursOld: 49 }).gates.includes('stale_over_48h'));
});
test('boundary: exactly 48h not stale', () => {
  assert.ok(!scoring.scoreCandidate({ ...HOT, hoursOld: 48 }).gates.includes('stale_over_48h'));
});
test('unknown age gets timing ceiling, not assumed fresh', () => {
  const r = scoring.scoreCandidate({ ...HOT, hoursOld: NaN });
  assert.ok(r.reasons.includes('recency:4'));
});
test('self-promo / funnel / job-seeker rejected', () => {
  for (const t of ['Hire me, plumber looking for work', 'Join our marketplace, plumbers needed', 'Roof for sale, looking for buyer']) {
    assert.ok(scoring.hardGates({ text: t, hasPermalink: true, hoursOld: 1 }).includes('reject_pattern'), t);
  }
});
test('multi-trade gated', () => {
  const r = scoring.scoreCandidate({ text: 'Looking for plumber and electrician and roofer, need recommendations for my house', hoursOld: 2, hasPermalink: true });
  assert.ok(r.gates.includes('multi_trade'));
});
test('no permalink gated', () => {
  assert.ok(scoring.scoreCandidate({ ...HOT, hasPermalink: false }).gates.includes('no_permalink'));
});
test('trades = 15 original + 5 added buckets (v3.2)', () => assert.equal(scoring.TRADES.length, 20));
test('claim check: per-claim, one verified does not clear others', () => {
  const flags = scoring.claimCheck("I'm available and licensed, I found my guy through Working Pros", ['availability']);
  assert.deepEqual(flags.sort(), ['licensed', 'used_service']);
});
test('drafts contain no unverified claims', () => {
  for (const noPitch of [true, false]) assert.deepEqual(scoring.claimCheck(drafts.buildDraft({ trade: 'Plumbing', noPitch }), []), []);
});
// Scrubber canaries — planted PII must fail closed
test('canary: phone/email/url/handle/address/zip+4 dropped', () => {
  const { clean, dropped } = scrubber.scrubEgress({
    wpId: 'WP-ABC', trade: 'Plumbing', town: 'call 401-555-1234',
    subneed: 'email me at a@b.com', urgency: 'see https://example.com',
    timeline: '@somehandle', state: 'RI 02908-1234', confidence: '12 Main Street',
    snippet: 'raw post text', postUrl: 'https://facebook.com/groups/x/posts/1', name: 'Jane',
  });
  assert.equal(clean.wpId, 'WP-ABC'); assert.equal(clean.trade, 'Plumbing');
  for (const f of ['town','subneed','urgency','timeline','state','confidence','snippet','postUrl','name'])
    assert.ok(!(f in clean), f + ' must be dropped');
  assert.ok(dropped.length >= 9);
});
test('canary: webhook-shaped value dropped', () => {
  assert.ok(scrubber.scanText('https://discord.com/api/' + 'webhooks/123/abc').includes('webhook'));
});
// Bare-group-URL bug fix
test('bare group URL is not a permalink', () => {
  assert.equal(url.isPermalink('https://www.facebook.com/groups/OurNK'), false);
  assert.equal(url.isPermalink('https://www.facebook.com/groups/OurNK/'), false);
  assert.equal(url.canonicalPermalink('https://www.facebook.com/groups/OurNK'), null);
});
test('real permalink accepted, query stripped', () => {
  assert.equal(url.isPermalink('https://www.facebook.com/groups/OurNK/posts/123456/?comment_id=9'), true);
  assert.equal(url.canonicalPermalink('https://www.facebook.com/groups/OurNK/posts/123456/?x=1'), 'https://www.facebook.com/groups/OurNK/posts/123456/');
});
// Temperature boundary bug fix
test('temperature boundaries 7/14/21 inclusive warmer band', () => {
  assert.equal(temperature.temperatureForAgeDays(7), 'hot');
  assert.equal(temperature.temperatureForAgeDays(14), 'warm');
  assert.equal(temperature.temperatureForAgeDays(21), 'cool');
  assert.equal(temperature.temperatureForAgeDays(7.01), 'warm');
  assert.equal(temperature.temperatureForAgeDays(22), 'cold');
  assert.equal(temperature.temperatureForAgeDays(NaN), 'unknown');
});
test('config: remote cannot set urls/tokens/kill-switch; join cap ceiling 25', () => {
  // Dec 26, 2026: both approval gates removed (Benji + Gabriel "Full go");
  // outreachApproved defaults true as a local kill-switch only.
  const c = config.mergeConfig({ backendUrl: 'https://evil.example', relayUrl: 'https://evil.example', installToken: 'wp3_evil', outreachApproved: false, joinDailyCap: 99, detectionEnabled: false }, null);
  assert.equal(c.backendUrl, ''); assert.equal(c.relayUrl, ''); assert.equal(c.installToken, '');
  assert.equal(c.outreachApproved, true);
  assert.equal(c.joinDailyCap, 25); assert.equal(c.detectionEnabled, false);
  assert.equal(config.DEFAULT_CONFIG.discordWebhookUrl, '');
  assert.deepEqual(config.DEFAULT_CONFIG.marketStates, ['RI','MA','CT','NH','ME','VT']);
});
test('egress backoff honors Retry-After; dead after 8', () => {
  assert.equal(egress.backoffMs(1, 30), 30000);
  assert.equal(egress.markFailed({ attempts: 7 }, 0).dead, true);
});
test('intake card is structured, no url/snippet', () => {
  const card = egress.intakeCard({ wpId: 'WP-1', trade: 'Plumbing', town: 'Providence', state: 'RI', tier: 'hot', fit: 40, timing: 40, total: 80 });
  assert.ok(card.includes('#v2-intake') === false && card.includes('WP-1') && !/https?:/.test(card));
});
test('discovery: join cap + radar expiry', () => {
  assert.equal(discovery.joinPlan(8, 8).remaining, 0);
  const now = Date.now();
  assert.equal(discovery.radarQueue([{ total: 90, firstSeenAt: now - 8 * 864e5 }, { total: 80, firstSeenAt: now }], now).length, 1);
});
test('services catalog: all 106 canonical exact + candidates, 20 trades', () => {
  const cat = JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url)));
  assert.equal(cat.canonicalCount, 106);
  assert.equal(cat.canonicalTrades.length, 20);
  assert.equal(cat.originalCanonicalTrades15.length, 15);
  assert.ok(cat.services.every((s) => scoring.TRADES.includes(s.trade)));
  assert.ok(cat.services.every((s) => Array.isArray(s.keywords) && s.keywords.length >= 1));
});
test('bundle defaults contain no webhook/key material', () => {
  const defaults = fs.readFileSync(new URL('../config/defaults.json', import.meta.url), 'utf8');
  assert.ok(!/webhooks\/\d/.test(defaults));
});
