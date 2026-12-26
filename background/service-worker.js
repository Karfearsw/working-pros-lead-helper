/* V3.2 service worker: IndexedDB seen-log, persisted egress queue with
   batching/backoff (429 Retry-After honored), relay delivery with
   per-install token, link-mint proxy call, webhook setup-import.
   No secrets in bundle: relay URL + install token are per-install Options
   values in storage.local. Discord webhooks + link-maker key live in the
   relay (relay/), never here. Dec 26, 2026: both approval gates removed,
   market = all of New England; human still clicks Post. */
'use strict';
importScripts('../lib/scrubber.js', '../lib/egress.js', '../lib/config.js', '../lib/geo.js', '../lib/relay.js', '../lib/catalog.js', '../lib/registry.js', '../lib/hotkeys.js');
const { scrubber, egress, config, geo, relay, catalog, registry } = self.WP3;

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

// ---- v3.6 group directory registry (cloud-ready) ----
async function loadRegistry() {
  const local = await chrome.storage.local.get('wp3_group_registry');
  let entries = Array.isArray(local.wp3_group_registry) ? local.wp3_group_registry : [];
  if (!entries.some((e) => e.seed)) {
    try {
      const res = await fetch(chrome.runtime.getURL('data/group-seed.json'));
      if (res.ok) entries = registry.mergeRegistry(entries, (await res.json()).entries || []);
    } catch (e) { /* seed optional; directory still works */ }
    await chrome.storage.local.set({ wp3_group_registry: entries });
  }
  return entries;
}
async function saveRegistry(entries) {
  const merged = registry.mergeRegistry(entries, []);
  await chrome.storage.local.set({ wp3_group_registry: merged });
  return merged;
}
// Relay sync: anonymized counts + group metadata only (whitelist in
// lib/registry.js). No-op until relay URL + token are configured.
async function syncRegistry() {
  const cfg = await getConfig();
  const base = relay.relayBase(cfg);
  if (!base) return { ok: false, error: 'relay_not_configured_local_only' };
  const entries = await loadRegistry();
  const payload = registry.buildSyncPayload(entries, cfg.installToken ? 'install' : null);
  const headers = { 'Content-Type': 'application/json', ...relay.authHeaders(cfg.installToken) };
  const post = await fetch(base + relay.ENDPOINTS.registry, { method: 'POST', headers, body: JSON.stringify(payload) });
  if (!post.ok) return { ok: false, error: 'relay ' + post.status };
  const get = await fetch(base + relay.ENDPOINTS.registry, { headers });
  if (get.ok) {
    const parsed = registry.parseSyncPayload(await get.json().catch(() => null));
    if (parsed.ok) await saveRegistry(registry.mergeRegistry(entries, parsed.entries));
  }
  const merged = await loadRegistry();
  await chrome.storage.local.set({ wp3_registry_synced_at: new Date().toISOString() });
  return { ok: true, entries: merged.length };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'WP_SEEN') {
        await seenPut(msg.record);
        if (msg.group) { // live per-group yield (counts only, no PII)
          const entries = await loadRegistry();
          await saveRegistry(registry.recordScreening(entries, msg.group,
            { tier: msg.record.tier, town: msg.record.town, state: msg.record.state }, msg.record.firstSeenAt));
        }
      }
      else if (msg.type === 'WP_HEARTBEAT') {
        const local = await chrome.storage.local.get('wp3_heartbeats');
        const beats = local.wp3_heartbeats || {};
        beats[String(sender.tab ? sender.tab.id : 'unknown')] = { ...msg, tabId: sender.tab ? sender.tab.id : null };
        await chrome.storage.local.set({ wp3_heartbeats: beats });
      }
      else if (msg.type === 'WP_GROUP_CAPTURE') {
        const entries = await loadRegistry();
        await saveRegistry(registry.mergeRegistry(entries, [msg.entry]));
      }
      else if (msg.type === 'WP_GROUP_STATUS') {
        const entries = await loadRegistry();
        const e = entries.find((g) => g.slug && msg.slug && g.slug.toLowerCase() === String(msg.slug).toLowerCase());
        if (e && registry.STATUSES.includes(msg.status)) { e.status = msg.status; e.updatedAt = new Date().toISOString(); await saveRegistry(entries); }
      }
      else if (msg.type === 'WP_REGISTRY_GET') { const all = await loadRegistry(); sendResponse({ ok: true, total: all.length, entries: registry.rankDirectory(all, msg.opts || {}) }); return; }
      else if (msg.type === 'WP_REGISTRY_EXPORT') { sendResponse({ ok: true, payload: registry.buildSyncPayload(await loadRegistry(), null) }); return; }
      else if (msg.type === 'WP_REGISTRY_IMPORT') {
        const parsed = registry.parseSyncPayload(msg.payload);
        if (!parsed.ok) { sendResponse(parsed); return; }
        const merged = await saveRegistry(registry.mergeRegistry(await loadRegistry(), parsed.entries));
        sendResponse({ ok: true, entries: merged.length }); return;
      }
      else if (msg.type === 'WP_REGISTRY_SYNC') { sendResponse(await syncRegistry()); return; }
      else if (msg.type === 'WP_OPEN_DIRECTORY') { chrome.runtime.openOptionsPage(); }
      else if (msg.type === 'WP_RESET_STATS') {
        await chrome.storage.local.set({ wp3_stats_reset_at: new Date().toISOString() });
      }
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
        const local = await chrome.storage.local.get(['wp3_catalog', 'wp3_heartbeats', 'wp3_stats_reset_at', 'wp3_registry_synced_at']);
        const resetAt = local.wp3_stats_reset_at || '';
        const session = resetAt ? seen.filter((r) => String(r.firstSeenAt || '') >= resetAt) : seen;
        const beats = Object.values(local.wp3_heartbeats || {}).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
        sendResponse({ screened: session.length, qualified: session.filter((r) => r.gateOutcome === 'hot' || r.gateOutcome === 'standard').length, queued: q.length, last: sorted[0] || null, topGates, catalog: local.wp3_catalog || null, heartbeat: beats[0] || null, heartbeats: beats.slice(0, 5), registrySyncedAt: local.wp3_registry_synced_at || null });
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

// Chrome commands (hotkeys): forward to the active tab's content
// script; directory opens options. Remappable at
// chrome://extensions/shortcuts. Never auto-posts/joins/messages.
if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'open-directory') { chrome.runtime.openOptionsPage(); return; }
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) { try { await chrome.tabs.sendMessage(tabs[0].id, { type: 'WP_COMMAND', action: command }); } catch (e) { /* no content script on this page */ } }
  });
}
chrome.runtime.onInstalled.addListener(() => { loadRegistry(); });
