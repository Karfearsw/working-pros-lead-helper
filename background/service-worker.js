/* Working Pros — Lead Helper (background service worker, Manifest V3)
 *
 * Responsibilities:
 *  1. Persist logged lead actions to chrome.storage.local (the lead log).
 *  2. If the user configured a Discord webhook URL in Options, POST each
 *     logged lead to it.
 *
 * This is the ONLY place in the extension that makes external network calls,
 * and only to the user-configured Discord webhook. No analytics, no tracking,
 * no other destinations.
 */

'use strict';

const LOG_KEY = 'wp_log';
const MAX_LOG_ENTRIES = 5000;

async function getSettings() {
  try {
    return await chrome.storage.sync.get({
      discordWebhookUrl: ''
    });
  } catch (e) {
    return { discordWebhookUrl: '' };
  }
}

async function appendToLog(entry) {
  const data = await chrome.storage.local.get({ [LOG_KEY]: [] });
  const log = Array.isArray(data[LOG_KEY]) ? data[LOG_KEY] : [];
  log.push(entry);
  // Bound growth: keep the most recent entries.
  const trimmed = log.length > MAX_LOG_ENTRIES ? log.slice(-MAX_LOG_ENTRIES) : log;
  await chrome.storage.local.set({ [LOG_KEY]: trimmed });
}

function formatDiscordMessage(entry) {
  const actionWord = {
    posted: '✅ Posted a reply',
    dismissed: '🚫 Dismissed (not a lead)',
    skipped: '⏭️ Skipped for now'
  }[entry.action] || entry.action;

  const when = (() => {
    try {
      return new Date(entry.timestamp).toLocaleString();
    } catch (e) {
      return entry.timestamp;
    }
  })();

  return (
    '**Working Pros lead — ' + actionWord + '**\n' +
    'Group: ' + (entry.group || 'unknown') + '\n' +
    'Post: ' + (entry.postUrl || 'unknown') + '\n' +
    'Snippet: ' + (entry.snippet || '').slice(0, 400) + '\n' +
    'Time: ' + when
  );
}

async function postToDiscord(entry) {
  const { discordWebhookUrl } = await getSettings();
  const url = (discordWebhookUrl || '').trim();
  if (!url) return; // No webhook configured — local log only.

  // Basic sanity check so a typo'd setting fails loudly in the log, not silently.
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url)) {
    console.warn('[Working Pros] Discord webhook URL does not look like a webhook URL; skipping POST.');
    return;
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: formatDiscordMessage(entry) })
    });
    if (!res.ok) {
      console.warn('[Working Pros] Discord webhook POST failed:', res.status);
    }
  } catch (e) {
    // Network errors must never break the local logging flow.
    console.warn('[Working Pros] Discord webhook POST error:', e && e.message);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'WP_LOG_LEAD' || !message.entry) {
    return false;
  }
  // Keep the message channel open for the async work below.
  (async () => {
    await appendToLog(message.entry);
    await postToDiscord(message.entry);
    sendResponse({ ok: true });
  })();
  return true;
});
