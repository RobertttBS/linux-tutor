// 瀏覽器存檔的逾時（static/db.mjs）：瀏覽器完全不回應時要說明原因，不能卡住，也不能當成沒有舊課
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDb } = require('../web/static/db.mjs');
const { createApi } = require('../web/static/api.mjs');
const { loadBank } = require('../lib/bank');
const { loadPage } = require('../lib/page');

const ID = '02-data-structures/01-intrusive-list', STUCK = { code: 'db-timeout', message: /存檔沒有回應。請重新整理/ };
/** 假的 IndexedDB。mode：ok、hang（打開不回應）、tx（交易不回應） */
function fake() {
  const s = { mode: 'ok', opens: [], data: new Map(), aborted: 0 };
  s.idb = () => ({ open() {
    const conn = { closed: false, close() { this.closed = true; }, transaction: () => {
      const tx = { abort() { s.aborted++; tx.onabort?.(); }, objectStore: () => ({ get: k => ({ result: s.data.get(k) }), put: v => { s.data.set(v.bank, v); return {}; } }) };
      if (s.mode !== 'tx') setImmediate(() => tx.oncomplete()); return tx;
    } };
    const r = { result: conn }; s.opens.push(r); if (s.mode !== 'hang') setImmediate(() => r.onsuccess()); return r;
  } });
  s.db = createDb({ idb: s.idb, wait: 40 });
  return s;
}

test('打開沒有回應：時限內失敗並說明；之後可以重試；太晚才打開的連線要關掉', async () => {
  const s = fake(); s.mode = 'hang';
  await assert.rejects(s.db.get('lessons', 'a'), STUCK);
  s.opens[0].onsuccess(); assert.equal(s.opens[0].result.closed, true);
  s.mode = 'ok'; await s.db.put('lessons', { bank: 'a' }); assert.deepEqual(await s.db.get('lessons', 'a'), { bank: 'a' });
  assert.equal(s.opens.length, 2, '成功後共用同一個連線');
});
test('交易沒有回應：取消這次讀寫、關掉連線，下次重新打開', async () => {
  const s = fake(); s.mode = 'tx'; await assert.rejects(s.db.get('lessons', 'a'), STUCK);
  assert.equal(s.aborted, 1); assert.equal(s.opens[0].result.closed, true);
  s.mode = 'ok'; assert.equal(await s.db.get('lessons', 'a'), undefined); assert.equal(s.opens.length, 2);
});
test('按「開始」時存檔沒有回應：說明原因、放開鎖，舊課不被蓋掉；不給存的瀏覽器照樣能上', async () => {
  const s = fake(), old = { bank: ID, mark: '舊課' }; s.data.set(ID, old); s.mode = 'hang'; let locked = 0;
  const progress = { status: () => 'open', set() {} }, opts = db => ({ cfg: {}, load: async id => ({ bank: loadBank(id), page: loadPage(`codestory/${id}.html`) }), db, progress, getKey: () => 'k', lock: async () => { locked++; return () => { locked--; }; } });
  const api = createApi(opts(s.db));
  for (const resume of [false, true]) await assert.rejects(api('start', { bank: ID, resume }), STUCK);
  assert.equal(s.data.get(ID), old); assert.equal(locked, 0);
  const no = async () => { throw new Error('denied'); };
  assert.equal((await createApi(opts({ get: no, put: no, del: no }))('start', { bank: ID })).section.n, 1);
});
