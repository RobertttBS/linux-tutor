'use strict';
const path = require('path');
const { trace, VARIANT, finder } = require('./project');
const F = 'kernel/time/timer.c';
const find = finder(F);
const s = {
  idx: find('static inline unsigned calc_index(unsigned long expires, unsigned lvl,'),
  calc: find('static int calc_wheel_index(unsigned long expires, unsigned long clk,'),
  enq: find('static void enqueue_timer(struct timer_base *base, struct timer_list *timer,'),
  det: find('static int detach_if_pending(struct timer_list *timer, struct timer_base *base,'),
  run: find('static inline void __run_timers(struct timer_base *base)'),
  col: find('static int collect_expired_timers(struct timer_base *base,'),
  rec: find('static void timer_recalc_next_expiry(struct timer_base *base)'),
  exp: find('static void expire_timers(struct timer_base *base, struct hlist_head *head)'),
};

const T = trace({ kind: 'detail', title: 'timer wheel：幾支 timer 落到哪一格、怎麼到期',
  gist: '越遠的放越粗的格子，時間到了整格拿出來，不往下搬。',
  variant: VARIANT, scale: '格數和公式是真實值（每層 64 格、HZ=250 共 9 層，只顯示用到的 0–3 層）。起點 clk=4096。',
  notes: ['一支 timer 對應一顆 CPU 的一個 base。', '時間直接跳到下一個到期點，相當於 idle CPU 睡過中間的 tick。', '不含遠端 CPU 代跑、callback 重新排入。'],
  up: { href: 'overview.html', label: '回總覽' } });
T.fn('idx', { file: F, name: 'calc_index()', start: s.idx });
T.fn('calc', { file: F, name: 'calc_wheel_index()', start: s.calc });
T.fn('enq', { file: F, name: 'enqueue_timer()', start: s.enq });
T.fn('det', { file: F, name: 'detach_if_pending()', start: s.det });
T.fn('run', { file: F, name: '__run_timers()', start: s.run });
T.fn('col', { file: F, name: 'collect_expired_timers()', start: s.col });
T.fn('rec', { file: F, name: 'timer_recalc_next_expiry()', start: s.rec });
T.fn('exp', { file: F, name: 'expire_timers()', start: s.exp });
const A = (fn, t) => [fn, find(t, s[fn]), t];
T.anchors({
  l0: A('calc', 'if (delta < LVL_START(1)) {'),
  l1: A('calc', 'idx = calc_index(expires, 1, bucket_expiry);'),
  l2: A('calc', 'idx = calc_index(expires, 2, bucket_expiry);'),
  l3: A('calc', 'idx = calc_index(expires, 3, bucket_expiry);'),
  up: A('idx', 'expires = (expires >> LVL_SHIFT(lvl)) + 1;'),
  add: A('enq', 'hlist_add_head(&timer->entry, base->vectors + idx);'),
  del: A('det', '__clear_bit(idx, base->pending_map);'),
  tk: A('col', 'unsigned long clk = base->clk = base->next_expiry;'),
  brk: A('col', 'if (clk & LVL_CLK_MASK)'),
  move: A('col', 'hlist_move_list(vec, heads++);'),
  inc: A('run', 'base->clk++;'),
  next: A('rec', 'WRITE_ONCE(base->next_expiry, next);'),
  call: A('exp', 'call_timer_fn(timer, fn, baseclk);'),
  brk2: A('rec', 'if (pos <= ((LVL_CLK_DIV - lvl_clk) & LVL_CLK_MASK))'),
});

// ---- port of the wheel (levels 0..8) ----
const BITS = 6, SIZE = 64, MASK = 63, DEPTH = 9, SHIFT = l => l * 3, CLK_MASK = 7, MAXD = 0x3fffffff;
const START = n => 63 * 2 ** ((n - 1) * 3);
const base = { clk: 4096, next: 4096 + MAXD, vec: new Map(), bits: new Set() };
const timers = {};
function calcIndex(expires, lvl) {
  const e = (expires >> SHIFT(lvl)) + 1;
  return { idx: lvl * SIZE + (e & MASK), bexp: e * 2 ** SHIFT(lvl), lvl };
}
function calcWheel(expires, clk) {
  const delta = expires - clk;
  for (let l = 0; l < 8; l++) if (delta < START(l + 1)) return calcIndex(expires, l);
  throw new Error('out of toy range');
}

T.panel({ id: 'map', type: 'diagram', title: '誰動了什麼', layout: require('./layout') });
T.panel({ id: 'lv', type: 'ds', title: '有東西的格子（其餘 500 多格是空的）' });
T.panel({ id: 'tm', type: 'grid', title: '每支 timer', wide: true, legend: '單位是 jiffies。格號含層的偏移：第 n 層從 n×64 開始。' });
T.panel({ id: 'vars', type: 'kv', title: 'timer_base' });

let jiffies = 4096;
function snap(o = {}) {
  const items = [0, 1, 2, 3].map(l => {
    const occ = [...base.vec].filter(([i, v]) => Math.floor(i / SIZE) === l && v.length).sort((a, b) => a[0] - b[0]);
    return { id: 'l' + l, shape: 'array', label: `第 ${l} 層（一格 ${8 ** l} jiffies）`, index: occ.length ? occ.map(([i]) => '#' + i) : ['—'],
      cells: occ.length ? occ.map(([i, v]) => [v.join(' '), i === o.hot ? 'good hw' : 'good']) : [['空', 'moved']] };
  });
  return {
    map: { active: o.active || [], focus: o.focus || [], label: o.label || {}, values: { wheel: `set bits: [${[...base.bits].sort((a, b) => a - b)}]`, cb: o.cb || '' } },
    lv: { items },
    tm: { cols: ['delta', '層', '格號', '格的到期點', '狀態'], rows: Object.values(timers).map(t => ({ h: t.name,
      c: [[String(t.delta)], [String(t.lvl)], [String(t.idx)], [String(t.bexp)], [t.state, t.state === '已執行' ? 'good' : t.name === o.who ? 'moved hw' : '']], z: `expires=${t.expires}` })) },
    vars: { jiffies, 'base->clk': base.clk, 'base->next_expiry': base.next >= base.clk + MAXD ? '（沒有）' : base.next },
  };
}
const st = (a, simple, text, opt = {}, o = {}) => T.step(a, text, { simple, ...opt, P: snap(o) });

function add(name, delta) {
  const expires = jiffies + delta;
  const { idx, bexp, lvl } = calcWheel(expires, base.clk);
  timers[name] = { name, delta, expires, idx, bexp, lvl, state: '算好格號' };
  st('l' + lvl, name === 'A' ? '看它離現在多遠，決定放哪一層。' : `離現在 ${delta} 格時間，放第 ${lvl} 層。`,
    `${name}：<code>delta = ${delta}</code>，落在第 ${lvl} 層。格號 <code>${idx}</code>，格的到期點 ${bexp}。`,
    { short: `排 ${name}`, ...(name === 'C' ? { ask: 'delta 63 只比 B 多 1。它還會在第 0 層嗎？', answer: '不會。第 0 層只收 delta &lt; 63（<code>LVL_START(1)</code>）。看上一步 B 的層和這一步 C 的層。' } : {}), deep: `<code>calc_index()</code>：<code>((${expires} &gt;&gt; ${SHIFT(lvl)}) + 1) &amp; 63 = ${idx % SIZE}</code>，加上層偏移 ${lvl * SIZE}。那個 <code>+1</code> 讓到期點一定不早於 <code>expires</code>。`, cite: [F, '*bucket_expiry = expires << LVL_SHIFT(lvl);'] },
    { active: ['add'], focus: ['idx'], who: name });
  if (!base.vec.has(idx)) base.vec.set(idx, []);
  base.vec.get(idx).unshift(name); base.bits.add(idx); timers[name].state = 'pending';
  const first = bexp < base.next;
  if (first) base.next = bexp;
  st('add', '掛進那一格的串列，格子的位元設起來。',
    `<code>hlist_add_head()</code> 加 <code>__set_bit(${idx})</code>。${first ? `它比目前的最早者早，<code>next_expiry</code> 改成 ${bexp}。` : '它不是最早的，<code>next_expiry</code> 不動。'}`,
    { short: `掛 ${name}` }, { active: ['put'], focus: ['wheel'], who: name, hot: idx });
}

T.phase('① 排入五支');
add('A', 10); add('B', 62); add('C', 63); add('D', 504); add('E', 4100);

T.phase('② 取消一支');
{
  const t = timers.B;
  base.vec.set(t.idx, base.vec.get(t.idx).filter(x => x !== 'B')); base.bits.delete(t.idx); t.state = '已取消';
  st('del', '取消就是從串列拿掉；格子空了才清位元。',
    `<code>timer_delete()</code> B：<code>hlist</code> 摘除是 O(1)。它是第 ${t.idx} 格唯一的一支，所以清 bit 並設 <code>next_expiry_recalc</code>。這裡 <code>next_expiry</code> 是 A 的，數值不受影響。`,
    { short: '取消 B', cite: [F, 'base->next_expiry_recalc = true;'] }, { focus: ['wheel'], who: 'B' });
}

function nextPending(offset, clk) {
  for (let k = 0; k < SIZE; k++) if (base.bits.has(offset + ((clk + k) & MASK))) return k;
  return -1;
}
function recalc() {
  let next = base.clk + MAXD, clk = base.clk;
  for (let lvl = 0, off = 0; lvl < DEPTH; lvl++, off += SIZE) {
    const pos = nextPending(off, clk & MASK), lc = clk & CLK_MASK;
    if (pos >= 0) {
      const tmp = (clk + pos) * 2 ** SHIFT(lvl);
      if (tmp < next) next = tmp;
      if (pos <= ((8 - lc) & CLK_MASK)) break;
    }
    const adj = lc ? 1 : 0;
    clk >>= 3; clk += adj;
  }
  base.next = next;
}

const fired = [];
while (base.bits.size) {
  jiffies = base.next;
  const at = base.next;
  T.phase(`③ 到期：jiffies = ${at}`);
  let clk = base.clk = base.next;
  st('tk', '時間走到最早的那個到期點。',
    `<code>clk = base->clk = next_expiry = ${at}</code>。<code>clk &amp; 63 = ${at & MASK}</code>，從第 0 層看起。`,
    { short: `收集 ${at}` }, { active: ['raise'], focus: ['run'] });
  const heads = [];
  let seen = 0;
  for (let i = 0; i < DEPTH; i++) {
    const idx = (clk & MASK) + i * SIZE;
    seen = i;
    if (base.bits.has(idx)) {
      base.bits.delete(idx);
      const list = base.vec.get(idx); base.vec.set(idx, []); heads.push(list);
      for (const n of list) timers[n].state = '已摘下';
      st('move', '整格一次拿走，只改兩個指標。',
        `第 ${i} 層看格 ${idx}：bit 是 1，清掉，<code>hlist_move_list()</code> 把 ${list.join('、')} 搬到暫存串列。`,
        { short: `摘第${i}層 ${at}` }, { active: ['take'], focus: ['wheel'], who: list[0] });
    }
    if (clk & CLK_MASK) break;
    clk >>= 3;
  }
  st('brk', `這次看了第 0 到第 ${seen} 層。`,
    seen === 0 ? `<code>clk &amp; 7 = ${at & 7}</code> 不是 0：上層的格子這時不可能到期，迴圈結束。` : `${at} 是 ${8 ** seen} 的倍數，所以一路看到第 ${seen} 層，其中 <code>clk &amp; 7</code> 第一次非 0 才停。`,
    { short: `看到第${seen}層 ${at}` }, { focus: ['run'] });
  if (!heads.length) throw new Error('nothing expired at ' + at);
  base.clk++;
  recalc();
  st('next', '先找出下一個到期點，再來做事。',
    `<code>base->clk++</code> 成為 ${base.clk}，再掃 bitmap：下一個到期點是 ${base.bits.size ? base.next : '（沒有 timer 了）'}。`,
    { short: `下一個 ${at}`, cite: [F, 'jiffies to avoid endless requeuing to current jiffies.'] }, { active: ['take'], label: { take: '重算到期點' }, focus: ['wheel'] });
  while (heads.length) {
    for (const n of heads.pop()) {
      timers[n].state = '已執行'; fired.push([n, jiffies - 4096]);
      st('call', `${n} 的工作開始做。`,
        `${n} 在 jiffies ${jiffies} 執行：要求 ${timers[n].expires}，晚了 ${jiffies - timers[n].expires}。`,
        { short: `執行 ${n}`, ...(n === 'E' ? { ask: 'E 要求 4100 之後。它實際晚多少？', answer: `晚 ${jiffies - timers[n].expires}：第 3 層一格是 512 jiffies，到期點是格界 ${timers[n].bexp}（看表）。` } : {}) },
        { active: ['fire'], focus: ['cb'], who: n, cb: `${n}(timer)` });
    }
  }
}
const got = JSON.stringify(fired);
if (got !== JSON.stringify([['A', 11], ['C', 64], ['D', 512], ['E', 4608]])) throw new Error('unexpected firing ' + got);
T.emit(path.join(__dirname, 'wheel.html'));
