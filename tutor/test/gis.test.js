// Google 登入程式的載入：失敗要馬上知道，不能乾等。不連網、不開瀏覽器
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('../web/static/gis.mjs');

const ACCOUNTS = { oauth2: {}, id: {} };
function rig(wait) {
  const made = [], win = {}, doc = { createElement: () => { const s = { gone: false, remove() { this.gone = true; } }; made.push(s); return s; }, head: { append() {} } };
  return { made, win, load: createLoader({ src: 'https://gis.test/client', doc, win, wait }) };
}

test('兩個地方一起要，只載一次，拿到同一份', async () => {
  const r = rig(), a = r.load(), b = r.load(); assert.equal(r.made.length, 1); assert.equal(r.made[0].src, 'https://gis.test/client');
  r.win.google = { accounts: ACCOUNTS }; r.made[0].onload();
  assert.deepEqual([await a === ACCOUNTS, await b === ACCOUNTS, await r.load() === ACCOUNTS, r.made.length], [true, true, true, 1]);
});

test('被擋住：兩邊都馬上失敗，再叫一次會重新載入', async () => {
  const r = rig(), a = r.load(), b = r.load(); r.made[0].onerror();
  await assert.rejects(a, /載入不了 Google 登入/); await assert.rejects(b, /載入不了 Google 登入/); assert.equal(r.made[0].gone, true);
  const c = r.load(); assert.equal(r.made.length, 2); r.win.google = { accounts: ACCOUNTS }; r.made[1].onload(); assert.equal(await c, ACCOUNTS);
});

test('載入成功但內容是空的，也算失敗', async () => { const r = rig(), a = r.load(); r.made[0].onload(); await assert.rejects(a, /載入不了/); });

test('連線卡住：到時間就失敗；太晚才來的結果不影響下一次', async () => {
  const r = rig(20), a = r.load(), late = r.made[0].onerror; await assert.rejects(a, /載入不了/); assert.equal(r.made[0].onload, null);
  const b = r.load(); assert.equal(r.made.length, 2); late(); r.win.google = { accounts: ACCOUNTS }; r.made[1].onload(); assert.equal(await b, ACCOUNTS);
});

test('逾時之後才載完：下一次直接用，不再下載', async () => {
  const r = rig(20); await assert.rejects(r.load(), /載入不了/); r.win.google = { accounts: ACCOUNTS };
  assert.equal(await r.load(), ACCOUNTS); assert.equal(r.made.length, 1);
});
