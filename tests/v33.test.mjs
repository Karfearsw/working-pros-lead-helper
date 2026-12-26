// V3.3 UI cleanup: brand assets, icon set, no external loads, panel styling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const exists = (rel) => fs.existsSync(new URL('../' + rel, import.meta.url));

test('manifest 3.4.0 declares full icon set incl. 32px, files on disk', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.version, '3.4.0');
  for (const size of ['16', '32', '48', '128']) {
    assert.ok(m.icons[size], 'icons.' + size);
    assert.ok(exists(m.icons[size]), m.icons[size] + ' exists');
    assert.equal(m.action.default_icon[size], m.icons[size]);
  }
  assert.match(m.action.default_title, /V3\.4/);
});

test('brand logo shipped locally and used in options header', () => {
  assert.ok(exists('images/karfear-lab-logo.png'));
  assert.match(read('options/options.html'), /images\/karfear-lab-logo\.png/);
  assert.match(read('popup/popup.html'), /icons\/icon48\.png/);
});

test('no external resources in UI surfaces (no tracking, offline-safe)', () => {
  for (const f of ['popup/popup.html', 'popup/popup.css', 'options/options.html',
                   'options/options.css', 'content/content.css']) {
    const s = read(f);
    assert.ok(!/https?:\/\//.test(s.replace('https://relay.example.com', '')),
      f + ' must not load external resources');
    assert.ok(!/@import|url\(\s*['"]?https?:/.test(s), f + ' no remote css');
  }
});

test('popup keeps stat/status ids and dark-mode tokens', () => {
  const html = read('popup/popup.html');
  for (const id of ['stats', 'stat-screened', 'stat-qualified', 'stat-queued', 'mode', 'wall', 'options']) {
    assert.ok(html.includes('id="' + id + '"'), 'popup #' + id);
  }
  assert.match(read('popup/popup.css'), /prefers-color-scheme: dark/);
  assert.match(read('options/options.css'), /prefers-color-scheme: dark/);
});

test('options keeps every config field id options.js expects', () => {
  const html = read('options/options.html');
  const js = read('options/options.js');
  const ids = [...js.matchAll(/\$\('([A-Za-z]+)'\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 12);
  for (const id of new Set(ids)) {
    assert.ok(html.includes('id="' + id + '"'), 'options #' + id);
  }
});

test('panel + badge classes styled, incl. service picker and states', () => {
  const css = read('content/content.css');
  for (const cls of ['wp-badge', 'wp-badge-hot', 'wp-badge-standard', 'wp-badge-pro',
                     'wp-badge-replied', 'wp-panel', 'wp-panel-header', 'wp-panel-meta',
                     'wp-panel-snippet', 'wp-panel-service', 'wp-panel-mint-note',
                     'wp-panel-draft', 'wp-panel-claims', 'wp-panel-nopitch',
                     'wp-btn-primary', 'wp-posted']) {
    assert.ok(css.includes('.' + cls), '.' + cls + ' styled');
  }
  const js = read('content/content.js');
  assert.match(js, /Working Pros V3\.4/);
  assert.match(js, /wp-badge-pro/);
});
