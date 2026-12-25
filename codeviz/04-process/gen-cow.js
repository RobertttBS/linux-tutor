'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const MMAP = 'mm/mmap.c', MEM = 'mm/memory.c', RMAP = 'include/linux/rmap.h';
const T = trace({ kind: 'detail', title: 'fork 到第一次寫入：VMA、PTE 權限、folio 參照',
  gist: '複製目錄、共用資料頁並改成唯讀，誰先寫誰自己複製一份。',
  variant: VARIANT, scale: '匿名 VMA 2 頁（A、B），private 檔案 VMA 1 頁（F）。全部是 4 KiB 小頁。folio 的引用計數只算本例的 mapping 和路徑上暫時拿的參考。',
  notes: ['不含 THP、swap、KSM、userfaultfd、被 pin 住的頁。', '假設匿名頁已經在 LRU 上，不算 per-CPU LRU 快取的參考。'],
  up: { href: 'overview.html', label: '回完整路徑' } });
T.fn('dup', { file: MMAP, name: 'dup_mmap()', start: 1708 });
T.fn('need', { file: MEM, name: 'vma_needs_copy()', start: 1542 });
T.fn('one', { file: MEM, name: 'copy_present_ptes()', start: 1177 });
T.fn('set', { file: MEM, name: '__copy_present_ptes()', start: 1124 });
T.fn('wp', { file: MEM, name: 'do_wp_page()', start: 4480 });
T.fn('reuse', { file: MEM, name: 'wp_can_reuse_anon_folio()', start: 4413 });
T.fn('copy', { file: MEM, name: 'wp_page_copy()', start: 4077 });
T.fn('rmap', { file: RMAP, name: '__folio_try_dup_anon_rmap()', start: line('static __always_inline int __folio_try_dup_anon_rmap(') });
function line(text) {
  const fs = require('fs');
  return fs.readFileSync('/Volumes/LinuxSrc/linux/' + RMAP, 'utf8').split('\n').findIndex(l => l.includes(text)) + 1;
}
const near = (fnFile, text, from) => {
  const fs = require('fs');
  const L = fs.readFileSync('/Volumes/LinuxSrc/linux/' + fnFile, 'utf8').split('\n');
  for (let i = from - 1; i < L.length; i++) if (L[i].includes(text)) return i + 1;
  throw new Error('no line ' + text);
};
const A = (key, file, start, text) => [key, near(file, text, start), text];
const rm = line('static __always_inline int __folio_try_dup_anon_rmap(');
T.anchors({
  mtdup: A('dup', MMAP, 1708, '__mt_dup(&oldmm->mm_mt'),
  call: A('dup', MMAP, 1708, 'retval = copy_page_range(tmp, mpnt);'),
  flush: A('dup', MMAP, 1708, 'flush_tlb_mm(oldmm);'),
  anon: A('need', MEM, 1542, 'if (vma_has_anon_rmap(src_vma))'),
  no: A('need', MEM, 1542, 'return false;'),
  get: A('one', MEM, 1177, 'folio_get(folio);'),
  excl: A('rmap', RMAP, rm, 'ClearPageAnonExclusive(page);'),
  wrp: A('set', MEM, 1124, 'wrprotect_ptes(src_mm, addr, src_pte, nr);'),
  setc: A('set', MEM, 1124, 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);'),
  wpcheck: A('wp', MEM, 4480, '(PageAnonExclusive(vmf->page) || wp_can_reuse_anon_folio(folio, vma))) {'),
  refchk: A('reuse', MEM, 4413, 'folio_ref_count(folio) > 1 + maybe_in_lru_cache + in_swapcache)'),
  toCopy: A('wp', MEM, 4480, 'return wp_page_copy(vmf);'),
  alloc: A('copy', MEM, 4077, 'new_folio = folio_prealloc(mm, vma, vmf->address, pfn_is_zero);'),
  same: A('copy', MEM, 4077, 'pte_same(ptep_get(vmf->pte), vmf->orig_pte))) {'),
  clear: A('copy', MEM, 4077, 'ptep_clear_flush(vma, vmf->address, vmf->pte);'),
  install: A('copy', MEM, 4077, 'set_pte_at(mm, vmf->address, vmf->pte, entry);'),
  unmap: A('copy', MEM, 4077, 'folio_remove_rmap_pte(old_folio, vmf->page, vma);'),
  put: A('copy', MEM, 4216, 'folio_put(old_folio);'),
  moved: A('reuse', MEM, 4413, 'folio_move_anon_rmap(folio, vma);'),
  reusecall: A('wp', MEM, 4480, 'wp_page_reuse(vmf, folio);'),
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
T.panel({ id: 'mem', type: 'ds', title: 'page table 和實體頁' });
T.panel({ id: 'v', type: 'kv', title: 'VMA 與狀態' });

/* ---- port ---- */
const F = { A: { ref: 1, map: 1, excl: true }, B: { ref: 1, map: 1, excl: true }, F: { ref: 1, map: 1 } };
let P = [{ p: 'A', w: true }, { p: 'B', w: true }, { p: 'F', w: false }];
let C = null;
let cvma = '—';
const pte = e => e ? [`${e.p} ${e.w ? 'RW' : 'RO'}`, e.w ? 'good' : 'moved'] : null;
const fol = k => F[k] ? [`${k}: ref ${F[k].ref} map ${F[k].map}${F[k].excl ? ' excl' : ''}`, F[k].ref > 1 ? 'need' : 'home'] : null;
const snap = (hl = {}) => ({
  map: { active: hl.act || [], focus: hl.focus || [], values: {
    pmm: 'VMA: anon[2]、file[1]', cmm: cvma,
    ppt: P.map(e => e ? e.p + (e.w ? ' RW' : ' RO') : '—').join('、'),
    cpt: C ? C.map(e => e ? e.p + (e.w ? ' RW' : ' RO') : '空').join('、') : '—',
    ram: Object.keys(F).map(k => `${k}(${F[k].ref})`).join(' '), tlb: hl.tlb || '—' } },
  mem: { items: [
    { id: 'pp', shape: 'array', label: '父 PTE [anon0, anon1, file0]', cells: P.map(pte), index: false },
    { id: 'cp', shape: 'array', label: '子 PTE [anon0, anon1, file0]', cells: C ? C.map(pte) : [null, null, null], index: false },
    { id: 'fo', shape: 'array', label: 'folio', cells: Object.keys(F).map(fol), index: false } ] },
  v: { '父 VMA': 'anon（有 anon_vma）、file（private，沒有）', '子 VMA': cvma },
});
const st = (a, text, o, hl) => T.step(a, text, { exec: 'run', ...o, P: snap(hl) });

T.phase('① fork：目錄');
st('mtdup', '<code>dup_mmap()</code> 用 <code>__mt_dup()</code> 複製整棵 maple tree。此刻子樹裡的指標還指向父的 VMA，迴圈會逐一換掉。',
  { short: '複製樹', simple: '先把位址區間的目錄整份複製。' }, (cvma = '樹的形狀已複製', { act: ['dupvma'], focus: ['cmm'] }));
cvma = 'anon（新 VMA）'; C = [null, null, null];
st('call', '第一個 VMA：配一個新的 <code>vm_area_struct</code>、接上 anon_vma，然後呼叫 <code>copy_page_range()</code>。',
  { short: 'anon VMA', simple: '逐段處理，每段問要不要複製 page table。' }, { focus: ['cmm'] });
st('anon', '這段有 anon rmap，裡面的匿名頁沒有別的來源可以重建，回傳 <code>true</code>。',
  { short: '要複製', simple: '匿名記憶體的 page table 一定要複製。', ask: '匿名 VMA 的 page table 可不可以不複製，讓子行程 fault？', answer: '不行。匿名頁沒有檔案可以重讀。子行程的 PTE 如果是空的，fault 只會得到一頁全 0。' }, { focus: ['fork'] });

T.phase('② fork：逐頁共用');
for (let i = 0; i < 2; i++) {
  const k = P[i].p;
  F[k].ref++;
  st('get', `頁 ${k}：<code>folio_get()</code>，引用計數 ${F[k].ref - 1} → ${F[k].ref}。`, { short: `ref ${k}`, simple: '這頁多一個使用者。' }, { act: ['ref'], focus: ['ram'] });
  F[k].excl = false; F[k].map++;
  st('excl', `<code>folio_try_dup_anon_rmap_pte()</code>：清掉 ${k} 的 <code>PageAnonExclusive</code>，mapcount → ${F[k].map}。`,
    { short: `共用 ${k}`, simple: '這頁不再是某一方獨佔的。', deep: '如果父行程的頁可能被 pin 住，這裡回傳 <code>-EBUSY</code>，改走 <code>copy_present_page()</code> 當場複製。', cite: [MEM, 'Page may be pinned, we have to copy.'] }, { act: ['ref'], focus: ['ram'] });
  P[i].w = false;
  st('wrp', `父的 PTE 原本可寫，且這是 COW 映射：<code>wrprotect_ptes()</code> 把<b>父</b>的 PTE 改唯讀。`,
    { short: `唯讀 ${k}`, simple: '父行程自己也不能直接寫了。' }, { act: ['wrp'], focus: ['ppt'], tlb: '可能還有舊的 RW' });
  C[i] = { p: k, w: false };
  st('setc', `把同一個唯讀值寫進子的 PTE。子和父指向同一個實體頁 ${k}。`, { short: `填 ${k}`, simple: '子行程的 page table 指向同一頁。' }, { act: ['setc'], focus: ['cpt'], tlb: '可能還有舊的 RW' });
}
cvma = 'anon、file';
st('call', '第二個 VMA：private 檔案映射。一樣複製 VMA，然後呼叫 <code>copy_page_range()</code>。', { short: 'file VMA', simple: '換下一段。' }, { focus: ['cmm'], tlb: '可能還有舊的 RW' });
st('no', '這段沒有 anon rmap，也沒有 <code>VM_COPY_ON_FORK</code> 旗標：回傳 <code>false</code>。子的 PTE 留空，F 的引用計數不變。',
  { short: '跳過', simple: '能從檔案讀回來的就不複製。', ask: '子行程第一次讀 file0 會發生什麼？', answer: '它的 PTE 是空的，會缺頁，再從 page cache 找到 F 填上。F 的計數在那時才增加。' }, { focus: ['fork'], tlb: '可能還有舊的 RW' });
st('flush', '解鎖父行程之前 <code>flush_tlb_mm(oldmm)</code>。父行程的舊「可寫」翻譯失效。',
  { short: 'flush', simple: '清掉舊的翻譯快取，唯讀才真的生效。', cite: [MMAP, 'flush_tlb_mm(oldmm);'] }, { act: ['flush'], focus: ['tlb'], tlb: '已清' });

T.phase('③ 子行程寫 A');
st('wpcheck', '子寫 anon0：PTE 存在但不可寫，<code>handle_pte_fault()</code> 進 <code>do_wp_page()</code>。A 不是獨佔的，要問能不能重用。',
  { short: '子寫 A', simple: '寫到唯讀頁，kernel 接手判斷。' }, { act: ['rd'], focus: ['cpt', 'ram'] });
st('refchk', `<code>wp_can_reuse_anon_folio()</code>：A 的引用計數是 ${F.A.ref}，大於 1，回傳 <code>false</code>。`,
  { short: '不能重用', simple: '還有別人在用，不能直接改。' }, { act: ['rd'], focus: ['ram'] });
F.A.ref++;
st('toCopy', `<code>do_wp_page()</code> 先多拿一個參考（→ ${F.A.ref}），放掉 PTE lock，進 <code>wp_page_copy()</code>。`,
  { short: '放鎖', simple: '先抓住舊頁，放開鎖。' }, { focus: ['fault'] });
F.N = { ref: 1, map: 0 };
st('alloc', '配一個新 folio N，把 A 的內容複製過去。這段不拿 PTE lock，可以睡眠。', { short: '配頁', simple: '在鎖外配頁並複製內容。' }, { act: ['cp'], focus: ['ram'] });
st('same', '拿回 PTE lock，用 <code>pte_same()</code> 確認 PTE 跟 fault 當時一樣。不一樣就放棄，讓它重新 fault。', { short: '驗證', simple: '確認沒有別人先改過。' }, { focus: ['cpt'] });
C[0] = null;
st('clear', '先把子的舊 PTE 清掉並 flush TLB。', { short: '清舊', simple: '先撤掉舊的對應。' }, { act: ['newpte'], focus: ['cpt'], tlb: '已清' });
F.N.map = 1; F.N.excl = true; C[0] = { p: 'N', w: true };
st('install', '新頁登記為子行程獨佔，寫入可寫、dirty 的 PTE。', { short: '裝新', simple: '裝上自己的可寫新頁。' }, { act: ['newpte'], focus: ['cpt', 'ram'] });
F.A.map--;
st('unmap', `換完 PTE 之後才移除舊頁的對應：A 的 mapcount → ${F.A.map}。順序反過來，父行程可能判定「只剩我」而重用 A，子行程的舊翻譯卻還指著它。`,
  { short: '拆舊', simple: '新對應裝好後才放掉舊的。',
    deep: `這是原始碼註解給的順序理由。本例是小頁，重用判斷看 ref 不看 mapcount，而此時 ref 還是 ${F.A.ref}（下一步才放），所以即使父行程現在 fault 也不會重用。大 folio 的重用判斷會比較 mapcount 和 ref，兩個數的更新順序就有關係。`, cite: [[MEM, 'Only after switching the pte to the new page may'], [MEM, 'if (folio_large_mapcount(folio) != folio_ref_count(folio))', 4350]] }, { focus: ['ram'] });
F.A.ref -= 2;
st('put', `放掉兩個參考（舊 mapping 的和剛才暫拿的）：A 的計數 → ${F.A.ref}。`, { short: '放參考', simple: '舊頁只剩父行程在用。' }, { act: ['putref'], focus: ['ram'] });

T.phase('④ 父行程寫 A');
st('wpcheck', '父寫 anon0：父的 PTE 還是唯讀，一樣 fault。A 沒有 exclusive 記號（fork 時清掉了）。',
  { short: '父寫 A', simple: '另一方的 page table 還是唯讀。' }, { act: ['rd'], focus: ['ppt', 'ram'] });
st('moved', `引用計數是 ${F.A.ref}，沒有別人在用。把 A 的 anon rmap 移到父的 VMA。`,
  { short: '可重用', simple: '只剩自己在用，不必複製。', ask: '這次父行程會複製嗎？', answer: `不會。A 的 ref 是 ${F.A.ref}。` }, { act: ['rd'], focus: ['ram'] });
F.A.excl = true; P[0].w = true;
st('reusecall', '設回 exclusive，<code>wp_page_reuse()</code> 只把 PTE 改成可寫。', { short: '改權限', simple: '只改權限就能繼續寫。' }, { act: ['pw'], focus: ['ppt'] });
if (F.A.ref !== 1 || F.B.ref !== 2 || F.B.map !== 2) throw new Error('port: refcount wrong');
T.emit(path.join(__dirname, 'cow.html'));
