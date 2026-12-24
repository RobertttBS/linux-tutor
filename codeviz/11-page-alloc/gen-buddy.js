'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const F = 'mm/page_alloc.c';
const H = 'mm/page_alloc.h';
const fs = require('fs');
const lines = f => fs.readFileSync('/Volumes/LinuxSrc/linux/' + f, 'utf8').split('\n');
const LF = lines(F), LH = lines(H);
const find = (L, t, from = 1) => { for (let i = from - 1; i < L.length; i++) if (L[i].includes(t)) return i + 1; throw new Error('no line ' + t); };
const start = {
  small: find(LF, 'struct page *__rmqueue_smallest(struct zone *zone, unsigned int order,') - 1,
  exp: find(LF, 'static inline unsigned int expand(struct zone *zone, struct page *page, int low,'),
  free: find(LF, 'static inline void __free_one_page(struct page *page,'),
  bud: find(LH, 'static inline bool page_is_buddy(struct page *page, struct page *buddy,'),
};

const T = trace({ kind: 'detail', title: 'buddy：一頁怎麼切出來，又怎麼併回去',
  gist: '切的時候一路砍半、放回後半；還的時候只看位址差一個位元的鄰居，空的就併。',
  variant: VARIANT, scale: '玩具大小：整個 zone 只有 16 頁、最高 order 4。真實上限是 order 10（1024 頁）。只有一種 migratetype。',
  notes: ['不含 per-CPU page list：真實的 order-0 配置通常先經過它（code-story 回 3）。', '不含 compaction 截取、guard page、pageblock 型別檢查。', '串列內的順序不重要：真實的 buddy_merge_likely() 可能把塊掛到尾端。'],
  up: { href: 'overview.html', label: '回總覽' } });
T.fn('small', { file: F, name: '__rmqueue_smallest()', start: start.small });
T.fn('exp', { file: F, name: 'expand()', start: start.exp });
T.fn('free', { file: F, name: '__free_one_page()', start: start.free });
T.fn('bud', { file: H, name: 'page_is_buddy()', start: start.bud });
const A = (k, t, L = LF) => [k, find(L, t, start[k]), t];
T.anchors({
  scan: A('small', 'page = get_page_from_free_area(area, migratetype);'),
  del: A('small', 'page_del_and_expand(zone, page, order, current_order,'),
  half: A('exp', 'size >>= 1;'),
  put: A('exp', '__add_to_free_list(&page[size], zone, high, migratetype, false);'),
  mark: A('exp', 'set_buddy_order(&page[size], high);'),
  find: A('free', 'buddy = find_buddy_page_pfn(page, pfn, order, &buddy_pfn);'),
  stop: A('free', 'goto done_merging;'),
  isb: A('bud', 'if (!page_is_guard(buddy) && !PageBuddy(buddy))', LH),
  ord: A('bud', 'if (buddy_order(buddy) != order)', LH),
  take: A('free', '__del_page_from_free_list(buddy, zone, order, buddy_mt);'),
  comb: A('free', 'combined_pfn = buddy_pfn & pfn;'),
  up: A('free', 'order++;'),
  done: A('free', 'set_buddy_order(page, order);'),
  add: A('free', '__add_to_free_list(page, zone, order, migratetype, to_tail);'),
});

const MAX = 4, N = 1 << MAX;
const area = Array.from({ length: MAX + 1 }, () => []);
const buddyOrder = new Map();           // head pfn -> order (PageBuddy)
const owner = Array(N).fill(null);      // pfn -> 'A' | 'B' | null
const addFree = (pfn, o) => { area[o].unshift(pfn); buddyOrder.set(pfn, o); };
const delFree = (pfn, o) => { area[o] = area[o].filter(x => x !== pfn); buddyOrder.delete(pfn); };
addFree(0, MAX);

T.panel({ id: 'map', type: 'diagram', title: '誰動了什麼', layout: require('./layout') });
T.panel({ id: 'mem', type: 'ds', title: '16 個 page frame' });
T.panel({ id: 'tbl', type: 'grid', title: 'free_area[]', wide: true, legend: '每列一個 order。格子是掛在上面的塊（寫開頭 pfn）。' });

function cells() {
  const c = [];
  for (let p = 0; p < N; p++) {
    let head = null;
    for (const [h, o] of buddyOrder) if (p >= h && p < h + (1 << o)) head = [h, o];
    if (owner[p]) c.push([owner[p], 'need']);
    else if (head) c.push(head[0] === p ? ['o' + head[1], 'good'] : ['·', 'good']);
    else c.push(['', 'moved']);
  }
  return c;
}
function snap(o = {}) {
  const c = cells();
  for (const p of o.hw || []) c[p] = [c[p][0], c[p][1] + ' hw'];
  for (const p of o.hr || []) c[p] = [c[p][0], c[p][1] + ' hr'];
  const ptrs = {};
  if (o.page != null) ptrs.page = o.page;
  if (o.buddy != null) ptrs.buddy = o.buddy;
  return {
    map: { active: o.active || [], focus: o.focus || [], values: {
      area: area.map((l, k) => l.length ? `o${k}:[${l}]` : '').filter(Boolean).join(' ') || '全空',
      page: [...buddyOrder].map(([h, k]) => `pfn ${h}=o${k}`).join('，') || '沒有 PageBuddy' } },
    mem: { items: [{ id: 'm', shape: 'array', label: 'pfn 0–15', cells: c, ptrs, index: true }] },
    tbl: { cols: ['塊 1', '塊 2', '塊 3'], rows: area.map((l, k) => ({ h: `order ${k}`, c: [0, 1, 2].map(i => l[i] == null ? null : [`pfn ${l[i]}`, k === o.row ? 'moved hw' : 'good']), z: `${1 << k} 頁` })) },
  };
}
const st = (a, simple, text, opt = {}, o = {}) => T.step(a, text, { simple, ...opt, P: snap(o) });

function alloc(order, who) {
  let cur = order;
  while (!area[cur].length) cur++;
  const page = area[cur][0];
  st('scan', `先找夠大又有貨的最小一層，這次是 ${1 << cur} 頁那層。`,
    `要 order ${order}。從 <code>free_area[${order}]</code> 往上找，第一個非空的是 <code>free_area[${cur}]</code>，上面是 pfn ${page}。`,
    { short: `${who} 找貨`, ask: `要 ${1 << order} 頁，配置器會從哪一個 order 拿？`, answer: `order ${cur}：order ${order} 到 ${cur - 1} 的串列都是空的（看下方 free_area 表）。` },
    { active: ['ca'], focus: ['area'], page, row: cur });
  delFree(page, cur);
  for (let k = 0; k < (1 << order); k++) owner[page + k] = who;
  st('del', '把那一塊從串列上拿下來，剩下的部分等下放回去。',
    `<code>page_del_and_expand()</code> 摘掉 order ${cur} 的塊，接著呼叫 <code>expand()</code>。開頭的 ${1 << order} 頁給 ${who}。`,
    { short: `${who} 摘下` }, { active: ['take'], focus: ['area'], page, row: cur, hw: Array.from({ length: 1 << order }, (_, i) => page + i) });
  let high = cur, size = 1 << cur;
  while (high > order) {
    high--; size >>= 1;
    if (who === 'A' && high === cur - 1)
      st('half', '每一輪把手上的塊砍成兩半。', `<code>high</code> 變 ${high}，<code>size</code> 變 ${size}。`, { short: '砍半' }, { active: ['take'], page });
    addFree(page + size, high);
    st('put', `後半的 ${size} 頁放回串列，前半繼續砍。`,
      `<code>&amp;page[${size}]</code>（pfn ${page + size}）掛到 <code>free_area[${high}]</code>，<code>set_buddy_order()</code> 記下 order ${high}。`,
      { short: `${who} 放回 o${high}`, deep: '<code>set_page_guard()</code> 在 <code>CONFIG_DEBUG_PAGEALLOC</code> 開啟且指定時，會把這一半改成守衛頁而不掛串列；這裡略過。', cite: [F, 'if (set_page_guard(zone, &page[size], high))'] },
      { active: ['take', 'mark'], focus: ['area', 'page'], page, row: high, hw: [page + size] });
  }
  return page;
}

function freeBlock(pfn, order, who) {
  for (let k = 0; k < (1 << order); k++) owner[pfn + k] = null;
  let o = order, p = pfn;
  st('find', `歸還時，先算出唯一能跟它合併的鄰居是誰。`,
    `${who} 還 pfn ${pfn}（order ${order}）。鄰居 = <code>pfn ^ (1 &lt;&lt; order)</code> = ${pfn ^ (1 << order)}。`,
    { short: `${who} 歸還`, cite: [H, 'return page_pfn ^ (1 << order);'] }, { active: ['cf', 'look'], focus: ['page'], page: pfn, buddy: pfn ^ (1 << order) });
  while (o < MAX) {
    const b = p ^ (1 << o);
    const isFreeHead = buddyOrder.has(b);
    const same = isFreeHead && buddyOrder.get(b) === o;
    if (!isFreeHead) {
      st('isb', '鄰居還在使用中，就停手，不能併。',
        `pfn ${b} 沒有 <code>PageBuddy</code>（${owner[b] ? '在 ' + owner[b] + ' 手上' : '不是一塊的開頭'}），<code>page_is_buddy()</code> 回 false。`,
        { short: `${who} 停在 o${o}`, ask: `buddy 是 pfn ${b}。現在能併嗎？`, answer: `不能。pfn ${b} 上面不是空閒的塊（看頁面圖）。` }, { active: ['look'], focus: ['page'], page: p, buddy: b, hr: [b] });
      break;
    }
    if (!same) {
      st('ord', '鄰居雖然是空的，但大小不同，也不能併。', `pfn ${b} 的 order 是 ${buddyOrder.get(b)}，不是 ${o}。`, { short: `${who} order 不同 o${o}` }, { active: ['look'], page: p, buddy: b, hr: [b] });
      break;
    }
    st('isb', '鄰居是空的而且一樣大，可以併。',
      `pfn ${b} 是 <code>PageBuddy</code>、order ${o}，<code>page_is_buddy()</code> 回 true。`,
      { short: `${who} 可併 o${o}` }, { active: ['look'], focus: ['page'], page: p, buddy: b, hr: [b] });
    delFree(b, o);
    st('take', '把鄰居從它的串列上拿下來。', `<code>__del_page_from_free_list()</code> 摘掉 pfn ${b}。`,
      { short: `${who} 摘鄰居 o${o}` }, { active: ['put'], focus: ['area'], page: p, buddy: b, row: o, hw: [b] });
    const comb = b & p;
    const old = p;
    p = comb; o++;
    st('comb', `兩塊合成一塊 ${1 << o} 頁，開頭取兩者中較小的位址。`,
      `<code>combined_pfn = ${b} &amp; ${old} = ${comb}</code>，<code>order</code> 變 ${o}，回到迴圈找下一層。`,
      { short: `${who} 升到 o${o}` }, { active: ['look'], page: p, hw: [p] });
  }
  addFree(p, o);
  st('add', `併到不能再併了，把結果掛回 ${1 << o} 頁那層。`,
    `<code>set_buddy_order(page, ${o})</code> 後 <code>__add_to_free_list()</code>：pfn ${p} 掛到 <code>free_area[${o}]</code>。`,
    { short: `${who} 掛回 o${o}` }, { active: ['put', 'look'], focus: ['area'], page: p, row: o, hw: [p] });
}

T.phase('① 切：要 1 頁');
const a = alloc(0, 'A');
T.phase('② 再要 1 頁');
const b = alloc(0, 'B');
T.phase('③ 還 A：鄰居忙著');
freeBlock(a, 0, 'A');
T.phase('④ 還 B：一路併回去');
freeBlock(b, 0, 'B');
if (area[MAX].length !== 1 || area.slice(0, MAX).some(l => l.length)) throw new Error('port did not merge back to one order-4 block');

T.emit(path.join(__dirname, 'buddy.html'));
