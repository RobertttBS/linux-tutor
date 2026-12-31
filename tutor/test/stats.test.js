// 每堂課的人數和學習排名：真的 worker/app.mjs 接 SQLite，瀏覽器端用假的 localStorage。不連網。
// zephyr-tutor 和 linux-tutor 的這個檔逐字相同。畫面（stats-ui.mjs）不在這裡測。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fakeD1 } = require('./fake-d1');
const { createApp, cleanNickname, network, limits } = require('../../worker/app.mjs');
const site = require('../../worker/site.mjs');
const { createStats, countText, rankText, wipeStats } = require('../web/stats.mjs');

const LIMIT = limits(site.SITES), ORIGIN = 'https://tutor.example', [A, B, C] = site.LESSONS, REPO = path.join(__dirname, '..', '..');
const b64 = x => Buffer.from(x).toString('base64url');
const pair = crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const T0 = Date.UTC(2026, 11, 29, 3);

async function rig(t) {
  const { publicKey, privateKey } = await pair, jwk = { ...await crypto.subtle.exportKey('jwk', publicKey), kid: 'k1' };
  const s = { t: T0, DB: fakeD1(), certs: 0, ip: '1.2.3.4', limit: true, down: false, sent: [] };
  t.after(() => s.DB.raw.close());
  const env = { DB: s.DB, RATE: { limit: async () => ({ success: s.limit }) }, ASSETS: { fetch: async () => new Response('404 頁', { status: 404 }) } };
  const fetchImpl = async url => { s.certs++; assert.equal(url, 'https://www.googleapis.com/oauth2/v3/certs'); return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'public, max-age=20000' } }); };
  const start = () => createApp(site, { fetchImpl, now: () => s.t });
  let app = start();
  s.cron = () => app.scheduled({}, env);
  s.restart = () => { app = start(); }; // 換一台機器：記憶體裡的暫存都沒了
  s.req = (method, p, body, { token, headers } = {}) => app.fetch(new Request(ORIGIN + p, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'cf-connecting-ip': s.ip, ...(method === 'POST' && { origin: ORIGIN, 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }), ...headers } }), env);
  s.json = async (...a) => { const r = await s.req(...a); return { status: r.status, retry: Number(r.headers.get('retry-after')), ...await r.json() }; };
  s.credential = async (sub, more = {}, { head = {}, key = privateKey } = {}) => {
    const n = s.t / 1000, text = `${b64(JSON.stringify({ alg: 'RS256', kid: 'k1', ...head }))}.${b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: site.CLIENT_ID, sub, email: `u${sub}@example.com`, name: '真實姓名', iat: n, exp: n + 3600, ...more }))}`;
    return `${text}.${b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(text))))}`;
  };
  s.join = async (sub, nickname, lessons = []) => s.json('POST', '/api/rank/join', { credential: await s.credential(sub), nickname, lessons });
  /** 一個瀏覽器 */
  s.browser = (done = [], agreed = true) => {
    const m = new Map(), ls = { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
    const fetchApp = async (p, init) => {
      s.sent.push([init.method, p, init.body]);
      if (s.down) { if (s.down === 'quota') return new Response('<html>Error 1027</html>', { status: 429 }); throw new TypeError('fetch failed'); }
      return s.req(init.method, p, init.body, { headers: init.headers });
    };
    const open = () => createStats({ ls, fetchImpl: fetchApp, now: () => s.t, finished: async () => done });
    const stats = open(); if (agreed) stats.agree();
    return { m, ls, done, open, stats };
  };
  return s;
}
const visitor = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('人數：同一個瀏覽器不重複算；上過之後上完各加一次；數字和明細一致', async t => {
  const s = await rig(t), post = (n, lessons) => s.json('POST', '/api/stats', { visitor: visitor(n), lessons });
  assert.deepEqual((await post(1, { [A]: 's' })).lessons, { [A]: [1, 0] });
  assert.deepEqual((await post(1, { [A]: 's' })).lessons, { [A]: [1, 0] });
  assert.deepEqual((await post(1, { [A]: 'f', [B]: 'f' })).lessons, { [A]: [1, 1], [B]: [1, 1] }, '沒送過「上過」就上完，兩個都算');
  assert.deepEqual((await post(1, { [A]: 's' })).lessons, { [A]: [1, 1] }, '上完不會退回上過');
  await Promise.all([2, 2, 2, 3].map(n => post(n, { [A]: 'f' })));
  const r = await s.req('GET', '/api/stats'); assert.equal(r.headers.get('cache-control'), 'public, max-age=300');
  assert.deepEqual((await r.json()).lessons, { [A]: [3, 3], [B]: [1, 1] });
  const real = s.DB.raw.prepare('SELECT lesson, COUNT(*) AS s, SUM(done) AS f FROM visits GROUP BY lesson ORDER BY lesson').all().map(r => ({ ...r }));
  assert.deepEqual(real, [{ lesson: A, s: 3, f: 3 }, { lesson: B, s: 1, f: 1 }]);
});

test('人數：沒有這一回的略過，格式不對的拒絕，資料庫只有認得的東西', async t => {
  const s = await rig(t);
  assert.deepEqual((await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { '99-x/01-y': 'f', [A]: 's', __proto__x: 's' } })).lessons, { [A]: [1, 0] });
  for (const body of [{}, { visitor: 'x', lessons: { [A]: 's' } }, { visitor: visitor(1), lessons: { [A]: 'z' } }, { visitor: visitor(1), lessons: [A] }, { visitor: visitor(1) }, { visitor: [visitor(1)], lessons: { [A]: 's' } }]) assert.equal((await s.json('POST', '/api/stats', body)).status, 400);
  assert.equal((await s.json('POST', '/api/stats', '{')).status, 400); assert.equal((await s.json('POST', '/api/stats', '[]')).status, 400);
  assert.equal((await s.json('POST', '/api/stats', JSON.stringify({ x: 'x'.repeat(20000) }))).status, 413);
  assert.deepEqual(s.DB.raw.prepare('SELECT DISTINCT lesson FROM visits').all().map(r => r.lesson), [A]);
});

test('防灌水：同一個網路的新瀏覽器有上限，換日恢復；IPv6 換尾碼沒有用；IP 不進資料庫', async t => {
  const s = await rig(t), post = n => s.json('POST', '/api/stats', { visitor: visitor(n), lessons: { [A]: 's' } });
  s.ip = '2001:db8:1:2::1';
  for (let n = 0; n < LIMIT.ipVisitors; n++) { s.ip = `2001:db8:1:2::${(n + 1).toString(16)}`; assert.equal((await post(n)).status, 200); }
  s.ip = '2001:db8:1:2:ffff::9';
  const no = await post(999); assert.equal(no.status, 429); assert.equal(no.code, 'quota'); assert.equal(no.retry, 21 * 3600, '到 UTC 換日');
  assert.equal((await post(1)).status, 200, '算過的瀏覽器還是可以');
  s.ip = '5.6.7.8'; assert.equal((await post(999)).status, 200, '別的網路不受影響');
  const dump = JSON.stringify(['visits', 'counts', 'quota', 'players', 'sessions'].map(x => s.DB.raw.prepare(`SELECT * FROM ${x}`).all()));
  assert.ok(!dump.includes('2001') && !dump.includes('5.6.7.8'));
  s.t += 864e5; await s.cron(); assert.equal(s.DB.raw.prepare('SELECT COUNT(*) AS n FROM quota').get().n, 0, '隔天沒有人來，也會刪掉前一天的代碼和隨機值');
  s.ip = '2001:db8:1:2::1'; assert.equal((await post(1000)).status, 200);
  assert.equal(network('2001:DB8:0001::'), '2001:db8:1:0'); assert.equal(network('::1'), '0:0:0:0'); assert.equal(network('1.2.3.4'), '1.2.3.4');
});

test('防灌水：一個網路和整個網站一天的筆數有上限；擋下時不寫任何紀錄', async t => {
  const s = await rig(t), day = '2026-12-29', post = n => s.json('POST', '/api/stats', { visitor: visitor(n), lessons: { [A]: 'f' } });
  await post(1); s.DB.state.writes = 0;
  s.DB.raw.prepare("UPDATE quota SET n = ? WHERE key LIKE 'ip:%'").run(LIMIT.ipEvents - 1); assert.equal((await post(2)).status, 429, '這次要兩筆，只剩一筆');
  s.DB.raw.prepare("UPDATE quota SET n = 0 WHERE key LIKE 'ip:%'").run(); s.DB.raw.prepare('UPDATE quota SET n = ? WHERE day = ? AND key = ?').run(LIMIT.siteEvents, day, `events:${site.SITE}`);
  s.ip = '9.9.9.9'; assert.equal((await post(3)).status, 429); assert.equal(s.DB.state.writes, 0, '被擋下的請求不能用掉寫入額度'); assert.deepEqual((await s.json('GET', '/api/stats')).lessons, { [A]: [1, 1] });
  s.limit = false; const busy = await s.json('GET', '/api/stats'); assert.equal(busy.status, 429); assert.equal(busy.retry, 60);
});

test('上限：site.mjs 漏掉 SITES 就不啟動，不會默默當成 1 個網站', () => {
  for (const SITES of [undefined, null, 0, 1.5, '3']) assert.throws(() => createApp({ ...site, SITES }), /SITES/);
  assert.equal(limits(3).siteEvents, 2000);
});

test('限流：上過別回的舊讀者上新的一回，不佔「新的瀏覽器」的名額', async t => {
  const s = await rig(t), post = (n, l) => s.json('POST', '/api/stats', { visitor: visitor(n), lessons: { [l]: 's' } }), fresh = () => s.DB.raw.prepare("SELECT n FROM quota WHERE key LIKE 'new:%'").get()?.n;
  await post(1, A); assert.equal(fresh(), 1); await post(1, B); await post(1, C); assert.equal(fresh(), 1);
  s.DB.raw.prepare("UPDATE quota SET n = ? WHERE key LIKE 'new:%'").run(LIMIT.ipVisitors);
  assert.equal((await post(2, A)).status, 429, '名額滿了，新的擋下'); await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { [site.LESSONS[3]]: 's' } }).then(r => assert.equal(r.status, 200, '舊讀者照樣能記'));
});

test('寫入量：一次「上過」加「上完」的資料庫寫入不超過估計', async t => {
  const s = await rig(t); await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { [A]: 's' } });
  s.DB.state.writes = 0; await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { [B]: 's' } }); assert.equal(s.DB.state.writes, 4);
  s.DB.state.writes = 0; await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { [B]: 'f' } }); assert.equal(s.DB.state.writes, 4);
  s.DB.state.writes = 0; await s.json('POST', '/api/stats', { visitor: visitor(1), lessons: { [B]: 'f' } }); assert.equal(s.DB.state.writes, 2, '沒有變：只記用量');
  s.DB.state.writes = 0; await s.json('POST', '/api/stats', { visitor: visitor(9), lessons: { [B]: 'f' } }); assert.ok(s.DB.state.writes <= 2 * 5, `直接上完算 2 筆，寫了 ${s.DB.state.writes} 列`);
  s.DB.state.writes = 0; await s.json('POST', '/api/stats', { visitor: visitor(2), lessons: { [B]: 's' } }); assert.equal(s.DB.state.writes, 5, '新的瀏覽器多一筆');
  s.DB.state.writes = 0; const a = await s.join('10001', '阿明'); assert.ok(s.DB.state.writes <= 5 + 2, `加入 ${s.DB.state.writes}，其中 2 列是重算名次`);
  s.DB.state.writes = 0; await s.json('POST', '/api/rank/finished', { lessons: [A] }, { token: a.token }); assert.equal(s.DB.state.writes, 4);
  // 每一項的最壞情況：當下的寫入＋之後的刪除。人數多一列是取消時刪的；排名紀錄和登入另外算索引；登入再算擠掉舊的；重算名次每次兩列
  for (const n of [1, 2, 3, 4, 7]) { const L = limits(n), rows = n * (L.siteEvents * (5 + 2 + 1) + L.siteFinishes * (4 + 2 + 2) + L.siteActs * (5 + 2 + 3 + 2) + 2 * 864e5 / L.boardEvery); assert.ok(rows <= 90000 && rows > 86000, `${n} 個網站都用滿是 ${rows} 列，要低於免費的 10 萬列`); }
});

test('登入：簽章、發給誰、期限都要對，瀏覽器自己說的帳號不算', async t => {
  const s = await rig(t), other = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign'])).privateKey;
  const n = s.t / 1000, good = await s.credential('11111'), [h, , sig] = good.split('.');
  const bad = [undefined, '', 'a.b.c', `${good}x.y`, await s.credential('11111', {}, { key: other }), `${h}.${b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: site.CLIENT_ID, sub: '22222', iat: n, exp: n + 999 }))}.${sig}`,
    await s.credential('11111', { aud: 'someone-else' }), await s.credential('11111', { iss: 'https://evil.example' }), await s.credential('11111', { exp: n - 1 }), await s.credential('11111', { exp: undefined }), await s.credential('11111', { iat: n + 9999 }), await s.credential('x'),
    await s.credential('11111', {}, { head: { alg: 'none' } }), await s.credential('11111', {}, { head: { alg: 'HS256' } }), await s.credential('11111', {}, { head: { kid: 'nope' } })];
  for (const [i, credential] of bad.entries()) { const r = await s.json('POST', '/api/rank/join', { credential, nickname: '小明', lessons: [A] }); assert.equal(r.status, 401, `第 ${i} 個`); assert.equal(r.token, undefined); }
  assert.equal(s.DB.raw.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0);
  assert.equal(s.certs, 1, '不認得的代號不會一直去抓 Google 的公鑰');
  s.t += 61000; assert.equal((await s.join('11111', '小明')).status, 200);
});

test('排名：上完的回數多的在前，同分同名次；換裝置登入是同一個人；資料庫沒有 email、姓名和帳號代號', async t => {
  const s = await rig(t);
  const a = await s.join('10001', '阿明', [A, B, B, '99-x/01-y']); assert.deepEqual(a.me, { nickname: '阿明', finished: 2, rank: 1, total: 1 });
  s.t += 1000; const b = await s.join('10002', 'Bob', [A, B, C]); assert.deepEqual(b.me, { nickname: 'Bob', finished: 3, rank: 1, total: 2 });
  s.t += 1000; const c = await s.join('10003', '小華', [A, B]); assert.equal(c.me.rank, 2);
  await s.join('10004', '新來的');
  s.restart(); s.t += LIMIT.boardEvery; // 總人數隔一段時間才重算
  const v = await s.json('GET', '/api/rank', undefined, { token: a.token });
  assert.deepEqual(v.me, { nickname: '阿明', finished: 2, rank: 2, total: 4 });
  assert.deepEqual(v.top, [{ nickname: 'Bob', finished: 3, rank: 1 }, { nickname: '阿明', finished: 2, rank: 2, me: true }, { nickname: '小華', finished: 2, rank: 2 }], '還沒上完任何一堂的不列出來');
  const again = await s.join('10001', '改名沒用', [C]); assert.deepEqual(again.me, { nickname: '阿明', finished: 3, rank: 1, total: 4 }); assert.notEqual(again.token, a.token);
  const tables = JSON.stringify(['players', 'finishes', 'sessions', 'quota'].map(x => s.DB.raw.prepare(`SELECT * FROM ${x}`).all()));
  for (const secret of ['example.com', '真實姓名', '10001', a.token, again.token]) assert.ok(!tables.includes(secret), secret);
});

test('暱稱：格式、重複、改名；沒取暱稱的新人會先被問', async t => {
  const s = await rig(t), a = await s.join('10001', ' 阿 明 '), rename = nickname => s.json('POST', '/api/rank/nickname', { nickname }, { token: a.token });
  assert.equal(a.me.nickname, '阿 明');
  for (const x of ['a', '', ' ', 'x'.repeat(17), 'a@b.com', 'http://x', 'a.b', '<b>x</b>', 'a\u202Eb', 'a\nb', 'a\u200Bb', '\u3164\u3164', '\u115F\u1160', '\uFFA0\uFFA0', '-ab', null, {}]) assert.throws(() => cleanNickname(x), undefined, JSON.stringify(x));
  for (const x of ['小明', 'Robert_T', 'José', '한국어', '𠮷野家', 'ไทยแลนด์']) assert.equal(cleanNickname(x), x);
  assert.equal((await s.join('10002', undefined)).code, 'need_nickname'); assert.equal((await s.join('10002', '阿明')).code, 'taken'); assert.equal((await s.join('10002', 'a.b')).code, 'nickname');
  await s.join('10002', 'Robert'); for (const x of ['robert', 'ＲＯＢＥＲＴ', 'R_o-bert']) assert.equal((await rename(x)).code, 'taken', x);
  assert.equal((await rename('阿明')).me.nickname, '阿明'); assert.equal((await rename('大明')).me.nickname, '大明');
  assert.equal((await s.join('10003', '阿明')).status, 200, '放掉的暱稱別人可以用');
});

test('登出只登出這台；退出會刪掉全部；過期、亂寫、被停用的都不能用', async t => {
  const s = await rig(t), a = await s.join('10001', '阿明', [A]), a2 = await s.join('10001', ''), get = token => s.json('GET', '/api/rank', undefined, { token });
  assert.equal((await s.json('POST', '/api/rank/logout', {}, { token: a.token })).status, 200); assert.equal((await get(a.token)).code, 'session'); assert.equal((await get(a2.token)).status, 200);
  assert.equal((await get('x'.repeat(43))).status, 401); assert.equal((await get()).status, 401);
  assert.equal((await s.json('POST', '/api/rank/leave', {}, { token: a2.token })).status, 200); assert.equal((await get(a2.token)).status, 401);
  for (const x of ['players', 'finishes', 'sessions']) assert.equal(s.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get().n, 0, x);
  const b = await s.join('10001', '阿明', [A]); s.DB.raw.exec('UPDATE players SET blocked = 1');
  assert.equal((await get(b.token)).status, 403); assert.equal((await s.json('POST', '/api/rank/leave', {}, { token: b.token })).status, 200); assert.equal((await s.join('10001', '換名')).status, 403);
  const kept = JSON.stringify(['players', 'finishes', 'sessions'].map(x => s.DB.raw.prepare(`SELECT * FROM ${x}`).all())); assert.ok(!kept.includes('阿明') && !kept.includes(A), '停用的人也能刪掉暱稱和紀錄');
  const c = await s.join('10002', '小華'); assert.equal(c.me.total, 1, '停用的不算在內'); s.t += 181 * 864e5; assert.equal((await get(c.token)).code, 'session');
});

test('排名的上限：帳號一天能送和能改的次數；登入成功但紀錄太多時，明天再補', async t => {
  const s = await rig(t);
  for (let i = 0; i < LIMIT.playerActs; i++) assert.equal((await s.join('10001', '阿明')).status, 200);
  assert.equal((await s.join('10001', '阿明')).code, 'quota');
  assert.equal(s.DB.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, LIMIT.devices, '舊的登入會刪掉');
  for (let i = 0; i < 40; i++) assert.equal((await s.join('10009', '阿明')).code, 'taken'); assert.equal((await s.join('10009', '阿強')).status, 200, '試重複的暱稱不會用掉次數');
  s.DB.raw.prepare('INSERT INTO quota VALUES (?, ?, ?)').run('2026-12-29', `fins:${site.SITE}`, LIMIT.siteFinishes);
  const b = await s.join('10002', '小華', [A]); assert.equal(b.status, 200); assert.equal(b.later, true); assert.equal(b.me.finished, 0);
  s.t += 864e5; assert.equal((await s.json('POST', '/api/rank/finished', { lessons: [A] }, { token: b.token })).me.finished, 1);
});

test('只收自己網站送來的 JSON；沒有的功能 404；/api 以外交給靜態檔案；資料庫壞掉回 503，不透露細節', async t => {
  const s = await rig(t), body = { visitor: visitor(1), lessons: { [A]: 's' } };
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'content-type': 'text/plain' }]) assert.equal((await s.json('POST', '/api/stats', body, { headers })).status, 403);
  assert.equal((await s.json('GET', '/api/nope')).status, 404); assert.equal((await s.json('POST', '/api/rank', {})).status, 404); assert.equal((await s.json('GET', '/api/constructor')).status, 404);
  assert.equal(await (await s.req('GET', '/.env')).text(), '404 頁');
  const quiet = console.error; console.error = () => {}; t.after(() => { console.error = quiet; });
  s.DB.state.fail = true; const r = await s.json('POST', '/api/stats', body); assert.equal(r.status, 503); assert.doesNotMatch(r.error, /D1/);
});

/* ---- 瀏覽器這一邊 ---- */
test('瀏覽器：連不上時留著，之後補送；額度用完時不一直重試；人數回傳 null', async t => {
  const s = await rig(t), b = s.browser(); s.down = 'quota';
  assert.equal(await b.stats.counts(), null); await b.stats.mark(A, 's'); await b.stats.mark(A, 'f');
  assert.equal(s.sent.filter(x => x[0] === 'POST').length, 1, '失敗後先等一下');
  s.down = false; await b.open().flush(); assert.equal(s.sent.length, 2, '還沒到時間');
  s.t += 16 * 60000; const again = b.open(); await again.flush(); assert.deepEqual(await again.counts(), { [A]: [1, 1] });
  const n = s.sent.length; await again.mark(A, 's'); await again.mark(A, 'f'); await again.flush(); assert.equal(s.sent.length, n, '送過的不再送');
  const later = s.browser(); s.down = 'net'; await later.stats.mark(B, 's'); s.down = false; s.t += 16 * 60000; await later.stats.mark(C, 's'); assert.deepEqual(await later.stats.counts(), { [A]: [1, 1], [B]: [1, 0], [C]: [1, 0] });
});

test('瀏覽器：自己剛上過的馬上看得到；取消後不送也不留編號；存不了的瀏覽器不送', async t => {
  const s = await rig(t), b = s.browser(); assert.deepEqual(await b.stats.counts(), {}); await b.stats.mark(A, 's'); assert.deepEqual(await b.stats.counts(), { [A]: [1, 0] });
  assert.ok(b.m.has('study-count')); assert.equal(await b.stats.refuse(), true); const quiet = s.sent.length; await b.stats.mark(B, 's'); await b.stats.catchUp(); assert.equal(s.sent.length, quiet); assert.equal(b.open().consent, 'no');
  assert.deepEqual([...b.m], [['study-count', '{"consent":"no"}']], '不留編號'); wipeStats(b.ls); assert.deepEqual([...b.m], [['study-count', '{"consent":"no"}']], '清除裝置後，選擇還在');
  const n = s.sent.length, none = createStats({ ls: null, fetchImpl: async () => { throw new Error('不該送'); } }); await none.mark(A, 's'); assert.equal(none.member, 'out'); assert.equal(s.sent.length, n);
});

/** 資料庫裡的編號 */
const visitors = s => s.DB.raw.prepare('SELECT DISTINCT visitor FROM visits').all().map(r => r.visitor);
const posts = s => s.sent.filter(x => x[0] === 'POST');

test('同意：沒答之前不產生編號、不記也不送；選不要也一樣；同意後只算之後的', async t => {
  const s = await rig(t), b = s.browser([A], false), use = async x => { await x.counts(); await x.mark(A, 's'); await x.mark(A, 'f'); await x.catchUp(); await x.flush(); };
  assert.equal(b.stats.consent, 'ask'); assert.equal(b.stats.remembers, true); await use(b.stats); await use(b.open());
  assert.deepEqual(posts(s), []); assert.equal(b.m.size, 0, '什麼都不留'); assert.deepEqual(s.sent.map(x => x[2]), s.sent.map(() => undefined), '看人數不帶任何資料');
  await b.stats.refuse(); await use(b.open()); assert.deepEqual(posts(s), []); assert.equal(b.open().consent, 'no'); assert.deepEqual([...b.m.values()], ['{"consent":"no"}']);
  assert.equal(b.stats.agree(), true); await b.open().catchUp(); assert.deepEqual(posts(s), [], '同意之前上完的不補'); await b.stats.mark(B, 's'); assert.equal(posts(s).length, 1); assert.deepEqual(Object.keys(JSON.parse(posts(s)[0][2])).sort(), ['lessons', 'visitor']);
  const none = createStats({ ls: null }); assert.equal(none.remembers, false); assert.equal(none.agree(), false); assert.equal(none.consent, 'ask');
});

test('同意：舊版留下的編號不算同意，要重新問；同意就接著用，不要就從伺服器刪掉；勾過不要算的維持不要', async t => {
  const s = await rig(t), old = async n => { const b = s.browser([], false), id = visitor(n); await s.json('POST', '/api/stats', { visitor: id, lessons: { [A]: 's' } }); b.ls.setItem('study-count', JSON.stringify({ id, seen: { [A]: 's', [B]: 's' }, sent: { [A]: 's' } })); return b; };
  const yes = await old(1), no = await old(2); s.sent.length = 0;
  for (const b of [yes, no]) { assert.equal(b.stats.consent, 'ask'); await b.stats.mark(C, 's'); await b.stats.catchUp(); } assert.deepEqual(s.sent, []);
  yes.stats.agree(); await yes.stats.flush(); assert.deepEqual(s.sent, [], '同意前沒送的不補'); await yes.stats.mark(C, 's'); assert.equal(JSON.parse(s.sent[0][2]).visitor, visitor(1));
  assert.equal(await no.stats.refuse(), true); assert.deepEqual(visitors(s), [visitor(1)]);
  const off = s.browser([], false); off.ls.setItem('study-count', JSON.stringify({ off: true, id: visitor(3) })); assert.equal(off.stats.consent, 'no'); wipeStats(off.ls); assert.equal(off.stats.consent, 'no');
});

test('取消和清除：伺服器上的編號紀錄會刪掉，人數不扣；連不上就留著下次刪；送到一半取消也刪得掉', async t => {
  const s = await rig(t), b = s.browser(), id = () => JSON.parse(b.m.get('study-count')).id;
  await b.stats.mark(A, 's'); s.down = 'net'; assert.equal(await b.stats.refuse(), false, '還沒刪成要說'); assert.equal(id(), undefined); assert.equal(visitors(s).length, 1);
  s.down = false; await b.open().flush(); assert.equal(visitors(s).length, 1, '還沒到時間'); s.t += 16 * 60000; await b.open().flush(); assert.deepEqual(visitors(s), []); assert.deepEqual([...b.m.values()], ['{"consent":"no"}']);
  assert.deepEqual((await s.json('GET', '/api/stats')).lessons, { [A]: [1, 0] });
  b.stats.agree(); await b.stats.mark(B, 's'); assert.equal(visitors(s).length, 1); wipeStats(b.ls); assert.equal(b.stats.consent, 'ask', '同意過的，清除後重新問'); await b.open().flush(); assert.deepEqual(visitors(s), []); assert.equal(b.m.size, 0);
  // 紀錄還在路上時取消：「刪掉」先到，紀錄後到
  b.stats.agree(); const slow = createStats({ ls: b.ls, now: () => s.t, fetchImpl: async (p, i) => { if (p === '/api/stats') await b.stats.refuse(); return s.req(i.method, p, i.body, { headers: i.headers }); } });
  await slow.mark(C, 's'); assert.deepEqual(visitors(s), []); assert.equal(b.stats.consent, 'no');
  s.DB.raw.prepare("INSERT INTO visits (site, visitor, lesson, done) VALUES ('other', ?, 'x', 0)").run(visitor(5)); await s.json('POST', '/api/stats/forget', { visitor: visitor(5) }); assert.deepEqual(visitors(s), [visitor(5)], '別的網站的不能刪');
  assert.equal((await s.json('POST', '/api/stats/forget', { visitor: 'x' })).status, 400); assert.equal((await s.json('POST', '/api/stats/forget', { visitor: visitor(1) }, { headers: { origin: 'https://evil.example' } })).status, 403);
});

test('讀取量：不用登入的重送要算額度，而且只讀送來的回；超過就不再查', async t => {
  const s = await rig(t), all = Object.fromEntries(site.LESSONS.map(l => [l, 's'])), post = lessons => s.json('POST', '/api/stats', { visitor: visitor(1), lessons }), used = () => s.DB.raw.prepare("SELECT n FROM quota WHERE key LIKE 'events:%'").get().n;
  await post(all); const n = used(); s.DB.state.rows = 0; for (let i = 0; i < 50; i++) assert.equal((await post({ [A]: 's' })).status, 200);
  assert.equal(used() - n, 50); assert.ok(s.DB.state.rows <= 50 * 8, `${s.DB.state.rows} 列，和這個編號有幾筆無關`);
  s.DB.raw.prepare("UPDATE quota SET n = ? WHERE key LIKE 'ip:%'").run(LIMIT.ipEvents); s.DB.state.log.length = 0; assert.equal((await post(all)).status, 429); assert.ok(!s.DB.state.log.some(x => /lesson, done/.test(x)), '擋下之後不查明細');
  s.DB.state.log.length = 0; assert.equal((await post({ '99-x/01-y': 's' })).status, 200); assert.equal(s.DB.state.log.length, 0, '沒有認得的回，就不碰資料庫');
});

test('讀取量：排名只有重算時讀全部玩家，一天有上限；其他查詢都走索引', async t => {
  const s = await rig(t), add = s.DB.raw.prepare('INSERT INTO players (site, id, nickname, nick_key, finished, reached) VALUES (?, ?, ?, ?, ?, ?)');
  s.DB.raw.exec('BEGIN'); for (let i = 0; i < 2000; i++) add.run(site.SITE, `p${i}`, `讀者${i}`, `讀者${i}`, 5 + i % 40, i); s.DB.raw.exec('COMMIT');
  const a = await s.join('10001', '阿明', [A]); assert.deepEqual([a.me.rank, a.me.total], [2001, 2001]);
  const scans = () => s.DB.state.log.filter(x => /GROUP BY finished/.test(x)).length; s.DB.state.log.length = 0; s.DB.state.rows = 0;
  for (const l of [B, C, B, C, A]) assert.equal((await s.json('POST', '/api/rank/finished', { lessons: [l] }, { token: a.token })).status, 200);
  assert.equal(scans(), 0, '有新紀錄也不重讀'); assert.ok(s.DB.state.rows < 5 * 40, `5 次讀出 ${s.DB.state.rows} 列`);
  s.DB.state.log.length = 0; for (let i = 0; i < 24 * 60; i++) { s.t += 60000; if (i % 60 === 0) s.restart(); await s.json('GET', '/api/rank', undefined, { token: a.token }); }
  assert.ok(scans() > 10 && scans() * 2001 <= LIMIT.boardReads * 1.01, `一天重算 ${scans()} 次`);
  await Promise.all(Array.from({ length: 5 }, () => s.json('GET', '/api/rank', undefined, { token: a.token })));
  s.t += 864e5; s.DB.state.log.length = 0; const r = await Promise.all(Array.from({ length: 5 }, () => s.json('GET', '/api/rank', undefined, { token: a.token }))); assert.ok(r.every(x => x.status === 200)); assert.equal(scans(), 1, '同時來也只重算一次');
  for (const sql of new Set(s.DB.state.log)) for (const p of s.DB.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all()) assert.doesNotMatch(p.detail, /^SCAN (?!json_each|j\b)|TEMP B-TREE FOR ORDER/, `${sql}\n${p.detail}`);
  assert.doesNotMatch(JSON.stringify(s.DB.raw.prepare('SELECT * FROM boards').all()), /讀者|阿明|p1/, '快照沒有代號和暱稱');
});

test('排名：退出、改名、停用後，前 10 名馬上更新', async t => {
  const s = await rig(t), a = await s.join('10001', '阿明', [A, B]), b = await s.join('10002', '小華', [A]), top = async () => (await s.json('GET', '/api/rank', undefined, { token: b.token })).top.map(x => x.nickname);
  await s.json('POST', '/api/rank/nickname', { nickname: '大明' }, { token: a.token }); assert.deepEqual(await top(), ['大明', '小華']);
  await s.json('POST', '/api/rank/leave', {}, { token: a.token }); assert.deepEqual(await top(), ['小華']);
  await s.join('10003', '灌水', [A, B, C]); assert.equal((await top()).length, 2); s.DB.raw.exec("UPDATE players SET blocked = 1 WHERE nickname = '灌水'"); assert.deepEqual(await top(), ['小華']);
});

test('型別不對一律回 400，不留下帳號；Google 公鑰拿不到時一分鐘才試一次', async t => {
  const s = await rig(t), odd = [{ toString: 1 }, 1, [], true], join = async o => s.json('POST', '/api/rank/join', { credential: await s.credential('10001'), nickname: '阿明', ...o });
  for (const x of odd) assert.equal((await join({ credential: x })).status, 401); for (const x of odd) assert.equal((await join({ nickname: x })).status, 400);
  for (const lessons of [null, 'a', {}, [1], [{ toString: 1 }]]) assert.equal((await join({ lessons })).status, 400, JSON.stringify(lessons));
  assert.equal(s.DB.raw.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0);
  const a = await join({}); for (const x of odd) assert.equal((await s.json('POST', '/api/rank/nickname', { nickname: x }, { token: a.token })).status, 400); for (const x of [null, 'a', [1]]) assert.equal((await s.json('POST', '/api/rank/finished', { lessons: x }, { token: a.token })).status, 400);
  const quiet = console.error; console.error = () => {}; t.after(() => { console.error = quiet; });
  let n = 0; const down = createApp(site, { now: () => s.t, fetchImpl: async () => { n++; throw new TypeError('斷線'); } }), body = JSON.stringify({ credential: await s.credential('10002'), nickname: '小華' }), go = async () => (await down.fetch(new Request(`${ORIGIN}/api/rank/join`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body }), { DB: s.DB })).status;
  assert.deepEqual([await go(), await go(), n], [503, 503, 1]); s.t += 61000; await go(); assert.equal(n, 2);
});

test('瀏覽器：加入時補上以前上完的，之後只送新的；登入過期會說；退出後什麼都不留', async t => {
  const s = await rig(t), b = s.browser([A, B]);
  await assert.rejects(b.stats.join(await s.credential('10001'), ''), e => e.code === 'need_nickname'); assert.equal(b.stats.member, 'out');
  const v = await b.stats.join(await s.credential('10001'), '阿明'); assert.equal(rankText(v.me), '你上完 2 堂。目前只有你參加。'); assert.equal(b.stats.member, 'in');
  await s.join('10002', '小華', [A, B, C]); b.done.push(C); s.t += 61000;
  s.sent.length = 0; assert.equal(rankText((await b.stats.rank()).me), '你上完 3 堂，排第 1 名，共 2 人。'); assert.deepEqual(s.sent, [['POST', '/api/rank/finished', JSON.stringify({ lessons: [C] })]]);
  s.sent.length = 0; await b.open().rank(); assert.deepEqual(s.sent.map(x => x.slice(0, 2)), [['GET', '/api/rank']]);
  assert.ok(![...b.m.values()].join('').includes('example.com'));
  s.down = 'net'; await assert.rejects(b.stats.rank()); assert.equal(b.stats.member, 'in', '斷線不能當成登出'); await assert.rejects(b.stats.leave()); assert.equal(b.stats.member, 'in', '沒刪成就不能說已經退出'); s.down = false;
  s.DB.raw.exec('UPDATE sessions SET expires = 0'); await assert.rejects(b.stats.rank(), /過期/); assert.equal(b.stats.member, 'expired');
  await b.stats.join(await s.credential('10001'), ''); await b.stats.leave(); assert.equal(b.stats.member, 'out'); assert.equal(b.m.has('study-rank'), false);
});

test('瀏覽器：等伺服器時清除、退出或重新登入，舊的結果不會寫回來', async t => {
  const s = await rig(t), b = s.browser([A]), join = async () => b.stats.join(await s.credential('10001'), '阿明'); await join();
  /** 送出之後、回來之前做 during */
  const slow = async (during, f = x => x.rank()) => { const x = createStats({ ls: b.ls, now: () => s.t, finished: async () => b.done, fetchImpl: async (p, i) => { const r = await s.req(i.method, p, i.body, { headers: i.headers }); await during(); return r; } }); return f(x).catch(e => e); };
  await slow(() => wipeStats(b.ls)); assert.equal(b.stats.member, 'out');
  await join(); await slow(() => b.stats.leave()); assert.equal(b.stats.member, 'out');
  await join(); s.DB.raw.exec('UPDATE sessions SET expires = 0'); await slow(join); assert.equal(b.stats.member, 'in', '另一個分頁剛登入，舊的「過期」不能蓋掉它'); assert.ok(await b.stats.rank());
});

test('瀏覽器：不能存資料就不加入；答完就離開的之後補上完；時鐘調錯過也會再送；剛送過就拿新的人數', async t => {
  const s = await rig(t), full = createStats({ ls: { getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() {} }, fetchImpl: async () => { throw new Error('不該送'); } });
  await assert.rejects(full.join('x', '阿明'), /不能存資料/);
  const b = s.browser([A]); await b.stats.mark(A, 's'); await b.stats.catchUp(); assert.deepEqual(await b.stats.counts(), { [A]: [1, 1] });
  const modes = [], look = () => createStats({ ls: b.ls, now: () => s.t, fetchImpl: async (p, i) => { modes.push(i.cache); return Response.json({ lessons: {} }); } }).counts(); await look(); s.t += 10 * 60000; await look(); assert.deepEqual(modes, ['reload', undefined]);
  s.t += 3650 * 864e5; s.down = 'net'; await b.stats.mark(B, 's'); s.t -= 3650 * 864e5; s.down = false; await b.open().flush(); assert.deepEqual((await b.open().counts())[B], [1, 0]);
});

test('瀏覽器：今天送太多時，還是看得到目前的名次，明天再補', async t => {
  const s = await rig(t), b = s.browser([A]); await b.stats.join(await s.credential('10001'), '阿明');
  s.DB.raw.prepare('UPDATE quota SET n = ? WHERE key = ?').run(LIMIT.siteFinishes, `fins:${site.SITE}`); b.done.push(B);
  assert.equal((await b.stats.rank()).me.finished, 1); s.sent.length = 0; await b.stats.rank(); assert.equal(s.sent.length, 1, '不會一直重送');
  s.t += 864e5; assert.equal((await b.stats.rank()).me.finished, 2);
});

test('顯示的文字', () => {
  assert.deepEqual([undefined, [0, 0], [3, 0], [12, 5]].map(countText), ['', '', '3 人上過', '12 人上過，5 人上完']);
  assert.equal(rankText({ finished: 20, rank: 3, total: 45 }), '你上完 20 堂，排第 3 名，共 45 人。'); assert.match(rankText({ finished: 0, rank: 3, total: 3 }), /還沒上完/);
});

test('升級：0002 套用在有舊資料的資料庫，資料一筆都不變，舊讀者和舊登入照樣能用', async t => {
  const { DatabaseSync } = require('node:sqlite'), dir = path.join(REPO, 'worker', 'migrations'), files = fs.readdirSync(dir).sort(), raw = new DatabaseSync(':memory:'); t.after(() => raw.close());
  assert.deepEqual(files, ['0001_init.sql', '0002_boards.sql']); raw.exec(fs.readFileSync(path.join(dir, files[0]), 'utf8'));
  // 三個網站的舊資料都在同一個資料庫
  for (const w of [site.SITE, 'other']) raw.exec(`INSERT INTO visits (site, visitor, lesson, done) VALUES ('${w}', 'v1', '${A}', 1); INSERT INTO counts (site, lesson, started, finished) VALUES ('${w}', '${A}', 7, 3); INSERT INTO players (site, id, nickname, nick_key, finished, reached) VALUES ('${w}', 'p1', '阿明', '阿明', 1, 5); INSERT INTO finishes (site, player, lesson) VALUES ('${w}', 'p1', '${A}'); INSERT INTO sessions (token, site, player, expires) VALUES ('t-${w}', '${w}', 'p1', ${T0 + 864e5}); INSERT INTO quota (day, key, n) VALUES ('2026-12-28', 'events:${w}', 4)`);
  const names = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name), all = () => names.map(n => [n, raw.prepare(`SELECT * FROM ${n}`).all()]), before = JSON.stringify(all());
  assert.equal(names.length, 6); raw.exec(fs.readFileSync(path.join(dir, files[1]), 'utf8')); assert.equal(JSON.stringify(all()), before);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM boards').get().n, 0);
  const s = await rig(t); for (const n of names) for (const row of raw.prepare(`SELECT * FROM ${n}`).all()) s.DB.raw.prepare(`INSERT INTO ${n} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row));
  const token = 'a'.repeat(43), hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('base64url'); s.DB.raw.prepare('UPDATE sessions SET token = ? WHERE site = ?').run(hash, site.SITE);
  assert.deepEqual((await s.json('GET', '/api/stats')).lessons, { [A]: [7, 3] }); assert.deepEqual((await s.json('GET', '/api/rank', undefined, { token })).me, { nickname: '阿明', finished: 1, rank: 1, total: 1 });
});

test('設定：只有 /api 會跑程式；兩個 repo 共用的檔案逐字相同', t => {
  const conf = fs.readFileSync(path.join(REPO, 'wrangler.jsonc'), 'utf8'), c = JSON.parse(conf.replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(c.main, 'worker/index.mjs'); assert.deepEqual(c.assets.run_worker_first, ['/api/*']); assert.equal(c.assets.binding, 'ASSETS'); assert.equal(c.preview_urls, false); assert.equal(c.observability.enabled, false); assert.equal(c.triggers.crons.length, 1);
  assert.equal(c.d1_databases[0].binding, 'DB'); assert.equal(c.ratelimits[0].name, 'RATE'); assert.equal(site.SITES, 3, '共用額度的網站數，三個 repo 要一樣');
  const names = ['zephyr-tutor', 'linux-tutor', 'zephyr_tutor', 'linux_tutor'], other = names.map(n => path.join(REPO, '..', n)).find(d => path.resolve(d) !== path.resolve(REPO) && fs.existsSync(path.join(d, 'worker', 'app.mjs')));
  if (!other) return t.skip('旁邊沒有另一個 repo');
  for (const f of ['worker/app.mjs', 'worker/index.mjs', 'worker/migrations/0001_init.sql', 'worker/migrations/0002_boards.sql', 'tutor/web/stats.mjs', 'tutor/web/stats-ui.mjs', 'tutor/web/stats.css', 'tutor/test/stats.test.js', 'tutor/test/fake-d1.js']) assert.equal(fs.readFileSync(path.join(other, f), 'utf8'), fs.readFileSync(path.join(REPO, f), 'utf8'), f);
});
