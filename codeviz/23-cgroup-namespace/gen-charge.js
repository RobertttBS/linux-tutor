'use strict';
// 把 try_charge_memcg() 的控制流程移植過來執行。回收能收幾頁、victim 釋放幾頁是虛構的模型。
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: '一次記帳超過 memory.max：回收、重試、memcg OOM',
  gist: '帳記不進去時，先想辦法騰出空間，全部試完才在這一組裡挑一個行程終止。',
  lanes: ['記帳的行程', '回收與 OOM'], variant: VARIANT,
  scale: '玩具數值：memory.max=8 頁、一次預支 4 頁（實際是 64）。每次只要 1 頁。',
  model: '回收收到幾頁、drain 拿回幾頁、victim 退出時歸還幾頁，是依 mm/memcontrol.c 的回傳約定虛構的輸入；流程分支是移植的。',
  notes: ['只畫可以睡眠的一般配置（GFP_KERNEL，可盡力重試）。GFP_ATOMIC、__GFP_NOFAIL、PF_MEMALLOC 的分支不執行。', '不畫 memsw、swap 與 memory.high 的處理。', '假設 victim 在下一次重試前已經把頁還回來；真實情況可能要多繞幾圈。'],
  up: { href: 'overview.html', label: '回總覽' } });
const M = 'mm/memcontrol.c';
code(T, {
  try: [M, 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', 'try_charge_memcg()'],
  stock: [M, 'static bool consume_stock(struct mem_cgroup *memcg, unsigned int nr_pages)', 'consume_stock()'],
  pc: ['mm/page_counter.c', 'bool page_counter_try_charge(struct page_counter *counter,', 'page_counter_try_charge()'],
  oom: [M, 'static bool mem_cgroup_oom(struct mem_cgroup *memcg, gfp_t mask, int order)', 'mem_cgroup_oom()'],
}, {
  consume: ['try', 'if (consume_stock(memcg, nr_pages))'],
  hit: ['stock', 'stock_pages -= nr_pages;'],
  charge: ['pc', 'new = atomic_long_add_return(nr_pages, &c->usage);'],
  over: ['pc', 'atomic_long_sub(nr_pages, &c->usage);'],
  refill: ['try', 'refill_stock(memcg, batch - nr_pages);'],
  small: ['try', 'batch = nr_pages;', 'if (batch > nr_pages) {'],
  event: ['try', '__memcg_memory_event(mem_over_limit, MEMCG_MAX, allow_spinning);'],
  reclaim: ['try', 'nr_reclaimed = try_to_free_mem_cgroup_pages(mem_over_limit, nr_pages,'],
  margin: ['try', 'if (mem_cgroup_margin(mem_over_limit) >= nr_pages)'],
  drain: ['try', 'drain_all_stock(mem_over_limit);'],
  some: ['try', 'if (nr_reclaimed && nr_pages <= (1 << PAGE_ALLOC_COSTLY_ORDER))'],
  retries: ['try', 'if (nr_retries--)'],
  callOom: ['try', 'if (mem_cgroup_oom(mem_over_limit, gfp_mask,'],
  oomRun: ['oom', 'ret = mem_cgroup_out_of_memory(memcg, mask, order);'],
  reset: ['try', 'nr_retries = MAX_RECLAIM_RETRIES;', 'passed_oom = true;'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰記帳、帳在哪', layout: require('./layout') });
T.panel({ id: 'cnt', type: 'grid', title: '計數（頁）', wide: true });
T.panel({ id: 'vars', type: 'kv', title: 'try_charge_memcg 的區域變數' });

// ---- 狀態與移植的邏輯 ----
const BATCH = 4;
const S = { cg: { usage: 0, max: 8 }, top: { usage: 0, max: 100 }, stock: 0, other: 0, file: 0, anonA: 0, anonB: 0, events: { max: 0, oom: 0, oom_kill: 0 } };
let L = { batch: '—', nr_retries: '—', drained: '—', passed_oom: '—', nr_reclaimed: '—' };
function snap(active = [], focus = [], hl = {}) {
  const c = (v, k) => [String(v), (k === 'usage' && v >= 8 ? 'bad' : 'home') + (hl[k] ? ' hw' : '')];
  return {
    map: { active, focus, values: { task: `A 已用 ${S.anonA} 頁`, try: L.batch === '—' ? '—' : `batch=${L.batch}`,
      stock: `${S.stock} 頁（別的 CPU：${S.other}）`, cg: `usage ${S.cg.usage} / max ${S.cg.max}`, top: `usage ${S.top.usage}`,
      rc: `可回收的檔案頁 ${S.file}`, oom: `oom=${S.events.oom}`, victim: S.anonB ? `匿名頁 ${S.anonB}` : S.events.oom_kill ? '（已結束）' : '—' } },
    cnt: { cols: ['子 usage', '子 max', '父 usage', '本 CPU stock', '別 CPU stock', 'max 事件'],
      rows: [{ h: '值', c: [c(S.cg.usage, 'usage'), c(S.cg.max), c(S.top.usage, 'top'), c(S.stock, 'stock'), c(S.other, 'other'), c(S.events.max, 'ev')] }] },
    vars: Object.assign({}, L),
  };
}
const st = (a, short, simple, text, o = {}) => T.step(a, text, { exec: o.exec || 'run', lane: o.lane || 0, short, simple, P: snap(o.active, o.focus, o.hl), ask: o.ask, answer: o.answer, deep: o.deep, cite: o.cite });

function tryCharge(tag, script) {
  L = { batch: BATCH, nr_retries: 16, drained: 'false', passed_oom: 'false', nr_reclaimed: '—' };
  let loops = 0;
  for (;;) {                                          // retry:
    const quiet = tag !== 'OOM' ? false : loops > 0;
    if (S.stock >= 1) {
      S.stock -= 1;
      st('hit', tag + '：stock', '手上還有預支的額度，直接扣，不碰全域計數。', `<code>consume_stock()</code> 命中，本 CPU 剩 ${S.stock} 頁。不改任何 <code>page_counter</code>。`, { active: ['take'], focus: ['stock'], hl: { stock: 1 } });
      return;
    }
    const n = L.batch;
    if (S.cg.usage + n <= S.cg.max && S.top.usage + n <= S.top.max) {
      S.cg.usage += n; S.top.usage += n;
      st('charge', tag + '：記帳', '帳記得進去，從自己這層一路加到最上層。', `<code>page_counter_try_charge()</code> 加 ${n} 頁：子層 <code>usage=${S.cg.usage}</code>，父層 <code>usage=${S.top.usage}</code>。`, { active: ['add', 'up'], focus: ['cg', 'top'], hl: { usage: 1, top: 1 } });
      if (n > 1) { S.stock += n - 1; st('refill', tag + '：預支', '多記的部分先留在手邊，下次直接用。', `<code>refill_stock()</code>：多記的 ${n - 1} 頁放進本 CPU 的 stock。`, { active: ['take'], focus: ['stock'], hl: { stock: 1 } }); }
      return;
    }
    if (!quiet) st('over', tag + '：超限', '加上去就超過上限，立刻退回。', `子層 <code>usage=${S.cg.usage}</code> 再加 ${n} 會超過 <code>max=${S.cg.max}</code>：加完馬上減回去，<code>mem_over_limit</code> 是這一層。`, { focus: ['cg'], hl: { usage: 1 } });
    if (L.batch > 1) {
      L.batch = 1;
      st('small', tag + '：縮小', '先別預支，只要真正需要的那一頁再試。', '<code>batch</code> 大於實際需求，改成 1 頁，跳回 <code>retry</code>。', { focus: ['try'] });
      continue;
    }
    S.events.max++;
    if (!quiet) st('event', tag + '：事件', '記一筆「撞到上限」。', `<code>MEMCG_MAX</code> 事件，<code>memory.events</code> 的 <code>max</code> 變成 ${S.events.max}。`, { focus: ['cg'], hl: { ev: 1 } });
    const got = Math.min(S.file, 2);
    S.file -= got; S.cg.usage -= got; S.top.usage -= got; L.nr_reclaimed = got;
    if (!quiet) st('reclaim', tag + '：回收', '只在這一組裡找可以丟的頁。', `<code>try_to_free_mem_cgroup_pages()</code> 針對 <code>mem_over_limit</code> 回收，這次拿回 ${got} 頁。`, { exec: 'model', lane: 1, active: ['reclaim'], focus: ['rc', 'cg'], hl: { usage: got ? 1 : 0 } });
    const margin = S.cg.max - S.cg.usage;
    if (!quiet) st('margin', tag + '：有空位?', '看看現在塞不塞得下。', `<code>mem_cgroup_margin()</code> 是 ${margin}。${margin >= 1 ? '夠了，跳回 <code>retry</code>。' : '不夠。'}`, { focus: ['cg'], ask: tag === '收得掉' ? '回收拿回 2 頁之後，這次記帳會成功還是進 OOM？' : undefined, answer: tag === '收得掉' ? `成功。<code>margin</code> 是 ${margin}，不小於需要的 1 頁，回到 <code>retry</code> 就記得進去。` : undefined });
    if (margin >= 1) continue;
    if (L.drained === 'false') {
      const back = S.other; S.other = 0; S.cg.usage -= back; S.top.usage -= back; L.drained = 'true';
      st('drain', tag + '：drain', '把各 CPU 預支沒用完的額度要回來。', `<code>drain_all_stock()</code> 拿回 ${back} 頁，<code>drained=true</code>，跳回 <code>retry</code>。`, { lane: 1, focus: ['cg', 'stock'], hl: { usage: back ? 1 : 0, other: 1 } });
      continue;
    }
    if (L.nr_reclaimed > 0) { st('some', tag + '：再試', '剛剛有收到東西，不扣次數再試一次。', '<code>nr_reclaimed</code> 不是 0，直接重試。'); continue; }
    if (L.nr_retries > 0) {
      L.nr_retries--; loops++;
      if (loops === 1) st('retries', tag + '：扣次數', '什麼都沒收到，扣一次重試額度再來。', `<code>nr_retries</code> 剩 ${L.nr_retries}。之後同樣的一圈（超限、回收 0 頁、沒有空位）一直重複到歸零。`, { focus: ['try'], deep: '<code>MAX_RECLAIM_RETRIES</code> 是 16。本頁中間 15 圈不逐步顯示，但移植的迴圈有實際執行。', cite: ['mm/internal.h', '#define MAX_RECLAIM_RETRIES 16'] });
      continue;
    }
    S.events.oom++;
    st('callOom', tag + '：放棄回收', '重試額度用完，改請 OOM 處理。', `<code>nr_retries</code> 歸零，呼叫 <code>mem_cgroup_oom()</code>。此時 <code>max</code> 事件累積到 ${S.events.max}。`, { active: ['ask'], focus: ['oom'],
      ask: '接下來 OOM killer 會從整台機器挑行程嗎？', answer: `不會。傳進去的是 <code>mem_over_limit</code>，只掃這個 cgroup 子樹；圖上的父層和組外行程都不在範圍內。` });
    const freed = S.anonB; S.cg.usage -= freed; S.top.usage -= freed; S.anonB = 0; S.events.oom_kill++;
    st('oomRun', tag + '：終止', '在這一組裡挑最大的那個終止，它的頁還回來。', `victim 是組內占用最多的 B。B 退出後歸還 ${freed} 頁，子層 <code>usage=${S.cg.usage}</code>。`, { exec: 'model', lane: 1, active: ['kill'], focus: ['victim', 'cg'], hl: { usage: 1 } });
    L.passed_oom = 'true'; L.nr_retries = 16;
    st('reset', tag + '：次數重設', '有人被終止，重試額度重新算。', '<code>mem_cgroup_oom()</code> 回 true：<code>passed_oom=true</code>，<code>nr_retries</code> 重設為 16，跳回 <code>retry</code>。', { focus: ['try'] });
  }
}
const enter = (tag, simple, text) => { L = { batch: BATCH, nr_retries: 16, drained: 'false', passed_oom: 'false', nr_reclaimed: '—' };
  st('consume', tag, simple, text, { active: ['call'], focus: ['try'] }); };

T.phase('① 快路徑');
enter('第一次', '行程要一頁，先問手邊有沒有預支的額度。', 'A 第一次記帳。<code>consume_stock()</code>：本 CPU 沒有庫存。');
tryCharge('第一次'); S.anonA += 1;
enter('第二次', '再要一頁，這次手邊有。', 'A 再記 1 頁。');
tryCharge('第二次'); S.anonA += 1;

T.phase('② 超限但收得掉');
// 情境跳接：組內已經用滿，其中一部分是乾淨的檔案頁
S.anonA = 2; S.anonB = 3; S.file = 3; S.stock = 0; S.other = 0; S.cg.usage = 8; S.top.usage = 8;
enter('收得掉', '超限時先在這一組裡丟掉丟得掉的頁：這次裡面有丟得掉的檔案內容。', `（情境跳接）<code>usage=8</code>：A 2 頁、B 3 頁、乾淨檔案快取 3 頁。A 再要 1 頁。`);
tryCharge('收得掉'); S.anonA += 1;

T.phase('③ 收不掉');
S.anonA = 2; S.anonB = 4; S.file = 0; S.stock = 0; S.other = 2; S.cg.usage = 8; S.top.usage = 8;
enter('預支占位', '又用滿了，不過其中兩頁只是別的 CPU 預支沒用。', `（情境跳接）<code>usage=8</code>：A 2 頁、B 4 頁，另一顆 CPU 的 stock 占 2 頁。沒有可回收的頁。`);
tryCharge('要回'); S.anonA += 1;

T.phase('④ OOM');
S.anonA = 3; S.anonB = 5; S.file = 0; S.stock = 0; S.other = 0; S.cg.usage = 8; S.top.usage = 8;
enter('OOM 情境', '試了很多次都不行，才改請 OOM 處理：這次全是丟不掉的資料。', `（情境跳接）<code>usage=8</code>，全是匿名頁（沒有 swap）：A 3 頁、B 5 頁。A 再要 1 頁。`);
tryCharge('OOM'); S.anonA += 1;

T.emit(path.join(__dirname, 'charge.html'));
