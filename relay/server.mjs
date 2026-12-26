/* Working Pros relay (Node stdlib only, zero secrets in repo).
   The extension talks to this server with a per-install token; Discord
   webhooks and Gabriel's link-maker key live HERE, server-side only,
   configured via environment variables. Dec 26, 2026: both approval
   gates removed (Benji + Gabriel "Full go — no conditions"); market is
   all of New England (RI MA CT NH ME VT); #hs-hot-leads = all six.

   Env:
     PORT                     listen port (default 8787)
     INSTALL_TOKENS           comma-separated per-install tokens (required
                              for authed endpoints; fail-closed if unset)
     DISCORD_WEBHOOK_INTAKE   webhook for #v2-intake
     DISCORD_WEBHOOK_HOT      webhook for #hs-hot-leads
     DISCORD_WEBHOOK_<ST>     optional per-state webhook, e.g. _CT
     DISCORD_BOT_TOKEN        optional; enables state-channel auto-create
     DISCORD_GUILD_ID         required with bot token for auto-create
     LINK_MAKER_KEY           Gabriel's key, server-side only
     LINK_MAKER_URL           default https://www.workinpros.com/api/link-drafts
     RELAY_DATA_PATH          JSON state file (imported webhooks, channels)
     LEDGER_PATH              append-only JSONL lead ledger
     OUTREACH_DISABLED        "true" = kill-switch for /link-mint only
*/
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NE_STATES = ['RI', 'MA', 'CT', 'NH', 'ME', 'VT'];
const EGRESS_FIELDS = ['wpId','tier','fit','timing','total','trade','subneed','urgency','timeline','town','state','confidence','sourceCategory','ageBucket','temperature','reasons','scoreVersion','gateOutcome','firstSeenAt','consentState','action'];
const PII_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b|https?:\/\/|discord(?:app)?\.com\/api\/webhooks\//i;

export function scrubRecord(record) {
  const clean = {}, dropped = [];
  for (const [k, v] of Object.entries(record || {})) {
    if (!EGRESS_FIELDS.includes(k)) { dropped.push(k); continue; }
    if (typeof v === 'string' && PII_RE.test(v)) { dropped.push(k); continue; }
    if (Array.isArray(v) && v.some((x) => PII_RE.test(String(x)))) { dropped.push(k); continue; }
    clean[k] = v;
  }
  return { clean, dropped };
}
export function channelsFor(record) {
  const out = ['#v2-intake'];
  if (NE_STATES.includes(record.state)) {
    out.push('#' + record.state.toLowerCase() + '-leads');
    if (record.tier === 'hot') out.push('#hs-hot-leads');
  } else if (record.state) out.push('#nationwide-leads');
  return out;
}
export function intakeCard(r) {
  return ['**NEW LEAD — unassigned (for Flipstackk AI numbering)**',
    'WP-ID: ' + (r.wpId || 'pending'), 'Trade: ' + (r.trade || 'unknown'),
    'Area: ' + ([r.town, r.state].filter(Boolean).join(' ') || 'not stated'),
    'Tier: ' + (r.tier || 'standard') + ' (fit ' + r.fit + ' / timing ' + r.timing + ' / total ' + r.total + ')',
    'Age: ' + (r.ageBucket || 'unknown') + ' · Temp: ' + (r.temperature || 'unknown'),
    'Source: ' + (r.sourceCategory || 'facebook-group'),
    'Score: ' + (r.scoreVersion || '')].join('\n');
}

export function createRelay(env = process.env, deps = {}) {
  const fetchFn = deps.fetch || fetch;
  const dataPath = env.RELAY_DATA_PATH || './relay-data.json';
  const ledgerPath = env.LEDGER_PATH || './ledger.jsonl';
  let state = { webhooks: {}, channels: {}, registry: [] };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(dataPath, 'utf8')) }; } catch { /* first run */ }
  const saveState = () => { try { fs.writeFileSync(dataPath, JSON.stringify(state, null, 2)); } catch { /* read-only fs: keep in memory */ } };
  const tokens = new Set(String(env.INSTALL_TOKENS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const authed = (req) => tokens.size > 0 && tokens.has(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));

  function webhookFor(channel) {
    if (state.webhooks[channel]) return state.webhooks[channel];
    if (channel === '#v2-intake') return env.DISCORD_WEBHOOK_INTAKE || '';
    if (channel === '#hs-hot-leads') return env.DISCORD_WEBHOOK_HOT || '';
    const st = channel.match(/^#([a-z]{2})-leads$/);
    if (st) return env['DISCORD_WEBHOOK_' + st[1].toUpperCase()] || '';
    return '';
  }
  // Auto-create a state channel when a new state appears (bot token +
  // guild required). Creates channel, then a webhook on it, persists both.
  async function ensureStateChannel(stateCode) {
    const channel = '#' + stateCode.toLowerCase() + '-leads';
    if (webhookFor(channel)) return { channel, created: false };
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) return { channel, created: false, pending: 'bot_not_configured' };
    const headers = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'Content-Type': 'application/json' };
    const chRes = await fetchFn('https://discord.com/api/v10/guilds/' + env.DISCORD_GUILD_ID + '/channels', {
      method: 'POST', headers,
      body: JSON.stringify({ name: stateCode.toLowerCase() + '-leads', type: 0, topic: 'Working Pros ' + stateCode + ' leads (auto-created by relay)' }),
    });
    if (!chRes.ok) return { channel, created: false, pending: 'discord_' + chRes.status };
    const ch = await chRes.json();
    const whRes = await fetchFn('https://discord.com/api/v10/channels/' + ch.id + '/webhooks', {
      method: 'POST', headers, body: JSON.stringify({ name: 'Working Pros Relay' }),
    });
    if (!whRes.ok) return { channel, created: true, pending: 'webhook_' + whRes.status };
    const wh = await whRes.json();
    state.channels[channel] = ch.id;
    state.webhooks[channel] = 'https://discord.com/api/webhooks/' + wh.id + '/' + wh.token;
    saveState();
    return { channel, created: true };
  }
  async function postToChannel(channel, content) {
    const url = webhookFor(channel);
    if (!url) return { channel, delivered: false, reason: 'no_webhook_configured' };
    const res = await fetchFn(url + '?wait=true', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, username: 'Timmy V2 Intake' }),
    });
    return { channel, delivered: res.ok, status: res.status };
  }
  async function handleLead(record, sourceCategory) {
    const { clean, dropped } = scrubRecord({ ...record, sourceCategory: record.sourceCategory || sourceCategory });
    if (!clean.wpId || !clean.trade) return { code: 400, body: { error: 'structured record with wpId+trade required', dropped } };
    const channels = channelsFor(clean);
    let channelSetup = null;
    if (NE_STATES.includes(clean.state)) channelSetup = await ensureStateChannel(clean.state);
    const deliveries = [];
    for (const ch of channels) deliveries.push(await postToChannel(ch, intakeCard(clean)));
    try {
      fs.appendFileSync(ledgerPath, JSON.stringify({ ...clean, channels, ledgerAt: new Date().toISOString(), status: 'new', consentState: clean.consentState || 'none' }) + '\n');
    } catch { /* ledger optional */ }
    return { code: 201, body: { ok: true, wpId: clean.wpId, channels, deliveries, channelSetup, dropped } };
  }

  const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const readBody = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => { d += c; if (d.length > 262144) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });

  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/health' && req.method === 'GET') return send(res, 200, { ok: true, service: 'working-pros-relay', market: NE_STATES });
      if (req.url === '/config' && req.method === 'GET') {
        return send(res, 200, { configVersion: 4, detectionEnabled: true, marketStates: NE_STATES, joinDailyCap: 8, egressBatchSize: 10, egressFlushSeconds: 30 });
      }
      if (!authed(req)) return send(res, 401, { error: 'unauthorized: per-install token required' });

      if (req.url === '/relay/leads' && req.method === 'POST') {
        const { record } = await readBody(req);
        const out = await handleLead(record || {}, 'facebook-group');
        return send(res, out.code, out.body);
      }
      // Intake lanes: Craigslist email alerts + Nextdoor digests feed the
      // same pipeline. Payload contract: docs/intake-contracts.md.
      if (req.url === '/intake/craigslist-email' && req.method === 'POST') {
        const { record } = await readBody(req);
        const out = await handleLead(record || {}, 'craigslist-email');
        return send(res, out.code, out.body);
      }
      if (req.url === '/intake/nextdoor-digest' && req.method === 'POST') {
        const { records } = await readBody(req);
        const results = [];
        for (const r of Array.isArray(records) ? records.slice(0, 50) : []) {
          results.push((await handleLead(r || {}, 'nextdoor-digest')).body);
        }
        return send(res, 201, { ok: true, count: results.length, results });
      }
      // Setup import: operator pastes a Discord webhook in extension
      // Options; it is stored HERE (server-side state file), never in the
      // extension bundle. No rotation required by this design.
      if (req.url === '/relay/config/webhook' && req.method === 'POST') {
        const { webhookUrl, channel } = await readBody(req);
        if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(String(webhookUrl || ''))) {
          return send(res, 400, { error: 'not_a_discord_webhook_url' });
        }
        const ch = /^#[a-z0-9-]+$/.test(String(channel || '')) ? channel : '#v2-intake';
        state.webhooks[ch] = webhookUrl; saveState();
        return send(res, 200, { ok: true, channel: ch, stored: 'relay' });
      }
      // Link minting: unlocked Dec 26, 2026 (both gates removed). Key
      // stays server-side; extension sends exact service name only.
      if (req.url === '/link-mint' && req.method === 'POST') {
        if (env.OUTREACH_DISABLED === 'true') return send(res, 403, { error: 'outreach kill-switch on (OUTREACH_DISABLED)' });
        if (!env.LINK_MAKER_KEY) return send(res, 503, { error: 'link maker not configured server-side' });
        const { service, budget } = await readBody(req);
        if (!service) return send(res, 400, { error: 'exact service name required' });
        const upstream = await fetchFn(env.LINK_MAKER_URL || 'https://www.workinpros.com/api/link-drafts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-link-maker-key': env.LINK_MAKER_KEY },
          body: JSON.stringify(budget ? { service, budget } : { service }),
        });
        return send(res, upstream.status, await upstream.json().catch(() => ({})));
      }

      // Shared group directory (v3.6): every install pushes its found
      // groups + anonymized yield counts; relay merges (counts take
      // max, never double-count) and serves the union back. Whitelist
      // scrub: group metadata + counts only, PII structurally refused.
      if (req.url === '/relay/registry' && (req.method === 'POST' || req.method === 'GET')) {
        const FIELDS = ['slug','name','town','state','memberCount','status','source','seed','historicalLeads','historicalScans','screened','qualified','badges','hot','lastActiveAt','updatedAt'];
        const scrubEntry = (e) => {
          const out = {};
          for (const f of FIELDS) {
            const v = e ? e[f] : null;
            if (typeof v === 'string' && PII_RE.test(v)) continue;
            out[f] = v === undefined ? null : v;
          }
          return out;
        };
        if (req.method === 'POST') {
          const body = await readBody(req);
          if (!body || body.type !== 'group-registry' || !Array.isArray(body.entries)) {
            return send(res, 400, { error: 'group-registry payload required' });
          }
          const map = new Map((state.registry || []).map((e) => [String(e.slug || e.name || '').toLowerCase(), e]));
          for (const raw of body.entries.slice(0, 2000)) {
            const e = scrubEntry(raw);
            const k = String(e.slug || e.name || '').toLowerCase();
            if (!k) continue;
            const prev = map.get(k);
            if (!prev) { map.set(k, e); continue; }
            const merged = { ...prev, ...e };
            for (const f of ['historicalLeads','historicalScans','screened','qualified','badges','hot']) {
              merged[f] = Math.max(Number(prev[f]) || 0, Number(e[f]) || 0);
            }
            if (prev.status === 'joined') merged.status = 'joined';
            map.set(k, merged);
          }
          state.registry = [...map.values()]; saveState();
          return send(res, 200, { ok: true, entries: state.registry.length });
        }
        return send(res, 200, { type: 'group-registry', version: 1, entries: (state.registry || []).map(scrubEntry) });
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, 500, { error: 'relay_error', detail: String(e && e.message || e).slice(0, 200) });
    }
  });
  return { server, handleLead, channelsFor, scrubRecord, _state: () => state };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = process.env.PORT || 8787;
  createRelay().server.listen(port, () => console.log('working-pros relay on', port));
}
