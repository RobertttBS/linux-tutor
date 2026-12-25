'use strict';
// 把傳統 LRU 對單一 file folio 的旗標規則移植過來執行。對照值來自 apps/ch13-lab 的 journey（build B1）。
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: '一個檔案 folio 的一生：讀入、升、降、回收、refault',
  gist: '一頁檔案內容靠三個旗標和一張紙條，記住自己有多常被用。',
  variant: VARIANT,
  scale: '一個 folio。nonresident_age、active 大小和期間流出的頁數是虛構的小數字（100、8、3）。旗標值和實測一致。',
  notes: ['傳統 LRU；MGLRU 不同。', '不畫 folio_batch 的延遲掛串列、readahead 和多 CPU 競爭。', '第 4、5 步由 madvise 觸發，是為了單獨看這一頁；一般是回收自己掃到。'],
  up: { href: 'overview.html', label: '回總覽' } });
code(T, {
  add: ['mm/filemap.c', 'int filemap_add_folio(struct address_space *mapping, struct folio *folio,', 'filemap_add_folio()'],
  read: ['mm/filemap.c', 'ssize_t filemap_read(struct kiocb *iocb, struct iov_iter *iter,', 'filemap_read()'],
  mark: ['mm/folio.c', 'void folio_mark_accessed(struct folio *folio)', 'folio_mark_accessed()'],
  cold: ['mm/madvise.c', 'static int madvise_cold_or_pageout_pte_range(pmd_t *pmd,', 'madvise_cold_or_pageout_pte_range()'],
  deact: ['mm/folio.c', 'static void lru_deactivate(struct lruvec *lruvec, struct folio *folio)', 'lru_deactivate()'],
  remove: ['mm/vmscan.c', 'static int __remove_mapping(struct address_space *mapping, struct folio *folio,', '__remove_mapping()'],
  evict: ['mm/workingset.c', 'void *workingset_eviction(struct folio *folio, struct mem_cgroup *target_memcg)', 'workingset_eviction()'],
  refault: ['mm/workingset.c', 'void workingset_refault(struct folio *folio, void *shadow)', 'workingset_refault()'],
}, {
  lru: ['add', 'folio_add_lru(folio);'],
  first: ['mark', 'folio_set_referenced(folio);'],
  same: ['read', 'if (!pos_same_folio(iocb->ki_pos, last_pos - 1,'],
  act: ['mark', 'workingset_activation(folio);'],
  cold: ['cold', 'folio_set_workingset(folio);', 'regular_folio:'],
  deact: ['deact', 'folio_clear_active(folio);'],
  freeze: ['remove', 'if (!folio_ref_freeze(folio, refcount))'],
  pack: ['evict', 'return pack_shadow(memcgid, pgdat, eviction,'],
  refault: ['refault', 'folio_set_active(folio);'],
  again: ['mark', 'folio_set_referenced(folio);'],
});
T.panel({ id: 'map', type: 'diagram', title: '這一頁現在在哪', layout: require('./layout'), show: ['app', 'rc', 'xa', 'folio', 'in', 'ac', 'disk'] });
T.panel({ id: 'flags', type: 'kv', title: '旗標與計數' });

// ---- 移植的狀態機 ----
const S = { folio: null, shadow: null, age: 100, activeSize: 8 };
const add = () => { S.folio = { active: 0, referenced: 0, workingset: 0, list: 'in' }; };
const markAccessed = () => { const f = S.folio;
  if (!f.referenced) f.referenced = 1;
  else if (!f.active) { f.active = 1; f.list = 'ac'; f.referenced = 0; S.age++; } };
const madviseCold = () => { const f = S.folio; f.referenced = 0; if (f.active) f.workingset = 1; };
const deactivate = () => { const f = S.folio; if (!f.active) return; f.active = 0; f.referenced = 0; f.list = 'in'; };
const evict = () => { S.shadow = { E: S.age, workingset: S.folio.workingset }; S.age++; S.folio = null; };
const otherEvictions = n => { S.age += n; };
const refault = () => { const sh = S.shadow; add(); const dist = S.age - sh.E;
  if (dist <= S.activeSize) { S.folio.active = 1; S.folio.list = 'ac'; S.age++; if (sh.workingset) S.folio.workingset = 1; }
  S.shadow = null; return dist; };

function snap(active, focus = []) {
  const f = S.folio;
  const now = { active: f ? f.active : '—', referenced: f ? f.referenced : '—', workingset: f ? f.workingset : '—',
    'shadow.E': S.shadow ? S.shadow.E : '—', 'shadow.workingset': S.shadow ? S.shadow.workingset : '—', nonresident_age: S.age, 'active 串列大小（頁）': S.activeSize };
    return { map: { active, focus, values: {
    xa: f ? '[0] → folio' : S.shadow ? '[0] = shadow' : '[0] 空',
    folio: f ? `act=${f.active} ref=${f.referenced} ws=${f.workingset}` : '（頁框已釋放）',
    in: f && f.list === 'in' ? '有這頁' : f && !f.list ? '已摘下' : '沒有這頁', ac: f && f.list === 'ac' ? '有這頁' : '沒有這頁',
    disk: '內容一直都在' } }, flags: now };
}
const step = (a, short, simple, text, P, extra) => T.step(a, text, Object.assign({ exec: 'run', short, simple, P }, extra));

add();
step('lru', '掛上', '新內容先放進試用那堆。', 'miss 之後新 folio 插進 XArray，<code>folio_add_lru()</code> 把它放到 inactive。三個旗標都是 0。', snap(['lru', 'io'], ['folio', 'in']));
markAccessed();
step('first', '第一次讀', '用一次只做記號。', '<code>filemap_read()</code> 呼叫 <code>folio_mark_accessed()</code>。<code>referenced</code> 是 0，只把它設成 1。', snap(['ins'], ['folio']), { deep: '實測 journey 第 1 步：<code>lru=1 active=0 referenced=1 ws=0</code>。' });
step('same', '同 fd 再讀', '接著讀同一頁不算第二次。', '同一個開啟檔案上次停在同一個 folio，<code>filemap_read()</code> 不再呼叫 <code>folio_mark_accessed()</code>。旗標沒變。', snap(['look'], ['folio']), { ask: '這次讀完 referenced 是多少、active 是多少？', answer: '仍是 referenced=1、active=0。條件是 pos_same_folio。' });
markAccessed();
step('act', '另一次讀', '真的又被用了，升到留用區。', '另一次 <code>open</code> 來讀。<code>referenced</code> 已是 1、<code>active</code> 是 0：移到 active，清掉 <code>referenced</code>。', snap(['up'], ['ac']), { ask: '這次 folio 會到哪條串列？', answer: 'active。畫面上 referenced=1、active=0，正好符合第二個分支。' });
madviseCold();
step('cold', 'MADV_COLD', '主人說暫時不用了。', '<code>mmap</code> 後呼叫 <code>MADV_COLD</code>：清掉參照紀錄；這頁當過 active，所以設 <code>workingset</code>。', snap(['ins'], ['folio']));
deactivate();
step('deact', '降級', '退回試用區，但記得它紅過。', '<code>lru_deactivate()</code> 清掉 <code>active</code>，掛回 inactive。<code>workingset</code> 留著。', snap(['dn'], ['in']));
S.folio.list = null;
step('freeze', '凍結', '確定沒人用，原位留一張紙條。', '<code>MADV_PAGEOUT</code> 先把這一頁從串列摘下，再交給回收。<code>__remove_mapping()</code> 只有在引用計數正好等於預期值時，才把它換成 0。', snap([], ['folio']));
evict();
step('pack', '回收', '頁丟了，原位留一張紙條。', '<code>workingset_eviction()</code> 把當時的 <code>nonresident_age</code> 和 <code>workingset</code> 壓成 shadow，放在原來那一格。頁框釋放。', snap(['drop'], ['xa']), { deep: '內容和磁碟一致，所以不用寫出。實測這一步 <code>cachestat</code> 看到 <code>nrpages=0</code>，格子是一個 value entry。' });
otherEvictions(3);
const d = refault();
step('refault', '讀回來', '剛丟就要用，代表丟錯了。', `期間又流出 3 頁。距離 ${d} 不超過 active 大小 ${S.activeSize}，<code>workingset_refault()</code> 直接設 <code>active</code>，並還原 <code>workingset</code>。`, snap(['io', 'act'], ['ac']),
  { ask: '新配的這個 folio 會從 inactive 開始嗎？', answer: `不會。shadow 的 E 和現在的 nonresident_age 相差 ${d}，小於等於 active 大小，所以直接 active。`, deep: 'E 是趕走前讀到的值，所以距離把自己那一頁也算進去。單位是頁。有 swap 時比較對象還要加上 anon 頁數；本頁省略。' });
markAccessed();
step('again', '再標記', '讀的時候照常做記號。', '讀完照常呼叫 <code>folio_mark_accessed()</code>，<code>referenced</code> 設 1。', snap(['ins'], ['folio']), { deep: '實測 journey 第 6 步：<code>lru=1 active=1 referenced=1 ws=1</code>，和這裡執行的結果相同。' });
T.emit(path.join(__dirname, 'folio.html'));
