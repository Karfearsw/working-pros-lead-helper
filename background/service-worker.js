/* V3 service worker: IndexedDB seen-log, persisted egress queue with
   batching/backoff (429 Retry-After honored), remote-config fetch,
   optional bridge POST / Discord structured card. No secrets in bundle:
   webhook/backend are per-install Options values in storage.local only.
   Link-maker key is server-side only — never requested or stored here. */
'use strict';
importScripts('../lib/scrubber.js', '../lib/egress.js', '../lib/config.js');
const { scrubber, egress, config } = self.WP3;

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
  if (!cfg.backendUrl) return;
  try {
    const res = await fetch(cfg.backendUrl.replace(/\/$/, '') + '/config');
    if (!res.ok) return;
    const remote = await res.json();
    await chrome.storage.local.set({ wp3_remote: remote }); // mergeConfig filters keys
  } catch (e) { /* offline: keep last config */ }
}
async function deliver(cfg, record) {
  const { clean, dropped } = scrubber.scrubEgress(record);
  if (dropped.length) console.warn('[WP3] scrubber dropped fields:', dropped.map((d) => d.field + ':' + d.reason).join(' '));
  let sent = false, retryAfter = null;
  if (cfg.backendUrl) {
    const res = await fetch(cfg.backendUrl.replace(/\/$/, '') + '/bridge/leads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'lead', record: clean }),
    });
    if (res.status === 429) retryAfter = Number(res.headers.get('Retry-After')) || null;
    if (!res.ok) throw Object.assign(new Error('bridge ' + res.status), { retryAfter });
    sent = true;
  }
  if (cfg.discordWebhookUrl && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(cfg.discordWebhookUrl)) {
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
  return sent; // neither configured => local-only, drop from queue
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
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'WP_SEEN') await seenPut(msg.record);
    else if (msg.type === 'WP_EGRESS') { await queueAdd({ record: msg.record, attempts: 0, queuedAt: Date.now() }); flushQueue(); }
    else if (msg.type === 'WP_WALL') await chrome.storage.local.set({ wp3_wall_at: msg.at });
    else if (msg.type === 'WP_STATS') {
      const seen = await tx('seen', 'readonly', (s) => s.getAll());
      const q = await queueAll();
      sendResponse({ screened: seen.length, qualified: seen.filter((r) => r.gateOutcome === 'hot' || r.gateOutcome === 'standard').length, queued: q.length });
      return;
    }
    sendResponse({ ok: true });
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
