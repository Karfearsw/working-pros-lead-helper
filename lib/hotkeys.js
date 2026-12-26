/* Hotkeys (v3.6): use the extension even when its UI isn't visible.
   Chrome commands API (remappable at chrome://extensions/shortcuts)
   + in-page Alt+key shortcuts. Hotkeys only navigate / open / copy —
   never auto-post, auto-join, or auto-message; human submits.
   Pure module: browser + node tests. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.WP3 = Object.assign(root.WP3 || {}, api); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Chrome commands declared in manifest.json (keep in sync; tested).
  const COMMANDS = {
    'toggle-panel': { suggested: 'Alt+L', description: 'Toggle lead panel / next lead' },
    'next-lead': { suggested: 'Alt+N', description: 'Scroll to next qualified lead' },
    'open-directory': { suggested: 'Alt+G', description: 'Open group discovery directory' },
    'scan-now': { suggested: 'Alt+S', description: 'Scan current page now' },
    'add-group': { suggested: 'Alt+D', description: 'Add current group to directory' },
    'copy-draft': { suggested: 'Alt+C', description: 'Copy draft for focused lead' },
  };
  // In-page Alt+key map (same actions; works without commands focus).
  const IN_PAGE = { l: 'toggle-panel', n: 'next-lead', g: 'open-directory', s: 'scan-now', d: 'add-group', c: 'copy-draft' };
  // Never fire while the human is typing.
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
  }
  function actionForEvent(ev) {
    if (!ev || !ev.altKey || ev.ctrlKey || ev.metaKey) return null;
    if (isTypingTarget(ev.target)) return null;
    return IN_PAGE[String(ev.key || '').toLowerCase()] || null;
  }
  return { hotkeys: { COMMANDS, IN_PAGE, isTypingTarget, actionForEvent } };
});
