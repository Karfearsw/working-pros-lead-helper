/* v3.5 live-diagnosis regression suite. v3.4 fixtures scored clean
   message text and passed, but live in Benji's Chrome after reload:
   zero badges across eastbayri / somerville.ma.community /
   WalthamResidents (~80 posts), same near-misses not badging.
   Simulated live extraction found the gaps:
   1. no_permalink hard gate — badge spotting required a permalink
      the feed article may not expose; egress still requires it.
   2. Whole-article text dragged in COMMENTS: other-trade comments
      fired multi_trade, pro comments could fire reject_pattern.
   3. Age NaN (absolute aria-labels unscanned / comment ages picked)
      dropped totals below the standard threshold.
   4. Badge nodes inserted into React articles get wiped on
      re-render and the one-shot seen set never re-injected.
   5. Auth-wall pause never reset.
   Catalog load was NOT the cause: manifest web_accessible_resources
   already declares data/services.json (asserted below), and legacy
   trade keywords badge even with catalog null. */
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { catalog } = require('../lib/catalog.js');
globalThis.WP3 = { catalog };
const { scoring } = require('../lib/scoring.js');
const { geo } = require('../lib/geo.js');
const { extract } = require('../lib/extract.js');
const { url: urlLib } = require('../lib/url.js');
const idx = catalog.buildIndex(JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url))));

// Simulate content.js v3.5 process(): message-node extraction,
// timestamp-link age, group location, badge scoring without the
// permalink gate, verified by DOM presence.
function scoreLive({ messageText, articleText, group, ageCandidates, headerText, permalink }) {
  const picked = extract.pickMessageText({ messageText, articleText });
  const h = extract.extractAgeHours({ candidates: ageCandidates || [], headerText: headerText || '' }, Date.UTC(2026, 11, 26, 7, 0));
  const townHit = geo.detectTown(picked.text);
  const ctx = geo.groupContext(group);
  const r = scoring.scoreCandidate({
    text: picked.text, hoursOld: h, hasPermalink: !!permalink,
    requirePermalink: false, verifiedExists: true, stillOpen: !!permalink,
    town: townHit ? townHit.town : ctx && ctx.town,
    state: townHit ? townHit.state : ctx && ctx.state,
    locationConfidence: townHit ? 9 : ctx ? ctx.locationConfidence : 0,
    locationSource: townHit ? 'text' : 'group',
    sourceYield: 6, catalog: idx,
  });
  return { ...r, picked, ageHours: h };
}

const ROOF_MSG = 'Looking for a roof guy — a few shingles came off in the storm and I need someone to take a look. Recommendations?';
const ROOF_ARTICLE = 'Jane Doe Barrington, Warren, and Bristol Community Group 2h · ' + ROOF_MSG +
  ' Like Comment Share 14 comments John Smith Call ABC Roofing, licensed and insured, they did our gutters and siding last year. 1h Like Reply' +
  ' Mary Jones We used a handyman for our fence repair and painting. 45m Like Reply Write a comment...';

test('live: comments no longer kill the lead via multi_trade (message node wins)', () => {
  const r = scoreLive({ messageText: ROOF_MSG, articleText: ROOF_ARTICLE, group: 'eastbayri',
    ageCandidates: [{ text: '2h', label: 'December 26, 2026 at 5:00 AM', isPermalink: true }], permalink: true });
  assert.equal(r.picked.source, 'message-node');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r.gates));
  assert.equal(r.trade, 'Roofing & Exteriors');
});

test('live: article fallback cuts engagement chrome + comments tail', () => {
  const picked = extract.pickMessageText({ messageText: '', articleText: ROOF_ARTICLE });
  assert.equal(picked.source, 'article-stripped');
  assert.ok(!/handyman|fence repair/i.test(picked.text), picked.text);
});

test('live: no permalink still badges; egress gate unchanged by default', () => {
  const r = scoreLive({ messageText: ROOF_MSG, group: 'eastbayri',
    ageCandidates: [{ text: '2h', isPermalink: false }], permalink: false });
  assert.notEqual(r.tier, 'skip', JSON.stringify(r.gates));
  assert.ok(!r.gates.includes('no_permalink'));
  // Default scoring (egress semantics) still gates on permalink.
  const gated = scoring.scoreCandidate({ text: ROOF_MSG, hoursOld: 2, hasPermalink: false, catalog: idx });
  assert.ok(gated.gates.includes('no_permalink'));
});

test('live: absolute FB aria-label age parses; comment ages never picked', () => {
  const now = Date.UTC(2026, 11, 26, 7, 0);
  assert.equal(extract.parseTimestampLabel('December 26, 2026 at 5:00 AM', now), 2);
  assert.equal(extract.parseTimestampLabel('2 hours ago', now), 2);
  assert.ok(Math.abs(extract.parseTimestampLabel('Dec 24 at 7:00 AM', now) - 48) < 0.01);
  const h = extract.extractAgeHours({ candidates: [
    { text: 'Jane Doe', label: 'Jane Doe', isPermalink: false },
    { text: '45m', label: '45 minutes ago', isPermalink: false }, // comment age, not age-token link order winner
    { text: '2h', label: 'December 26, 2026 at 5:00 AM', isPermalink: true },
  ], headerText: 'Jane Doe 2h' }, now);
  assert.equal(h, 2);
});

test('live: leaking water heater with comment noise badges Plumbing', () => {
  const msg = 'Our water heater is leaking all over the basement floor. Anyone know a good plumber who can come out soon?';
  const article = 'Tom Ray Somerville, MA Community 5h ' + msg +
    ' Like Comment Share 8 comments Ann Lee Same with our furnace, HVAC guy came same day, also our electrician for the panel.';
  const r = scoreLive({ messageText: msg, articleText: article, group: 'somerville.ma.community',
    ageCandidates: [{ text: '5h', isPermalink: true }], permalink: true });
  assert.equal(r.trade, 'Plumbing');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r.gates));
});

test('live: truncated See-more message still badges', () => {
  const r = scoreLive({ messageText: ROOF_MSG.slice(0, 90) + '... See more', group: 'eastbayri',
    ageCandidates: [{ text: '2h', isPermalink: true }], permalink: false });
  assert.notEqual(r.tier, 'skip', JSON.stringify(r.gates));
});

test('false positives still skip live-shaped: salon, tutor, website offer', () => {
  for (const [msg, group] of [
    ['Looking for Dominican hair salon recommendations in the area — where do you all go for a blowout?', 'WalthamResidents'],
    ['Looking for a physics tutor for my college student this semester. Recommendations appreciated!', 'somerville.ma.community'],
    ['I build websites for small businesses — now booking new clients, DM me to book your site!', 'swampscottnest'],
  ]) {
    const r = scoreLive({ messageText: msg, group, ageCandidates: [{ text: '2h', isPermalink: true }], permalink: true });
    assert.equal(r.tier, 'skip', msg);
  }
});

test('permalink: multi_permalinks canonicalizes; bare group URL still rejected', () => {
  assert.equal(
    urlLib.canonicalPermalink('https://www.facebook.com/groups/eastbayri/?multi_permalinks=12345&__cft__[0]=x'),
    'https://www.facebook.com/groups/eastbayri/posts/12345/');
  assert.equal(urlLib.canonicalPermalink('https://www.facebook.com/groups/eastbayri/'), null);
  assert.equal(
    urlLib.canonicalPermalink('https://www.facebook.com/groups/467123/posts/987/?__cft__[0]=x'),
    'https://www.facebook.com/groups/467123/posts/987/');
});

test('manifest 3.5.0: extract loads before content; catalog web-accessible (prime suspect cleared)', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url)));
  assert.equal(m.version, '3.5.0');
  const js = m.content_scripts[0].js;
  assert.ok(js.indexOf('lib/extract.js') !== -1 && js.indexOf('lib/extract.js') < js.indexOf('content/content.js'));
  assert.ok(m.web_accessible_resources[0].resources.includes('data/services.json'));
  assert.ok(m.web_accessible_resources[0].matches.some((x) => x.includes('facebook.com')));
});

test('content: badge re-assert, wall unpause, debug record wired', () => {
  const src = fs.readFileSync(new URL('../content/content.js', import.meta.url), 'utf8');
  assert.match(src, /badgeRegistry/);
  assert.match(src, /reassertBadges/);
  assert.match(src, /paused = false; \/\/ wall gone/);
  assert.match(src, /requirePermalink: false/);
  assert.match(src, /extractionSource: picked\.source/);
  assert.match(src, /WP_CATALOG/);
  const sw = fs.readFileSync(new URL('../background/service-worker.js', import.meta.url), 'utf8');
  assert.match(sw, /topGates/);
  const popup = fs.readFileSync(new URL('../popup/popup.html', import.meta.url), 'utf8');
  assert.match(popup, /debug-last/);
  assert.match(popup, /V3\.5/);
});
