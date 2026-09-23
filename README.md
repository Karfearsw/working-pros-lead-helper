# Working Pros Lead Helper (Chrome Extension, v1.1) — Built by Karfear Lab

A Manifest V3 Chrome extension by **Karfear Lab** that helps a **human** turn homeowner repair-request
posts in local Facebook groups into Working Pros leads — at human speed, with
human judgment on every reply.

**What it does:**
1. On any `facebook.com/groups/*` page, it scans visible posts for homeowner
   repair-request signals (trade keywords + request phrases, e.g. "plumber" +
   "looking for").
2. Likely leads get a small, non-intrusive **"Possible lead"** badge.
3. Clicking the badge opens a draft-reply panel: post snippet, three tone
   variants (friendly neighbor / concise / detailed helper), and an editable
   textarea. Drafts are genuinely helpful first, with a soft natural mention of
   Working Pros — never salesy, never templated-feeling.
4. **"Insert into comment box"** puts your edited draft into Facebook's comment
   field for that post. **You click Facebook's own Post button.** The extension
   never auto-submits, never auto-posts, never mass-comments.
5. When you confirm posted / dismiss / skip, the action is logged locally (and
   optionally forwarded to a Discord webhook). One reply per thread max —
   replied threads are tracked so you can't double-reply.

## Install (sideload, for the small group)

1. Unzip `working-pros-extension-v1.zip` (or use the source folder).
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **"Load unpacked"** and select the unzipped folder.
5. The Working Pros icon appears in the toolbar. Pin it for easy access.

To update later: unzip the new version over the old folder, then click the
reload icon on the extension's card at `chrome://extensions`.

## Set up

1. **Join the groups first, as yourself.** The extension only sees posts in
   groups your Facebook account is a member of. Suggested order:
   - RI: OurNK → Biggest Town Smallest State → eastbayri → middletownriresidents → towniebusiness
   - MA: WalthamResidents → swampscottnest → somerville.ma.community → DavisSquare →
     QuirkyRoslindaleMessageBoard → WatertownStrong → welcometospringfield →
     FoxboroDiscussion → maldenneighborshelping → TatnuckNewtonSqWorc → Rochdale.Mass
2. Click the extension icon → **Options**:
   - **Discord webhook** — create one in Discord via
     *Channel Settings → Integrations → Webhooks → New Webhook*, copy the URL,
     paste it here. Every logged action (posted / dismissed / skipped) then
     lands in that channel. Leave blank to keep everything local-only.
   - Tweak the trade keywords, request phrases, and target-group lists any time.
3. Browse a group. Posts that look like repair requests get a **"Possible lead"**
   badge. Click it, pick a tone, edit the draft until it sounds like you, insert
   it, review it in Facebook's comment box, and post it yourself.

## Anti-spam rules (baked into the design — please don't work around them)

- **No auto-posting, ever.** The human reviews every draft and clicks Post.
- **No fake accounts.** Use your real Facebook account; join groups properly and
  read each group's rules.
- **No mass actions.** One thoughtful reply per thread, max.
- **Respect group rules.** Some groups ban solicitations outright — DavisSquare
  is one. In those groups the extension generates helpful-only drafts with
  **zero** mention of Working Pros, and shows a warning banner. If a group's
  rules forbid even helpful replies from non-neighbors, don't post there.
- This tool assists a human at human speed. It does not blast, and it must not
  be modified to do so.

## Privacy

- All detection runs locally in your browser. Lead logs live in
  `chrome.storage.local` on your machine.
- The **only** external network call the extension makes is to the Discord
  webhook URL *you* configure. No analytics, no tracking, no other destinations.

## Known limitations

- **Facebook changes its DOM markup frequently.** Post detection, the comment
  button, and the comment composer are located with best-effort selectors
  (`content/content.js`, `POST_CANDIDATE_SELECTORS`, `findCommentButton`,
  `findComposer`). If badges stop appearing or "Insert into comment box" can't
  find the composer, those selectors are the first place to update.
- Detection is keyword-based (v1). It will miss creatively worded posts and
  occasionally flag non-leads. The human's judgment is the filter.
- Draft quality depends on you editing them. A pasted draft that reads like a
  template will get flagged by group admins — make it yours.
- The popup's "flagged today" count comes from badge impressions stored
  locally; clearing browser extension storage resets the log.

## File map

| File | Purpose |
|---|---|
| `manifest.json` | Manifest V3 declaration: permissions, content scripts, popup, options |
| `content/content.js` | Post scanning, lead scoring, badge injection, draft panel, comment-box insertion, local logging |
| `content/content.css` | Badge + panel styles (all `wp-` prefixed) |
| `background/service-worker.js` | Appends logged actions to the local log; POSTs to the Discord webhook if configured |
| `popup/popup.html` / `popup.js` / `popup.css` | Toolbar popup: today's stats, CSV/JSON export, clear log |
| `options/options.html` / `options.js` / `options.css` | Options page: webhook URL, detection toggle, editable keyword/group lists |
| `icons/` | Extension icons (16/48/128) |

## Version history

- **1.0.0** — Initial release: detection, draft panel with 3 tones, human-in-the-loop
  posting, replied-thread dedupe, local lead log, optional Discord webhook,
  popup stats + export, options page.
