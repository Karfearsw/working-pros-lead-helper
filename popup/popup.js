'use strict';
chrome.runtime.sendMessage({ type: 'WP_STATS' }, (r) => {
  document.getElementById('stats').textContent = r
    ? `Screened ${r.screened} · Qualified ${r.qualified} · Egress queued ${r.queued}`
    : 'Stats unavailable (open a group/listing page first — 0 posts detected there means selectors may be stale).';
});
chrome.storage.local.get(['wp3_wall_at', 'wp3_wall_source', 'wp3_config']).then(({ wp3_wall_at, wp3_wall_source, wp3_config }) => {
  if (wp3_wall_at) document.getElementById('wall').textContent =
    (wp3_wall_source || 'facebook') + ' lane paused at auth wall: ' + wp3_wall_at + ' — do not retry into the wall.';
  const cfg = window.WP3.config.mergeConfig(null, wp3_config || null);
  document.getElementById('mode').textContent =
    'Source: ' + cfg.sourceMode + ' · Relay: ' + (cfg.relayUrl ? 'configured' : 'not set (local-only)');
});
document.getElementById('options').onclick = () => chrome.runtime.openOptionsPage();
