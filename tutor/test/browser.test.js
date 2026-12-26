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

// 圖要整張看得到；放不下時，至少步數和畫面的開頭要在可見範圍內
const FRAME = `(()=>{const f=document.querySelector('${FIGURE}').closest('figure'),box=e=>{const r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,h:r.height}},pn=document.querySelector('.tv');
  return{y:scrollY,top:64,bottom:innerWidth<900&&!pn.hidden?pn.getBoundingClientRect().top:innerHeight,fig:box(f),label:box(f.querySelector('.tv-step,.tv-hold')||f),stage:box(f.querySelector('.af-stage'))}})()`;
test('瀏覽器：標動畫時整張圖捲進畫面，同一張圖的兩處各有編號', { skip, timeout: 180000 }, async t => {
  const r = await rig(t, [ID], { pages: true });
  const settle = async b => { for (let last, same = 0; same < 4;) { const y = await b.js('scrollY'); same = y === last ? same + 1 : 0; last = y; await new Promise(x => setTimeout(x, 100)); } return b.js(FRAME); };
  const framed = (v, what) => {
    const see = JSON.stringify(v), room = v.bottom - v.top - 40;
    if (v.fig.h <= room) return assert.ok(v.fig.top >= v.top && v.fig.bottom <= v.bottom, `${what}：圖沒有整張露出 ${see}`);
    assert.ok(v.label.top >= v.top && v.label.bottom < v.bottom, `${what}：看不到步數 ${see}`);
    if (v.stage.bottom - v.label.top <= room) assert.ok(v.stage.bottom <= v.bottom, `${what}：畫面被切掉 ${see}`);
  };
  await browser(async b => {
    const p = driver(b);
    for (const width of [1280, 390]) await t.test(`寬 ${width}`, async () => {
      ok(await r.cli('start', '2-1', '2', '--new'));
      await b.open(`${r.base}/codestory/${ID}.html?tutor=claude`, { width, height: 844, theme: 'light' });
      await p.until(`document.querySelector('.tv-st')?.textContent==='上課中'`, '面板連上課堂');
      await settle(b);
      ok(await r.cli('point', '4:3')); await p.step(3);
      framed(await settle(b), 'point');
      await p.is(`document.querySelector('.tv-step').textContent`, '家教正在講第 3 步');
      // 圖只露出上面一截：再標一次也要捲
      await b.js(`window.scrollBy({top:document.querySelector('${FIGURE}').closest('figure').getBoundingClientRect().top-(innerWidth<900?300:560),behavior:'instant'})`);
      await p.is(`document.querySelector('.tv-back').hidden`, false, '圖被切掉時要有回去的按鈕');
      ok(await r.cli('point', '4:4')); await p.step(4);
      framed(await settle(b), '只露出一截');
      await p.is(`document.querySelector('.tv-back').hidden`, true);
      // 讀者自己操作後給按鈕；自己走到那一步，按鈕就收掉
      await p.click(`${FIGURE} .af-prev`); await p.step(3);
      for (let i = 0; !(await r.replay())[0] || !/停在第 3 步/.test(ok(await r.cli('status'))); i++) assert.ok(i < 20);
      ok(await r.cli('point', '4:5')); await p.is(`document.querySelectorAll('.tv-hold').length`, 1);
      await p.click(`${FIGURE} .af-next`); await p.step(4); await p.is(`document.querySelectorAll('.tv-hold').length`, 1);
      await p.click(`${FIGURE} .af-next`); await p.step(5); await p.is(`document.querySelectorAll('.tv-hold').length`, 0);
      await p.is(`document.querySelectorAll('.tv-step').length`, 1);
      // 同一張圖標兩處
      const [one, two] = figParts(FIG).filter(x => stepsShowing(FIG, [x]).includes(5)).slice(0, 2);
      ok(await r.cli('point', `4:${one.label}`, `4:${two.label}`));
      await p.is(`[...document.querySelectorAll('${FIGURE} .tv-num, figure .tv-num')].map(e=>e.textContent)`, ['1', '2']);
      const far = await b.js(`[...document.querySelectorAll('.tv-num')].map((n,i)=>{const e=document.querySelector('.tv-part[data-ref~="'+${q([one.ref, two.ref])}[i]+'"]').getBoundingClientRect(),r=n.getBoundingClientRect();return Math.hypot(Math.max(0,e.left-r.right,r.left-e.right),Math.max(0,e.top-r.bottom,r.top-e.bottom))})`);
      assert.deepEqual(await b.js(`[...document.querySelectorAll('.tv-num')].map(n=>{const r=n.getBoundingClientRect();return [...document.querySelectorAll('${FIGURE} svg .tv-part text')].some(e=>{const q=e.getBoundingClientRect();return q.left<r.right-3&&q.right>r.left+3&&q.top<r.bottom-3&&q.bottom>r.top+3})})`), [false, false], '編號蓋住字');
      assert.ok(far.every(d => d < 6), `編號離標示的部分太遠：${far}`);
      // 換步重畫之後，仍然找得到正在講的地方
      ok(await r.cli('point', `4:${one.label}`)); await settle(b); await p.click(`${FIGURE} .af-prev`); await p.step(4);
      await b.js(`window.scrollBy({top:3,behavior:'instant'})`); await settle(b); await p.is(`document.querySelector('.tv-back').hidden`, true, '圖還在畫面上，不該出現按鈕');
      ok(await r.cli('point', '1')); await p.is(`document.querySelectorAll('.tv-num,.tv-step').length`, 0);
      // 收起面板時出題：按鈕要說，打開後題目在眼前
      await p.click('.tv-x'); ok(await r.cli('ask', 'probe'));
      await p.is(`document.querySelector('.tv-open').textContent`, '● 有一題等你作答，打開面板');
      await p.click('.tv-open'); assert.ok(await b.js(`!!document.activeElement.querySelector('.tq-opt')&&!!document.activeElement.closest('.tv')&&document.activeElement.tabIndex===-1`), '焦點要在整題上：不能在下課按鈕，也不能在選項（連按 Enter 會送出）');
      const seen = what => p.until(`(()=>{const a=document.querySelector('.tv .tq:not([data-done]) .tq-q').getBoundingClientRect(),o=document.querySelector('.tv-body').getBoundingClientRect();return a.top>=o.top-1&&a.bottom<=o.bottom+1})()`, what);
      await seen('打開面板後看得到題目');
      ok(await r.cli('point', '1', '2', '3')); await seen('補標示後仍看得到題目');
      // 捲面板不算捲走正文
      await b.js(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'});document.querySelector('.tv-body').dispatchEvent(new WheelEvent('wheel',{bubbles:true}))`);
      ok(await r.cli('point', '1')); await settle(b); await p.is(`document.querySelector('.tv-back').hidden`, true, '應該自己捲過去');
      // 下課後，正文的題目放回來；重新整理也在
      const shown = `[...document.querySelectorAll('article .tq')].filter(e=>e.offsetParent).length>0`;
      assert.equal(await b.js(shown), false); ok(await r.cli('end')); await p.until(shown, '下課後正文的題目');
      await b.open(`${r.base}/codestory/${ID}.html?tutor=claude`, { width, height: 844, theme: 'light' });
      await p.until(`document.querySelector('.tv-st')?.textContent==='已結束'`); await p.until(shown, '重新整理後正文的題目');
    });
  });
});

test('瀏覽器：好幾個狀態的圖會切到看得到的那一個；窄螢幕會左右捲', { skip, timeout: 60000 }, async t => {
  const M = '11-slub/02-buddy';
  const { pageIds } = require('../lib/bank'), id = pageIds().find(x => x.startsWith('11-') && /\/02-/.test(x)) || M;
  const r = await rig(t, [id, ID], { pages: true });
  await browser(async b => {
    const p = driver(b), go = async (bank, section, ...points) => {
      const lesson = (await r.post('start', { bank, section, remote: true })).body.id;
      await b.open(`${r.base}/codestory/${bank}.html?tutor=claude`, { width: 390, height: 844, theme: 'light' });
      await p.until(`document.querySelector('.tv-st')?.textContent==='上課中'`);
      const { result } = (await r.post('tool', { id: lesson, name: 'point_at', args: { points } })).body; assert.equal(result.error, undefined);
    };
    const visible = `[...document.querySelectorAll('.tv-part')].some(e=>{const a=e.getBoundingClientRect();return a.width&&a.left>=0&&a.right<=innerWidth})`;
    await go(id, 2, { block: 5, part: 'order 4' }, { block: 5, part: 'order 6' });
    await p.until(`document.querySelectorAll('.tv-num:not([hidden])').length>0&&document.querySelectorAll('.tv-part').length>=2`, '切到看得到的狀態');
    await go(ID, 3, { block: 7, part: '後面的欄位' });
    await p.until(visible, '左右捲到標示的部分');
  });
});

test('瀏覽器：重做兩題後，題目在畫面上而且有焦點', { skip, timeout: 60000 }, async t => {
  const r = await rig(t, [ID], { pages: true }), bank = makeBank(ID), [c1, c2] = bank.sections[2].confirm;
  await browser(async b => {
    const p = driver(b), wrong = c => p.click(`#q-${c.id} .tq-opt[data-i="${c.options.findIndex(o => !o.correct)}"]`);
    await b.open(`${r.base}/codestory/${ID}.html`, { width: 390, height: 844, theme: 'light' });
    await wrong(c1); await p.click(`#q-${c1.id} .tq-out button`); await wrong(c2);
    await b.js(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'});window.old=1`);
    await p.click(`#q-${c2.id} .tq-out button`);
    await p.until(`!window.old&&document.readyState==='complete'&&document.activeElement?.closest('#q-${c1.id}')`, '焦點');
    await new Promise(x => setTimeout(x, 800));
    const box = await b.js(`(()=>{const r=document.querySelector('#q-${c1.id}').getBoundingClientRect();return [r.top,r.bottom]})()`);
    assert.ok(box[0] >= 56 && box[1] <= 844, `題目不在畫面上：${box}`);
  });
});

test('瀏覽器：示範版上課中服務重開，回到可以按「開始」的狀態', { skip, timeout: 60000 }, async t => {
  const { repo } = await rig(t, [ID], { pages: true });
  const path = require('path'), { createServer } = require(path.join(repo, 'tutor', 'server.js')), { startMock } = require('../mock/live');
  const mock = await startMock(); t.after(() => mock.close());
  const cfg = { key: 'mock-key', mock: true, model: 'm', lang: 'zh-Hant', voice: '', notesDir: path.join(repo, 'notes-out'), apiVersion: 'v1beta', httpBase: mock.httpBase, wsBase: mock.wsBase };
  const listen = async port => { const s = createServer(cfg); await new Promise(x => s.listen(port, '127.0.0.1', x)); return s; };
  let s = await listen(0); const { port } = s.address();
  t.after(() => { s.closeAllConnections(); s.close(); });
  await browser(async b => {
    const p = driver(b), shown = k => `document.querySelector('.tv [data-do="${k}"]').hidden===false`, start = async () => { await p.click('.tv [data-do="start"]'); await p.until(`document.querySelector('.tv .tq-opt:not([disabled])')`, '出題').catch(async e => { throw new Error(e.message + await b.js("document.querySelector('.tv').innerText")); }); };
    await b.open(`http://127.0.0.1:${port}/codestory/${ID}.html?tutor`, VIEW);
    await p.until(`document.querySelector('.tv')&&${shown('start')}`);
    await b.js(`AudioContext.prototype.resume=async()=>{}`); // 程式點的按鈕不算使用者手勢，瀏覽器不會放行聲音
    await start();
    assert.doesNotMatch(await b.js(`document.querySelector('.tv-st').textContent`), /我在聽/);
    s.closeAllConnections(); await new Promise(x => s.close(x));
    await p.click('.tv .tq-opt:not([disabled])');
    await p.until(`/連不上本機服務/.test(document.querySelector('.tv-body').textContent)`, '連不上的說明');
    s = await listen(port);
    await p.click('.tv .tq-opt:not([disabled])');
    await p.until(`/這堂課已經結束/.test(document.querySelector('.tv-body').textContent)`, '課堂不在的說明');
    await p.until(shown('start'), '開始按鈕');
    assert.deepEqual(await b.js(`['pause','resume','stop'].map(k=>document.querySelector('.tv [data-do="'+k+'"]').hidden)`), [true, true, true]);
    await start();
  });
});
