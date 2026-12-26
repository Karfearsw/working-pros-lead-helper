import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { geo } = require('../lib/geo.js');
const { sources } = require('../lib/sources.js');
const { relay } = require('../lib/relay.js');
const { radars } = require('../lib/radars.js');
const { discovery } = require('../lib/discovery.js');
const { config } = require('../lib/config.js');
const { scrubber } = require('../lib/scrubber.js');
const { createRelay, channelsFor: relayChannels, scrubRecord } = await import('../relay/server.mjs');

// --- Geo: all six NE states ---
test('geo: detects all six NE states', () => {
  assert.equal(geo.detectState('plumber in Providence, RI'), 'RI');
  assert.equal(geo.detectState('roofer needed in Worcester Massachusetts'), 'MA');
  assert.equal(geo.detectState('handyman in Hartford, CT'), 'CT');
  assert.equal(geo.detectState('snow removal in Manchester NH'), 'NH');
  assert.equal(geo.detectState('roof leak in Portland Maine'), 'ME');
  assert.equal(geo.detectState('electrician in Burlington, VT'), 'VT');
  assert.equal(geo.detectState('need help in Austin, TX'), null);
  assert.equal(geo.detectState('HELP ME please'), null); // pronoun is not Maine
});
test('geo: routing — intake + state + hot all six', () => {
  for (const st of geo.NE_STATES) {
    assert.deepEqual(geo.channelsFor({ state: st, tier: 'hot' }),
      ['#v2-intake', '#' + st.toLowerCase() + '-leads', '#hs-hot-leads']);
    assert.deepEqual(geo.channelsFor({ state: st, tier: 'standard' }),
      ['#v2-intake', '#' + st.toLowerCase() + '-leads']);
  }
  assert.deepEqual(geo.channelsFor({ state: 'TX', tier: 'hot' }), ['#v2-intake', '#nationwide-leads']);
  assert.deepEqual(relayChannels({ state: 'CT', tier: 'hot' }), geo.channelsFor({ state: 'CT', tier: 'hot' }));
});

// --- Sources ---
test('sources: switcher resolves hosts + permalinks', () => {
  assert.equal(sources.sourceForUrl('https://www.facebook.com/groups/OurNK').id, 'facebook');
  assert.equal(sources.sourceForUrl('https://hartford.craigslist.org/search/hhh').id, 'craigslist');
  assert.equal(sources.sourceForUrl('https://nextdoor.com/news_feed/').id, 'nextdoor');
  assert.equal(sources.sourceForUrl('https://example.com/'), null);
  assert.equal(sources.isSourcePermalink('craigslist', 'https://boston.craigslist.org/gbs/hss/d/boston-plumber/1234567890.html'), true);
  assert.equal(sources.isSourcePermalink('craigslist', 'https://boston.craigslist.org/search/hss'), false);
  assert.equal(sources.isSourcePermalink('nextdoor', 'https://nextdoor.com/p/AbC123'), true);
  assert.equal(sources.isSourcePermalink('nextdoor', 'https://nextdoor.com/news_feed/'), false);
  assert.equal(sources.clStateForHost('hartford.craigslist.org'), 'CT');
  assert.equal(sources.clStateForHost('burlington.craigslist.org'), 'VT');
  assert.equal(sources.clStateForHost('austin.craigslist.org'), null);
});

// --- Relay client ---
test('relay client: token format + payload fail-closed', () => {
  const tok = relay.formatInstallToken(new Uint8Array(24).fill(7));
  assert.ok(relay.isValidInstallToken(tok));
  assert.equal(relay.isValidInstallToken('short'), false);
  assert.deepEqual(relay.authHeaders(tok), { Authorization: 'Bearer ' + tok });
  assert.deepEqual(relay.authHeaders('bad'), {});
  assert.equal(relay.relayBase({ relayUrl: 'https://relay.example.com/' }), 'https://relay.example.com');
  assert.equal(relay.relayBase({ relayUrl: 'http://evil.example.com' }), '');
  const ok = relay.buildLeadPayload({ wpId: 'WP-1', trade: 'Plumbing', state: 'CT', tier: 'hot' }, geo.channelsFor({ state: 'CT', tier: 'hot' }));
  assert.equal(ok.ok, true); assert.ok(ok.payload.channels.includes('#hs-hot-leads'));
  assert.equal(relay.buildLeadPayload({ wpId: 'WP-1', trade: 'Plumbing', snippet: 'raw' }).ok, false);
  assert.equal(relay.buildMintPayload('').ok, false);
  assert.equal(relay.buildMintPayload('Drain cleaning').ok, true);
  assert.equal(relay.buildWebhookImport('https://example.com/hook').ok, false);
  assert.equal(relay.buildWebhookImport('https://discord.com/api/' + 'webhooks/123/abc-DEF_1').ok, true);
});

// --- Radars ---
test('radars: classify lead/reply/pro; human always posts', () => {
  assert.equal(radars.classifyRadar({ text: 'Licensed and insured, now booking, free estimates, call today' }), 'pro');
  assert.equal(radars.classifyRadar({ text: 'Looking for a plumber, recommendations?', tier: 'hot', hasDraft: true }), 'reply');
  assert.equal(radars.classifyRadar({ text: 'Looking for a plumber, recommendations?', tier: 'skip' }), 'lead');
  const item = radars.buildReplyItem({ wpId: 'WP-1', trade: 'Plumbing', tier: 'hot', total: 82 }, 'draft text');
  assert.equal(item.humanPosts, true); assert.equal(item.autoPost, false); assert.equal(item.autoDm, false);
  const linked = radars.attachLink(item, 'https://www.workinpros.com/x');
  assert.ok(linked.draft.endsWith('https://www.workinpros.com/x'));
  assert.equal(radars.attachLink(linked, 'https://www.workinpros.com/x').draft, linked.draft); // no dup
  const split = radars.splitRadars([
    { text: 'now booking, licensed and insured', firstSeenAt: Date.now() },
    { text: 'looking for help', tier: 'hot', hasDraft: true, total: 90, firstSeenAt: Date.now() },
  ], Date.now());
  assert.equal(split.pro.length, 1); assert.equal(split.reply.length, 1);
});

// --- Discovery + join honesty ---
test('discovery: candidates cover all six states; join answers honest', () => {
  const searches = discovery.candidateSearches(geo.TOWNS, 5);
  assert.deepEqual([...new Set(searches.map((s) => s.state))].sort(), [...geo.NE_STATES].sort());
  assert.equal(discovery.joinPlan(8, 8).remaining, 0);
  assert.equal(discovery.joinPlan(0, 8).autoJoin, false);
  const noLoc = discovery.prefillJoinAnswer('Where do you live?', {}, 'Hartford');
  assert.equal(noLoc.answer, ''); assert.equal(noLoc.needsOperatorLocation, true);
  const honest = discovery.prefillJoinAnswer('Where do you live?', { town: 'Providence', state: 'RI' }, 'Hartford');
  assert.equal(honest.answer, 'I live in Providence, RI.'); // never claims Hartford
  assert.equal(honest.humanSubmits, true);
  const why = discovery.prefillJoinAnswer('Why do you want to join?', { town: 'Providence', state: 'RI' }, 'Cranston');
  assert.ok(why.answer.includes('Providence, RI') && !why.answer.includes('I live in Cranston'));
});

// --- Relay server integration (stubbed Discord + link-maker) ---
async function withRelay(env, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-relay-'));
  const calls = [];
  const stubFetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('/api/link-drafts')) {
      return { ok: true, status: 200, json: async () => ({ url: 'https://www.workinpros.com/l/abc' }) };
    }
    if (String(url).includes('/guilds/') && String(url).endsWith('/channels')) {
      return { ok: true, status: 201, json: async () => ({ id: 'chan123' }) };
    }
    if (String(url).includes('/channels/chan123/webhooks')) {
      return { ok: true, status: 200, json: async () => ({ id: '999', token: 'stubtoken' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const { server } = createRelay({
    RELAY_DATA_PATH: path.join(dir, 'data.json'),
    LEDGER_PATH: path.join(dir, 'ledger.jsonl'),
    ...env,
  }, { fetch: stubFetch });
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try { await fn(base, calls, dir); } finally { server.close(); }
}
const TOKEN = 'wp3_testtoken_testtoken_testtoken';
const auth = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN };

test('relay server: auth fail-closed; lead routing; scrub re-check', async () => {
  await withRelay({ INSTALL_TOKENS: TOKEN, DISCORD_WEBHOOK_INTAKE: 'https://discord.com/api/' + 'webhooks/111/aaa', DISCORD_WEBHOOK_HOT: 'https://discord.com/api/' + 'webhooks/222/bbb' }, async (base, calls) => {
    const noAuth = await fetch(base + '/relay/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(noAuth.status, 401);
    const res = await fetch(base + '/relay/leads', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ record: { wpId: 'WP-9', trade: 'Plumbing', town: 'Hartford', state: 'CT', tier: 'hot', fit: 40, timing: 42, total: 82, name: 'Jane', snippet: 'call 860-555-1234' } }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.deepEqual(body.channels, ['#v2-intake', '#ct-leads', '#hs-hot-leads']);
    assert.ok(body.dropped.includes('name') && body.dropped.includes('snippet'));
    const discordPosts = calls.filter((c) => c.url.includes('webhooks'));
    assert.equal(discordPosts.length, 2); // intake + hot; ct has no webhook, no bot
    assert.ok(!JSON.stringify(discordPosts).includes('Jane'));
    assert.equal(body.channelSetup.pending, 'bot_not_configured');
  });
});
test('relay server: state channel auto-create with bot token', async () => {
  await withRelay({ INSTALL_TOKENS: TOKEN, DISCORD_WEBHOOK_INTAKE: 'https://discord.com/api/' + 'webhooks/111/aaa', DISCORD_BOT_TOKEN: 'stub-bot', DISCORD_GUILD_ID: 'guild1' }, async (base, calls) => {
    const res = await fetch(base + '/relay/leads', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ record: { wpId: 'WP-10', trade: 'HVAC', town: 'Burlington', state: 'VT', tier: 'standard', fit: 30, timing: 30, total: 60 } }),
    });
    const body = await res.json();
    assert.equal(body.channelSetup.created, true);
    assert.ok(calls.some((c) => c.url.includes('/guilds/guild1/channels')));
    assert.ok(body.deliveries.some((d) => d.channel === '#vt-leads' && d.delivered));
  });
});
test('relay server: link-mint unlocked, key server-side; kill-switch works', async () => {
  await withRelay({ INSTALL_TOKENS: TOKEN, LINK_MAKER_KEY: 'stub-key' }, async (base, calls) => {
    const res = await fetch(base + '/link-mint', { method: 'POST', headers: auth, body: JSON.stringify({ service: 'Drain cleaning' }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).url, 'https://www.workinpros.com/l/abc');
    const upstream = calls.find((c) => c.url.includes('link-drafts'));
    assert.equal(upstream.opts.headers['x-link-maker-key'], 'stub-key');
  });
  await withRelay({ INSTALL_TOKENS: TOKEN, LINK_MAKER_KEY: 'stub-key', OUTREACH_DISABLED: 'true' }, async (base) => {
    const res = await fetch(base + '/link-mint', { method: 'POST', headers: auth, body: JSON.stringify({ service: 'Drain cleaning' }) });
    assert.equal(res.status, 403);
  });
});
test('relay server: webhook import + intake lanes', async () => {
  await withRelay({ INSTALL_TOKENS: TOKEN }, async (base, calls) => {
    const imp = await fetch(base + '/relay/config/webhook', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ webhookUrl: 'https://discord.com/api/' + 'webhooks/333/ccc', channel: '#v2-intake' }),
    });
    assert.equal(imp.status, 200);
    const cl = await fetch(base + '/intake/craigslist-email', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ record: { wpId: 'WP-11', trade: 'Roofing & Exteriors', town: 'Bangor', state: 'ME', tier: 'standard', total: 60 } }),
    });
    assert.equal(cl.status, 201);
    assert.ok(calls.some((c) => c.url.includes('webhooks/333')));
    const nd = await fetch(base + '/intake/nextdoor-digest', {
      method: 'POST', headers: auth,
      body: JSON.stringify({ records: [{ wpId: 'WP-12', trade: 'Cleaning', town: 'Concord', state: 'NH', tier: 'hot', total: 80 }] }),
    });
    const ndBody = await nd.json();
    assert.equal(ndBody.count, 1);
    assert.ok(ndBody.results[0].channels.includes('#hs-hot-leads'));
  });
});
test('relay scrub: PII fields dropped server-side', () => {
  const { clean, dropped } = scrubRecord({ wpId: 'WP-1', trade: 'Plumbing', town: 'call 401-555-1234', state: 'RI' });
  assert.equal(clean.state, 'RI'); assert.ok(dropped.includes('town'));
});
test('manifest is 3.4.0 with three sources; defaults secret-free', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url)));
  assert.equal(m.version, '3.4.0');
  const matches = m.content_scripts[0].matches.join(' ');
  assert.ok(matches.includes('facebook.com') && matches.includes('craigslist.org') && matches.includes('nextdoor.com'));
  const defaults = fs.readFileSync(new URL('../config/defaults.json', import.meta.url), 'utf8');
  assert.ok(!/webhooks\/\d/.test(defaults));
  assert.equal(config.DEFAULT_CONFIG.outreachApproved, true);
  assert.equal(scrubber.scrubEgress({ wpId: 'WP-1', state: 'VT' }).clean.state, 'VT');
});
