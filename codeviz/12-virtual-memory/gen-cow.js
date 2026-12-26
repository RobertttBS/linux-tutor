'use strict';
// detail：fork 後父子共享一頁，子寫入觸發 copy，父再寫入沿用。狀態由下面的 port 算出。
const path = require('path');
const { trace, VARIANT } = require('./project');
const M = 'mm/memory.c';
const T = trace({ kind: 'detail', title: 'fork 後寫入：PTE、計數與 TLB', lanes: ['父行程', '子行程'], variant: VARIANT,
  gist: '分家時只共用同一張紙並上鎖，誰先寫誰拿影本。', up: { href: 'overview.html', label: '回總覽' },
  scale: '一張 4 KiB 匿名頁；頁框叫 F1、F2；refcount 只算本情境看得到的引用',
  model: 'TLB 快取與 permission fault 的行為依 ARM 架構的翻譯規則建模，沒有從硬體讀出 TLB 內容',
  notes: ['不畫：large folio、THP、swapcache、LRU batch 的額外引用、pin 住的頁、userfaultfd、KSM。',
    '實機上 LRU batch 可能讓 refcount 暫時大於 1，使「沿用」變成「複製」。',
    'arm64 的 cortex-a57 沒有硬體 dirty bit，可寫以 PTE_RDONLY=0 表示。'] });
T.fn('dup', { file: 'mm/mmap.c', name: 'dup_mmap()', start: 1708 });
T.fn('cp', { file: M, name: 'copy_present_ptes()', start: 1176 });
T.fn('cp1', { file: M, name: '__copy_present_ptes()', start: 1124 });
T.fn('dwp', { file: M, name: 'do_wp_page()', start: 4480 });
T.fn('reuse', { file: M, name: 'wp_can_reuse_anon_folio()', start: 4413 });
T.fn('copy', { file: M, name: 'wp_page_copy()', start: 4077 });
T.fn('wpr', { file: M, name: 'wp_page_reuse()', start: 3983 });
T.anchors({
  cpr: ['dup', 1813, 'retval = copy_page_range(tmp, mpnt);'],
  get: ['cp', 1236, 'folio_get(folio);'],
  dupr: ['cp', 1244, 'folio_try_dup_anon_rmap_pte(folio, page, dst_vma, src_vma)'],
  wrp: ['cp1', 1154, 'wrprotect_ptes(src_mm, addr, src_pte, nr);'],
  setc: ['cp1', 1163, 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);'],
  flush: ['dup', 1878, 'flush_tlb_mm(oldmm);'],
  excl: ['dwp', 4551, 'PageAnonExclusive(vmf->page) || wp_can_reuse_anon_folio'],
  hold: ['dwp', 4565, 'folio_get(folio);'],
  cpy: ['copy', 4106, '__wp_page_copy_user(&new_folio->page'],
  clr: ['copy', 4181, 'ptep_clear_flush(vma, vmf->address, vmf->pte);'],
  addr_: ['copy', 4182, 'folio_add_new_anon_rmap(new_folio, vma'],
  setn: ['copy', 4185, 'set_pte_at(mm, vmf->address, vmf->pte, entry);'],
  rem: ['copy', 4209, 'folio_remove_rmap_pte(old_folio, vmf->page, vma);'],
  move: ['reuse', 4453, 'folio_move_anon_rmap(folio, vma);'],
  wpr: ['wpr', 4006, 'ptep_set_access_flags'],
});
T.panel({ id: 'map', type: 'diagram', title: '兩個行程、兩份 PTE、兩個頁框', layout: require('./layout') });

// port
const F1 = { map: 1, ref: 1, ex: 1, data: 'A' }, F2 = { map: 0, ref: 0, ex: 0, data: '—', used: false };
const pt0 = { pfn: 'F1', w: 1 }, pt1 = { pfn: null, w: 0 };
const tlb = [null, null]; // {pfn,w}
const who = { p: '執行中', k: '—', c: '還不存在' };
const pteV = (x) => ({ pfn: x.pfn || '空', w: x.pfn ? (x.w ? '是' : '否') : '—' });
const tlbV = (e) => e ? `${e.pfn} ${e.w ? '可寫' : '唯讀'}` : '沒有';
const fr = (f) => f.used === false ? ['—', '—', '—', '—'] : [f.map, f.ref, f.ex, f.data];
const snap = (hl = {}) => {
  const a = pteV(pt0), b = pteV(pt1), x = fr(F1), y = fr(F2);
  const values = { p: who.p, k: who.k, c: who.c, 't0.e': tlbV(tlb[0]), 't1.e': tlbV(tlb[1]),
    'pt0.pfn': a.pfn, 'pt0.w': a.w, 'pt1.pfn': b.pfn, 'pt1.w': b.w };
  ['map', 'ref', 'ex', 'data'].forEach((n, i) => { values[`f1.${n}`] = String(x[i]); values[`f2.${n}`] = String(y[i]); });
  return { map: { values, ...hl } };
};
const fill = (cpu, pt) => { tlb[cpu] = pt.pfn ? { pfn: pt.pfn, w: pt.w } : null; };
const st = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { exec: 'run', lane, short, simple, ...o, P: snap(hl) });

T.phase('① fork');
fill(0, pt0);
st('cpr', 0, '開始', '分家開始：複製的是區間帳和翻譯表，不是內容。', 'F1 由父行程獨佔：<code>PageAnonExclusive</code> 為 1，父的 TLB 快取著可寫翻譯。<code>dup_mmap()</code> 在父的 mmap 寫鎖下呼叫 <code>copy_page_range()</code>。', { active: ['pf', 'u0'], focus: ['f1.ex', 't0.e'] }, { exec: 'model', cite: ['mm/mmap.c', 'mmap_assert_write_locked(oldmm);'] });
who.k = 'copy_page_range';
F1.ref++;
st('get', 0, '加引用', '先替子行程記一個引用。', `<code>folio_get()</code>：refcount ${F1.ref - 1} → ${F1.ref}。`, { active: ['m1'], focus: ['f1.ref'] });
F1.ex = 0; F1.map++;
st('dupr', 0, '共享映射', '這張頁不再是誰獨有的。', `<code>folio_try_dup_anon_rmap_pte()</code> 清掉 exclusive 旗標，mapcount 變 ${F1.map}。`, { active: ['m1'], focus: ['f1.ex', 'f1.map'] },
  { deep: '頁若可能被 DMA pin 住，這個函式回傳錯誤，呼叫端改成當場複製一份給子行程。', ask: '頁變成共享了。父的 PTE 現在要怎麼改？', answer: '要拿掉寫入權限。下一步 <code>wrprotect_ptes()</code> 改的是<b>父</b>的 PTE。' });
pt0.w = 0;
st('wrp', 0, '父改唯讀', '父行程自己的寫入權限也被收回。', '<code>vma_is_cow_mapping(src_vma) &amp;&amp; writable</code> 成立，<code>wrprotect_ptes()</code> 改父的 PTE。父的 TLB 這時<b>還是舊的</b>。', { active: ['w0'], focus: ['pt0.w', 't0.e'] });
pt1.pfn = 'F1'; pt1.w = 0; who.c = '尚未執行';
st('setc', 0, '子的 PTE', '子行程拿到一份指向同一張頁的唯讀條目。', '<code>set_ptes()</code> 寫子的 PTE：同一個 PFN，唯讀。沒有複製 4 KiB。', { active: ['w1'], focus: ['pt1.pfn', 'pt1.w'] });
tlb[0] = null; who.k = '—'; who.p = '返回';
st('flush', 0, '失效父 TLB', '讓舊的可寫翻譯消失，收回權限才算生效。', '整個複製做完後 <code>flush_tlb_mm(oldmm)</code>。子行程是新的 ASID，還沒有任何翻譯。', { active: ['i0'], focus: ['t0.e'] },
  { deep: '<code>dsb ishst</code> → <code>tlbi aside1is</code> → <code>dsb ish</code>。廣播給所有 CPU，不送 IPI（erratum 機器除外）。' });
T.phase('② 子行程寫入：複製');
who.k = 'do_wp_page'; who.c = '寫入 → fault'; who.p = '執行中'; fill(0, pt0); fill(1, pt1);
st('excl', 1, '判斷', '子行程要寫：這張頁能直接給它嗎？', `假設寫之前父子都讀過這頁，兩個 TLB 各有一份唯讀翻譯（讀不會 fault）。現在子寫入，permission fault 進到 <code>do_wp_page()</code>。exclusive = ${F1.ex}，refcount = ${F1.ref}。<code>wp_can_reuse_anon_folio()</code> 看到 refcount 大於 1，回答不行。`, { active: ['cf'], focus: ['f1.ref', 'f1.ex'] },
  { ask: '子行程寫入這個唯讀 PTE，會沿用 F1 還是複製？看 F1 的兩個欄位。', answer: `複製。exclusive 是 ${F1.ex}，refcount 是 ${F1.ref}（父的映射還在）。`, cite: ['mm/memory.c', 'folio_ref_count(folio) > 1 + maybe_in_lru_cache + in_swapcache)'] });
F1.ref++;
st('hold', 1, '抓住舊頁', '放開鎖之前先抓住舊頁，免得它被釋放。', `<code>folio_get()</code>：refcount 變 ${F1.ref}。之後放掉 page table lock，才能做會睡的配置。`, { active: ['m1'], focus: ['f1.ref'] });
Object.assign(F2, { used: true, ref: 1, map: 0, ex: 0, data: F1.data });
st('cpy', 1, '配頁並複製', '配一張新頁，把內容抄過去。', '配置 F2 並 <code>__wp_page_copy_user()</code>。這時子的 PTE 仍指向 F1，其他 thread 照常讀得到。', { active: ['m2'], focus: ['f2.data'] });
pt1.pfn = null; tlb[1] = null;
st('clr', 1, '先清再失效', '先把舊條目拿掉，讓所有 CPU 忘記舊翻譯。', '重新拿 <code>ptl</code>、確認 PTE 沒變之後 <code>ptep_clear_flush()</code>。PTE 暫時是空的。', { active: ['w1', 'i1'], focus: ['pt1.pfn', 't1.e'] },
  { deep: '直接覆寫成新 PFN 的話，不同 CPU 可能同時看到舊頁和新頁。這個順序叫 break-before-make。', cite: ['mm/memory.c', 'that left a window where the new PTE could be loaded into'] });
F2.map = 1; F2.ex = 1;
st('addr_', 1, '登記新頁', '新頁登記為子行程獨有。', '<code>folio_add_new_anon_rmap(..., RMAP_EXCLUSIVE)</code>：F2 mapcount 1、exclusive 1。', { active: ['m2'], focus: ['f2.map', 'f2.ex'] });
pt1.pfn = 'F2'; pt1.w = 1;
st('setn', 1, '裝上新條目', '子行程的條目指向新頁，而且可寫。', '<code>set_pte_at()</code>。', { active: ['w1'], focus: ['pt1.pfn', 'pt1.w'] });
F1.map--; F1.ref -= 2; fill(1, pt1); F2.data = "A'"; who.c = '寫入完成'; who.k = '—';
st('rem', 1, '放掉舊頁', '舊頁少一個使用者。', `<code>folio_remove_rmap_pte()</code> 讓 F1 mapcount 變 ${F1.map}。函式末尾兩次 <code>folio_put()</code> 放掉舊映射和剛才抓的引用，refcount 回到 ${F1.ref}。之後指令重跑，寫進 F2。`, { active: ['m1'], focus: ['f1.map', 'f1.ref'] },
  { deep: '一定要等新 PTE 裝好才減 mapcount。否則另一方可能看到「只剩我」而直接沿用舊頁，此時這個行程的 PTE 還指著它。', cite: ['mm/memory.c', 'Only after switching the pte to the new page may'] });

T.phase('③ 父行程寫入：沿用');
who.p = '寫入 → fault'; who.k = 'do_wp_page';
st('excl', 0, '父再寫', '另一邊後來寫，旗標還是舊的，要改看引用數。', `exclusive 仍是 ${F1.ex}。進 <code>wp_can_reuse_anon_folio()</code>。`, { active: ['pf'], focus: ['pt0.w', 'f1.ex'] },
  { ask: '父行程的 PTE 仍是唯讀。這次要複製嗎？', answer: `不用。F1 的 refcount 是 ${F1.ref}，只剩父自己。` });
F1.ex = 1;
st('move', 0, '取回獨佔', '確定沒別人了，這張頁重新算成父行程的。', `refcount = ${F1.ref}：<code>folio_move_anon_rmap()</code> 把頁歸到父的 <code>anon_vma</code>，回到 <code>do_wp_page()</code> 後設 exclusive。`, { active: ['m1'], focus: ['f1.ref', 'f1.ex'] });
pt0.w = 1; fill(0, pt0); F1.data = "A''"; who.p = '寫入完成'; who.k = '—';
st('wpr', 0, '放寬權限', '只把權限放寬，不換頁，也不打擾別顆 CPU。', '<code>ptep_set_access_flags()</code> 打開寫入，只失效本地 TLB。F1 的 PFN 沒變。', { active: ['w0', 'i0'], focus: ['pt0.w', 't0.e'] },
  { deep: '實測（<code>apps/ch12-lab/run.sh cow</code>）：子行程寫過 A 之後父行程寫 A，<code>faults=1 same_pfn=1</code>。' });
T.emit(path.join(__dirname, 'cow.html'));
