'use strict';
chrome.runtime.sendMessage({ type: 'WP_STATS' }, (r) => {
  if (r) {
    document.getElementById('stat-screened').textContent = r.screened;
    document.getElementById('stat-qualified').textContent = r.qualified;
    document.getElementById('stat-queued').textContent = r.queued;
    const last = r.last;
    document.getElementById('debug-last').textContent = last
      ? (last.tier || last.gateOutcome || '?') + ' ' + (last.total ?? '?') +
        ' · ' + (last.trade || 'no trade') +
        ' · gate ' + ((last.gates && last.gates.join(',')) || last.gateOutcome || 'none') +
        ' · age ' + (last.ageHours == null ? '?' : last.ageHours + 'h') +
        ' · permalink ' + (last.hasPermalink ? 'yes' : 'no') +
        ' · text ' + (last.textLen ?? '?') + 'ch via ' + (last.extractionSource || '?')
      : 'nothing screened yet — open a group page';
    document.getElementById('debug-gates').textContent = (r.topGates && r.topGates.length)
      ? 'Outcomes: ' + r.topGates.map((g) => g.gate + ' ×' + g.count).join(' · ')
      : '';
    document.getElementById('debug-catalog').textContent = r.catalog
      ? 'Catalog: ' + (r.catalog.loaded ? 'loaded (' + r.catalog.entries + ' services)' : 'FAILED TO LOAD — legacy keywords only')
      : 'Catalog: no report yet';
  } else {
    const note = document.getElementById('stats-note');
    note.hidden = false;
    note.textContent = 'Stats unavailable — open a group or listing page first. ' +
      '0 posts detected there means selectors may be stale.';
  }
});
chrome.storage.local.get(['wp3_wall_at', 'wp3_wall_source', 'wp3_config']).then(({ wp3_wall_at, wp3_wall_source, wp3_config }) => {
  if (wp3_wall_at) {
    const wall = document.getElementById('wall');
    wall.hidden = false;
    wall.textContent = '⚠ ' + (wp3_wall_source || 'facebook') +
      ' lane paused at auth wall: ' + wp3_wall_at + ' — do not retry into the wall.';
  }
  const cfg = window.WP3.config.mergeConfig(null, wp3_config || null);
  document.getElementById('mode').textContent =
    'Source: ' + cfg.sourceMode + ' · Relay: ' + (cfg.relayUrl ? 'configured' : 'not set (local-only)');
  if (!cfg.relayUrl) document.getElementById('dot-source').className = 'dot dot-warn';
});
document.getElementById('options').onclick = () => chrome.runtime.openOptionsPage();
