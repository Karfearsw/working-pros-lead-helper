/* Working Pros V3.6 content script — source switcher (Facebook /
   Craigslist / Nextdoor), all-New-England routing, three radars.
   Incremental observer (added nodes only) + idle-slice queue. Human
   clicks Post/Join/Submit/Send — never auto-post/message/join/DM.
   Structured-only egress via service worker; permalink + raw text stay
   local. Auth wall => pause that lane, never click through.
   Selectors are best-effort until verified against live markup. */
'use strict';
(function () {
  const { scoring, catalog, config, drafts, url: urlLib, temperature, geo, sources, radars, extract, registry, hotkeys } = window.WP3;
  let cfg = config.DEFAULT_CONFIG;
  let catalogIndex = null; // data/services.json, loaded in init()
  let paused = false, panelEl = null, active = null;
  let catalogLoaded = false;
  // el -> text hash last scored. Re-score when text changes (FB
  // "See more" expansion, late message render) instead of the old
  // one-shot WeakSet that froze the first (often truncated) read.
  const seenEls = new WeakMap(), queue = [];
  // Qualified posts whose badge must stay on screen. FB React
  // re-renders wipe foreign DOM nodes inserted into articles; the
  // re-assert loop re-injects any badge React removed (v3.5: badges
  // were invisible live even when posts qualified).
  const badgeRegistry = new Map();
  let scheduled = false;
  const source = sources.sourceForUrl(location.href);
  if (!source) return;

  const collapse = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const groupVanity = () => (location.pathname.match(/^\/groups\/([^/?#]+)/i) || [])[1] || '';

  function authWallPresent() {
    const t = document.body ? document.body.innerText.slice(0, 4000) : '';
    return source.authWallRe.test(t) && !document.querySelector(source.itemSelectors.join(','));
  }
  function itemPermalink(el) {
    if (source.id === 'facebook') {
      for (const a of el.querySelectorAll('a[href]')) {
        const canon = urlLib.canonicalPermalink(a.getAttribute('href') || '', location.origin);
        if (canon) return canon;
      }
      return null; // bare group URL is NOT a permalink (bug fix)
    }
    const self = sources.canonicalSourcePermalink(source.id, location.href);
    if (self) return self;
    for (const a of el.querySelectorAll('a[href]')) {
      const canon = sources.canonicalSourcePermalink(source.id, new URL(a.getAttribute('href') || '', location.origin).href);
      if (canon) return canon;
    }
    return null;
  }
  function itemText(el) {
    // Message node first (v3.5): whole-article text drags in comments,
    // whose other-trade mentions fired multi_trade / reject_pattern
    // gates on real leads. Fallback strips nested comment articles,
    // composer, and buttons before reading text.
    let messageText = '';
    for (const sel of extract.MESSAGE_SELECTORS) {
      const node = el.querySelector(sel);
      if (node && collapse(node.textContent).length >= 15) { messageText = node.textContent; break; }
    }
    let articleText = '';
    if (!messageText) {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('[role="article"], [contenteditable="true"], form, [role="button"], .wp-badge-wrap')
        .forEach((n) => n.remove());
      articleText = clone.textContent || '';
    }
    return extract.pickMessageText({ messageText, articleText });
  }
  function hoursOld(el) {
    const time = el.querySelector('time[datetime]');
    if (time) return Math.max(0, (Date.now() - Date.parse(time.getAttribute('datetime'))) / 3600000);
    const abbr = el.querySelector('abbr[data-utime]');
    const utime = abbr && abbr.getAttribute && abbr.getAttribute('data-utime');
    if (utime) return Math.max(0, (Date.now() / 1000 - Number(utime)) / 3600);
    // Timestamp-link-first age (v3.5): permalink links carry "2h" text
    // + absolute aria-label; never scan every aria-label blind (that
    // picked comment ages or NaN, dropping totals under threshold).
    const candidates = [...el.querySelectorAll('a[href]')].map((a) => ({
      href: a.getAttribute('href') || '',
      text: collapse(a.textContent),
      label: a.getAttribute('aria-label') || '',
      title: a.getAttribute('title') || '',
      isPermalink: !!urlLib.canonicalPermalink(a.getAttribute('href') || '', location.origin),
    }));
    return extract.extractAgeHours({ candidates, headerText: el.textContent || '' }, Date.now());
  }
  // Source yield priors (0-10): CL wanted posts convert best
  // historically, FB groups next, Nextdoor similar. Populated so fit
  // is never capped by an unpopulated default (v3.4 tune).
  const SOURCE_YIELD = { facebook: 6, craigslist: 7, nextdoor: 6 };
  async function fingerprint(text, trade) {
    const data = new TextEncoder().encode(trade + '|' + text.toLowerCase().slice(0, 500));
    const buf = await crypto.subtle.digest('SHA-256', data);
    return 'WP-' + [...new Uint8Array(buf)].slice(0, 5).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function send(msg) { try { chrome.runtime.sendMessage(msg); } catch (e) {} }

  async function process(el) {
    if (paused || !el.isConnected) return;
    const picked = itemText(el);
    const text = picked.text;
    const hash = text.length + ':' + text.slice(0, 120);
    if (seenEls.get(el) === hash) return;
    seenEls.set(el, hash);
    const permalink = itemPermalink(el), h = hoursOld(el);
    const townHit = geo.detectTown(text);
    // Location precedence: in-text town > group context (the group we
    // are standing in) > CL host state > operator home town/state.
    // A post that never names its town still badges in a town group.
    const groupCtx = source.id === 'facebook'
      ? (geo.groupContext(groupVanity()) || geo.groupContext(document.title.replace(/\s*[|·-]\s*Facebook.*$/i, '')))
      : null;
    const clState = source.id === 'craigslist' ? sources.clStateForHost(location.hostname) : null;
    let town = null, state = null, locationConfidence = 0, locationSource = null;
    if (townHit) {
      town = townHit.town; state = geo.detectState(text) || townHit.state;
      locationConfidence = 9; locationSource = 'text';
    } else if (groupCtx) {
      town = groupCtx.town; state = groupCtx.state;
      locationConfidence = groupCtx.locationConfidence; locationSource = 'group';
    } else if (clState) {
      state = clState; locationConfidence = 5; locationSource = 'source-host';
    } else if (cfg.operatorTown || cfg.operatorState) {
      town = cfg.operatorTown || null; state = cfg.operatorState || null;
      locationConfidence = town ? 4 : 3; locationSource = 'operator';
    }
    const scored = scoring.scoreCandidate({
      text, hoursOld: h, hasPermalink: !!permalink,
      // Badge spotting does not require a permalink (egress does);
      // the post is verified by being in the DOM in front of us.
      requirePermalink: false,
      verifiedExists: true, stillOpen: !!permalink,
      town, state, locationConfidence, locationSource,
      sourceYield: SOURCE_YIELD[source.id] || 5,
      catalog: catalogIndex, // all 106 canonical services searchable
    });
    const wpId = await fingerprint(text, scored.trade || 'unknown');
    const radar = radars.classifyRadar({ text, tier: scored.tier, hasDraft: scored.tier !== 'skip' });
    // Timestamped seen-log for EVERY evaluated post (denominator fix).
    send({ type: 'WP_SEEN', group: source.id === 'facebook' ? groupVanity() : null, record: { wpId, group: source.id === 'facebook' ? groupVanity() : null, town: town || undefined, state: state || undefined, firstSeenAt: new Date().toISOString(), sourceCategory: source.category, gateOutcome: scored.gates[0] || scored.tier, tier: scored.tier, gates: scored.gates, trade: scored.trade, fit: scored.fit, timing: scored.timing, total: scored.total, scoreVersion: scored.scoreVersion, textLen: text.length, extractionSource: picked.source, hasPermalink: !!permalink, ageHours: Number.isFinite(h) ? Math.round(h * 10) / 10 : null, catalogLoaded } });
    // Pro-radar badge only for an actual trade ad — a website-building
    // offer is not a home-service pro (v3.4 false-positive discipline).
    if (scored.tier === 'skip' && !(radar === 'pro' && scored.trade)) return;
    const post = { el, text, permalink, wpId, scored, group: groupVanity(), hoursOld: h, town, state, radar };
    badgeRegistry.set(el, post);
    injectBadge(el, post);
  }
  function drain(deadline) {
    scheduled = false;
    while (queue.length && (!deadline || deadline.timeRemaining() > 5)) process(queue.shift());
    if (queue.length) schedule();
  }
  function schedule() {
    if (scheduled) return; scheduled = true;
    if (window.requestIdleCallback) requestIdleCallback(drain, { timeout: 500 });
    else setTimeout(() => drain(null), 50);
  }
  function enqueueFrom(node) {
    if (!(node instanceof Element)) return;
    for (const sel of source.itemSelectors) {
      if (node.matches && node.matches(sel)) queue.push(node);
      node.querySelectorAll && node.querySelectorAll(sel).forEach((el) => queue.push(el));
    }
    if (queue.length) schedule();
  }
  function injectBadge(el, post) {
    const existing = el.querySelector(':scope > .wp-badge-wrap');
    if (existing) existing.remove();
    const wrap = document.createElement('div'); wrap.className = 'wp-badge-wrap';
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'wp-badge ' + (post.radar === 'pro' ? 'wp-badge-pro' : 'wp-badge-' + post.scored.tier);
    b.textContent = post.radar === 'pro'
      ? 'Pro ad · ' + (post.scored.trade || 'trade?')
      : (post.scored.tier === 'hot' ? '🔥 Hot ' : 'Lead ') + post.scored.total + ' · ' + post.scored.trade
        + (post.state ? ' · ' + post.state : '');
    b.addEventListener('click', (e) => { e.stopPropagation(); openPanel(post); });
    wrap.appendChild(b); el.insertBefore(wrap, el.firstChild);
  }
  let reassertTimer = null;
  function reassertBadges() {
    for (const [el, post] of badgeRegistry) {
      if (!el.isConnected) { badgeRegistry.delete(el); continue; }
      if (!el.querySelector(':scope > .wp-badge-wrap')) injectBadge(el, post);
    }
  }
  function scheduleReassert() {
    if (reassertTimer) return;
    reassertTimer = setTimeout(() => { reassertTimer = null; reassertBadges(); }, 800);
  }
  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement('div'); panelEl.className = 'wp-panel';
    panelEl.innerHTML = '<div class="wp-panel-header"><span class="wp-panel-title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" stroke="#f39c12" stroke-width="2.4"/><path d="M15.5 15.5 L21 21" stroke="#f39c12" stroke-width="2.4" stroke-linecap="round"/><path d="M7.2 11.6 L10.5 8.6 L13.8 11.6 V14.2 H11.6 V12.2 H9.4 V14.2 H7.2 Z" fill="#f39c12"/></svg>Working Pros V3.6 — draft reply</span><button class="wp-panel-close">×</button></div>'
      + '<div class="wp-panel-meta"></div><div class="wp-panel-snippet"></div>'
      + '<label class="wp-panel-service-label">Service for link <select class="wp-panel-service"></select></label><div class="wp-panel-mint-note"></div>'
      + '<textarea class="wp-panel-draft" rows="6"></textarea><div class="wp-panel-claims"></div>'
      + '<div class="wp-panel-hint">You review and click Post/Send yourself. Nothing auto-posts or auto-DMs. Minted link is per-person; insert it, then post.</div>'
      + '<div class="wp-panel-actions"><button class="wp-btn wp-mint">Mint link + add to draft</button>'
      + '<button class="wp-btn wp-btn-primary wp-insert">Insert into comment box</button>'
      + '<button class="wp-btn wp-posted" hidden>I posted it ✓</button><button class="wp-btn wp-dismiss">Dismiss</button></div>';
    document.body.appendChild(panelEl);
    panelEl.querySelector('.wp-panel-close').onclick = () => panelEl.classList.remove('wp-open');
    panelEl.querySelector('.wp-panel-draft').addEventListener('input', checkClaims);
    panelEl.querySelector('.wp-mint').onclick = onMint;
    panelEl.querySelector('.wp-insert').onclick = onInsert;
    panelEl.querySelector('.wp-posted').onclick = () => logAction('posted');
    panelEl.querySelector('.wp-dismiss').onclick = () => logAction('dismissed');
    return panelEl;
  }
  function checkClaims() {
    const draft = panelEl.querySelector('.wp-panel-draft').value;
    const flags = scoring.claimCheck(draft, []);
    panelEl.querySelector('.wp-panel-claims').textContent = flags.length ? 'Unverified claim(s) — edit before inserting: ' + flags.join(', ') : '';
    panelEl.querySelector('.wp-insert').disabled = flags.length > 0;
    return flags;
  }
  function openPanel(post) {
    active = post; const p = ensurePanel();
    const noPitch = cfg.noPitchGroups.map((g) => g.toLowerCase()).includes(post.group.toLowerCase());
    p.querySelector('.wp-panel-meta').textContent = post.wpId + ' · ' + source.label + ' · ' + post.radar + ' radar · '
      + post.scored.tier + ' ' + post.scored.total + ' (fit ' + post.scored.fit + '/timing ' + post.scored.timing + ') · '
      + post.scored.trade + (post.town ? ' · ' + post.town + (post.state ? ', ' + post.state : '') : '')
      + (noPitch ? ' · NO-PITCH GROUP' : '');
    p.querySelector('.wp-panel-snippet').textContent = '“' + post.text.slice(0, 320) + '”'
      + (post.permalink ? '' : '  [No permalink captured — badge only, this lead will not log to Discord.]');
    p.querySelector('.wp-panel-draft').value = post.radar === 'pro'
      ? '' : drafts.buildDraft({ trade: post.scored.trade, noPitch });
    // Service picker: top catalog matches; top match preselected only at
    // or above the confidence floor, otherwise the human picks (override
    // is logged) or no mint happens. Unmapped = no mint, never guessed.
    const sel = p.querySelector('.wp-panel-service');
    const matches = (post.scored.serviceMatches || []).filter((mm) => mm.mintAllowed && mm.linkServiceName);
    sel.innerHTML = '';
    matches.forEach((mm, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = mm.linkServiceName + ' (' + mm.mintType + ', ' + Math.round(mm.confidence * 100) + '%)';
      sel.appendChild(o);
    });
    sel.disabled = !matches.length;
    p.querySelector('.wp-panel-mint-note').textContent = !matches.length
      ? 'No exact service match — no mint (logged, never guessed).'
      : (matches[0].confidence < catalog.CONFIDENCE_FLOOR
        ? 'Below confidence floor — pick the exact service yourself to mint.'
        : '');
    p.querySelector('.wp-mint').disabled = noPitch || post.radar === 'pro' || !matches.length;
    p.querySelector('.wp-posted').hidden = true; checkClaims(); p.classList.add('wp-open');
  }
  async function onMint() {
    if (!active) return;
    const btn = panelEl.querySelector('.wp-mint');
    btn.disabled = true; btn.textContent = 'Minting…';
    try {
      const matches = (active.scored.serviceMatches || []).filter((mm) => mm.mintAllowed && mm.linkServiceName);
      const sel = panelEl.querySelector('.wp-panel-service');
      const picked = matches[Number(sel.value || 0)] || null;
      const humanPicked = !!picked && (Number(sel.value || 0) !== 0 || picked.confidence < catalog.CONFIDENCE_FLOOR);
      const resolved = catalog.resolveMint(picked, { humanPicked });
      if (!resolved.ok) {
        // Unmapped / below floor: no mint, logged structured-only.
        send({ type: 'WP_MINT_SKIPPED', record: { wpId: active.wpId, reason: resolved.error, service: picked ? picked.service : null, confidence: picked ? picked.confidence : null, catalogVersion: catalog.CATALOG_VERSION, at: new Date().toISOString() } });
        btn.textContent = 'No mint: ' + resolved.error; btn.disabled = false; return;
      }
      const res = await chrome.runtime.sendMessage({ type: 'WP_MINT_LINK', service: resolved.service, mintMeta: { mintType: resolved.mintType, confidence: resolved.confidence, floor: resolved.floor, humanOverride: resolved.humanOverride, catalogVersion: resolved.catalogVersion, wpId: active.wpId } });
      if (res && res.ok && res.link) {
        const ta = panelEl.querySelector('.wp-panel-draft');
        if (!ta.value.includes(res.link)) ta.value = ta.value.replace(/\s+$/, '') + ' ' + res.link;
        checkClaims(); btn.textContent = 'Link added ✓';
      } else {
        btn.textContent = 'Mint failed: ' + ((res && res.error) || 'unknown');
        btn.disabled = false;
      }
    } catch (e) { btn.textContent = 'Mint failed: ' + e.message; btn.disabled = false; }
  }
  async function onInsert() {
    if (!active || checkClaims().length) return;
    if (source.id === 'craigslist') { // human sends the reply email themselves
      await navigator.clipboard.writeText(panelEl.querySelector('.wp-panel-draft').value.trim()).catch(() => {});
      alert('Draft copied — paste it into your reply email and send it yourself.');
      panelEl.querySelector('.wp-posted').hidden = false;
      return;
    }
    const article = active.el; article.scrollIntoView({ block: 'center' });
    let composer = article.querySelector('div[contenteditable="true"][role="textbox"], textarea');
    if (!composer) {
      const btn = article.querySelector('[aria-label*="comment" i][role="button"]');
      if (btn) { btn.click(); await new Promise((r) => setTimeout(r, 600)); composer = article.querySelector('div[contenteditable="true"], textarea'); }
    }
    if (!composer) { alert('Comment box not found — copy the draft manually.'); return; }
    composer.focus();
    document.execCommand('insertText', false, panelEl.querySelector('.wp-panel-draft').value.trim());
    panelEl.querySelector('.wp-posted').hidden = false; // human clicks Post
  }
  function logAction(action) {
    if (!active) return;
    if (!active.permalink) { // bare group URL is never logged as a lead
      panelEl.classList.remove('wp-open'); active = null; return;
    }
    // Structured-only egress. No snippet, no permalink, no name.
    send({ type: 'WP_EGRESS', record: { wpId: active.wpId, tier: active.scored.tier, fit: active.scored.fit, timing: active.scored.timing, total: active.scored.total, trade: active.scored.trade, subneed: active.scored.linkServiceName || undefined, town: active.town || undefined, state: active.state || undefined, sourceCategory: source.category, ageBucket: temperature.ageBucket(active.hoursOld), temperature: temperature.temperatureForAgeDays(active.hoursOld / 24), reasons: active.scored.reasons, scoreVersion: active.scored.scoreVersion, consentState: 'none', action } });
    panelEl.classList.remove('wp-open'); active = null;
  }
  function checkWall() {
    const wall = authWallPresent();
    if (wall && !paused) {
      paused = true;
      send({ type: 'WP_WALL', at: new Date().toISOString(), source: source.id });
    } else if (!wall && paused) {
      paused = false; // wall gone (signed in / navigated): resume + rescan
      scanAll();
    }
    return paused;
  }
  function scanAll() {
    document.querySelectorAll(source.itemSelectors.join(',')).forEach((el) => queue.push(el));
    schedule();
  }
  async function init() {
    try {
      const local = await chrome.storage.local.get('wp3_config');
      cfg = config.mergeConfig(null, local.wp3_config || null);
    } catch (e) {}
    for (let attempt = 0; attempt < 2 && !catalogLoaded; attempt++) {
      try {
        const res = await fetch(chrome.runtime.getURL('data/services.json'));
        if (res.ok) { catalogIndex = catalog.buildIndex(await res.json()); catalogLoaded = true; }
      } catch (e) { /* retry once; legacy trade keywords still classify */ }
    }
    send({ type: 'WP_CATALOG', loaded: catalogLoaded, entries: catalogIndex ? catalogIndex.entries.length : 0, at: new Date().toISOString() });
    if (!cfg.detectionEnabled) return;
    if (cfg.sourceMode !== 'all' && cfg.sourceMode !== source.id) return; // source switcher
    if (!checkWall()) scanAll();
    const feed = document.querySelector('[role="feed"]') || document.body;
    new MutationObserver((muts) => {
      if (checkWall()) return;
      for (const m of muts) m.addedNodes.forEach(enqueueFrom);
      scheduleReassert(); // React may have wiped injected badges
    }).observe(feed, { childList: true, subtree: true });
    setInterval(() => { // SPA navigation reset + badge re-assert
      if (!checkWall()) scanAll();
      reassertBadges();
    }, 15000);
  }

  // ---- v3.6: group directory capture, heartbeat, hotkeys ----
  let sessionScreened = 0, sessionQualified = 0, leadCursor = -1;
  const _origProcess = process;
  process = async function (el) { const before = badgeRegistry.size; await _origProcess(el); sessionScreened++; if (badgeRegistry.size > before) sessionQualified++; };
  function toast(msg) {
    let t = document.querySelector('.wp-toast');
    if (!t) { t = document.createElement('div'); t.className = 'wp-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('wp-toast-show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('wp-toast-show'), 2600);
  }
  function heartbeat() {
    send({ type: 'WP_HEARTBEAT', source: source.id, group: source.id === 'facebook' ? groupVanity() : null,
      url: location.origin + location.pathname, badges: badgeRegistry.size,
      sessionScreened, sessionQualified, paused, catalogLoaded, at: new Date().toISOString() });
  }
  function captureCurrentGroup(announce) {
    if (source.id !== 'facebook') { if (announce) toast('Working Pros: open a Facebook group to add it'); return null; }
    const h1 = document.querySelector('h1');
    const entry = registry.parseGroupCapture({
      url: location.href, title: document.title,
      heading: h1 ? collapse(h1.textContent) : '',
      bodyText: document.body ? document.body.innerText.slice(0, 6000) : '',
    }, geo.groupContext);
    if (!entry) { if (announce) toast('Working Pros: no group detected on this page'); return null; }
    send({ type: 'WP_GROUP_CAPTURE', entry });
    if (announce) toast('Working Pros: added "' + entry.name + '" to directory (' + entry.status + ')');
    return entry;
  }
  function nextLead() {
    const posts = [...badgeRegistry.values()].filter((p) => p.el.isConnected);
    if (!posts.length) { toast('Working Pros: no qualified leads badged on this page yet'); return null; }
    leadCursor = (leadCursor + 1) % posts.length;
    const post = posts[leadCursor];
    post.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    post.el.classList.add('wp-lead-focus');
    setTimeout(() => post.el.classList.remove('wp-lead-focus'), 2400);
    active = post;
    toast('Working Pros: lead ' + (leadCursor + 1) + '/' + posts.length + ' · ' + post.scored.tier + ' ' + post.scored.total + ' · ' + post.scored.trade + ' (Alt+L opens panel, Alt+C copies draft)');
    return post;
  }
  async function copyDraft() {
    const post = active || nextLead();
    if (!post) return;
    const text = drafts.buildDraft({ trade: post.scored.trade, noPitch: false });
    try { await navigator.clipboard.writeText(text); toast('Working Pros: draft copied — paste it yourself, you click Post'); }
    catch (e) { openPanel(post); toast('Working Pros: clipboard blocked — draft is in the panel'); }
  }
  function runAction(action) {
    if (action === 'toggle-panel') {
      if (panelEl && panelEl.classList.contains('wp-open')) { panelEl.classList.remove('wp-open'); toast('Working Pros: panel closed'); }
      else { const post = active || nextLead(); if (post) { openPanel(post); toast('Working Pros: panel open'); } }
    } else if (action === 'next-lead') nextLead();
    else if (action === 'scan-now') { scanAll(); heartbeat(); toast('Working Pros: scanning this page now'); }
    else if (action === 'add-group') captureCurrentGroup(true);
    else if (action === 'copy-draft') copyDraft();
    else if (action === 'open-directory') { send({ type: 'WP_OPEN_DIRECTORY' }); toast('Working Pros: opening group directory'); }
  }
  document.addEventListener('keydown', (ev) => {
    const action = hotkeys.actionForEvent(ev); // typing fields ignored
    if (action) { ev.preventDefault(); runAction(action); }
  }, true);
  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'WP_COMMAND' && msg.action) runAction(msg.action);
    });
  } catch (e) {}
  function mountAddGroupButton() {
    if (source.id !== 'facebook' || document.querySelector('.wp-add-group')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wp-add-group';
    b.textContent = '+ Add group to directory';
    b.title = 'Working Pros: add this group to the shared directory (Alt+D). You join groups yourself.';
    b.addEventListener('click', () => captureCurrentGroup(true));
    document.body.appendChild(b);
  }
  init().then(() => { heartbeat(); mountAddGroupButton(); setInterval(() => { heartbeat(); mountAddGroupButton(); }, 20000); });
})();
