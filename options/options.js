'use strict';
const $ = (id) => document.getElementById(id);
(async () => {
  const { wp3_config } = await chrome.storage.local.get('wp3_config');
  const cfg = window.WP3.config.mergeConfig(null, wp3_config || null);
  $('detectionEnabled').checked = cfg.detectionEnabled;
  $('sourceMode').value = cfg.sourceMode;
  $('relayUrl').value = cfg.relayUrl; $('installToken').value = cfg.installToken;
  $('discordWebhookUrl').value = cfg.discordWebhookUrl;
  $('operatorTown').value = cfg.operatorTown; $('operatorState').value = cfg.operatorState;
  $('joinDailyCap').value = cfg.joinDailyCap; $('noPitchGroups').value = cfg.noPitchGroups.join(', ');
  $('joinAnswers').value = JSON.stringify(cfg.joinAnswers || {}, null, 2);
  $('outreachApproved').checked = !!cfg.outreachApproved;
})();
$('genToken').onclick = () => {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  $('installToken').value = window.WP3.relay.formatInstallToken(bytes);
  $('msg').textContent = 'Token generated — Save, then add it to relay INSTALL_TOKENS.';
};
$('importWebhook').onclick = async () => {
  const url = $('discordWebhookUrl').value.trim();
  if (!url) { $('msg').textContent = 'Paste a webhook URL first.'; return; }
  $('msg').textContent = 'Importing into relay…';
  const res = await chrome.runtime.sendMessage({ type: 'WP_IMPORT_WEBHOOK', webhookUrl: url, channel: $('webhookChannel').value.trim() });
  if (res && res.ok) { $('discordWebhookUrl').value = ''; $('msg').textContent = 'Webhook stored in relay for ' + res.channel + ' and cleared here.'; }
  else $('msg').textContent = 'Import failed: ' + ((res && res.error) || 'unknown') + ' (Save relay URL + token first).';
};
$('save').onclick = async () => {
  let joinAnswers = {};
  try { joinAnswers = JSON.parse($('joinAnswers').value || '{}'); }
  catch (e) { $('msg').textContent = 'Join-answer JSON invalid — not saved.'; return; }
  const cfg = { detectionEnabled: $('detectionEnabled').checked,
    sourceMode: $('sourceMode').value,
    relayUrl: $('relayUrl').value.trim(), installToken: $('installToken').value.trim(),
    discordWebhookUrl: $('discordWebhookUrl').value.trim(),
    operatorTown: $('operatorTown').value.trim(), operatorState: $('operatorState').value,
    joinDailyCap: Math.max(1, Math.min(25, Number($('joinDailyCap').value) || 8)),
    noPitchGroups: $('noPitchGroups').value.split(',').map((s) => s.trim()).filter(Boolean),
    joinAnswers, outreachApproved: $('outreachApproved').checked };
  // Request optional host permission from this click if a relay is set.
  const origins = [cfg.relayUrl].filter(Boolean)
    .map((u) => { try { return new URL(u).origin + '/*'; } catch (e) { return null; } }).filter(Boolean);
  if (origins.length && chrome.permissions) await chrome.permissions.request({ origins });
  await chrome.storage.local.set({ wp3_config: cfg });
  $('msg').textContent = 'Saved.';
};

// ---- v3.6 directory sync / export / import ----
$('syncRegistry').onclick = async () => {
  $('registryMsg').textContent = 'Syncing…';
  const res = await chrome.runtime.sendMessage({ type: 'WP_REGISTRY_SYNC' });
  $('registryMsg').textContent = res && res.ok
    ? 'Synced — ' + res.entries + ' groups in directory.'
    : 'Sync not active (' + ((res && res.error) || 'unknown') + ') — directory keeps working locally. Set relay URL + token and Save first.';
};
$('exportRegistry').onclick = async () => {
  const res = await chrome.runtime.sendMessage({ type: 'WP_REGISTRY_EXPORT' });
  if (!res || !res.ok) { $('registryMsg').textContent = 'Export failed.'; return; }
  const blob = new Blob([JSON.stringify(res.payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'working-pros-group-directory.json'; a.click();
  URL.revokeObjectURL(a.href);
  $('registryMsg').textContent = 'Exported ' + res.payload.entries.length + ' groups (counts + metadata only).';
};
$('importRegistry').onchange = async (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    const res = await chrome.runtime.sendMessage({ type: 'WP_REGISTRY_IMPORT', payload });
    $('registryMsg').textContent = res && res.ok ? 'Imported — ' + res.entries + ' groups in directory.' : 'Import failed: ' + ((res && res.error) || 'unknown');
  } catch (e) { $('registryMsg').textContent = 'Import failed: not valid JSON.'; }
};
