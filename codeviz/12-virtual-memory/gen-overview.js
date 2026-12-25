'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const M = 'mm/memory.c';
const T = trace({ kind: 'overview', title: 'fork 到寫入的整條路', lanes: ['父行程', '子行程'], variant: VARIANT,
  gist: '分家時只共用同一張紙並上鎖，誰先寫誰拿影本。', up: { href: 'intro.html', label: '回入門' },
  scale: '敘述用；方塊上的值是示意', notes: ['只畫一張 4 KiB 匿名頁。錯誤路徑、huge page、swap 不畫。'] });
T.fn('dup', { file: 'mm/mmap.c', name: 'dup_mmap()', start: 1708 });
T.fn('cp1', { file: M, name: '__copy_present_ptes()', start: 1124 });
T.fn('dwp', { file: M, name: 'do_wp_page()', start: 4480 });
T.fn('copy', { file: M, name: 'wp_page_copy()', start: 4077 });
T.fn('wpr', { file: M, name: 'wp_page_reuse()', start: 3983 });
T.anchors({
  cpr: ['dup', 1813, 'retval = copy_page_range(tmp, mpnt);'],
  wrp: ['cp1', 1154, 'wrprotect_ptes(src_mm, addr, src_pte, nr);'],
  flush: ['dup', 1878, 'flush_tlb_mm(oldmm);'],
  excl: ['dwp', 4551, 'PageAnonExclusive(vmf->page) || wp_can_reuse_anon_folio'],
  clr: ['copy', 4181, 'ptep_clear_flush(vma, vmf->address, vmf->pte);'],
  setn: ['copy', 4185, 'set_pte_at(mm, vmf->address, vmf->pte, entry);'],
  wpr: ['wpr', 4006, 'ptep_set_access_flags'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
const v = { p: '執行中', k: '—', c: '—', 't0.e': 'F1 可寫', 't1.e': '沒有', 'pt0.pfn': 'F1', 'pt0.w': '是', 'pt1.pfn': '空', 'pt1.w': '—',
  'f1.map': '1', 'f1.ref': '1', 'f1.ex': '1', 'f1.data': 'A', 'f2.map': '—', 'f2.ref': '—', 'f2.ex': '—', 'f2.data': '—' };
const s = (a, lane, short, simple, text, hl, drill) => T.step(a, text, { exec: 'narr', lane, short, simple, ...(drill ? { drill: { page: 'cow.html', ...drill } } : {}), P: { map: { values: { ...v }, ...hl } } });
T.phase('① fork');
v.k = 'dup_mmap';
s('cpr', 0, '複製帳本', '分家開始：複製的是區間帳和翻譯表，不是內容。', '<code>dup_mmap()</code> 逐個 VMA 呼叫 <code>copy_page_range()</code>。', { active: ['pf'], focus: ['pt1'] }, { short: '開始', label: 'fork 的計數變化' });
Object.assign(v, { 'pt0.w': '否', 'pt1.pfn': 'F1', 'pt1.w': '否', 'f1.map': '2', 'f1.ref': '2', 'f1.ex': '0' });
s('wrp', 0, '兩邊唯讀', '父行程自己的寫入權限也被收回。', '父子的 PTE 指向同一個 PFN，都唯讀。', { active: ['w0', 'w1'], focus: ['pt0.w', 'pt1.w'] }, { short: '父改唯讀', label: '逐步看兩份 PTE' });
v['t0.e'] = '沒有'; v.k = '—';
s('flush', 0, '失效', '讓舊的可寫翻譯消失，收回權限才算生效。', '<code>flush_tlb_mm()</code> 清掉整個 ASID。', { active: ['i0'], focus: ['t0.e'] }, { short: '失效父 TLB', label: '逐步看 TLB' });
T.phase('② 第一個寫的人');
v.c = '寫入 → fault'; v.k = 'do_wp_page'; v['t1.e'] = 'F1 唯讀';
s('excl', 1, '判斷', '子行程要寫：這張頁能直接給它嗎？', '看 exclusive 旗標和 refcount。還有別人在用，走複製。', { active: ['cf'], focus: ['f1.ref'] }, { short: '判斷', label: '逐步看判斷' });
Object.assign(v, { 't1.e': '沒有', 'pt1.pfn': '空', 'pt1.w': '—', 'f2.data': 'A', 'f2.ref': '1' });
s('clr', 1, '清舊翻譯', '先把舊條目拿掉，讓所有 CPU 忘記舊翻譯。', '新頁已抄好，<code>ptep_clear_flush()</code>。', { active: ['w1', 'i1'], focus: ['pt1.pfn'] }, { short: '先清再失效', label: '逐步看順序' });
Object.assign(v, { 'pt1.pfn': 'F2', 'pt1.w': '是', 'f2.map': '1', 'f2.ex': '1', 'f1.map': '1', 'f1.ref': '1', 't1.e': 'F2 可寫', 'f2.data': "A'", c: '寫入完成', k: '—' });
s('setn', 1, '換上新頁', '子行程的條目指向新頁，而且可寫。', '<code>set_pte_at()</code>，然後才減舊頁的 mapcount。', { active: ['w1'], focus: ['pt1.pfn'] }, { short: '裝上新條目', label: '逐步看登記與計數' });
T.phase('③ 另一邊後來寫');
v.p = '寫入 → fault'; v['f1.ex'] = '1'; v['pt0.w'] = '是'; v['t0.e'] = 'F1 可寫'; v['f1.data'] = "A''";
s('wpr', 0, '沿用', '只把權限放寬，不換頁，也不打擾別顆 CPU。', '只剩自己：不複製，原地打開寫入。', { active: ['w0'], focus: ['pt0.w'] }, { short: '放寬權限', label: '逐步看沿用' });
T.emit(path.join(__dirname, 'overview.html'));
