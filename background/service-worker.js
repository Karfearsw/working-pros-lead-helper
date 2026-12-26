/* V3.2 service worker: IndexedDB seen-log, persisted egress queue with
   batching/backoff (429 Retry-After honored), relay delivery with
   per-install token, link-mint proxy call, webhook setup-import.
   No secrets in bundle: relay URL + install token are per-install Options
   values in storage.local. Discord webhooks + link-maker key live in the
   relay (relay/), never here. Dec 26, 2026: both approval gates removed,
   market = all of New England; human still clicks Post. */
'use strict';
importScripts('../lib/scrubber.js', '../lib/egress.js', '../lib/config.js', '../lib/geo.js', '../lib/relay.js', '../lib/catalog.js');
const { scrubber, egress, config, geo, relay, catalog } = self.WP3;

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('wp3', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      const seen = db.createObjectStore('seen', { keyPath: 'wpId' });
      seen.createIndex('firstSeenAt', 'firstSeenAt');
      db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(store, mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}
const seenPut = (r) => tx('seen', 'readwrite', (s) => s.put(r));
const queueAdd = (item) => tx('queue', 'readwrite', (s) => s.add(item));
const queueAll = () => tx('queue', 'readonly', (s) => s.getAll());
const queueDelete = (id) => tx('queue', 'readwrite', (s) => s.delete(id));
const queuePut = (item) => tx('queue', 'readwrite', (s) => s.put(item));

async function getConfig() {
  const local = await chrome.storage.local.get(['wp3_config', 'wp3_remote']);
  return config.mergeConfig(local.wp3_remote || null, local.wp3_config || null);
}
async function refreshRemoteConfig() {
  const cfg = await getConfig();
  const base = relay.relayBase(cfg) || cfg.backendUrl.replace(/\/$/, '');
  if (!base) return;
  try {
    const res = await fetch(base + relay.ENDPOINTS.config);
    if (!res.ok) return;
    await chrome.storage.local.set({ wp3_remote: await res.json() }); // mergeConfig filters keys
  } catch (e) { /* offline: keep last config */ }
}
async function deliver(cfg, record) {
  const { clean, dropped } = scrubber.scrubEgress(record);
  if (dropped.length) console.warn('[WP3] scrubber dropped fields:', dropped.map((d) => d.field + ':' + d.reason).join(' '));
  let sent = false, retryAfter = null;
  const base = relay.relayBase(cfg);
  if (base) {
    const built = relay.buildLeadPayload(clean, geo.channelsFor(clean));
    if (!built.ok) throw new Error('relay payload refused: ' + built.error);
    const res = await fetch(base + relay.ENDPOINTS.leads, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...relay.authHeaders(cfg.installToken) },
      body: JSON.stringify(built.payload),
    });
    if (res.status === 429) retryAfter = Number(res.headers.get('Retry-After')) || null;
    if (!res.ok) throw Object.assign(new Error('relay ' + res.status), { retryAfter });
    sent = true;
  } else if (cfg.backendUrl) { // legacy bridge fallback
    const res = await fetch(cfg.backendUrl.replace(/\/$/, '') + '/bridge/leads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'lead', record: clean }),
    });
    if (res.status === 429) retryAfter = Number(res.headers.get('Retry-After')) || null;
    if (!res.ok) throw Object.assign(new Error('bridge ' + res.status), { retryAfter });
    sent = true;
  }
  // Direct webhook only as setup-import staging fallback (pre-relay).
  if (!base && cfg.discordWebhookUrl && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(cfg.discordWebhookUrl)) {
    const res = await fetch(cfg.discordWebhookUrl + '?wait=true', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: egress.intakeCard(clean), username: 'Timmy V2 Intake' }),
    });
    if (res.status === 429) {
      const body = await res.json().catch(() => ({}));
      retryAfter = body.retry_after || Number(res.headers.get('Retry-After')) || null;
    }
    if (!res.ok) throw Object.assign(new Error('discord ' + res.status), { retryAfter });
    sent = true;
  }
  return sent; // nothing configured => local-only, drop from queue
}
async function flushQueue() {
  const cfg = await getConfig();
  const items = await queueAll();
  const { due } = egress.nextBatch(items, Date.now(), cfg.egressBatchSize);
  for (const item of due) {
    try { await deliver(cfg, item.record); await queueDelete(item.id); }
    catch (e) {
      const failed = egress.markFailed(item, Date.now(), e.retryAfter);
      if (failed.dead) { console.warn('[WP3] egress dead-letter', item.record.wpId); await queueDelete(item.id); }
      else await queuePut(failed);
    }
  }
}
// Link minting via relay (key server-side). Unlocked Dec 26, 2026;
// outreachApproved is now only a local kill-switch.
let catalogIndexPromise = null;
function loadCatalogIndex() {
  if (!catalogIndexPromise) {
    catalogIndexPromise = fetch(chrome.runtime.getURL('data/services.json'))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? catalog.buildIndex(j) : null))
      .catch(() => null);
  }
  return catalogIndexPromise;
}
async function mintLink(service, budget, mintMeta) {
  const cfg = await getConfig();
  if (!cfg.outreachApproved) return { ok: false, error: 'outreach kill-switch is on in Options' };
  // Exact-name guard: mint only canonical mint-allowed names from the
  // catalog. A trade name or unmapped candidate fails closed, logged.
  const idx = await loadCatalogIndex();
  if (!idx) return { ok: false, error: 'catalog_unavailable_no_mint', logged: true };
  if (!catalog.isMintableName(service, idx)) {
    console.warn('[WP3] mint refused, unmapped service:', service, mintMeta || {});
    return { ok: false, error: 'unmapped_service_no_mint', logged: true };
  }
  const base = relay.relayBase(cfg);
  if (!base) return { ok: false, error: 'relay URL not set in Options' };
  const built = relay.buildMintPayload(service, budget);
  if (!built.ok) return built;
  const res = await fetch(base + relay.ENDPOINTS.linkMint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...relay.authHeaders(cfg.installToken) },
    body: JSON.stringify(built.payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data.error || ('relay ' + res.status) };
  const link = data.url || data.link || (data.draft && data.draft.url) || null;
  return { ok: !!link, link, raw: data };
}
// Setup import: send pasted webhook to relay storage, then clear locally.
async function importWebhook(webhookUrl, channel) {
  const cfg = await getConfig();
  const base = relay.relayBase(cfg);
  if (!base) return { ok: false, error: 'relay URL not set in Options' };
  const built = relay.buildWebhookImport(webhookUrl, channel);
  if (!built.ok) return built;
  const res = await fetch(base + relay.ENDPOINTS.webhookImport, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...relay.authHeaders(cfg.installToken) },
    body: JSON.stringify(built.payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data.error || ('relay ' + res.status) };
  const local = await chrome.storage.local.get('wp3_config');
  if (local.wp3_config) {
    local.wp3_config.discordWebhookUrl = '';
    await chrome.storage.local.set({ wp3_config: local.wp3_config });
  }
  return { ok: true, channel: data.channel, stored: 'relay' };
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'WP_SEEN') await seenPut(msg.record);
      else if (msg.type === 'WP_EGRESS') { await queueAdd({ record: msg.record, attempts: 0, queuedAt: Date.now() }); flushQueue(); }
      else if (msg.type === 'WP_MINT_SKIPPED') { console.warn('[WP3] mint skipped (no mint, logged):', msg.record); await seenPut({ wpId: msg.record.wpId + ':mint-skipped', firstSeenAt: msg.record.at, gateOutcome: 'mint_skipped_' + msg.record.reason, sourceCategory: 'mint' }); }
      else if (msg.type === 'WP_CATALOG') await chrome.storage.local.set({ wp3_catalog: { loaded: !!msg.loaded, entries: msg.entries || 0, at: msg.at } });
      else if (msg.type === 'WP_WALL') await chrome.storage.local.set({ wp3_wall_at: msg.at, wp3_wall_source: msg.source || 'facebook' });
      else if (msg.type === 'WP_MINT_LINK') { sendResponse(await mintLink(msg.service, msg.budget, msg.mintMeta)); return; }
      else if (msg.type === 'WP_IMPORT_WEBHOOK') { sendResponse(await importWebhook(msg.webhookUrl, msg.channel)); return; }
      else if (msg.type === 'WP_STATS') {
        const seen = await tx('seen', 'readonly', (s) => s.getAll());
        const q = await queueAll();
        // Debug surface (v3.5): last screened post + skip-reason
        // histogram, anonymized (no names, no text) so live diagnosis
        // never needs guesswork.
        const sorted = [...seen].sort((a, b) => String(b.firstSeenAt || '').localeCompare(String(a.firstSeenAt || '')));
        const histogram = {};
        for (const r of seen) histogram[r.gateOutcome || 'unknown'] = (histogram[r.gateOutcome || 'unknown'] || 0) + 1;
        const topGates = Object.entries(histogram).sort((a, b) => b[1] - a[1]).slice(0, 6)
          .map(([gate, count]) => ({ gate, count }));
        const local = await chrome.storage.local.get('wp3_catalog');
        sendResponse({ screened: seen.length, qualified: seen.filter((r) => r.gateOutcome === 'hot' || r.gateOutcome === 'standard').length, queued: q.length, last: sorted[0] || null, topGates, catalog: local.wp3_catalog || null });
        return;
      }
      sendResponse({ ok: true });
    } catch (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); }
  })();
  return true;
});
chrome.alarms.create('wp3-flush', { periodInMinutes: 1 });
chrome.alarms.create('wp3-config', { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'wp3-flush') flushQueue();
  if (a.name === 'wp3-config') refreshRemoteConfig();
});
chrome.runtime.onInstalled.addListener(() => { refreshRemoteConfig(); });
