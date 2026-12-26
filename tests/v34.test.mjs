/* v3.4 scorer tune regression suite. Fixtures are paraphrases of the
   live near-misses from Benji's Chrome, Dec 26, 2026 (Screened 203 /
   Qualified 0, ~90 posts across four NE town groups, zero badges).
   Real service posts must badge; salon/tutor/website-offer must not
   badge as homeowner leads; pro ads route to Pro Radar only. */
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { catalog } = require('../lib/catalog.js');
globalThis.WP3 = { catalog };
const { scoring } = require('../lib/scoring.js');
const { geo } = require('../lib/geo.js');
const { radars } = require('../lib/radars.js');
const idx = catalog.buildIndex(JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url))));

// Simulate content.js v3.4: group context location, source yield,
// FB age-label parsing.
function scoreInGroup(text, group, ageText) {
  const townHit = geo.detectTown(text);
  const ctx = geo.groupContext(group);
  return scoring.scoreCandidate({
    text, hoursOld: scoring.parseAgeHours(ageText), hasPermalink: true,
    verifiedExists: true, stillOpen: true,
    town: townHit ? townHit.town : ctx && ctx.town,
    state: townHit ? townHit.state : ctx && ctx.state,
    locationConfidence: townHit ? 9 : ctx ? ctx.locationConfidence : 0,
    locationSource: townHit ? 'text' : 'group',
    sourceYield: 6, catalog: idx,
  });
}

test('live near-miss: "looking for a roof guy" badges Roofing', () => {
  const r = scoreInGroup('Looking for a roof guy — a few shingles came off in the storm and I need someone to take a look. Recommendations?', 'eastbayri', '2 hrs');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r));
  assert.equal(r.trade, 'Roofing & Exteriors');
  assert.equal(r.linkServiceName, 'Roofing');
});

test('live near-miss: leaking water heater badges Plumbing (hot)', () => {
  const r = scoreInGroup('Our water heater is leaking all over the basement floor. Anyone know a good plumber who can come out soon?', 'somerville.ma.community', '5h');
  assert.equal(r.trade, 'Plumbing');
  assert.equal(r.tier, 'hot', JSON.stringify(r));
});

test('live near-miss: siding repair badges', () => {
  const r = scoreInGroup('Need siding repair on our house — a section of vinyl siding cracked and is hanging loose. Who do you recommend?', 'somerville.ma.community', '3 hrs');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r));
  assert.equal(r.trade, 'Roofing & Exteriors');
});

test('live near-miss: storm-damaged exterior wall ASAP badges hot', () => {
  const r = scoreInGroup('Help fixing a storm-damaged exterior wall ASAP — siding and trim got ripped off last night and rain is getting in. Need someone today if possible.', 'eastbayri', '1 hr');
  assert.equal(r.tier, 'hot', JSON.stringify(r));
});

test('live near-miss: strange sound from basement pipes badges Plumbing', () => {
  const r = scoreInGroup('Strange sound coming from the basement pipes whenever we run water upstairs. Has anyone dealt with this? Looking for a plumber to check it out.', 'eastbayri', '4 hrs');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r));
  assert.equal(r.trade, 'Plumbing');
});

test('live near-miss: fallen tree limbs badges Landscaping & Yard', () => {
  const r = scoreInGroup('Fallen tree limbs all over the yard after the storm, one big branch is hanging over the driveway. Need help getting them removed.', 'eastbayri', '6 hrs');
  assert.notEqual(r.tier, 'skip', JSON.stringify(r));
  assert.equal(r.trade, 'Landscaping & Yard');
});

test('false-positive discipline: salon recommendations do not badge', () => {
  const r = scoreInGroup('Looking for Dominican hair salon recommendations in the area — where do you all go for a blowout?', 'WalthamResidents', '2 hrs');
  assert.equal(r.tier, 'skip');
  assert.ok(r.gates.includes('no_canonical_trade'));
});

test('false-positive discipline: physics tutor does not badge', () => {
  const r = scoreInGroup('Looking for a physics tutor for my college student this semester. Recommendations appreciated!', 'somerville.ma.community', '3 hrs');
  assert.equal(r.tier, 'skip');
  assert.ok(r.gates.includes('no_canonical_trade'));
});

test('false-positive discipline: website offer does not badge as lead or pro', () => {
  const text = 'I build websites for small businesses — now booking new clients, DM me to book your site!';
  const r = scoreInGroup(text, 'swampscottnest', '5 hrs');
  assert.equal(r.tier, 'skip');
  assert.equal(r.trade, null); // content.js: pro badge requires a trade
});

test('pro ad routes to Pro Radar only, never a homeowner lead', () => {
  const text = 'Licensed and insured plumber, free estimates, call today — serving the North Shore, family owned, 20 years of experience!';
  const r = scoreInGroup(text, 'swampscottnest', '2 hrs');
  assert.equal(r.tier, 'skip');
  assert.equal(radars.classifyRadar({ text, tier: r.tier, hasDraft: false }), 'pro');
});

test('group context: town/state parsed from group slug', () => {
  assert.deepEqual(geo.groupContext('WalthamResidents'), { town: 'Waltham', state: 'MA', locationConfidence: 8, source: 'group' });
  assert.deepEqual(geo.groupContext('eastbayri'), { town: 'East Bay', state: 'RI', locationConfidence: 8, source: 'group' });
  assert.deepEqual(geo.groupContext('somerville.ma.community'), { town: 'Somerville', state: 'MA', locationConfidence: 8, source: 'group' });
  assert.deepEqual(geo.groupContext('swampscottnest'), { town: 'Swampscott', state: 'MA', locationConfidence: 8, source: 'group' });
  assert.equal(geo.groupContext('OurNK').town, 'North Kingstown');
  assert.equal(geo.groupContext(''), null);
  assert.equal(geo.groupContext('some-random-group'), null);
});

test('age parser: FB timestamp labels', () => {
  assert.equal(scoring.parseAgeHours('2 hrs'), 2);
  assert.equal(scoring.parseAgeHours('1 hr'), 1);
  assert.equal(scoring.parseAgeHours('5h'), 5);
  assert.equal(scoring.parseAgeHours('45m'), 0.75);
  assert.equal(scoring.parseAgeHours('12 mins'), 0.2);
  assert.equal(scoring.parseAgeHours('3d'), 72);
  assert.equal(scoring.parseAgeHours('2 days'), 48);
  assert.equal(scoring.parseAgeHours('Yesterday'), 24);
  assert.ok(scoring.parseAgeHours('Just now') < 1);
  assert.ok(Number.isNaN(scoring.parseAgeHours('December 24')));
  assert.ok(Number.isNaN(scoring.parseAgeHours('')));
});

test('in-feed fit no longer caps below hot threshold', () => {
  // No town in text, no caller demand routing: group context +
  // match-derived demand + source yield carry fit past 30.
  const r = scoreInGroup('Looking for a roof guy — a few shingles came off in the storm and I need someone to take a look. Recommendations?', 'eastbayri', '2 hrs');
  assert.ok(r.fit >= 30, 'fit ' + r.fit);
  assert.ok(r.reasons.some((x) => x.startsWith('location:8:group')));
});
