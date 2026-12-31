// 每堂課人數的瀏覽器暫存（只有這個網站有）。不連網
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cachedFetch, CACHE, TTL } = require('../web/stats-cache.mjs');
const { createStats } = require('../web/stats.mjs');

const GET = { method: 'GET' }, POST = { method: 'POST' }, A = 'a/1', B = 'b/2';
function rig(ls) {
  const m = new Map(), s = { t: 1e12, sent: [], reply: () => Response.json({ lessons: { [A]: [1, 0] } }) };
  s.m = m; s.ls = ls || { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
  s.fetchImpl = async (p, i) => { s.sent.push([i.method, p, i.cache]); return s.reply(p, i); };
  s.f = cachedFetch({ ls: s.ls, fetchImpl: s.fetchImpl, now: () => s.t });
  s.get = async (i = GET) => (await s.f('/api/stats', i)).json();
  return s;
}

test('30 分鐘內各頁共用，要求重抓也一樣；過期、時鐘倒退、內容壞掉就重抓', async () => {
  const s = rig(); await s.get(); s.t += TTL - 60000;
  assert.deepEqual(await s.get({ method: 'GET', cache: 'reload' }), { lessons: { [A]: [1, 0] } }); assert.equal(s.sent.length, 1);
  s.t += 2 * 60000; await s.get(); assert.equal(s.sent.length, 2, '31 分鐘');
  s.t -= 3600000; await s.get(); assert.equal(s.sent.length, 3, '時鐘倒退');
  for (const bad of ['{', 'null', '[]', '{"at":1e12}', `{"at":${s.t},"lessons":[]}`]) { s.m.set(CACHE, bad); const n = s.sent.length; await s.get(); assert.equal(s.sent.length, n + 1, bad); }
});

test('送出紀錄後，新數字併進暫存，不用重抓，也不延長時間；沒有暫存時，下一頁會拿完整的', async () => {
  const s = rig(); await s.get(); s.t += TTL - 1000;
  s.reply = () => Response.json({ lessons: { [B]: [5, 1] } }); await s.f('/api/stats', POST);
  assert.deepEqual(await s.get(), { lessons: { [A]: [1, 0], [B]: [5, 1] } }); assert.equal(s.sent.length, 2);
  s.t += 2000; await s.get(); assert.equal(s.sent.length, 3);
  const e = rig(); e.reply = s.reply; await e.f('/api/stats', POST); await e.get(); assert.equal(e.sent.length, 2, '只有幾回的不能當成全部');
});

test('失敗和看不懂的回應不存；原樣交回去', async () => {
  for (const reply of [() => Response.json({ error: 'x' }, { status: 503 }), () => new Response('<html>1027</html>', { status: 429 }), () => new Response('<html>'), () => Response.json({ lessons: [] })]) {
    const s = rig(); s.reply = reply; const want = reply(); const r = await s.f('/api/stats', GET);
    assert.equal(r.status, want.status); assert.equal(await r.text(), await want.text()); assert.equal(s.m.size, 0);
  }
  const s = rig(); s.reply = () => { throw new TypeError('斷線'); }; await assert.rejects(s.get(), /斷線/); assert.equal(s.m.size, 0);
});

test('不能存資料的瀏覽器：每次都問伺服器，和以前一樣', async () => {
  for (const ls of [null, { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } }, { getItem: () => null, setItem() { throw new Error('quota'); } }]) {
    const s = rig(); s.f = cachedFetch({ ls, fetchImpl: s.fetchImpl, now: () => s.t });
    await s.get(); assert.deepEqual(await s.get(), { lessons: { [A]: [1, 0] } }); assert.equal(s.sent.length, 2);
  }
});

test('查人數途中，別的分頁送出了紀錄：舊的人數不能蓋掉新的', async () => {
  for (const warm of [false, true]) {
    const s = rig(); if (warm) { await s.get(); s.t += TTL; }
    let go; s.reply = (p, i) => (i.method === 'GET' ? new Promise(r => { go = () => r(Response.json({ lessons: { [A]: [1, 0] } })); }) : Response.json({ lessons: { [A]: [2, 0] } }));
    const slow = s.get(); await s.f('/api/stats', POST); go(); await slow;
    s.reply = () => Response.json({ lessons: { [A]: [2, 0] } }); const n = s.sent.length; assert.deepEqual(await s.get(), { lessons: { [A]: [2, 0] } }); assert.equal(s.sent.length, n + 1);
  }
});

test('排名不暫存；接上 createStats：換頁不重抓，自己剛上過的馬上看得到', async () => {
  const s = rig(); await s.f('/api/rank', GET); await s.f('/api/rank', GET); await s.f('/api/rank/finished', POST); assert.equal(s.sent.length, 3); assert.equal(s.m.size, 0);
  s.sent.length = 0; const page = () => createStats({ ls: s.ls, fetchImpl: s.f, now: () => s.t }), one = page(); one.agree(); await one.counts();
  s.reply = () => Response.json({ lessons: { [B]: [1, 0] } }); await one.mark(B, 's');
  assert.deepEqual(await page().counts(), { [A]: [1, 0], [B]: [1, 0] }); assert.deepEqual(s.sent.map(x => x[0]), ['GET', 'POST']);
});
