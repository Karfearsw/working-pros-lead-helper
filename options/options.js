/* Working Pros — Lead Helper (options script)
 * Reads/writes settings in chrome.storage.sync. No network calls. */

'use strict';

const DEFAULTS = {
  detectionEnabled: true,
  discordWebhookUrl: '',
  tradeKeywords: [
    'plumber', 'plumbing', 'roofer', 'roofing', 'roof',
    'hvac', 'heating', 'furnace', 'electrician', 'electrical',
    'handyman', 'contractor', 'gutter', 'water heater'
  ],
  requestPhrases: [
    'looking for', 'recommend', 'recommendation', 'anyone know',
    'need a', 'in need of', 'suggestions', 'referral'
  ],
  targetGroups: [
    'OurNK', 'BiggestTownSmallestState', 'eastbayri',
    'middletownriresidents', 'towniebusiness',
    'WalthamResidents', 'swampscottnest', 'somerville.ma.community',
    'DavisSquare', 'QuirkyRoslindaleMessageBoard', 'WatertownStrong',
    'welcometospringfield', 'FoxboroDiscussion', 'maldenneighborshelping',
    'TatnuckNewtonSqWorc', 'Rochdale.Mass'
  ],
  noPitchGroups: ['DavisSquare']
};

const LIST_FIELDS = ['tradeKeywords', 'requestPhrases', 'targetGroups', 'noPitchGroups'];

function listToText(arr) {
  return (Array.isArray(arr) ? arr : []).join('\n');
}

function textToList(text) {
  return String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function load() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  document.getElementById('detectionEnabled').checked = stored.detectionEnabled !== false;
  document.getElementById('discordWebhookUrl').value = stored.discordWebhookUrl || '';
  for (const field of LIST_FIELDS) {
    document.getElementById(field).value = listToText(stored[field]);
  }
}

async function save() {
  const settings = {
    detectionEnabled: document.getElementById('detectionEnabled').checked,
    discordWebhookUrl: document.getElementById('discordWebhookUrl').value.trim()
  };
  for (const field of LIST_FIELDS) {
    settings[field] = textToList(document.getElementById(field).value);
  }
  await chrome.storage.sync.set(settings);
  const msg = document.getElementById('savedMsg');
  msg.hidden = false;
  setTimeout(() => { msg.hidden = true; }, 2000);
}

async function reset() {
  if (!window.confirm('Reset all options to defaults?')) return;
  await chrome.storage.sync.set({ ...DEFAULTS });
  await load();
}

document.getElementById('save').addEventListener('click', save);
document.getElementById('reset').addEventListener('click', reset);

load().catch((e) => {
  document.querySelector('.wrap').insertAdjacentHTML(
    'afterbegin',
    '<p style="color:#b00020">Could not load settings: ' + e.message + '</p>'
  );
});
