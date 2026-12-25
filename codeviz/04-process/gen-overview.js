'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一次 fork，從系統呼叫到第一次寫入',
  gist: '造出子任務，複製位址區間的目錄，資料頁留到寫入時才複製。',
  lanes: ['父行程（kernel）', '子行程'], variant: VARIANT, scale: '敘述用，沒有真實數值',
  up: { href: 'intro.html', label: '回入門' }, notes: ['只走 fork 成功的路徑。', '不含 THP 與 swap。'] });
T.fn('kc', { file: 'kernel/fork.c', name: 'kernel_clone()', start: 2749 });
T.fn('cp', { file: 'kernel/fork.c', name: 'copy_process()', start: 2013 });
T.fn('mm', { file: 'kernel/fork.c', name: 'copy_mm()', start: 1559 });
T.fn('dup', { file: 'mm/mmap.c', name: 'dup_mmap()', start: 1708 });
T.fn('need', { file: 'mm/memory.c', name: 'vma_needs_copy()', start: 1542 });
T.fn('set', { file: 'mm/memory.c', name: '__copy_present_ptes()', start: 1124 });
T.fn('wp', { file: 'mm/memory.c', name: 'do_wp_page()', start: 4480 });
T.anchors({
  cp: ['kc', 2806, 'p = copy_process(NULL, trace, NUMA_NO_NODE, args);'],
  dts: ['cp', 2150, 'p = dup_task_struct(current, node);'],
  cmm: ['cp', 2310, 'retval = copy_mm(clone_flags, p);'],
  dmm: ['mm', 1585, 'mm = dup_mm(tsk, current->mm);'],
  mt: ['dup', 1728, '__mt_dup(&oldmm->mm_mt'],
  need: ['need', 1558, 'if (vma_has_anon_rmap(src_vma))'],
  wrp: ['set', 1155, 'wrprotect_ptes(src_mm, addr, src_pte, nr);'],
  flush: ['dup', 1878, 'flush_tlb_mm(oldmm);'],
  wake: ['kc', 2845, 'wake_up_new_task(p);'],
  wp: ['wp', 4572, 'return wp_page_copy(vmf);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
const s = (a, text, o) => T.step(a, text, { exec: 'narr', ...o });
T.phase('① 造出子任務');
s('cp', '<code>kernel_clone()</code> 呼叫 <code>copy_process()</code>。', { short: '開始', simple: '父行程請 kernel 造一個子任務。', P: { map: { focus: ['fork'] } } });
s('dts', '照抄 <code>task_struct</code>，換一塊新的 kernel stack。', { short: '抄外殼', simple: '先抄一份任務描述。', P: { map: { focus: ['fork'] } } });
s('cmm', '依旗標逐項複製或共享資源。<code>fork</code> 沒有 <code>CLONE_VM</code>。', { short: '接資源', simple: '逐項決定共用或複製。', P: { map: { focus: ['fork'] } } });
T.phase('② 複製位址空間');
s('dmm', '建一個新的 <code>mm_struct</code>。', { short: '新 mm', simple: '子行程要有自己的位址空間。', P: { map: { focus: ['cmm'], values: { cmm: '新的、空的' } } } });
s('mt', '整棵 VMA 樹照抄。', { short: '抄目錄', simple: '先把位址區間的目錄整份複製。', drill: { page: 'cow.html', short: '複製樹', label: 'fork 與寫入 fault' }, P: { map: { active: ['dupvma'], focus: ['cmm'] } } });
s('need', '每段 VMA 問一次：fault 補得回來嗎？補得回來就跳過。', { short: '挑著抄', simple: '匿名記憶體的 page table 一定要複製。', drill: { page: 'cow.html', short: '要複製', label: '哪些要複製' }, P: { map: { focus: ['fork'] } } });
s('wrp', '要抄的匿名頁：父子的 PTE 都改唯讀，指向同一頁。', { short: '共用唯讀', simple: '父行程自己也不能直接寫了。', drill: { page: 'cow.html', short: '唯讀 A', label: 'PTE 權限' }, P: { map: { active: ['wrp', 'setc'], focus: ['ppt', 'cpt'] } } });
s('flush', '清掉父行程的 TLB，舊的可寫翻譯失效。', { short: 'flush', simple: '清掉舊的翻譯快取，唯讀才真的生效。', drill: { page: 'cow.html', short: 'flush', label: 'TLB flush' }, P: { map: { active: ['flush'], focus: ['tlb'] } } });
T.phase('③ 執行與寫入');
s('wake', '子任務放進 runqueue。它第一次執行從 <code>ret_from_fork</code> 回到 user。', { lane: 1, short: '啟動', simple: '子任務開始可以被排程。', P: { map: { focus: ['cmm'] } } });
s('wp', '任一方寫唯讀頁就 fault。頁還有別人用就複製，只剩自己就改回可寫。', { lane: 1, short: '寫入', simple: '寫到唯讀頁，kernel 接手判斷。', drill: { page: 'cow.html', short: '子寫 A', label: '寫入 fault' }, P: { map: { active: ['cp', 'newpte'], focus: ['fault', 'ram'] } } });
T.emit(path.join(__dirname, 'overview.html'));
