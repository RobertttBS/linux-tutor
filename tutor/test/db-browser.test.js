// 真的瀏覽器：存檔沒有回應時按「開始」要有說明，不能卡住；第一次載入就重新整理也一樣
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { browser, CHROME } = require('../../tools/shot');
const { build, serve } = require('../../tools/build-site');
const { startMock } = require('../mock/live');

const ID = '02-data-structures/01-intrusive-list', VIEW = { width: 1280, height: 900, theme: 'light' }, NAME = "'tutor-linux'";
const skip = !fs.existsSync(CHROME) && `找不到 Chrome（${CHROME}）`;
const wait = async (b, expr, what, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (await b.js(expr)) return; throw new Error(`等不到：${what}\n${await b.js(`document.querySelector('.tv')?.innerText.slice(-600)`)}`); };
const ERR = `/存檔沒有回應/.test(document.querySelector('.tv-body')?.textContent)`, QUESTION = `!!document.querySelector('.tv .tq-opt:not([disabled])')`, READY = `!!document.querySelector('.tv-open')`;
async function site(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-')), gemini = await startMock(), out = path.join(dir, 'dist');
  build({ out, site: { mock: true, gemini: { httpBase: gemini.httpBase, wsBase: gemini.wsBase } } }); const s = await serve(out);
  t.after(() => { s.closeAllConnections(); s.close(); gemini.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return `http://localhost:${s.address().port}/codestory/${ID}`;
}
const SETUP = `localStorage.setItem('tutor:tour','1');sessionStorage.setItem('tutor:key','fake-key-for-tests-0123456789');AudioContext.prototype.resume=async()=>{};`;
const press = b => b.js(`(()=>{const o=document.querySelector('.tv-open');if(o.offsetParent)o.click();document.querySelector('[data-do=start]').click()})()`);

test('網站版：存檔不回應時，按「開始」會說明原因，可以再按；舊課還在', { skip, timeout: 60000 }, async t => {
  const url = await site(t);
  await browser(async b => {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `${SETUP}{const f=IDBFactory.prototype.open;IDBFactory.prototype.open=function(...a){return sessionStorage.getItem('hang')?{}:f.apply(this,a)}}` });
    await b.open(url, VIEW); await wait(b, READY, '面板');
    const store = (mode, act) => b.js(`new Promise((ok,no)=>{const r=indexedDB.open(${NAME},1);r.onerror=()=>no(r.error);r.onsuccess=()=>{const t=r.result.transaction('lessons','${mode}'),q=t.objectStore('lessons').${act};t.oncomplete=()=>{r.result.close();ok(q.result)}}})`);
    await press(b); await wait(b, QUESTION, '題目'); await b.js(`document.querySelector('.tv .tq-opt:not([disabled])').click()`);
    let old; for (let i = 0; i < 100 && !(old = await store('readonly', `get('${ID}')`)); i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(old?.lesson.id, '有存檔');
    await b.js(`sessionStorage.setItem('hang','1')`); await b.open(url, VIEW); await wait(b, READY, '面板'); await press(b);
    await wait(b, ERR, '逾時說明'); assert.equal(await b.js(`document.querySelector('[data-do=start]').disabled`), false, '可以再按');
    await b.js(`sessionStorage.removeItem('hang')`);
    assert.equal((await store('readonly', `get('${ID}')`)).lesson.id, old.lesson.id, '舊課沒有被蓋掉');
    // 剛失敗時頁面自己會再讀一次，要等那次也放棄；讀者的做法就是再按一次
    await wait(b, `(()=>{const s=document.querySelector('[data-do=start]');if(${QUESTION})return true;if(!s.disabled)s.click();return false})()`, '恢復後的題目', 15000);
  });
});
test('網站版：第一次載入、存檔還在建立就重新整理，按「開始」一定有題目或說明', { skip, timeout: 120000 }, async t => {
  const url = await site(t), seen = { question: 0, message: 0 };
  await browser(async b => {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: SETUP });
    for (let i = 0; i < 20; i++) {
      await b.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb' });
      await b.open(url, VIEW); await b.open(url, VIEW); await wait(b, READY, '面板'); await press(b);
      await wait(b, `${QUESTION}||${ERR}`, `第 ${i + 1} 次`); seen[await b.js(ERR) ? 'message' : 'question']++;
    }
  });
  t.diagnostic(`20 次：${seen.question} 次有題目，${seen.message} 次有說明`);
});
