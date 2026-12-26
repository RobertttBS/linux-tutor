// 假的 Drive（應用程式資料夾）和假的 Google 登入程式。只給測試用
'use strict';
const http = require('http');

function fakeDrive() {
  const g = { others: {}, hold: null, files: new Map(), log: [], writes: 0, fail: null, user: { displayName: '測試者', permissionId: 'p1' } };
  let n = 0;
  g.handle = (method, url, auth, body) => {
    const other = g.others[auth?.slice(7)]; // 別的 token 是別的帳號，各有自己的檔案
    if (other) return other.handle(method, url, 'Bearer tok', body);
    g.log.push({ method, url, auth, body });
    if (g.fail) return [g.fail, '{}'];
    if (auth !== 'Bearer tok') return [401, '{}'];
    const u = new URL(url, 'http://drive'), id = u.pathname.match(/\/files\/(.+)$/)?.[1];
    if (u.pathname.endsWith('/about')) return [200, JSON.stringify({ user: g.user })];
    if (method === 'GET' && !id) { const name = u.searchParams.get('q').match(/name = '([^']+)'/)[1]; return [200, JSON.stringify({ files: [...g.files].filter(([, f]) => f.name === name).map(([i]) => ({ id: i })) })]; }
    if (method === 'GET') return g.files.has(id) ? [200, g.files.get(id).text] : [404, '{}'];
    g.writes++;
    if (method === 'DELETE') { g.files.delete(id); return [204, '']; }
    if (method === 'PATCH') { g.files.get(id).text = body; return [200, '{}']; }
    const [meta, text] = body.split(/--tutor-[\w-]+(?:--)?/).slice(1, 3).map(p => p.split('\r\n\r\n')[1].trim());
    g.files.set(`f${++n}`, { name: JSON.parse(meta).name, text }); return [200, JSON.stringify({ id: `f${n}` })];
  };
  g.fetch = async (url, o = {}) => { if (g.fail === 'net') throw new TypeError('fetch failed'); const [status, text] = g.handle(o.method || 'GET', url, o.headers.authorization, o.body); return new Response(status === 204 ? null : text, { status }); };
  return g;
}

const GIS = `window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:o=>({requestAccessToken(){window.__asked={id:o.client_id,scope:o.scope};setTimeout(()=>o.callback({access_token:'tok',expires_in:3600}),0)}})}}};`;
/** 在本機埠上提供假的 Drive 和登入程式 */
async function startGoogle() {
  const drive = fakeDrive(), s = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
      if (req.method === 'OPTIONS') { res.writeHead(200, h); return res.end(); }
      if (req.url === '/gis.js') { res.writeHead(200, { ...h, 'content-type': 'text/javascript' }); return res.end(GIS); }
      if (drive.hold) await drive.hold(req);
      const [status, text] = drive.handle(req.method, req.url, req.headers.authorization, b); res.writeHead(status, h); res.end(text);
    });
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { drive, base: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } };
}
module.exports = { fakeDrive, startGoogle };
