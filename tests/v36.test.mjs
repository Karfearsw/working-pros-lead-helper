/* v3.6: group discovery directory + cloud-ready sync + hotkeys.
   Benji: each bot/user finds groups, all merge into one big directory
   ranked by leads; "join this group" opens the group, human joins.
   Hotkeys so the extension works even when its UI isn't visible. */
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { registry } = require('../lib/registry.js');
const { hotkeys } = require('../lib/hotkeys.js');
const { geo } = require('../lib/geo.js');
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const seed = JSON.parse(read('data/group-seed.json'));

test('seed directory: watcher top producers present, marked seed', () => {
  assert.ok(seed.entries.length >= 50);
  const slugs = seed.entries.map((e) => e.slug);
  for (const s of ['eastbayri', 'WalthamResidents', 'swampscottnest', 'somerville.ma.community', 'OurNK']) assert.ok(slugs.includes(s), s);
  assert.ok(seed.entries.every((e) => e.seed && e.source === 'watcher-seed'));
  const east = seed.entries.find((e) => e.slug === 'eastbayri');
  assert.equal(east.historicalLeads, 16);
});

test('yield ranking: historical seed ranks, live data takes over', () => {
  const ranked = registry.rankDirectory(seed.entries, {});
  assert.ok(ranked[0].yieldScore >= ranked[5].yieldScore);
  assert.ok(ranked.slice(0, 10).some((e) => e.slug === 'eastbayri'));
  let entries = registry.mergeRegistry(seed.entries, []);
  for (let i = 0; i < 100; i++) entries = registry.recordScreening(entries, 'newtownri', { tier: i < 30 ? 'standard' : 'skip', town: 'New Town', state: 'RI' });
  const top = registry.rankDirectory(entries, {})[0];
  assert.equal(top.slug, 'newtownri');
  assert.equal(top.qualified, 30); assert.equal(top.screened, 100);
});

test('merge: counts max (no double-count on re-sync), joined sticky', () => {
  const a = [{ slug: 'g1', name: 'G1', screened: 50, qualified: 5, status: 'joined' }];
  const b = [{ slug: 'G1', name: 'G1', screened: 40, qualified: 9, status: 'unknown', memberCount: 1200 }];
  const [m] = registry.mergeRegistry(a, b);
  assert.equal(m.screened, 50); assert.equal(m.qualified, 9);
  assert.equal(m.status, 'joined'); assert.equal(m.memberCount, 1200);
});

test('capture parsing: slug/name/town/state/members/status', () => {
  const e = registry.parseGroupCapture({
    url: 'https://www.facebook.com/groups/WalthamResidents',
    title: 'Waltham, MA Residents | Facebook', heading: 'Waltham, MA Residents',
    bodyText: 'Public group · 45.1K members · Join group',
  }, geo.groupContext);
  assert.equal(e.slug, 'WalthamResidents'); assert.equal(e.town, 'Waltham');
  assert.equal(e.state, 'MA'); assert.equal(e.memberCount, 45100);
  assert.equal(e.status, 'not-joined'); assert.equal(e.source, 'operator-found');
  assert.equal(registry.parseGroupCapture({ url: 'https://www.facebook.com/groups/feed/' }, geo.groupContext), null);
  assert.equal(registry.parseMemberCount('12,345 members'), 12345);
  assert.equal(registry.parseMemberCount('1.2M members'), 1200000);
});

test('lookalike searches: Residents/Discussion/Neighbors across NE', () => {
  const out = registry.lookalikeSearches(geo.TOWNS, 5);
  assert.ok(out.length >= 6 * 5 * 3);
  assert.ok(out.some((s) => s.query.endsWith('Residents') && s.state === 'CT'));
  assert.ok(out.every((s) => s.url.startsWith('https://www.facebook.com/groups/search/groups/?q=')));
});

test('sync payload anonymization: whitelist only, PII cannot leave', () => {
  const dirty = [{ slug: 'g1', name: 'G1', screened: 10, qualified: 2,
    posterName: 'Jane Doe', postText: 'call me', permalink: 'https://facebook.com/groups/g1/posts/1',
    email: 'a@b.com', phone: '555-123-4567' }];
  const payload = registry.buildSyncPayload(dirty, 'install');
  const json = JSON.stringify(payload);
  for (const leak of ['Jane Doe', 'call me', 'posts/1', 'a@b.com', '555-123-4567']) assert.ok(!json.includes(leak), leak);
  assert.deepEqual(Object.keys(payload.entries[0]).sort(), [...registry.SYNC_FIELDS].sort());
  assert.equal(registry.parseSyncPayload(payload).ok, true);
  assert.equal(registry.parseSyncPayload({ type: 'lead' }).ok, false);
});

test('hotkeys: typing fields ignored, Alt map complete', () => {
  assert.equal(hotkeys.actionForEvent({ altKey: true, key: 'n', target: { tagName: 'BODY' } }), 'next-lead');
  assert.equal(hotkeys.actionForEvent({ altKey: true, key: 'l', target: { tagName: 'TEXTAREA' } }), null);
  assert.equal(hotkeys.actionForEvent({ altKey: true, key: 'd', target: { tagName: 'DIV', isContentEditable: true } }), null);
  assert.equal(hotkeys.actionForEvent({ altKey: true, key: 'c', target: { tagName: 'INPUT' } }), null);
  assert.equal(hotkeys.actionForEvent({ key: 'n', target: { tagName: 'BODY' } }), null);
  assert.equal(hotkeys.actionForEvent({ altKey: true, ctrlKey: true, key: 'n', target: { tagName: 'BODY' } }), null);
});

test('manifest 3.6.2: commands registered, registry+hotkeys load, seed web-accessible', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.version, '3.6.2');
  for (const [name, spec] of Object.entries(hotkeys.COMMANDS)) {
    assert.ok(m.commands[name], name);
    if (m.commands[name].suggested_key) assert.equal(m.commands[name].suggested_key.default, spec.suggested);
  }
  const js = m.content_scripts[0].js;
  assert.ok(js.indexOf('lib/registry.js') < js.indexOf('content/content.js'));
  assert.ok(js.indexOf('lib/hotkeys.js') < js.indexOf('content/content.js'));
  assert.ok(m.web_accessible_resources[0].resources.includes('data/group-seed.json'));
  assert.ok(!JSON.stringify(m).match(/discord\.com\/api\/webhooks|LINK_MAKER/));
});

test('wiring: heartbeat, capture, directory UI, sync endpoint, no auto-join', () => {
  const content = read('content/content.js');
  for (const s of ['WP_HEARTBEAT', 'WP_GROUP_CAPTURE', 'wp-add-group', 'wp-toast', 'nextLead', 'actionForEvent']) assert.ok(content.includes(s), s);
  const sw = read('background/service-worker.js');
  for (const s of ['WP_REGISTRY_GET', 'WP_REGISTRY_SYNC', 'WP_RESET_STATS', 'onCommand', 'recordScreening']) assert.ok(sw.includes(s), s);
  const popup = read('popup/popup.html') + read('popup/popup.js');
  for (const s of ['Group directory', 'Join this group', 'Find groups', 'debug-heartbeat', 'Alt+L']) assert.ok(popup.includes(s), s);
  const options = read('options/options.html');
  for (const s of ['Sync directory with relay', 'Export directory JSON', 'chrome://extensions/shortcuts', 'Alt+N']) assert.ok(options.includes(s), s);
  assert.ok(read('relay/server.mjs').includes("'/relay/registry'"));
  // Join button only opens the group page; nothing clicks Join.
  assert.ok(!/joinGroup|clickJoin|autoJoin\s*=\s*true/.test(content + popup));
});

test('manifest valid for Chrome: at most 4 commands carry suggested_key', () => {
  const m = JSON.parse(read('manifest.json'));
  const suggested = Object.entries(m.commands).filter(([, v]) => v.suggested_key);
  assert.ok(suggested.length <= 4, 'Chrome rejects manifest: too many shortcuts (' + suggested.length + ' > 4)');
  assert.deepEqual(suggested.map(([k]) => k).sort(), ['next-lead', 'open-directory', 'scan-now', 'toggle-panel']);
  // add-group/copy-draft stay bindable commands; in-page Alt+D/Alt+C cover them.
  assert.ok(m.commands['add-group'] && !m.commands['add-group'].suggested_key);
  assert.ok(m.commands['copy-draft'] && !m.commands['copy-draft'].suggested_key);
});

test('directory display limit covers full seed (v3.6.2: 40 cap hid half the seed)', () => {
  const popup = read('popup/popup.js');
  const m = popup.match(/limit:\s*(\d+)/);
  assert.ok(m, 'popup directory query declares a limit');
  assert.ok(Number(m[1]) >= seed.entries.length, 'limit ' + m[1] + ' >= seed ' + seed.entries.length);
  assert.equal(registry.rankDirectory(seed.entries, { limit: Number(m[1]) }).length, registry.rankDirectory(seed.entries, {}).length);
  assert.ok(popup.includes('of '), 'note shows shown-of-total honestly');
});
