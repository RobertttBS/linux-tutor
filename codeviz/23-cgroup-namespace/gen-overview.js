'use strict';
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一頁記憶體怎麼記到 cgroup 帳上',
  gist: '配到一頁之後要先記帳；記不進去就回收，還不行就在這一組裡挑行程終止。',
  lanes: ['配置的行程', '回收與 OOM'], variant: VARIANT, scale: '示意值，非實測。', notes: ['只走匿名頁 page fault。page cache、slab、kmem 也會記帳，入口不同。'] });
const M = 'mm/memcontrol.c';
code(T, {
  fault: ['mm/memory.c', 'static inline struct folio *folio_prealloc(struct mm_struct *src_mm,', 'folio_prealloc()'],
  charge: [M, 'static int charge_memcg(struct folio *folio, struct mem_cgroup *memcg,', 'charge_memcg()'],
  try: [M, 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', 'try_charge_memcg()'],
  oomFn: ['mm/oom_kill.c', 'bool out_of_memory(struct oom_control *oc)', 'out_of_memory()'],
  ret: ['include/linux/resume_user_mode.h', 'static inline void resume_user_mode_work(struct pt_regs *regs)', 'resume_user_mode_work()'],
}, {
  f: ['fault', 'if (mem_cgroup_charge(new_folio, src_mm, GFP_KERNEL)) {'],
  c: ['charge', 'ret = try_charge_memcg(memcg, gfp, folio_nr_pages(folio));'],
  s: ['try', 'if (consume_stock(memcg, nr_pages))'],
  p: ['try', 'if (page_counter_try_charge(&memcg->memory, batch, &counter))'],
  r: ['try', 'nr_reclaimed = try_to_free_mem_cgroup_pages(mem_over_limit, nr_pages,'],
  o: ['try', 'if (mem_cgroup_oom(mem_over_limit, gfp_mask,'],
  sel: ['oomFn', 'select_bad_process(oc);'],
  h: ['try', 'current->memcg_nr_pages_over_high += batch;'],
  u: ['ret', 'mem_cgroup_handle_over_high(GFP_KERNEL);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰記帳、帳在哪', layout: require('./layout') });
const P = (focus, active = [], values = {}) => ({ map: { focus, active, values } });
const st = (a, lane, short, simple, text, P_, extra) => T.step(a, text, Object.assign({ exec: 'narr', lane, short, simple, P: P_ }, extra));
const drill = s => ({ page: 'charge.html', short: s, label: '逐步走一次' });
T.phase('① 記帳');
st('f', 0, '缺頁', '行程第一次碰一頁記憶體，核心配好一頁後先記帳。', '匿名頁缺頁要一個 4 KiB 頁時，<code>folio_prealloc()</code> 配到 folio 就呼叫 <code>mem_cgroup_charge()</code>。失敗就放掉這個 folio。（大頁走另一條配置路徑，一樣要記帳。）', P(['task'], ['call']));
st('c', 0, '找帳本', '帳記在這個行程所屬的那一組。', '<code>charge_memcg()</code> 把記憶體控制器的狀態交給 <code>try_charge_memcg()</code>；root 組不記。', P(['try'], ['call']));
st('s', 0, '預支', '手邊有預支的額度就直接用。', '<code>consume_stock()</code> 命中就結束，不碰任何全域計數。', P(['stock'], ['take']), { drill: drill('第一次') });
st('p', 0, '加計數', '沒有預支就往計數器上加，每一層都要過。', '<code>page_counter_try_charge()</code> 沿父指標一路加，任一層超過 <code>max</code> 就退回。', P(['cg', 'top'], ['add', 'up'], { cg: 'usage+64 ≤ max' }));
T.phase('② 超限');
st('r', 1, '回收', '超限時先在這一組裡丟掉丟得掉的頁。', '<code>try_to_free_mem_cgroup_pages()</code> 只回收 <code>mem_over_limit</code> 底下的頁，之後重試。', P(['rc'], ['reclaim']), { drill: drill('收得掉') });
st('o', 1, 'OOM', '試了很多次都不行，才改請 OOM 處理。', '重試次數用完，呼叫 <code>mem_cgroup_oom()</code>。', P(['oom'], ['ask']), { drill: drill('OOM 情境'), ask: '這時系統其他 cgroup 還有很多空閒記憶體。會觸發 OOM 嗎？', answer: '會。上限是這一組的 <code>max</code>，跟整機剩多少無關。' });
st('sel', 1, '挑人', '只在這一組裡挑一個行程終止。', '<code>out_of_memory()</code> 依 <code>oc-&gt;memcg</code> 限定掃描範圍後選出 victim。', P(['victim'], ['kill']));
T.phase('③ 軟上限');
st('h', 0, '欠帳', '超過軟上限不擋你，只記下你欠了多少。', '記帳成功但某層超過 <code>memory.high</code>：累加到 <code>memcg_nr_pages_over_high</code>。', P(['cg', 'task']));
st('u', 0, '回使用者前', '回到自己的程式之前，先幫忙回收，必要時睡一下。', '<code>resume_user_mode_work()</code> 呼叫 <code>mem_cgroup_handle_over_high()</code>。', P(['task', 'rc']));
T.emit(path.join(__dirname, 'overview.html'));
