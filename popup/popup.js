'use strict';
chrome.runtime.sendMessage({type:'WP_STATS'}, (r)=>{
  document.getElementById('stats').textContent = r
    ? `Screened ${r.screened} · Qualified ${r.qualified} · Egress queued ${r.queued}`
    : 'Stats unavailable (open a group page first — 0 posts detected there means selectors may be stale).';
});
chrome.storage.local.get('wp3_wall_at').then(({wp3_wall_at})=>{
  if (wp3_wall_at) document.getElementById('wall').textContent = 'Facebook lane paused at auth wall: ' + wp3_wall_at + ' — do not retry into the wall.';
});
document.getElementById('options').onclick = ()=>chrome.runtime.openOptionsPage();
