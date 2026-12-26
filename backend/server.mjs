/* Reference backend (Node stdlib only). Secrets via env, NEVER in extension:
   LINK_MAKER_KEY, DISCORD_WEBHOOK_URL (server-side routing), OPERATOR_TOKEN.
   OUTREACH_APPROVED must be "true" (Benji+Gabriel go) before link minting;
   default false => /link-mint returns 403. Ledger = append-only JSONL. */
import http from 'node:http';
import fs from 'node:fs';
const PORT = process.env.PORT || 8787;
const LEDGER = process.env.LEDGER_PATH || './ledger.jsonl';
const remoteConfig = JSON.parse(fs.readFileSync(new URL('./remote-config.json', import.meta.url), 'utf8'));
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
const authed = (req) => !process.env.OPERATOR_TOKEN || req.headers.authorization === 'Bearer ' + process.env.OPERATOR_TOKEN;

http.createServer(async (req, res) => {
  if (req.url === '/config' && req.method === 'GET') return send(res, 200, remoteConfig);
  if (!authed(req)) return send(res, 401, { error: 'unauthorized' });
  if (req.url === '/bridge/leads' && req.method === 'POST') {
    const { record } = await body(req);
    if (!record || !record.wpId || !record.trade) return send(res, 400, { error: 'structured record with wpId+trade required' });
    fs.appendFileSync(LEDGER, JSON.stringify({ ...record, ledgerAt: new Date().toISOString(), status: 'new', consentState: record.consentState || 'none' }) + '\n');
    return send(res, 201, { ok: true, wpId: record.wpId });
  }
  if (req.url === '/link-mint' && req.method === 'POST') {
    if (process.env.OUTREACH_APPROVED !== 'true') return send(res, 403, { error: 'outreach gate closed: Benji+Gabriel go required' });
    if (!process.env.LINK_MAKER_KEY) return send(res, 503, { error: 'link maker not configured server-side' });
    const { service } = await body(req);
    if (!service) return send(res, 400, { error: 'exact service name required' });
    const upstream = await fetch('https://www.workinpros.com/api/link-drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-link-maker-key': process.env.LINK_MAKER_KEY },
      body: JSON.stringify({ service }),
    });
    return send(res, upstream.status, await upstream.json().catch(() => ({})));
  }
  return send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log('wp3 bridge on', PORT));
