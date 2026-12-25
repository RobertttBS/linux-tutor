// 真的瀏覽器：動畫控制、圖上的標示、學習進度。Chrome 由 tools/shot.js 開和收，和截圖共用同時 6 個的上限
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const { loadPage, figParts, stepsShowing } = require('../lib/page');
const { browser, CHROME } = require('../../tools/shot');
const { makeBank, rig } = require('./fixture');

const ID = '02-data-structures/01-intrusive-list'; // 第 2 節〔4〕是 5 步的動畫
const FIG = loadPage(`codestory/${ID}.html`).sections[1].blocks[3].fig, FIGURE = `#fig-${FIG.id}`;
const VIEW = { width: 1280, height: 900, theme: 'light' };
const skip = !fs.existsSync(CHROME) && `找不到 Chrome（${CHROME}），可用環境變數 CHROME 指定`;
const ok = r => { assert.equal(r.code, 0, r.stderr); return r.stdout; };
const q = JSON.stringify;

/** 頁面上的操作；until 等到條件成立，等不到就連同最後的值一起報錯 */
function driver(b) {
  const until = async (expr, what) => {
    let v;
    for (let i = 0; i < 100; i++) { v = await b.js(expr); if (v) return v; await new Promise(r => setTimeout(r, 50)); }
    throw new Error(`等不到：${what || expr}`);
  };
  const is = async (expr, want, what) => {
    let v;
    for (let i = 0; i < 100; i++) { v = await b.js(expr); if (q(v) === q(want)) return; await new Promise(r => setTimeout(r, 50)); }
    assert.deepEqual(v, want, what);
  };
  return {
    until, is,
    click: sel => b.js(`(()=>{const e=document.querySelector(${q(sel)});if(!e)throw new Error('沒有 '+${q(sel)});e.click()})()`),
    step: (n, what) => is(`document.querySelector('${FIGURE} .af-count').textContent`, `${n} / ${FIG.steps.length}`, what),
    /** 每一節最後標的狀態 */
    marks: want => is(`Object.fromEntries([...document.querySelectorAll('section.sec')].map(s=>[s.id.slice(1),s.querySelector('.tp [aria-pressed=true]')?.textContent]))`, want, '頁面上的進度'),
  };
}

test('瀏覽器：動畫控制、標示和學習進度', { skip, timeout: 180000 }, async t => {
  assert.equal(FIG.type, 'anim');
  const r = await rig(t, [ID], { pages: true });
  const url = `${r.base}/codestory/${ID}.html`, bank = makeBank(ID);
  assert.ok((await (await fetch(url)).text()).includes('afApi'), '頁面還是舊的動畫播放器，請重新建置');
  const server = async () => (await (await fetch(`${r.base}/api/tutor/progress`)).json()).progress[ID] || {};
  const point = async (...a) => ok(await r.cli('point', ...a));

  await browser(async b => {
    const p = driver(b);
    ok(await r.cli('start', '2-1', '2'));
    const id = (await r.replay())[0].lesson.id;
    const tool = async (name, args = {}) => { const { result } = (await r.post('tool', { id, name, args })).body; assert.equal(result.error, undefined); return result; };
    const view = async () => (await r.post('view', { id })).body.reader_view;
    await b.open(`${url}?tutor=claude`, VIEW);
    await p.until(`document.querySelector('.tv-st')?.textContent==='上課中'`, '面板連上課堂');

    await t.test('家教把動畫停在指定的一步，再往後、往前', async () => {
      await p.step(1);
      await point('4:3'); await p.step(3);
      assert.equal(await b.js(`document.querySelector('${FIGURE} .af-cap-live').textContent`), FIG.steps[2].say);
      await point('4:+'); await p.step(4);
      await point('4:-'); await p.step(3);
      assert.equal(await view(), null, '家教換的步不能算成讀者操作的');
      assert.ok(await b.js(`document.querySelector('${FIGURE}').closest('figure').classList.contains('tv-now')`));
    });

    await t.test('範圍依旁白長度自動往後走，到指定的一步就停', async () => {
      // 旁白要唸好幾秒，測試裡把等待縮成 1/40，另外檢查原本要等多久
      await b.js(`(()=>{const real=window.setTimeout;window.waits=[];window.seen=[];window.setTimeout=(f,ms,...a)=>{if(ms>=3000){waits.push(ms);ms/=40}return real(f,ms,...a)};
        window.watch=new MutationObserver(()=>{const n=+document.querySelector('${FIGURE} .af-count').textContent.split(' ')[0];if(seen.at(-1)!==n)seen.push(n)});watch.observe(document.querySelector('${FIGURE} .af-count'),{childList:true,characterData:true,subtree:true})})()`);
      await point('4:1'); await p.step(1); await b.js('seen.length=0');
      await point('4:2-4'); await p.step(4);
      await new Promise(x => setTimeout(x, 400));
      assert.deepEqual(await b.js('seen'), [2, 3, 4]);
      assert.deepEqual(await b.js('waits'), [1, 2].map(i => Math.max(3000, 220 * FIG.steps[i].say.length)));
      await b.js('watch.disconnect()');
    });

    await t.test('範圍播到一半讀者自己操作，就不再自動往後', async () => {
      await b.js(`window.setTimeout=(f=>(g,ms,...a)=>f(g,ms>=3000?300:ms,...a))(window.setTimeout)`);
      await point('4:2-5'); await p.step(2);
      await p.click(`${FIGURE} .af-prev`);
      await new Promise(x => setTimeout(x, 1000));
      await p.step(1);
    });

    await t.test('標出動畫的某個部分，換步重畫之後還在，換別處就清掉', async () => {
      const ref = figParts(FIG).find(x => x.label === '新節點').ref, marked = `[...document.querySelectorAll('.tv-part')].map(e=>e.dataset.ref)`;
      await point('4:新節點'); await p.is(marked, [ref]);
      await b.js(`window.old=document.querySelector('.tv-part')`);
      await p.click(`${FIGURE} .af-next`); await p.step(2);
      await p.is(marked, [ref]);
      assert.equal(await b.js('old.isConnected'), false, '這一步沒有重畫，測不到要測的事');
      await point('1'); await p.is(marked, []);
      await p.click(`${FIGURE} .af-next`); await p.step(3); await p.is(marked, []);
    });

    await t.test('讀者自己按下一步後，家教不搶畫面，改給按鈕；按了才跳', async () => {
      await p.click(`${FIGURE} .af-next`); await p.step(4);
      for (let i = 0; q(await view()) !== q([{ block: 4, step: 4 }]); i++) { assert.ok(i < 100, '服務沒收到讀者停在哪一步'); await new Promise(x => setTimeout(x, 20)); }
      assert.match(await point('4:2'), /讀者正在自己操作〔4〕的動畫（停在第 4 步）/);
      await p.is(`[...document.querySelectorAll('.tv-hold')].map(e=>e.textContent)`, ['跳到家教講的第 2 步']);
      await p.step(4);
      await p.click('.tv-hold'); await p.step(2);
      assert.equal(await b.js(`document.querySelectorAll('.tv-hold').length`), 0);
      for (let i = 0; await view(); i++) { assert.ok(i < 100, '按了之後還算讀者停的'); await new Promise(x => setTimeout(x, 20)); }
      assert.doesNotMatch(await point('4:+'), /讀者正在/); await p.step(3);
    });

    await t.test('讀者按播放，播完之後服務不會一直當成播放中', async () => {
      await p.click(`${FIGURE} .af-play`);
      await p.is(`document.querySelector('${FIGURE} .af-play').textContent`, '暫停');
      await point('4:1'); await p.is(`document.querySelectorAll('.tv-hold').length`, 1);
      await p.step(5, '播放要能到最後');
      await p.is(`document.querySelector('${FIGURE} .af-play').textContent`, '重播');
      t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10001 });
      assert.equal((await tool('point_at', { block: 4, step: 1 })).target.held, undefined);
      t.mock.timers.reset();
    });

    await t.test('在面板作答：答對標成學過，兩題都答錯標成待複習', async () => {
      const take = async (n, right) => {
        for (const [kind, item] of [['probe', bank.sections[n - 1].probe], ...bank.sections[n - 1].confirm.slice(0, right ? 1 : 2).map(c => ['confirm', c])]) {
          await tool('show_question', { kind });
          await p.until(`document.querySelector('.tv [data-qid="${item.id}"]')`);
          const k = kind === 'probe' ? 0 : item.options.findIndex(o => !!o.correct === right);
          await p.click(`.tv [data-qid="${item.id}"] .tq-opt[data-k="${'ABCD'[k]}"]`);
          await p.until(`document.querySelector('.tv [data-qid="${item.id}"]').dataset.done&&document.querySelector('.tv [data-qid="${item.id}"] .tq-out').textContent`);
        }
      };
      await p.marks({ 1: '沒學過', 2: '沒學過', 3: '沒學過', 4: '沒學過', 5: '沒學過' });
      await take(2, true); await p.marks({ 1: '沒學過', 2: '學過', 3: '沒學過', 4: '沒學過', 5: '沒學過' });
      await tool('next_section'); await take(3, false);
      await p.marks({ 1: '沒學過', 2: '學過', 3: '待複習', 4: '沒學過', 5: '沒學過' });
    });

    await t.test('下課後頁面和 progress API 一致', async () => {
      ok(await r.cli('end'));
      await p.until(`document.querySelector('.tv-st').textContent==='已結束'`);
      assert.deepEqual(await server(), { 2: 'passed', 3: 'review' });
      await p.marks({ 1: '沒學過', 2: '學過', 3: '待複習', 4: '沒學過', 5: '沒學過' });
      assert.equal(r.notes().length, 1);
    });

    await t.test('自己手動改，重新整理後還在，也和 progress API 一致', async () => {
      const set = async (n, k, want) => { await p.click(`#s${n} .tp [data-k="${k}"]`); for (let i = 0; (await server())[n] !== want; i++) { assert.ok(i < 100, `第 ${n} 節沒有存到`); await new Promise(x => setTimeout(x, 20)); } };
      await set(3, 'passed', 'passed'); await set(2, 'open', undefined); await set(1, 'review', 'review');
      const want = { 1: '待複習', 2: '沒學過', 3: '學過', 4: '沒學過', 5: '沒學過' };
      await p.marks(want);
      await b.open(url, VIEW);
      await p.marks(want);
      assert.deepEqual(await server(), { 1: 'review', 3: 'passed' });
      assert.match(await b.js(`document.querySelector('.tq-sum').textContent`), /1 \/ 5 節學過/);
    });

    await t.test('不上課、直接在頁面做選擇題，也會標進度', async () => {
      const [c1] = bank.sections[4].confirm;
      await p.click(`#q-${c1.id} .tq-opt[data-i="${c1.options.findIndex(o => o.correct)}"]`);
      await p.marks({ 1: '待複習', 2: '沒學過', 3: '學過', 4: '沒學過', 5: '學過' });
      for (let i = 0; (await server())[5] !== 'passed'; i++) { assert.ok(i < 100); await new Promise(x => setTimeout(x, 20)); }
    });
  });
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter(d => d.startsWith(`lt-shot-${process.pid}-`)), [], '瀏覽器設定檔沒有清掉');
});

test('瀏覽器：每一種圖都標得到圖上的部分', { skip, timeout: 180000 }, async t => {
  // 每種圖挑一張。{ 回, 節, 編號 }
  const want = new Set(['flow', 'struct', 'memory', 'tree', 'timeline', 'table', 'chain', 'queue', 'svg', 'anim']), picks = [];
  const { pageIds } = require('../lib/bank');
  for (const id of pageIds()) loadPage(`codestory/${id}.html`).sections.forEach((s, i) => s.blocks.forEach((b, k) => { if (b.type === 'fig' && want.delete(b.fig.type)) picks.push({ id, n: i + 1, k: k + 1, f: b.fig }); }));
  assert.deepEqual([...want], [], '教材裡沒有這幾種圖');
  const r = await rig(t, [...new Set(picks.map(x => x.id))], { pages: true });
  await browser(async b => {
    const p = driver(b);
    for (const { id, n, k, f } of picks) await t.test(`${f.type}：${id} 第 ${n} 節〔${k}〕`, async () => {
      const lesson = (await r.post('start', { bank: id, section: n, remote: true })).body.id;
      const point = async a => { const { result } = (await r.post('tool', { id: lesson, name: 'point_at', args: { block: k, ...a } })).body; assert.equal(result.error, undefined); return result; };
      await b.open(`${r.base}/codestory/${id}.html?tutor=claude`, VIEW);
      await p.until(`document.querySelector('.tv-st')?.textContent==='上課中'`, '面板連上課堂');
      const parts = figParts(f);
      for (const part of parts.slice(0, 12)) {
        await point({ part: part.label, ...(f.type === 'anim' && { step: stepsShowing(f, [part])[0] }) });
        const hit = part.ref ? `[...document.querySelectorAll('#fig-${f.id} .tv-part, #fig-${f.id}.tv-part')].some(e=>(e.dataset.ref||'').split(/\\s+/).includes(${q(part.ref)}))`
          : part.text ? `[...document.querySelectorAll('#fig-${f.id} text.tv-part')].some(e=>e.textContent.replace(/\\s+/g,' ').trim()===${q(part.text)})`
            : `document.querySelectorAll('#fig-${f.id} tbody tr')[${part.row}].classList.contains('tv-part')`;
        await p.until(hit, `標出「${part.label}」`);
      }
      assert.ok(parts.length > 0);
    });
  });
});
