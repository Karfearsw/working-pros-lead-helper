/* Working Pros — Lead Helper (popup script)
 * Summary stats + CSV/JSON export + log clearing. No network calls. */

'use strict';

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

async function loadData() {
  const local = await chrome.storage.local.get({
    wp_log: [],
    wp_flagged: {},
    wp_replied: {}
  });
  const sync = await chrome.storage.sync.get({ detectionEnabled: true });
  return { local, sync };
}

function render({ local, sync }) {
  const log = Array.isArray(local.wp_log) ? local.wp_log : [];
  const flagged = local.wp_flagged || {};

  const todayStart = startOfToday();
  const flaggedToday = Object.values(flagged).filter((iso) => {
    const t = Date.parse(iso);
    return !Number.isNaN(t) && t >= todayStart;
  }).length;
  const postedTotal = log.filter((e) => e && e.action === 'posted').length;

  document.getElementById('flaggedToday').textContent = String(flaggedToday);
  document.getElementById('postedTotal').textContent = String(postedTotal);
  document.getElementById('logTotal').textContent = String(log.length);

  const status = document.getElementById('statusLine');
  status.textContent = sync.detectionEnabled
    ? 'Detection runs automatically on Facebook group pages.'
    : 'Detection is OFF — enable it in Options.';
}

function csvEscape(value) {
  const s = String(value == null ? '' : value);
  return '"' + s.replace(/"/g, '""') + '"';
}

function download(filename, mime, text) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportCsv() {
  const { local } = await loadData();
  const log = Array.isArray(local.wp_log) ? local.wp_log : [];
  const header = ['timestamp', 'action', 'group', 'postUrl', 'snippet'];
  const lines = [header.map(csvEscape).join(',')];
  for (const e of log) {
    lines.push([e.timestamp, e.action, e.group, e.postUrl, e.snippet].map(csvEscape).join(','));
  }
  download('working-pros-leads.csv', 'text/csv', lines.join('\n'));
}

async function exportJson() {
  const { local } = await loadData();
  const log = Array.isArray(local.wp_log) ? local.wp_log : [];
  download('working-pros-leads.json', 'application/json', JSON.stringify(log, null, 2));
}

async function clearLog() {
  if (!window.confirm('Delete all logged leads, flagged-post records, and replied-post records? This cannot be undone.')) {
    return;
  }
  await chrome.storage.local.remove(['wp_log', 'wp_flagged', 'wp_replied']);
  const data = await loadData();
  render(data);
}

document.getElementById('exportCsv').addEventListener('click', exportCsv);
document.getElementById('exportJson').addEventListener('click', exportJson);
document.getElementById('clearLog').addEventListener('click', clearLog);
document.getElementById('openOptions').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

loadData().then(render).catch((e) => {
  document.getElementById('statusLine').textContent = 'Could not load data: ' + e.message;
});
