// Memory sharing: objects appear and arrows are redirected, nothing else moves.
module.exports = {
  title: 'fork 之後，誰寫入誰才複製',
  alt: '父子行程的 PTE 先唯讀指向同一個實體頁；子行程寫入時複製出新頁；父行程再寫入時直接重用舊頁',
  width: 390, height: 270,
  legend: '只畫一個私有匿名頁，沒有被釘住，也沒有其他使用者。RO＝唯讀，RW＝可寫。',
  code: { cite: 'mm/memory.c', lines: [
    'wrprotect_ptes(src_mm, addr, src_pte, nr);',
    'pte = pte_wrprotect(pte);',
    'err = __wp_page_copy_user(&new_folio->page, vmf->page, vmf);',
    'set_pte_at(mm, vmf->address, vmf->pte, entry);',
    'wp_page_reuse(vmf, folio);' ] },
  items: {
    pt: { shape: 'text', x: 72, y: 22, label: '頁表項（PTE）', size: 14 },
    ft: { shape: 'text', x: 300, y: 22, label: '實體頁', size: 14 },
    pp: { shape: 'box', x: 72, y: 80, w: 120, h: 54, label: '父 PTE', sub: 'RW', tone: 'ok' },
    cp: { shape: 'box', x: 72, y: 200, w: 120, h: 54, label: '子 PTE', sub: 'RO', tone: 'warn' },
    A: { shape: 'box', x: 300, y: 80, w: 150, h: 54, label: '頁 A', sub: '內容：舊資料', tone: 'accent' },
    B: { shape: 'box', x: 300, y: 200, w: 150, h: 54, label: '頁 B', sub: '內容：舊資料', tone: 'accent' } },
  edges: { 'pp-A': { from: 'pp', to: 'A' }, 'cp-A': { from: 'cp', to: 'A' }, 'cp-B': { from: 'cp', to: 'B' } },
  hidden: ['cp', 'B', 'cp-A', 'cp-B'],
  steps: [
    { say: 'fork 之前，只有父行程指向頁 A，可以直接寫。' },
    { say: 'fork 不複製頁 A。它先把父 PTE 改成唯讀。', line: 0, set: { pp: { sub: 'RO', tone: 'warn' } }, hot: ['pp'] },
    { say: '子行程拿到一份同樣唯讀的 PTE，兩邊共用頁 A。讀取不會觸發 fault。', line: 1, show: ['cp', 'cp-A'], hot: ['cp-A'] },
    { say: '子行程寫入，權限不符，觸發 page fault。kernel 配置頁 B，並把 A 的內容複製過去。', line: 2, show: ['B'], hot: ['B'] },
    { say: '子 PTE 改指頁 B，並且可寫。回到使用者空間重做剛才的寫入。', line: 3, show: ['cp-B'], hide: ['cp-A'],
      set: { cp: { sub: 'RW', tone: 'ok' } }, hot: ['cp-B'] },
    { say: '父行程後來也寫入。頁 A 已經沒有別人在用，所以不複製，直接改回可寫。', line: 4,
      set: { pp: { sub: 'RW', tone: 'ok' }, B: { sub: '內容：新資料' } }, hot: ['pp'] } ],
};
