// 真的瀏覽器：動畫控制、圖上的標示、學習進度。Chrome 由 tools/shot.js 開和收，和截圖共用同時 6 個的上限
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const { loadPage, figParts, stepsShowing } = require('../lib/page');
const { browser, CHROME } = require('../../tools/shot');
const { makeBank, makeRepo, rig } = require('./fixture');

const ID = '02-data-structures/01-intrusive-list'; // 第 2 節〔4〕是 5 步的動畫
const FIG = loadPage(`codestory/${ID}.html`).sections[1].blocks[3].fig, FIGURE = `#fig-${FIG.id}`;
const VIEW = { width: 1280, height: 900, theme: 'light' };
const skip = !fs.existsSync(CHROME) && `找不到 Chrome（${CHROME}），可用環境變數 CHROME 指定`;
const ok = r => { assert.equal(r.code, 0, r.stderr); return r.stdout; };
const q = JSON.stringify;
const text = sel => `document.querySelector('${sel}').textContent`;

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
    await p.marks({ 1: '沒學過', 2: '沒學過', 3: '待複習', 4: '沒學過', 5: '沒學過' });
    await b.js(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'});window.old=1`);
    await p.click(`#q-${c2.id} .tq-out button`);
    await p.until(`document.activeElement?.closest('#q-${c1.id}')`, '焦點');
    await new Promise(x => setTimeout(x, 800));
    const box = await b.js(`(()=>{const r=document.querySelector('#q-${c1.id}').getBoundingClientRect();return [r.top,r.bottom]})()`);
    assert.ok(box[0] >= 56 && box[1] <= 844, `題目不在畫面上：${box}`);
    const now = (await (await fetch(`${r.base}/api/tutor/progress`)).json()).progress; // 本機服務存的也要清掉
    assert.equal(now[ID]?.[3], undefined);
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

// 公開網站的讀者走這條路：作答存在瀏覽器，沒有本機服務。用 file:// 開才不會改走 API
test('瀏覽器：答對、答錯、只對一題、探底題都能重新作答；清掉的不會回來', { skip, timeout: 60000 }, async t => {
  const path = require('path'), { pathToFileURL } = require('url'), { repo } = makeRepo(t, [ID], { pages: true });
  const { withBank } = require(path.join(repo, 'tutor', 'inject.js')), file = path.join(repo, 'codestory', `${ID}.html`), url = pathToFileURL(file).href;
  const bank = { id: ID, ...makeBank(ID) }; fs.writeFileSync(file, withBank(fs.readFileSync(file, 'utf8'), bank));
  const [c1, c2] = bank.sections[1].confirm, probe = bank.sections[1].probe, other = bank.sections[0].confirm[0];
  const bad = c => c.options.findIndex(o => !o.correct), good = c => c.options.findIndex(o => o.correct);
  await browser(async b => {
    const p = driver(b), pick = (x, i) => p.click(`#q-${x.id} .tq-opt[data-i="${i}"]`), redo = x => p.click(`#q-${x.id} .tq-redo`);
    const marks = (n2, n1 = '學過') => p.marks({ 1: n1, 2: n2, 3: '沒學過', 4: '沒學過', 5: '沒學過' });
    const answers = () => b.js(`Object.keys(JSON.parse(localStorage.getItem('tutor:${ID}'))).sort()`);
    const redos = () => b.js(`[...document.querySelectorAll('#s2 .tq.confirm .tq-redo')].filter(e=>e.offsetParent).length`);
    const cleared = async () => {
      assert.deepEqual(await b.js(`(()=>{const e=document.querySelector('#q-${c1.id}');return {on:e.querySelectorAll('[aria-pressed],.ok,.no,:disabled').length,out:e.querySelector('.tq-out').textContent,second:!!document.querySelector('#q-${c2.id}'),focus:document.activeElement.closest('.tq')?.id}})()`),
        { on: 0, out: '', second: false, focus: `q-${c1.id}` });
      await marks('沒學過');
    };
    await b.open(url, VIEW); await pick(other, good(other));

    await pick(c1, good(c1)); await marks('學過'); assert.equal(await redos(), 1); await redo(c1); await cleared(); // 答對
    await pick(c1, bad(c1)); assert.equal(await redos(), 1); await redo(c1); await cleared(); // 只答了一題，答錯
    await pick(c1, bad(c1)); await p.click(`#q-${c1.id} .tq-out button`); await redo(c1); await cleared(); // 第二題打開了還沒答
    for (const [f, name] of [[good, '學過'], [bad, '待複習']]) { // 對一題錯一題；兩題都錯
      await pick(c1, bad(c1)); await p.click(`#q-${c1.id} .tq-out button`); await pick(c2, f(c2)); await marks(name);
      await b.open(url, VIEW); await marks(name); assert.equal(await redos(), 1); // 重新整理後按鈕也在
      await redo(c2); await cleared();
    }
    await b.open(url, VIEW); await marks('沒學過'); assert.deepEqual(await answers(), [other.id], '別節的作答要留著');
    assert.equal(await b.js(`JSON.parse(localStorage.getItem('tutor:progress'))['${ID}'][2].s`), 'open', '要留下刪除標記');

    await pick(probe, 0); await pick(c1, good(c1)); await redo(probe); // 探底題只清自己，不動進度
    assert.deepEqual(await answers(), [c1.id, other.id].sort()); await marks('學過');
    assert.equal(await b.js(`document.querySelectorAll('#q-${probe.id} :disabled').length`), 0);

    await p.click('#s2 .tp [data-k="review"]'); await redo(c1); await marks('待複習'); // 自己標的留著

    await pick(c1, good(c1)); await b.js(`localStorage.removeItem('tutor:${ID}')`); // 別的分頁清掉了，這一頁再答一題不能帶回來
    await pick(probe, 0); assert.deepEqual(await answers(), [probe.id]);
  });
});
test('瀏覽器：公開頁的選擇題——跳脫、待複習、重新整理後還原、題目改過、清除', { skip, timeout: 60000 }, async t => {
  const path = require('path'), { pathToFileURL } = require('url');
  const { repo } = makeRepo(t, [ID], { pages: true });
  const { withBank } = require(path.join(repo, 'tutor', 'inject.js')), file = path.join(repo, 'codestory', `${ID}.html`), url = pathToFileURL(file).href;
  const write = change => { const bank = { id: ID, ...makeBank(ID) }; change(bank.sections); fs.writeFileSync(file, withBank(fs.readFileSync(file, 'utf8'), bank)); return bank.sections; };
  const odd = 'a < b && `list_head<T>` <img src=x onerror="window.pwned=1">', plain = odd.replace(/`/g, '');
  const edit = s => { s[1].probe.q = odd; s[1].probe.options[0].text = odd; s[1].probe.options[0].reply = odd; };
  const sections = write(edit), [c1, c2] = sections[1].confirm, probe = sections[1].probe;
  const bad = c => c.options.findIndex(o => !o.correct), good = c => c.options.findIndex(o => o.correct);
  await browser(async b => {
    const p = driver(b), pick = (x, i) => p.click(`#q-${x.id} .tq-opt[data-i="${i}"]`);
    const state = x => b.js(`(()=>{const e=document.querySelector('#q-${x.id}');return e&&{on:[...e.querySelectorAll('[aria-pressed=true]')].map(o=>+o.dataset.i),locked:[...e.querySelectorAll('.tq-opt')].every(o=>o.disabled),out:e.querySelector('.tq-out').textContent}})()`);
    const marks = n2 => p.marks({ 1: '沒學過', 2: n2, 3: '沒學過', 4: '沒學過', 5: '沒學過' });
    const fresh = { on: [], locked: false, out: '' };
    await b.open(url, VIEW);
    assert.equal(await b.js(`location.protocol`), 'file:');

    await t.test('題目、選項、回覆裡的 < & 原樣顯示，不會變成標籤', async () => {
      await pick(probe, 0);
      for (const s of ['.tq-q', '.tq-opt[data-i="0"] span:last-child', '.tq-fb p']) assert.equal(await b.js(`document.querySelector('#q-${probe.id} ${s}').textContent`), plain, s);
      assert.equal(await b.js(`document.querySelectorAll('#q-${probe.id} img').length`), 0);
      assert.equal(await b.js(`window.pwned`), undefined);
      assert.equal(await b.js(`document.querySelector('#q-${probe.id} .tq-q code').textContent`), 'list_head<T>');
    });

    await t.test('第一題答錯還不算，兩題都答錯標成待複習', async () => {
      await marks('沒學過');
      await pick(c1, bad(c1)); await marks('沒學過');
      await p.click(`#q-${c1.id} .tq-out button`); await pick(c2, bad(c2)); await marks('待複習');
      assert.match(await b.js(`document.querySelector('.tq-sum').textContent`), /0 \/ 5 節學過[\s\S]*待複習/);
    });

    await t.test('重新整理後，探底題和兩題確認題的作答都還在', async () => {
      const all = async () => [await state(probe), await state(c1), await state(c2)], before = await all();
      assert.deepEqual(before.map(x => x.on), [[0], [bad(c1)], [bad(c2)]]);
      await b.open(url, VIEW);
      assert.deepEqual(await all(), before); await marks('待複習');
    });

    await t.test('題目改過之後，舊的作答不套到新的選項；其他題和進度不受影響', async () => {
      write(s => { edit(s); s[1].confirm[0].options.reverse(); });
      await b.open(url, VIEW);
      assert.deepEqual(await state(c1), fresh); assert.equal(await state(c2), null);
      assert.deepEqual((await state(probe)).on, [0]); await marks('待複習');
      write(edit); await b.open(url, VIEW);
    });

    await t.test('只存數字的舊紀錄當成沒作答', async () => {
      await b.js(`localStorage.setItem('tutor:${ID}',JSON.stringify({'${probe.id}':0}))`);
      await b.open(url, VIEW); assert.deepEqual(await state(probe), fresh);
    });

    await t.test('清除要按兩次；清掉作答和題目標的進度，自己標的留著', async () => {
      await pick(probe, 0); await pick(c1, good(c1)); await marks('學過');
      await p.click('#s3 .tp [data-k="passed"]');
      await b.js('window.old=1');
      await p.click('.tq-sum button'); assert.equal((await state(c1)).locked, true, '第一次按還不能清');
      await p.click('.tq-sum button');
      await p.until(`!window.old&&document.readyState==='complete'&&document.querySelector('.tq-sum')`, '重新載入');
      await p.marks({ 1: '沒學過', 2: '沒學過', 3: '學過', 4: '沒學過', 5: '沒學過' });
      assert.deepEqual(await state(probe), fresh); assert.deepEqual(await state(c1), fresh);
    });
  });
});

test('瀏覽器：沒在上課的分頁到背景就放掉連線，回到前景再接', { skip, timeout: 60000 }, async t => {
  const r = await rig(t, [ID, '02-data-structures/02-hlist'], { pages: true });
  await browser(async b => {
    const p = driver(b), hide = v => b.js(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>${v}});document.dispatchEvent(new Event('visibilitychange'))`);
    const conns = `window.all.filter(e=>e.readyState!==2).length`, st = text('.tv-st');
    const open = async () => {
      await b.open(`${r.base}/codestory/${ID}.html?tutor=claude`, VIEW);
      await p.until(`document.querySelector('.tv-st')?.textContent==='上課中'`);
      // 記下之後開的連線；第一條在載入時就開了，先放掉再接回來
      await b.js(`window.all=[];const E=EventSource;window.EventSource=function(u){const e=new E(u);all.push(e);return e}`);
    };
    ok(await r.cli('start', '2-1')); await open();
    // 上課中：到背景也要保持連線
    await hide(true); ok(await r.cli('goto', '2')); await p.until(`/第 2 節/.test(document.querySelector('.tv-body').textContent)`, '背景的分頁仍收到換節');
    // 在背景時課堂移到另一回，這一堂就下課：放掉連線。之後的事件收不到，回前景才由重播補上
    ok(await r.cli('start', '2-2')); await p.is(st, '已結束');
    ok(await r.cli('start', '2-1')); await new Promise(x => setTimeout(x, 300)); assert.equal(await b.js(st), '已結束');
    await hide(false); await p.is(st, '上課中'); await p.is(conns, 1);
    // 下課後到背景：放掉；別回開課後回來，仍然看得到連結
    ok(await r.cli('end')); await p.is(st, '已結束'); await p.is(conns, 1);
    await hide(true); await p.is(conns, 0);
    ok(await r.cli('start', '2-2')); await hide(false);
    await p.until(`document.querySelector('.tv-else a')?.getAttribute('href').includes('02-hlist')`, '課堂在另一回的連結'); await p.is(conns, 1);
  });
});

test('瀏覽器：API key 版跳過一節後，舊的題目收掉不能再按', { skip, timeout: 60000 }, async t => {
  const { repo } = await rig(t, [ID], { pages: true });
  const path = require('path'), { createServer } = require(path.join(repo, 'tutor', 'server.js')), { startMock } = require('../mock/live');
  const mock = await startMock({ manual: true });
  const s = createServer({ key: 'mock-key', mock: true, model: 'm', lang: 'zh-Hant', voice: '', notesDir: path.join(repo, 'notes-out'), apiVersion: 'v1beta', httpBase: mock.httpBase, wsBase: mock.wsBase });
  await new Promise(x => s.listen(0, '127.0.0.1', x));
  t.after(() => { s.closeAllConnections(); s.close(); mock.close(); });
  await browser(async b => {
    const p = driver(b), card = `document.querySelector('.tv [data-qid="s1-probe"]')`;
    await b.open(`http://127.0.0.1:${s.address().port}/codestory/${ID}.html?tutor`, VIEW);
    await p.until(`document.querySelector('.tv [data-do="start"]')?.hidden===false`);
    await b.js(`AudioContext.prototype.resume=async()=>{}`);
    await p.click('.tv [data-do="start"]'); await p.until(`${text('.tv-st')}.startsWith('換你')`, '連上');
    mock.log.conns[0].call('show_question', { kind: 'probe' }); await p.until(card, '第 1 節的探底題');
    await b.js(`window.old=${card}`);
    await b.js(`(()=>{const i=document.querySelector('.tv-say input');i.value='跳過這一節';i.form.requestSubmit()})()`);
    mock.log.conns[0].call('next_section', { skip: true }); mock.log.conns[0].turn(); await p.until(`/第 2 節/.test(${text('.tv-body')})`, '第 2 節');
    assert.deepEqual(await b.js(`[old.querySelectorAll('.tq-opt:not([disabled])').length,old.querySelector('.tq-out').textContent]`), [0, '這題沒有作答，已經收掉。']);
  });
});

test('shot.js：Chrome 中途結束時要失敗，不能當成檢查通過', { skip, timeout: 60000 }, async () => {
  await assert.rejects(browser(async b => {
    await b.open('data:text/html,1', VIEW);
    const { execFileSync } = require('child_process');
    execFileSync('pkill', ['-9', '-f', '--', `user-data-dir=.*/lt-shot-${process.pid}-`]);
    await b.open('data:text/html,2', VIEW);
  }), /Chrome 中途結束/);
});

test('瀏覽器：Claude Code 版的作答寫回頁面；重播的不寫；沒有題目卡也算數', { skip, timeout: 60000 }, async t => {
  const r = await rig(t, [ID], { pages: true }), sec = makeBank(ID).sections[0], [c1] = sec.confirm;
  await browser(async b => {
    // 事件由測試送，才造得出「重播已經判定過的作答」
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.EventSource=class extends EventTarget{constructor(){super();window.__es=this}close(){}}` });
    const p = driver(b), saved = () => b.js(`JSON.parse(localStorage.getItem('tutor:${ID}')||'{}')`);
    const send = ev => b.js(`__es.dispatchEvent(new MessageEvent('message',{data:${q(q({ bank: ID, lesson: { id: 'x', section: { n: 1, title: sec.title }, records: [] }, ...ev }))}}))`);
    const graded = { question_id: c1.id, kind: 'confirm', choice: 'B', correct: false, why: '' };
    await b.open(`${r.base}/codestory/${ID}.html?tutor=claude`, VIEW); await p.until(`window.__es`, '面板');
    await send({ type: 'start' }); await p.until(`${text('.tv-st')}==='上課中'`);
    assert.deepEqual(await b.js(`[...document.querySelectorAll('.tv-ft button')].filter(e=>e.offsetParent).map(e=>e.textContent)`), ['結束並存筆記'], 'Claude 版直接看得到下課');
    await send({ type: 'answer', result: graded, replay: true }); assert.deepEqual(await saved(), {});
    await send({ type: 'answer', result: { ...graded, already_answered: true } }); assert.deepEqual(await saved(), {});
    await send({ type: 'answer', result: graded }); assert.equal((await saved())[c1.id].i, 1); assert.match((await saved())[c1.id].h, /^\w+$/);
    assert.equal(await b.js(`document.querySelector('#q-${c1.id} [aria-pressed=true]').dataset.i`), '1');
    assert.equal(await b.js(`localStorage.getItem('tutor:progress')`), null, '不標進度');
  });
});

test('瀏覽器：Claude Code 版往上看時，換節、標示和題目不搶捲軸；作答和開新的一堂課回到底部', { skip, timeout: 60000 }, async t => {
  const r = await rig(t, [ID], { pages: true }), secs = makeBank(ID).sections, probe = secs[1].probe;
  await browser(async b => {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.EventSource=class extends EventTarget{constructor(){super();window.__es=this}close(){}}` });
    const p = driver(b), wait = () => new Promise(x => setTimeout(x, 100)), at = () => b.js(`(()=>{const e=document.querySelector('.tv-body');return [e.scrollTop,e.scrollHeight-e.scrollTop-e.clientHeight<=1,!document.querySelector('.tv-latest').hidden]})()`);
    const send = (n, ev, id = 'x') => b.js(`__es.dispatchEvent(new MessageEvent('message',{data:${q(q({ bank: ID, lesson: { id, section: { n, title: secs[n - 1].title }, records: [] }, ...ev }))}}))`);
    const point = n => send(n, { type: 'tool', name: 'point_at', result: { targets: [{ type: 'p', text: '' }, { type: 'code', nth: 0 }] } });
    await b.open(`${r.base}/codestory/${ID}.html?tutor=claude`, { ...VIEW, height: 400 }); await p.until(`window.__es`, '面板');
    await send(1, { type: 'start' });
    for (let i = 0; i < 40; i++) await send(1 + i % 2, { type: 'tool', name: 'goto_section', result: { moved: true } });
    await wait(); assert.deepEqual((await at()).slice(1), [true, false], '預設跟隨');
    await b.js(`document.querySelector('.tv-body').scrollTop=60`); await wait();
    const still = async (what, act) => { await act(); await wait(); assert.deepEqual(await at(), [60, false, true], what); };
    await still('換節', () => send(1, { type: 'tool', name: 'goto_section', result: { moved: true } }));
    await still('標示按鈕', async () => { await point(1); assert.equal(await b.js(`document.querySelectorAll('.tv-jump').length`), 2); });
    await send(2, { type: 'tool', name: 'goto_section', result: { moved: true } });
    await still('題目', async () => { await send(2, { type: 'tool', name: 'show_question', result: { question_id: probe.id, kind: 'probe', question: probe.q, options: probe.options.map((o, i) => ({ key: 'ABC'[i], text: o.text })) } }); assert.equal(await b.js(`document.querySelectorAll('.tv .tq').length`), 1); });
    await p.click('.tv .tq-opt'); await wait(); assert.deepEqual((await at()).slice(1), [true, false], '作答');
    await b.js(`document.querySelector('.tv-body').scrollTop=60`); await wait();
    await send(1, { type: 'start' }, 'y'); await wait(); assert.deepEqual((await at()).slice(1), [true, false], '新的一堂課');
  });
});
