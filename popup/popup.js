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

// ---- v3.6: heartbeat, reset, group directory tab ----
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
chrome.runtime.sendMessage({ type: 'WP_STATS' }, (r) => {
  const el = document.getElementById('debug-heartbeat');
  if (!el) return;
  const b = r && r.heartbeat;
  el.textContent = b
    ? 'alive on ' + b.source + (b.group ? ' · group ' + b.group : '') + ' · badges ' + b.badges +
      ' · session ' + b.sessionQualified + '/' + b.sessionScreened + ' qualified' +
      (b.paused ? ' · PAUSED (auth wall)' : '') + ' · ' + String(b.at || '').slice(11, 19) + ' UTC'
    : 'no tab report yet — open a group page; if this stays empty the content script is not injecting in this profile';
});
document.getElementById('reset-stats').onclick = () => {
  chrome.runtime.sendMessage({ type: 'WP_RESET_STATS' }, () => location.reload());
};
const views = { stats: document.getElementById('view-stats'), groups: document.getElementById('view-groups') };
function showTab(name) {
  views.stats.hidden = name !== 'stats'; views.groups.hidden = name !== 'groups';
  document.getElementById('tab-stats').classList.toggle('tab-active', name === 'stats');
  document.getElementById('tab-groups').classList.toggle('tab-active', name === 'groups');
  if (name === 'groups') loadDirectory();
}
document.getElementById('tab-stats').onclick = () => showTab('stats');
document.getElementById('tab-groups').onclick = () => showTab('groups');
let operatorCfg = null;
chrome.storage.local.get('wp3_config').then(({ wp3_config }) => {
  operatorCfg = window.WP3.config.mergeConfig(null, wp3_config || null);
});
function loadDirectory() {
  const opts = { query: document.getElementById('dir-query').value, sort: document.getElementById('dir-sort').value,
    state: document.getElementById('dir-state').value || undefined, limit: 200 };
  chrome.runtime.sendMessage({ type: 'WP_REGISTRY_GET', opts }, (r) => {
    const list = document.getElementById('dir-list');
    if (!r || !r.ok) { list.textContent = 'Directory unavailable.'; return; }
    document.getElementById('dir-note').textContent = r.entries.length + ' of ' + (r.total != null ? r.total : r.entries.length) + ' groups shown · seed = watcher history, live counts grow as you browse · syncs to cloud when relay is configured';
    list.innerHTML = r.entries.map((e, i) => {
      const leads = (e.qualified || 0) + (e.historicalLeads || 0);
      const meta = [e.town && e.state ? e.town + ', ' + e.state : e.state, e.memberCount ? e.memberCount.toLocaleString() + ' members' : null,
        'yield ' + e.yieldScore, leads + ' leads', e.screened ? e.qualified + '/' + e.screened + ' live' : null,
        e.seed ? 'seed' : e.source, e.status].filter(Boolean).join(' · ');
      return '<div class="dir-row"><div class="dir-main"><div class="dir-name">' + esc(e.name) + '</div>' +
        '<div class="dir-meta">' + esc(meta) + '</div>' +
        '<div class="dir-answers" id="ans-' + i + '" hidden></div></div>' +
        '<div class="dir-actions">' +
        (e.url ? '<button type="button" data-join="' + esc(e.url) + '">' + (e.status === 'joined' ? 'Open' : 'Join this group') + '</button>' : '') +
        '<button type="button" data-answers="' + i + '" data-town="' + esc(e.town || '') + '">Answers</button>' +
        '<select data-status="' + esc(e.slug || '') + '">' +
        ['joined', 'pending', 'not-joined', 'unknown'].map((st) => '<option' + (st === e.status ? ' selected' : '') + '>' + st + '</option>').join('') +
        '</select></div></div>';
    }).join('') || 'No groups match.';
    list.querySelectorAll('[data-join]').forEach((b) => { b.onclick = () => chrome.tabs.create({ url: b.dataset.join }); });
    list.querySelectorAll('[data-status]').forEach((sel) => {
      sel.onchange = () => chrome.runtime.sendMessage({ type: 'WP_GROUP_STATUS', slug: sel.dataset.status, status: sel.value });
    });
    list.querySelectorAll('[data-answers]').forEach((b) => {
      b.onclick = () => {
        const box = document.getElementById('ans-' + b.dataset.answers);
        const op = operatorCfg || {};
        const qs = ['Where do you live?', 'Why do you want to join?', 'Do you agree to the group rules?'];
        box.innerHTML = qs.map((q) => {
          const a = window.WP3.discovery.prefillJoinAnswer(q, { town: op.operatorTown, state: op.operatorState }, b.dataset.town);
          return '<div><b>' + esc(q) + '</b><br>' + esc(a.answer || '(set your town/state in Options — never invented)') + '</div>';
        }).join('') + '<div class="dir-meta">Copy/paste these yourself — you submit Join.</div>';
        box.hidden = !box.hidden;
      };
    });
  });
}
['dir-query', 'dir-sort', 'dir-state'].forEach((id) => {
  document.getElementById(id).addEventListener('input', loadDirectory);
  document.getElementById(id).addEventListener('change', loadDirectory);
});
document.getElementById('find-groups').onclick = () => {
  const town = document.getElementById('find-town').value.trim();
  if (!town) return;
  const q = town + ' ' + document.getElementById('find-pattern').value;
  chrome.tabs.create({ url: window.WP3.registry.groupSearchUrl(q) });
};
