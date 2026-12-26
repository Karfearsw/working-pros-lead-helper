# Group directory + hotkeys (v3.6 manual section)

## Group directory
Popup → **Group directory** tab. Every group any operator finds merges
into one directory ranked by lead yield (live qualified rate +
watcher historical yield; seed entries are marked).

- **Search / sort / filter** by town, group, state; sort by yield,
  leads, members, recent, or name.
- **Find groups**: type a town, pick Residents / Discussion /
  Neighbors / Community (the name shapes that produce most), click
  Find groups — Facebook group search opens. Review results yourself.
- **Add a group**: on any group page, click **+ Add group to
  directory** (bottom-right) or press **Alt+D**. Slug, name, town,
  state, member count, and joined status are captured.
- **Join this group**: opens the group page in a new tab. You click
  Join and answer the questions yourself — **Answers** shows honest
  suggested answers from your configured town/state to copy/paste.
  The extension never auto-joins.
- **Status**: set joined / pending / not-joined per group.
- **Cloud sync**: Options → Group directory & cloud sync. With relay
  URL + token set, Sync pushes your directory and pulls the merged
  team directory. Payload is group metadata + anonymized counts only
  — never poster names or post text. Export/import JSON works
  without a relay.

Yield grows automatically: every post screened in a group updates
that group's screened/qualified counts, so the ranking reflects real
leads found, not guesses.

## Hotkeys
Work even when the extension UI isn't visible. Remap at
`chrome://extensions/shortcuts`. Never fire while typing in a field.
A toast confirms each action.

| Key | Action |
|---|---|
| Alt+L | Toggle lead panel |
| Alt+N | Next qualified lead (scroll + highlight) |
| Alt+G | Open group discovery directory |
| Alt+S | Scan current page now |
| Alt+D | Add current group to directory |
| Alt+C | Copy draft for focused lead |

Hotkeys only navigate, open, and copy — you always click
Post / Join / Send yourself.

## Heartbeat
Popup → Extension heartbeat shows whether the content script is
alive in your open tab (source, group, badges, session counts).
If it stays empty on a group page, the script is not injecting in
that Chrome profile — check the extension is enabled there.
Reset session counters zeroes Screened/Qualified for a fresh test.
