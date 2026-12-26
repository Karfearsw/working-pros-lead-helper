'use strict';
const $ = (id)=>document.getElementById(id);
(async ()=>{
  const {wp3_config} = await chrome.storage.local.get('wp3_config');
  const cfg = window.WP3.config.mergeConfig(null, wp3_config||null);
  $('detectionEnabled').checked = cfg.detectionEnabled;
  $('backendUrl').value = cfg.backendUrl; $('discordWebhookUrl').value = cfg.discordWebhookUrl;
  $('joinDailyCap').value = cfg.joinDailyCap; $('noPitchGroups').value = cfg.noPitchGroups.join(', ');
  $('joinAnswers').value = JSON.stringify(cfg.joinAnswers||{}, null, 2);
  $('outreachApproved').checked = !!cfg.outreachApproved;
})();
$('save').onclick = async ()=>{
  let joinAnswers = {};
  try { joinAnswers = JSON.parse($('joinAnswers').value||'{}'); }
  catch(e){ $('msg').textContent='Join-answer JSON invalid — not saved.'; return; }
  const cfg = { detectionEnabled:$('detectionEnabled').checked,
    backendUrl:$('backendUrl').value.trim(), discordWebhookUrl:$('discordWebhookUrl').value.trim(),
    joinDailyCap: Math.max(1, Math.min(25, Number($('joinDailyCap').value)||8)),
    noPitchGroups:$('noPitchGroups').value.split(',').map(s=>s.trim()).filter(Boolean),
    joinAnswers, outreachApproved:$('outreachApproved').checked };
  // Request optional host permission from this click if a backend/webhook is set.
  const origins = [cfg.backendUrl, cfg.discordWebhookUrl].filter(Boolean)
    .map(u=>{ try{return new URL(u).origin+'/*';}catch(e){return null;} }).filter(Boolean);
  if (origins.length && chrome.permissions) await chrome.permissions.request({origins});
  await chrome.storage.local.set({wp3_config: cfg});
  $('msg').textContent='Saved.';
};
