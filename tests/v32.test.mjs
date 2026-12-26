import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { catalog } = require('../lib/catalog.js');
globalThis.WP3 = { catalog };
const { scoring } = require('../lib/scoring.js');

const cat = JSON.parse(fs.readFileSync(new URL('../data/services.json', import.meta.url)));
const idx = catalog.buildIndex(cat);
// Gabriel's canonical 106, character-for-character (handover Dec 25, 2026).
const CANONICAL_106 = ['Appliance repair','Appraisal','Architectural services','Basement finishing','Bathroom remodel','Blinds & shades','Cabinet installation','Carpet cleaning','Carpet installation','Chimney service','Closet organization','Commercial & Office Moving','Commercial cleaning','Concrete & patios','Countertop installation','Crawl space work','Deck building','Deck staining','Demolition','Door installation','Drain cleaning','Driveway paving','Driveway sealcoating','Dryer vent cleaning','Drywall & plastering','Duct cleaning','EV charger installation','Electrical','Energy audit','Estate cleanout','Excavation','Exterior painting','Fence installation','Fire damage restoration','Flooring','Foundation repair','Furniture & Appliance Shipping','Furniture assembly','Garage door repair','General contracting','General handyman','Generator installation','Glass & shower doors','Gutters & downspouts','HVAC / AC','Hardwood refinishing','Home additions','Home automation','Home inspection','Home photography & videography','Home security','Home staging','House cleaning','Insulation','Interior design','Interior painting','International Moving','International Shipping','Junk removal','Kitchen remodel','Land surveying','Landscaping','Lawn mowing','Leaf removal','Lighting installation','Loading & Unloading','Local Moving','Locksmith','Long-Distance Moving','Masonry','Mold remediation','Moving & hauling','Oil tank removal','Outdoor lighting','Packing & Unpacking','Pest control','Plumbing','Pool service','Post-construction cleaning','Pressure washing','Property management','Radon testing','Residential Moving','Retaining walls','Roofing','Septic services','Sheds','Siding','Snow Plow','Snow removal','Solar panel installation','Sprinkler & irrigation','Storage Services','Structural engineering','Stump grinding','Sump pump','TV mounting','Tile installation','Tree removal / trimming','Water damage restoration','Water filtration','Water heater installation & repair','Waterproofing','Well services','Window cleaning','Window replacement'];

test('catalog coverage: 106/106 canonical exact names carried + mintable', () => {
  assert.equal(CANONICAL_106.length, 106);
  const names = new Set(cat.services.map((s) => s.service));
  for (const name of CANONICAL_106) {
    assert.ok(names.has(name), 'missing canonical service: ' + name);
    assert.ok(catalog.isMintableName(name, idx), 'not mintable: ' + name);
  }
  assert.equal(cat.canonicalCount, 106);
  assert.equal(cat.count, 205); // 106 canonical + 99 mapped/unmapped candidates
  const mintNames = new Set(cat.services.filter((s) => s.mintAllowed).map((s) => s.linkServiceName));
  assert.equal(mintNames.size, 106);
  for (const n of mintNames) assert.ok(CANONICAL_106.includes(n), 'mint name not canonical: ' + n);
});

test('taxonomy: 15 original trades + 5 added buckets, every service assigned', () => {
  assert.equal(cat.originalCanonicalTrades15.length, 15);
  assert.deepEqual(cat.addedTradeBuckets, ['Moving & Storage', 'Construction & Remodeling',
    'Design, Inspection & Professional', 'Restoration & Environmental', 'Home Systems & Security']);
  assert.ok(cat.services.every((s) => cat.canonicalTrades.includes(s.trade)));
  const byName = Object.fromEntries(cat.services.map((s) => [s.service, s.trade]));
  assert.equal(byName['Local Moving'], 'Moving & Storage');
  assert.equal(byName['Locksmith'], 'Home Systems & Security');
  assert.equal(byName['Mold remediation'], 'Restoration & Environmental');
  assert.equal(byName['Home staging'], 'Design, Inspection & Professional');
  assert.equal(byName['Deck building'], 'Construction & Remodeling');
});

test('keyword matching: homeowner post language finds new services', () => {
  const cases = [
    ['Looking for a locksmith, locked out of my house, recommendations?', 'Locksmith'],
    ['Need movers next month, moving across town, anyone know a good moving company?', 'Local Moving'],
    ['Mold in basement after the flooding, looking for someone to help', 'Mold remediation'],
    ['Fridge not cooling anymore, looking for appliance repair recommendations', 'Appliance repair'],
    ['Need a home inspector before closing, any recommendations?', 'Home inspection'],
    ['Looking for someone to finish my basement this winter', 'Basement finishing'],
    ['Garage door spring snapped, need garage door repair today', 'Garage door repair'],
    ['Chimney sweep recommendations before heating season?', 'Chimney service'],
    ['Need storage unit for furniture while we renovate', 'Storage Services'],
    ['Radon test came back high, looking for radon mitigation', 'Radon testing'],
  ];
  for (const [text, expected] of cases) {
    const m = catalog.matchServices(text, idx);
    assert.ok(m.length, text);
    assert.equal(m[0].linkServiceName, expected, text + ' -> ' + JSON.stringify(m.slice(0, 3)));
    assert.equal(catalog.resolveMint(m[0]).ok, true, text);
    assert.equal(catalog.resolveMint(m[0]).service, expected);
  }
});

test('mint exactness: trade names and unmapped candidates never mint', () => {
  assert.equal(catalog.isMintableName('HVAC', idx), false); // trade, not service
  assert.equal(catalog.isMintableName('Roofing & Exteriors', idx), false);
  assert.equal(catalog.isMintableName('Cabinet painting', idx), false); // unmapped
  assert.equal(catalog.isMintableName('Tile install', idx), false); // candidate, not canonical
  assert.equal(catalog.isMintableName('Tile installation', idx), true);
  const unmapped = cat.services.find((s) => s.service === 'Wallpaper removal');
  assert.equal(unmapped.mintAllowed, false);
  assert.deepEqual(catalog.resolveMint({ ...unmapped, confidence: 0.99 }),
    { ok: false, error: 'unmapped_service_no_mint', logged: true });
  assert.equal(catalog.resolveMint(null).ok, false);
});

test('confidence floor: below floor no auto-mint; human pick overrides + logs', () => {
  const weak = { service: 'Locksmith', linkServiceName: 'Locksmith', mintAllowed: true, mintType: 'exact', confidence: 0.5 };
  const refused = catalog.resolveMint(weak);
  assert.equal(refused.ok, false);
  assert.equal(refused.error, 'below_confidence_floor_no_mint');
  const picked = catalog.resolveMint(weak, { humanPicked: true });
  assert.equal(picked.ok, true);
  assert.equal(picked.service, 'Locksmith');
  assert.equal(picked.humanOverride, true);
  assert.equal(picked.floor, catalog.CONFIDENCE_FLOOR);
});

test('scoring wired to catalog: new-trade posts classify + carry exact service', () => {
  const r = scoring.scoreCandidate({
    text: 'Looking for a locksmith ASAP, locked out of my house, need help today, recommendations please',
    hoursOld: 1, hasPermalink: true, verifiedExists: true, stillOpen: true,
    town: 'Hartford', state: 'CT', catalog: idx,
  });
  assert.equal(r.trade, 'Home Systems & Security');
  assert.equal(r.linkServiceName, 'Locksmith');
  assert.equal(r.mintAllowed, true);
  assert.ok(!r.gates.includes('no_canonical_trade'));
  const mv = scoring.scoreCandidate({
    text: 'Need movers next month, moving across town, anyone know a good moving company? House in Providence',
    hoursOld: 2, hasPermalink: true, town: 'Providence', state: 'RI', catalog: idx,
  });
  assert.equal(mv.trade, 'Moving & Storage');
  assert.equal(mv.linkServiceName, 'Local Moving');
});

test('manifest 3.5.0 loads catalog before scoring; catalog web-accessible', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url)));
  assert.equal(m.version, '3.5.0');
  const js = m.content_scripts[0].js;
  assert.ok(js.indexOf('lib/catalog.js') !== -1 && js.indexOf('lib/catalog.js') < js.indexOf('lib/scoring.js'));
  assert.ok(m.web_accessible_resources[0].resources.includes('data/services.json'));
});
