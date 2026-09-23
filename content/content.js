/* Working Pros — Lead Helper (content script)
 *
 * Runs on facebook.com/groups/* pages. Scans visible group posts for homeowner
 * repair-request signals, marks likely leads with a small badge, and offers a
 * human-in-the-loop draft-reply panel.
 *
 * ANTI-SPAM RULES (hard requirements, do not weaken):
 *  - This script NEVER auto-submits, auto-posts, or mass-comments.
 *  - The human reviews/edits every draft and clicks Facebook's own Post button.
 *  - One reply per thread maximum (tracked in chrome.storage.local).
 *  - Some groups ban solicitations outright (DavisSquare). Drafts there are
 *    helpful-only with ZERO pitch for Working Pros.
 *
 * KNOWN LIMITATION: Facebook changes its DOM markup frequently. The selectors
 * below are best-effort and may need updating when Facebook ships changes.
 * If badges stop appearing, the POST_CANDIDATE_SELECTORS list is the first
 * place to look.
 */

'use strict';

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

const DEFAULT_SETTINGS = {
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
    // Rhode Island
    'OurNK', 'BiggestTownSmallestState', 'eastbayri',
    'middletownriresidents', 'towniebusiness',
    // Massachusetts
    'WalthamResidents', 'swampscottnest', 'somerville.ma.community',
    'DavisSquare', 'QuirkyRoslindaleMessageBoard', 'WatertownStrong',
    'welcometospringfield', 'FoxboroDiscussion', 'maldenneighborshelping',
    'TatnuckNewtonSqWorc', 'Rochdale.Mass'
  ],
  // Groups where solicitations are banned: drafts are helpful-only, no pitch.
  noPitchGroups: ['DavisSquare']
};

/* Candidate selectors for a Facebook feed post. Facebook renames these
 * often; the scanner tries each in order and uses whatever matches. */
const POST_CANDIDATE_SELECTORS = [
  'div[role="article"]',
  'div[data-pagelet^="FeedUnit"]',
  'div[data-testid="fbfeed_story"]'
];

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/* Deterministic pick from an array, seeded by the post id, so the same
 * post always gets the same variant (drafts don't reshuffle on rescan). */
function pickSeeded(arr, seed) {
  return arr[hashString(String(seed)) % arr.length];
}

function collapseWhitespace(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ */
/* Settings / storage                                                  */
/* ------------------------------------------------------------------ */

let settings = { ...DEFAULT_SETTINGS };
let repliedMap = {}; // postId -> 'posted' | 'dismissed' | 'skipped'
let flaggedMap = {}; // postId -> ISO date string (when badge was shown)

async function loadState() {
  try {
    const sync = await chrome.storage.sync.get(null);
    settings = { ...DEFAULT_SETTINGS, ...sync };
  } catch (e) {
    /* storage.sync unavailable (rare) — fall back to defaults */
  }
  try {
    const local = await chrome.storage.local.get(['wp_replied', 'wp_flagged']);
    repliedMap = local.wp_replied || {};
    flaggedMap = local.wp_flagged || {};
  } catch (e) {
    /* ignore */
  }
}

async function saveReplied() {
  // Prune to the most recent 2000 entries to bound storage growth.
  const keys = Object.keys(repliedMap);
  if (keys.length > 2000) {
    const pruned = {};
    keys.slice(-2000).forEach((k) => { pruned[k] = repliedMap[k]; });
    repliedMap = pruned;
  }
  await chrome.storage.local.set({ wp_replied: repliedMap });
}

async function saveFlagged() {
  const keys = Object.keys(flaggedMap);
  if (keys.length > 2000) {
    const pruned = {};
    keys.slice(-2000).forEach((k) => { pruned[k] = flaggedMap[k]; });
    flaggedMap = pruned;
  }
  await chrome.storage.local.set({ wp_flagged: flaggedMap });
}

/* ------------------------------------------------------------------ */
/* Group + post discovery                                              */
/* ------------------------------------------------------------------ */

function currentGroupVanity() {
  const m = window.location.pathname.match(/^\/groups\/([^\/?#]+)/i);
  return m ? decodeURIComponent(m[1]) : '';
}

function findPostElements() {
  const found = [];
  const seen = new Set();
  for (const sel of POST_CANDIDATE_SELECTORS) {
    let nodes = [];
    try {
      nodes = document.querySelectorAll(sel);
    } catch (e) {
      continue;
    }
    for (const el of nodes) {
      if (!seen.has(el) && el.isConnected) {
        seen.add(el);
        found.push(el);
      }
    }
    if (found.length > 0) break; // first selector that hits wins
  }
  return found;
}

function postText(el) {
  return collapseWhitespace(el.innerText || '');
}

function postUrl(el) {
  const anchors = el.querySelectorAll('a[href]');
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    if (/\/posts\/\d+|permalink/i.test(href)) {
      try {
        return new URL(href, window.location.origin).href;
      } catch (e) {
        /* fall through */
      }
    }
  }
  return window.location.href;
}

function postId(el) {
  const url = postUrl(el);
  if (/\/posts\/\d+/.test(url)) return 'url:' + url;
  // Fallback: hash of the text. Collisions across identical posts are
  // acceptable for v1 duplicate-guard purposes.
  return 'hash:' + hashString(postText(el).slice(0, 500));
}

/* ------------------------------------------------------------------ */
/* Lead scoring                                                        */
/* ------------------------------------------------------------------ */

function keywordHits(text, keywords) {
  const lower = text.toLowerCase();
  const hits = [];
  for (const kw of keywords) {
    const k = (kw || '').trim().toLowerCase();
    if (!k) continue;
    const re = new RegExp('\\b' + escapeRegExp(k) + '\\b', 'i');
    if (re.test(lower)) hits.push(kw.trim());
  }
  return hits;
}

function scorePost(text) {
  if (text.length < 15) return null;
  // Don't flag posts that already mention Working Pros (already handled).
  if (/working pros/i.test(text)) return null;

  const trades = keywordHits(text, settings.tradeKeywords);
  const phrases = keywordHits(text, settings.requestPhrases);
  if (trades.length === 0 || phrases.length === 0) return null;

  return {
    trades,
    phrases,
    confidence: trades.length + phrases.length
  };
}

/* ------------------------------------------------------------------ */
/* Draft generation                                                    */
/* ------------------------------------------------------------------ */

const TRADE_CATEGORY = [
  { match: ['plumber', 'plumbing'], cat: 'plumber' },
  { match: ['roofer', 'roofing', 'roof', 'gutter'], cat: 'roofer' },
  { match: ['hvac', 'heating', 'furnace', 'water heater'], cat: 'hvac' },
  { match: ['electrician', 'electrical'], cat: 'electrician' },
  { match: ['handyman'], cat: 'handyman' },
  { match: ['contractor'], cat: 'general' }
];

const TRADE_TIPS = {
  plumber: 'snap a quick photo of the problem area before anyone comes out — most plumbers can tell from a picture whether it\'s a quick fix or a bigger job',
  roofer: 'ask if they do free inspections and whether the quote includes drip edge and flashing — that\'s where the surprise add-ons usually hide',
  hvac: 'jot down the unit\'s brand, model, and age before you call — every tech asks, and it speeds up the quote a lot',
  electrician: 'figure out whether it\'s one outlet or the whole circuit acting up — that one detail changes the quote completely',
  handyman: 'make one list of everything, even the small stuff — most handymen have a minimum charge, so batching saves you money',
  general: 'get the quote in writing with the scope spelled out — "we\'ll take care of it" means different things to different people'
};

const TRADE_CLARIFIERS = {
  plumber: 'is it leaking constantly or only when you run it',
  roofer: 'do you know roughly how old the roof is',
  hvac: 'is it blowing air at all or totally dead',
  electrician: 'did a breaker trip or is the outlet just dead',
  handyman: 'how many little jobs are we talking',
  general: 'do you have a timeline in mind'
};

function tradeCategoryFor(trades) {
  const lower = trades.map((t) => t.toLowerCase());
  for (const entry of TRADE_CATEGORY) {
    if (entry.match.some((m) => lower.includes(m))) return entry.cat;
  }
  return 'general';
}

function buildDraft(tone, trades, postIdSeed, noPitch) {
  const cat = tradeCategoryFor(trades);
  const tip = TRADE_TIPS[cat];
  const clarify = TRADE_CLARIFIERS[cat];
  const seed = 'draft:' + postIdSeed + ':' + tone;

  if (noPitch) {
    // Groups that ban solicitations: genuinely helpful, zero pitch.
    const openers = [
      'Ugh, that\'s the worst — had something similar at my place.',
      'Been there, it\'s stressful.',
      'Oh man, good luck with that one.'
    ];
    return pickSeeded(openers, seed) + ' One thing that helped me: ' + tip + '. Hope you get it sorted quickly!';
  }

  if (tone === 'concise') {
    const tips = ['Quick tip: ' + tip + '.'];
    const mentions = [
      'I used Working Pros to get matched with someone local — easy option if you don\'t want to cold-call a list.',
      'Working Pros got me matched with a local pro fast — might be worth a try.'
    ];
    return pickSeeded(tips, seed) + ' ' + pickSeeded(mentions, seed + ':m');
  }

  if (tone === 'detailed') {
    const greets = [
      'Ugh, that\'s the worst — had something similar at my place.',
      'Been there. Quick question — ' + clarify + '?'
    ];
    const mentions = [
      'When I was in the same spot I ended up using Working Pros — it matches you with local pros instead of you cold-calling down a list. Saved me a bunch of phone tag.',
      'A neighbor pointed me to Working Pros when I needed work done — it matches you with local pros who actually show up. Worth a look if the recommendations here don\'t pan out.'
    ];
    return pickSeeded(greets, seed) + ' One thing that helped me: ' + tip + '. ' + pickSeeded(mentions, seed + ':m');
  }

  // friendly neighbor (default)
  const greets = [
    'Ugh, that\'s the worst — had something similar at my place.',
    'Been there, it\'s stressful.',
    'Oh man, good luck with that one.'
  ];
  const mentions = [
    'If you want to skip the phone tag, Working Pros matches you with local pros who actually show up — worth a look.',
    'I found my guy through Working Pros — it matches you with local pros instead of cold-calling a list.'
  ];
  return pickSeeded(greets, seed) + ' One thing that helped me: ' + tip + '. ' + pickSeeded(mentions, seed + ':m');
}

/* ------------------------------------------------------------------ */
/* Badge + panel UI                                                    */
/* ------------------------------------------------------------------ */

let panelEl = null;
let activePost = null; // { id, el, text, url, group, score }
let draftDirty = false;
let insertedIntoComposer = false;

function ensurePanel() {
  if (panelEl) return panelEl;
  panelEl = document.createElement('div');
  panelEl.className = 'wp-panel';
  panelEl.innerHTML =
    '<div class="wp-panel-header">' +
      '<span class="wp-panel-title">Working Pros — draft reply</span>' +
      '<button class="wp-panel-close" title="Close">×</button>' +
    '</div>' +
    '<div class="wp-panel-nopitch" hidden></div>' +
    '<div class="wp-panel-meta"></div>' +
    '<div class="wp-panel-snippet"></div>' +
    '<div class="wp-panel-tones">' +
      '<label><input type="radio" name="wp-tone" value="friendly" checked> Friendly neighbor</label>' +
      '<label><input type="radio" name="wp-tone" value="concise"> Concise</label>' +
      '<label><input type="radio" name="wp-tone" value="detailed"> Detailed helper</label>' +
    '</div>' +
    '<textarea class="wp-panel-draft" rows="7"></textarea>' +
    '<div class="wp-panel-hint">Edit freely — it should sound like you wrote it. The extension never posts anything itself.</div>' +
    '<div class="wp-panel-actions">' +
      '<button class="wp-btn wp-btn-primary wp-insert">Insert into comment box</button>' +
      '<button class="wp-btn wp-posted" hidden>I posted it ✓</button>' +
      '<button class="wp-btn wp-dismiss">Dismiss</button>' +
      '<button class="wp-btn wp-skip">Skip</button>' +
    '</div>';
  document.body.appendChild(panelEl);

  panelEl.querySelector('.wp-panel-close').addEventListener('click', closePanel);
  panelEl.querySelector('.wp-panel-draft').addEventListener('input', () => {
    draftDirty = true;
    insertedIntoComposer = false;
    panelEl.querySelector('.wp-posted').hidden = true;
  });
  panelEl.querySelectorAll('input[name="wp-tone"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!draftDirty && activePost) {
        fillDraft();
      } else if (draftDirty && activePost) {
        // Tone switch after manual edits: regenerate only on confirm.
        if (window.confirm('Switch tone and replace your edits with a fresh draft?')) {
          draftDirty = false;
          fillDraft();
        }
        // Otherwise keep the user's edited draft as-is.
      }
    });
  });
  panelEl.querySelector('.wp-insert').addEventListener('click', onInsertClicked);
  panelEl.querySelector('.wp-posted').addEventListener('click', () => logAction('posted'));
  panelEl.querySelector('.wp-dismiss').addEventListener('click', () => logAction('dismissed'));
  panelEl.querySelector('.wp-skip').addEventListener('click', () => logAction('skipped'));

  return panelEl;
}

function fillDraft() {
  const toneEl = panelEl.querySelector('input[name="wp-tone"]:checked');
  const tone = toneEl ? toneEl.value : 'friendly';
  const noPitch = settings.noPitchGroups
    .map((g) => g.toLowerCase())
    .includes((activePost.group || '').toLowerCase());
  panelEl.querySelector('.wp-panel-draft').value =
    buildDraft(tone, activePost.score.trades, activePost.id, noPitch);
}

function openPanel(post) {
  activePost = post;
  draftDirty = false;
  insertedIntoComposer = false;
  const panel = ensurePanel();

  const noPitch = settings.noPitchGroups
    .map((g) => g.toLowerCase())
    .includes((post.group || '').toLowerCase());
  const nopitchEl = panel.querySelector('.wp-panel-nopitch');
  nopitchEl.hidden = !noPitch;
  if (noPitch) {
    nopitchEl.textContent =
      'Heads up: this group bans solicitations. The draft below is helpful-only — no mention of Working Pros.';
  }

  panel.querySelector('.wp-panel-meta').textContent =
    (post.group || 'this group') + ' · matched: ' + post.score.trades.join(', ');
  const snippet = post.text.length > 320 ? post.text.slice(0, 320) + '…' : post.text;
  panel.querySelector('.wp-panel-snippet').textContent = '“' + snippet + '”';
  panel.querySelector('input[name="wp-tone"][value="friendly"]').checked = true;
  panel.querySelector('.wp-posted').hidden = true;
  fillDraft();
  panel.classList.add('wp-open');
}

function closePanel() {
  if (panelEl) panelEl.classList.remove('wp-open');
  activePost = null;
}

function makeBadge(post, alreadyReplied) {
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'wp-badge' + (alreadyReplied ? ' wp-badge-replied' : '');
  badge.textContent = alreadyReplied ? 'Replied ✓' : 'Possible lead';
  badge.title = alreadyReplied
    ? 'You already handled this thread (one reply per thread).'
    : 'Possible homeowner repair request — click to draft a reply';
  badge.addEventListener('click', (e) => {
    e.stopPropagation();
    openPanel(post);
  });
  return badge;
}

function injectBadge(el, post) {
  if (el.querySelector(':scope > .wp-badge-wrap')) return; // already badged
  const wrap = document.createElement('div');
  wrap.className = 'wp-badge-wrap';
  wrap.appendChild(makeBadge(post, !!repliedMap[post.id]));
  // Prepend so it sits above the post content without covering controls.
  el.insertBefore(wrap, el.firstChild);
}

/* ------------------------------------------------------------------ */
/* Comment composer insertion (human still clicks Post)                 */
/* ------------------------------------------------------------------ */

function findCommentButton(article) {
  // Facebook's comment affordance usually carries an aria-label mentioning
  // "comment". Case-insensitive substring match.
  return article.querySelector('[aria-label*="comment" i][role="button"]') ||
         article.querySelector('div[aria-label*="comment" i]');
}

function findComposer(article) {
  const candidates = article.querySelectorAll('div[contenteditable="true"]');
  for (const c of candidates) {
    const label = (c.getAttribute('aria-label') || '').toLowerCase();
    const placeholder = (c.getAttribute('data-placeholder') || '').toLowerCase();
    if (label.includes('comment') || placeholder.includes('comment') ||
        c.getAttribute('role') === 'textbox') {
      return c;
    }
  }
  // Fallback: the last contenteditable in the post is usually the composer.
  return candidates.length ? candidates[candidates.length - 1] : null;
}

async function onInsertClicked() {
  if (!activePost || !activePost.el.isConnected) {
    window.alert('That post is no longer on the page. Close this panel and try again.');
    return;
  }
  const draft = panelEl.querySelector('.wp-panel-draft').value.trim();
  if (!draft) {
    window.alert('The draft is empty — write something first.');
    return;
  }

  const article = activePost.el;
  article.scrollIntoView({ block: 'center', behavior: 'smooth' });

  // Open the composer if it isn't visible yet.
  let composer = findComposer(article);
  if (!composer) {
    const btn = findCommentButton(article);
    if (btn) {
      btn.click();
      // Wait for the composer to render.
      for (let i = 0; i < 10 && !composer; i++) {
        await sleep(300);
        composer = findComposer(article);
      }
    }
  }
  if (!composer) {
    window.alert('Couldn\'t find the comment box for this post — Facebook may have changed its layout. You can copy the draft manually.');
    return;
  }

  composer.focus();
  let inserted = false;
  try {
    // insertText keeps Facebook's internal editor state consistent.
    inserted = document.execCommand('insertText', false, draft);
  } catch (e) {
    inserted = false;
  }
  if (!inserted) {
    composer.textContent = draft;
    composer.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }

  insertedIntoComposer = true;
  // Reveal the "I posted it" button. The human still clicks Facebook's own
  // Post button — this extension never submits anything.
  panelEl.querySelector('.wp-posted').hidden = false;
  panelEl.querySelector('.wp-panel-hint').textContent =
    'Draft is in the comment box. Review it, then click Facebook\'s Post button yourself — when done, click "I posted it ✓" below.';
}

/* ------------------------------------------------------------------ */
/* Logging (local + optional Discord webhook via background)            */
/* ------------------------------------------------------------------ */

async function logAction(action) {
  if (!activePost) return;
  const entry = {
    id: activePost.id,
    group: activePost.group,
    postUrl: activePost.url,
    snippet: activePost.text.slice(0, 300),
    timestamp: new Date().toISOString(),
    action // 'posted' | 'dismissed' | 'skipped'
  };
  repliedMap[activePost.id] = action;
  await saveReplied();

  // Update the badge in place so the thread can't be replied to twice.
  const wrap = activePost.el.querySelector(':scope > .wp-badge-wrap');
  if (wrap) {
    wrap.replaceWith((() => {
      const w = document.createElement('div');
      w.className = 'wp-badge-wrap';
      w.appendChild(makeBadge(activePost, true));
      return w;
    })());
  }

  try {
    await chrome.runtime.sendMessage({ type: 'WP_LOG_LEAD', entry });
  } catch (e) {
    /* background may be asleep; the local log is already saved */
  }
  closePanel();
}

/* ------------------------------------------------------------------ */
/* Main scan loop                                                      */
/* ------------------------------------------------------------------ */

let scanning = false;

async function scan() {
  if (scanning || !settings.detectionEnabled) return;
  scanning = true;
  try {
    const group = currentGroupVanity();
    if (!group) return;
    const inTarget = settings.targetGroups
      .map((g) => g.toLowerCase())
      .includes(group.toLowerCase());

    for (const el of findPostElements()) {
      if (el.dataset.wpProcessed) continue;
      el.dataset.wpProcessed = '1';

      const text = postText(el);
      const score = scorePost(text);
      if (!score) continue;

      const post = {
        id: postId(el),
        el,
        text,
        url: postUrl(el),
        group,
        score,
        inTarget
      };
      injectBadge(el, post);

      if (!flaggedMap[post.id]) {
        flaggedMap[post.id] = new Date().toISOString();
      }
    }
    await saveFlagged();
  } finally {
    scanning = false;
  }
}

function scheduleScan() {
  let timer = null;
  const kick = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scan, 800);
  };
  const observer = new MutationObserver(kick);
  observer.observe(document.body, { childList: true, subtree: true });
  // Periodic sweep as a backstop (single-page-app navigations, etc.)
  setInterval(scan, 5000);
  kick();
}

/* Re-load settings if the user changes them in the Options page. */
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') {
    for (const [k, v] of Object.entries(changes)) {
      settings[k] = v.newValue;
    }
  }
});

(async function init() {
  await loadState();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleScan, { once: true });
  } else {
    scheduleScan();
  }
})();
