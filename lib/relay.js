/* Relay client logic (pure): payload shapes + auth for the relay server
   in relay/. The extension holds ONLY a per-install token (generated at
   setup, storage.local). Discord webhooks and Gabriel's link-maker key
   live server-side in the relay — never in extension code or the zip.
   Dec 26, 2026: both approval gates removed (Benji + Gabriel "Full go —
   no conditions"); link minting is unlocked, human still clicks Post. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ENDPOINTS = {
    leads: '/relay/leads',
    linkMint: '/link-mint',
    webhookImport: '/relay/config/webhook',
    config: '/config',
    health: '/health',
    registry: '/relay/registry',
  };
  function isValidInstallToken(t) {
    return typeof t === 'string' && /^wp3_[A-Za-z0-9_-]{24,}$/.test(t);
  }
  // bytes: Uint8Array from crypto.getRandomValues (injected for testability)
  function formatInstallToken(bytes) {
    let b64;
    if (typeof Buffer !== 'undefined') b64 = Buffer.from(bytes).toString('base64url');
    else b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'wp3_' + b64;
  }
  function authHeaders(token) {
    return isValidInstallToken(token) ? { Authorization: 'Bearer ' + token } : {};
  }
  function relayBase(cfg) {
    const u = cfg && cfg.relayUrl ? String(cfg.relayUrl).trim().replace(/\/$/, '') : '';
    return /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u) ? u : '';
  }
  // Lead payload: scrubbed structured record + routing channels. Caller must
  // pass the record through scrubber.scrubEgress first; this builder refuses
  // records carrying obvious raw-text fields as a second fail-closed layer.
  const RAW_FIELDS = ['snippet', 'text', 'postUrl', 'permalink', 'name', 'author', 'email', 'phone'];
  function buildLeadPayload(cleanRecord, channels) {
    const rec = cleanRecord || {};
    for (const f of RAW_FIELDS) if (f in rec) return { ok: false, error: 'raw_field_present:' + f };
    if (!rec.wpId || !rec.trade) return { ok: false, error: 'wpId_and_trade_required' };
    return { ok: true, payload: { type: 'lead', record: rec, channels: channels || ['#v2-intake'] } };
  }
  // Link mint: exact service name only (link-maker contract). Optional
  // budget note passes through; the key never leaves the relay.
  function buildMintPayload(service, budget) {
    const s = String(service || '').trim();
    if (!s) return { ok: false, error: 'exact_service_name_required' };
    const payload = { service: s };
    if (budget) payload.budget = String(budget).slice(0, 80);
    return { ok: true, payload };
  }
  function buildWebhookImport(webhookUrl, channel) {
    const u = String(webhookUrl || '').trim();
    if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(u)) {
      return { ok: false, error: 'not_a_discord_webhook_url' };
    }
    return { ok: true, payload: { webhookUrl: u, channel: channel || '#v2-intake' } };
  }
  return { relay: { ENDPOINTS, isValidInstallToken, formatInstallToken, authHeaders, relayBase, buildLeadPayload, buildMintPayload, buildWebhookImport, RAW_FIELDS } };
});
