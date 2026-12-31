// 人數的同意和設定頁的學習排名，在真的 Chrome 走一次：先問再算、取消、加入、暱稱重複、改名、前 10 名、登出、退出。
// 伺服器是真的 worker/app.mjs 接 SQLite；Google 的登入按鈕和公鑰是假的，不連網。
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { browser, CHROME } = require('../../tools/shot');
const { build, serve } = require('../../tools/build-site');
const { fakeD1 } = require('./fake-d1');
const { createApp } = require('../../worker/app.mjs');
const site = require('../../worker/site.mjs');

const skip = !fs.existsSync(CHROME) && `找不到 Chrome（${CHROME}）`, VIEW = { width: 1280, height: 900, theme: 'light' }, CLIENT_ID = 'test.apps.googleusercontent.com';
const q = JSON.stringify, b64 = x => Buffer.from(x).toString('base64url');
const XSS = '<img src=x onerror="window.pwned=1">';
const GIS = `window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:()=>({requestAccessToken(){}})},id:{initialize(o){this.o=o;window.__client=o.client_id},renderButton(el){const b=document.createElement('button');b.id='fake-google';b.textContent='使用 Google 帳號繼續';b.onclick=()=>this.o.callback({credential:window.__credential});el.append(b)}}}};`;

async function rig(t, net = {}) {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...await crypto.subtle.exportKey('jwk', publicKey), kid: 'k1' }, DB = fakeD1(), calls = [];
  const app = createApp({ ...site, CLIENT_ID }, { fetchImpl: async () => Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'public, max-age=20000' } }) });
  const gis = http.createServer((req, res) => { if (net.down) return req.socket.destroy(); res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(GIS); }); await new Promise(r => gis.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rank-')), out = path.join(dir, 'dist');
  build({ out, site: { googleClientId: CLIENT_ID, gisSrc: `http://127.0.0.1:${gis.address().port}/gis.js` } });
  const s = await serve(out), [files] = s.listeners('request'); s.removeAllListeners('request');
  s.on('request', async (req, res) => {
    if (!req.url.startsWith('/api/')) return files(req, res);
    let body = ''; for await (const c of req) body += c; calls.push(`${req.method} ${req.url}`);
    const r = await app.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: body || undefined }), { DB });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
  });
  t.after(() => { for (const x of [s, gis]) { x.closeAllConnections(); x.close(); } DB.raw.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const now = Date.now() / 1000, text = `${b64(q({ alg: 'RS256', kid: 'k1' }))}.${b64(q({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1234567', email: 'me@example.com', iat: now, exp: now + 3600 }))}`;
  const credential = `${text}.${b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(text))))}`;
  // 名單上原本就有 11 個人。第一個的暱稱是伺服器現在不會收的，頁面仍然要當成文字
  const add = DB.raw.prepare('INSERT INTO players (site, id, nickname, nick_key, finished, reached) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < 11; i++) add.run('linux', `p${i}`, i ? `讀者${i}` : XSS, `讀者${i}`, 30 - i, i);
  return { url: `http://localhost:${s.address().port}`, credential, calls, mine: () => DB.raw.prepare("SELECT nickname, finished FROM players WHERE id NOT LIKE 'p%'").all().map(r => ({ ...r })), sessions: () => DB.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, clear: () => DB.raw.exec('DELETE FROM visits'), visits: () => DB.raw.prepare('SELECT lesson, done FROM visits').all().map(r => [r.lesson, r.done]), finishes: () => DB.raw.prepare('SELECT COUNT(*) AS n FROM finishes').get().n };
}

test('網站版：排名的加入、暱稱重複、改名、前 10 名、登出和退出', { skip, timeout: 90000 }, async t => {
  const r = await rig(t), done = site.LESSONS.slice(0, 2);
  const banks = Object.fromEntries(done.map(id => [id, Object.fromEntries(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'bank', `${id}.json`), 'utf8')).sections.map((_, i) => [i + 1, { s: 'passed', by: 'quiz', at: 1 }]))]));
  await browser(async b => {
    const until = async (expr, what) => { for (let i = 0; i < 200; i++) { const v = await b.js(expr); if (v) return v; await new Promise(x => setTimeout(x, 50)); } throw new Error(`等不到：${what}\n${await b.js(`document.querySelector('#rank-box').innerText`)}`); };
    const has = s => until(`document.querySelector('#rank-box').innerText.includes(${q(s)})`, s), box = s => `document.querySelector('#rank-box ${s}')`;
    const press = s => until(`(()=>{const e=[...document.querySelectorAll('#rank-box button')].find(e=>e.textContent===${q(s)}&&!e.hidden&&!e.disabled);e?.click();return !!e})()`, `按鈕「${s}」`);
    const name = s => b.js(`${box('.sc-name input')}.value=${q(s)}`), token = () => b.js(`JSON.parse(localStorage.getItem('study-rank')||'{}').token||null`);
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__credential=${q(r.credential)};localStorage.setItem('tutor:tour','1');localStorage.setItem('tutor:progress',${q(q(banks))})` });
    await b.open(`${r.url}/settings`, VIEW); await until(`!!document.querySelector('#fake-google')`, 'Google 按鈕'); assert.equal(await b.js('__client'), CLIENT_ID);

    // 沒過的時候留著登入，改好暱稱再按一次就行
    await b.js(`document.querySelector('#fake-google').click()`); await has('請先取一個暱稱');
    await name('讀者 1'); await press('用這個暱稱加入'); await has('這個暱稱有人用了'); assert.deepEqual(r.mine(), []); assert.equal(await token(), null);
    await name('小企鵝'); await press('用這個暱稱加入'); await has('你上完 2 堂，排第 12 名，共 12 人。'); await has('已經加入');
    assert.deepEqual(r.mine(), [{ nickname: '小企鵝', finished: 2 }]); assert.equal(r.finishes(), 2);
    assert.equal(await b.js(`document.querySelectorAll('#rank-box .sc-top li').length`), 10);
    assert.equal(await b.js(box('.sc-top .who').concat('.textContent')), XSS, '暱稱原樣當成文字'); assert.deepEqual(await b.js(`[document.querySelectorAll('#rank-box img').length,!!window.pwned]`), [0, false]);

    await name('讀者 2'); await press('改暱稱'); await has('這個暱稱有人用了'); await name('大企鵝'); await press('改暱稱'); await has('暱稱改好了'); assert.equal(r.mine()[0].nickname, '大企鵝');
    await b.open(`${r.url}/settings`, VIEW); await has('排第 12 名'); assert.equal(await b.js(`${box('.sc-name input')}.value`), '大企鵝', '重新整理後還在');

    await press('在這台登出'); await has('這台已經登出'); assert.equal(await token(), null); assert.equal(r.sessions(), 0); assert.equal(r.mine().length, 1, '名次留著');
    await until(`!!document.querySelector('#fake-google')`, 'Google 按鈕'); await b.js(`document.querySelector('#fake-google').click()`); await has('你上完 2 堂'); assert.equal(await b.js(`${box('.sc-name input')}.value`), '大企鵝', '同一個人');

    await press('退出排名'); assert.equal(r.mine().length, 1, '要按第二次'); await press('確定退出排名？再按一次'); await has('已經退出');
    assert.deepEqual([r.mine(), r.sessions(), r.finishes(), await token()], [[], 0, 0, null]); assert.ok(r.calls.includes('POST /api/rank/leave'));
  });
});

test('網站版：人數要先問，同意才送；設定頁可以取消，清除會刪掉伺服器上的編號', { skip, timeout: 90000 }, async t => {
  const r = await rig(t), id = site.LESSONS[0], page = `${r.url}/codestory/${id}`, PHONE = { width: 390, height: 844, theme: 'light' };
  const posts = () => r.calls.filter(c => /^POST/.test(c)), wait = ms => new Promise(x => setTimeout(x, ms));
  await browser(async b => {
    const until = async (f, what) => { for (let i = 0; i < 200; i++) { if (typeof f === 'string' ? await b.js(f) : f()) return; await wait(50); } throw new Error(`等不到：${what}\n${r.calls}`); };
    const press = s => until(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.textContent===${q(s)}&&!e.disabled);e?.click();return !!e})()`, `按鈕「${s}」`);
    const flat = async what => assert.ok(await b.js(`document.documentElement.scrollWidth<=innerWidth`), `${what}：左右超出畫面`), text = s => `document.querySelector(${q(s)})?.innerText||''`;
    const answer = () => b.js(`document.querySelector('.tq-opt').click()`), stored = () => b.js(`localStorage.getItem('study-count')`);
    // 一秒當成 10 毫秒，不用真的等 30 秒
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('tutor:tour','1');{const f=window.setInterval;window.setInterval=(g,ms,...a)=>f(g,ms===1000?10:ms,...a)}` });

    // 沒回答：停再久、作答，都不送也不記
    await b.open(page, PHONE); await until(`!!document.querySelector('.sc-ask button')`, '詢問'); await flat('詢問'); await answer(); await wait(2200);
    assert.deepEqual([posts(), r.visits(), await stored()], [[], [], null]);
    assert.deepEqual(await b.js(`[...document.querySelectorAll('.sc-ask button')].map(e=>[e.className,e.getBoundingClientRect().height>=40])`), [['tq-btn quiet', true], ['tq-btn quiet', true]], '兩個選擇一樣明顯，手機按得到');
    assert.equal(await b.js(`document.querySelector('.sc-ask a').getAttribute('href')`), '/privacy');

    // 不要：不再問，也不送
    await press('不要'); await until(`(${text('.sc-ask')}).includes('不會算進去')`, '回覆'); await b.open(page, PHONE); await wait(800);
    assert.deepEqual([posts(), await stored(), await b.js(`!!document.querySelector('.sc-ask')`)], [[], '{"consent":"no"}', false]);

    // 設定頁：預設沒勾。勾了才開始算，30 秒到就送
    await b.open(`${r.url}/settings`, PHONE); await until(`!!document.querySelector('.sc-off input')`, '勾選'); assert.equal(await b.js(`document.querySelector('.sc-off input').checked`), false); await flat('設定頁');
    await b.js(`document.querySelector('.sc-off input').click()`); assert.deepEqual(posts(), []);
    await b.open(page, PHONE); await until(() => r.visits().length === 1, '30 秒後送出'); await until(`(${text('.hero')}).includes('1 人上過')`, '人數'); assert.deepEqual(r.visits(), [[id, 0]]);

    // 取消：伺服器上的編號刪掉，人數不扣；之後不送
    await b.open(`${r.url}/settings`, PHONE); await until(`document.querySelector('.sc-off input')?.checked`, '有勾'); await b.js(`document.querySelector('.sc-off input').click()`);
    await until(`(${text('#rank-box')}).includes('紀錄也刪掉了')`, '說明'); assert.deepEqual([r.visits(), await stored()], [[], '{"consent":"no"}']);

    // 頁面上按「算我一個」再作答；全部清除之後重新問
    await b.js(`localStorage.removeItem('study-count')`); await b.open(`${r.url}/settings`, PHONE); await until(`!!document.querySelector('.sc-off input')`, '勾選'); assert.equal(await b.js(`document.querySelector('.sc-off input').checked`), false, '還沒答過也不預先勾選');
    // 刪除失敗要老實說
    await b.js(`document.querySelector('.sc-off input').click()`); await b.open(page, PHONE); await until(() => r.visits().length === 1, '再送一次'); await b.open(`${r.url}/settings`, PHONE); await until(`document.querySelector('.sc-off input')?.checked`, '有勾');
    await b.js(`window.fetch=async()=>{throw new TypeError('斷線')};document.querySelector('.sc-off input').click()`); await until(`(${text('#rank-box')}).includes('現在連不上')`, '刪除失敗的說明'); assert.equal(r.visits().length, 1);
    await b.js(`localStorage.removeItem('study-count')`); r.clear(); await b.open(page, VIEW); await press('算我一個'); await answer(); await until(() => r.visits().length === 1, '作答後送出');
    await b.open(`${r.url}/settings`, VIEW); await press('全部清除'); await press('確定全部清除？再按一次'); await until(() => r.visits().length === 0, '清除後刪掉');
    await until(`localStorage.getItem('study-count')===null`, '編號也不見'); await b.open(page, VIEW); await until(`!!document.querySelector('.sc-ask button')`, '重新問');
  });
});

test('網站版：Google 登入程式被擋住時，同步和排名都馬上說；再按一次登入會重新載入', { skip, timeout: 60000 }, async t => {
  const net = { down: true }, r = await rig(t, net);
  await browser(async b => {
    const until = async (expr, what) => { const t0 = Date.now(); while (Date.now() - t0 < 5000) { if (await b.js(expr)) return; await new Promise(x => setTimeout(x, 50)); } throw new Error(`5 秒內沒有出現：${what}\n${await b.js(`document.querySelector('main').innerText`)}`); };
    const says = (id, s) => until(`document.querySelector('${id}').innerText.includes(${q(s)})`, `${id} ${s}`), login = () => b.js(`[...document.querySelectorAll('#drive button')].find(e=>e.textContent==='用 Google 帳號登入').click()`);
    await b.open(`${r.url}/settings`, VIEW);
    await says('#drive', '載入不了 Google 登入'); await says('#rank-box', '載入不了 Google 登入'); // 以前排名要等 10 秒
    await login(); await says('#drive', '載入不了 Google 登入');
    net.down = false; await login(); await until(`!!window.google&&!document.querySelector('#drive').innerText.includes('載入')`, '重新載入成功');
    await until(`!!document.querySelector('#rank-box #fake-google')`, '排名的 Google 按鈕也回來');
    assert.equal(await b.js(`document.querySelectorAll('script[src*="gis.js"]').length`), 1);
  });
});
