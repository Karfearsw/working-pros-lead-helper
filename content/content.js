/* Working Pros V3.1 content script — source switcher (Facebook /
   Craigslist / Nextdoor), all-New-England routing, three radars.
   Incremental observer (added nodes only) + idle-slice queue. Human
   clicks Post/Join/Submit/Send — never auto-post/message/join/DM.
   Structured-only egress via service worker; permalink + raw text stay
   local. Auth wall => pause that lane, never click through.
   Selectors are best-effort until verified against live markup. */
'use strict';
(function () {
  const { scoring, config, drafts, url: urlLib, temperature, geo, sources, radars } = window.WP3;
  let cfg = config.DEFAULT_CONFIG;
  let paused = false, panelEl = null, active = null;
  const seenEls = new WeakSet(), queue = [];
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
    const node = el.querySelector('[data-ad-preview="message"], [data-testid="post_message"], .cl-search-result .title, .result-title, #postingbody') || el;
    return collapse(node.textContent || '');
  }
  function hoursOld(el) {
    const time = el.querySelector('time[datetime]');
    if (time) return Math.max(0, (Date.now() - Date.parse(time.getAttribute('datetime'))) / 3600000);
    const a = el.querySelector('a[aria-label*="h"], a[aria-label*="m"], abbr[data-utime]');
    const utime = a && a.getAttribute && a.getAttribute('data-utime');
    if (utime) return Math.max(0, (Date.now() / 1000 - Number(utime)) / 3600);
    const m = collapse(el.textContent).match(/\b(\d+)\s*(m|min|h|hr|d)\b/i);
    if (!m) return NaN;
    const n = Number(m[1]);
    return /d/i.test(m[2]) ? n * 24 : /h/i.test(m[2]) ? n : n / 60;
  }
  async function fingerprint(text, trade) {
    const data = new TextEncoder().encode(trade + '|' + text.toLowerCase().slice(0, 500));
    const buf = await crypto.subtle.digest('SHA-256', data);
    return 'WP-' + [...new Uint8Array(buf)].slice(0, 5).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function send(msg) { try { chrome.runtime.sendMessage(msg); } catch (e) {} }

  async function process(el) {
    if (paused || seenEls.has(el) || !el.isConnected) return;
    seenEls.add(el);
    const text = itemText(el), permalink = itemPermalink(el), h = hoursOld(el);
    const townHit = geo.detectTown(text);
    const state = geo.detectState(text)
      || (source.id === 'craigslist' ? sources.clStateForHost(location.hostname) : null)
      || (townHit && townHit.state) || null;
    const scored = scoring.scoreCandidate({
      text, hoursOld: h, hasPermalink: !!permalink,
      verifiedExists: !!permalink, stillOpen: !!permalink,
      town: townHit && townHit.town, state,
    });
    const wpId = await fingerprint(text, scored.trade || 'unknown');
    const radar = radars.classifyRadar({ text, tier: scored.tier, hasDraft: scored.tier !== 'skip' });
    // Timestamped seen-log for EVERY evaluated post (denominator fix).
    send({ type: 'WP_SEEN', record: { wpId, firstSeenAt: new Date().toISOString(), sourceCategory: source.category, gateOutcome: scored.gates[0] || scored.tier, fit: scored.fit, timing: scored.timing, total: scored.total, scoreVersion: scored.scoreVersion } });
    if (scored.tier === 'skip' && radar !== 'pro') return;
    const post = { el, text, permalink, wpId, scored, group: groupVanity(), hoursOld: h, town: townHit && townHit.town, state, radar };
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
    if (el.querySelector(':scope > .wp-badge-wrap')) return;
    const wrap = document.createElement('div'); wrap.className = 'wp-badge-wrap';
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'wp-badge wp-badge-' + post.scored.tier;
    b.textContent = post.radar === 'pro'
      ? 'Pro ad · ' + (post.scored.trade || 'trade?')
      : (post.scored.tier === 'hot' ? '🔥 Hot ' : 'Lead ') + post.scored.total + ' · ' + post.scored.trade
        + (post.state ? ' · ' + post.state : '');
    b.addEventListener('click', (e) => { e.stopPropagation(); openPanel(post); });
    wrap.appendChild(b); el.insertBefore(wrap, el.firstChild);
  }
  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement('div'); panelEl.className = 'wp-panel';
    panelEl.innerHTML = '<div class="wp-panel-header"><span class="wp-panel-title">Working Pros V3.1 — draft reply</span><button class="wp-panel-close">×</button></div>'
      + '<div class="wp-panel-meta"></div><div class="wp-panel-snippet"></div>'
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
    p.querySelector('.wp-panel-snippet').textContent = '“' + post.text.slice(0, 320) + '”';
    p.querySelector('.wp-panel-draft').value = post.radar === 'pro'
      ? '' : drafts.buildDraft({ trade: post.scored.trade, noPitch });
    p.querySelector('.wp-mint').disabled = noPitch || post.radar === 'pro';
    p.querySelector('.wp-posted').hidden = true; checkClaims(); p.classList.add('wp-open');
  }
  async function onMint() {
    if (!active) return;
    const btn = panelEl.querySelector('.wp-mint');
    btn.disabled = true; btn.textContent = 'Minting…';
    try {
      const res = await chrome.runtime.sendMessage({ type: 'WP_MINT_LINK', service: active.scored.trade });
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
    // Structured-only egress. No snippet, no permalink, no name.
    send({ type: 'WP_EGRESS', record: { wpId: active.wpId, tier: active.scored.tier, fit: active.scored.fit, timing: active.scored.timing, total: active.scored.total, trade: active.scored.trade, town: active.town || undefined, state: active.state || undefined, sourceCategory: source.category, ageBucket: temperature.ageBucket(active.hoursOld), temperature: temperature.temperatureForAgeDays(active.hoursOld / 24), reasons: active.scored.reasons, scoreVersion: active.scored.scoreVersion, consentState: 'none', action } });
    panelEl.classList.remove('wp-open'); active = null;
  }
  async function init() {
    try {
      const local = await chrome.storage.local.get('wp3_config');
      cfg = config.mergeConfig(null, local.wp3_config || null);
    } catch (e) {}
    if (!cfg.detectionEnabled) return;
    if (cfg.sourceMode !== 'all' && cfg.sourceMode !== source.id) return; // source switcher
    if (authWallPresent()) { paused = true; send({ type: 'WP_WALL', at: new Date().toISOString(), source: source.id }); return; }
    document.querySelectorAll(source.itemSelectors.join(',')).forEach((el) => queue.push(el)); schedule();
    const feed = document.querySelector('[role="feed"]') || document.body;
    new MutationObserver((muts) => {
      if (authWallPresent()) { paused = true; send({ type: 'WP_WALL', at: new Date().toISOString(), source: source.id }); return; }
      for (const m of muts) m.addedNodes.forEach(enqueueFrom);
    }).observe(feed, { childList: true, subtree: true });
    setInterval(() => { // SPA navigation reset only, no polling scan
      if (!paused) document.querySelectorAll(source.itemSelectors.join(',')).forEach((el) => { if (!seenEls.has(el)) queue.push(el); });
      schedule();
    }, 30000);
  }
  init();
})();
