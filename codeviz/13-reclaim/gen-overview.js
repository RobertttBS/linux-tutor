'use strict';
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一份檔案內容和一個 anon 頁經過哪些地方',
  gist: '讀進來先放著，寫的晚點落盤；缺記憶體時挑舊的丟掉或換出，實在不行才殺行程。',
  variant: VARIANT, scale: '只畫主線，數值是示意。', notes: ['錯誤路徑、NUMA、MGLRU 不畫。'] });
code(T, {
  read: ['mm/filemap.c', 'static int filemap_get_pages(struct kiocb *iocb, size_t count,', 'filemap_get_pages()'],
  add: ['mm/filemap.c', 'int filemap_add_folio(struct address_space *mapping, struct folio *folio,', 'filemap_add_folio()'],
  dirty: ['mm/page-writeback.c', 'void __folio_mark_dirty(struct folio *folio, struct address_space *mapping,', '__folio_mark_dirty()'],
  flush: ['fs/fs-writeback.c', 'static long wb_do_writeback(struct bdi_writeback *wb)', 'wb_do_writeback()'],
  kswapd: ['mm/vmscan.c', 'static int balance_pgdat(pg_data_t *pgdat, int order, int highest_zoneidx)', 'balance_pgdat()'],
  shrink: ['mm/vmscan.c', 'static unsigned int shrink_folio_list(struct list_head *folio_list,', 'shrink_folio_list()'],
  remove: ['mm/vmscan.c', 'static int __remove_mapping(struct address_space *mapping, struct folio *folio,', '__remove_mapping()'],
  refault: ['mm/workingset.c', 'void workingset_refault(struct folio *folio, void *shadow)', 'workingset_refault()'],
  oom: ['mm/page_alloc.c', '__alloc_pages_may_oom(gfp_t gfp_mask, unsigned int order,', '__alloc_pages_may_oom()'],
}, {
  miss: ['read', 'page_cache_sync_ra(&ractl, last_index - index);'],
  insert: ['add', 'folio_add_lru(folio);'],
  mark: ['dirty', 'PAGECACHE_TAG_DIRTY);'],
  wb: ['flush', 'wrote += wb_check_background_flush(wb);'],
  wake: ['kswapd', 'balanced = pgdat_balanced(pgdat, sc.order, highest_zoneidx);'],
  refs: ['shrink', 'references = folio_check_references(folio, sc);'],
  swap: ['shrink', 'ret = folio_alloc_swap(folio);'],
  freeze: ['remove', 'if (!folio_ref_freeze(folio, refcount))'],
  back: ['refault', 'if (!workingset_test_recent(shadow, file, &workingset, true))'],
  kill: ['oom', 'if (out_of_memory(&oc) ||'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const P = (active, focus = [], values = {}) => ({ map: { active, focus, values } });
const S = (a, short, simple, text, p, drill) => T.step(a, text, Object.assign({ exec: 'narr', short, simple, P: p }, drill ? { drill: { page: 'folio.html', short: drill, label: '逐步看這個 folio' } } : {}));
S('miss', '沒命中', '快取沒有，就連後面幾頁一起讀。', 'XArray 查不到時，<code>page_cache_sync_ra()</code> 發出 readahead。', P(['look', 'io'], ['xa']));
S('insert', '掛上', '新內容先放進試用那堆。', '<code>filemap_add_folio()</code> 記帳、插進 XArray，再交給 <code>folio_add_lru()</code>。', P(['lru'], ['folio', 'in']), '掛上');
S('mark', '弄髒', '寫入只在記憶體做記號。', '寫入把 folio 弄髒，<code>__folio_mark_dirty()</code> 在 XArray 上打 <code>PAGECACHE_TAG_DIRTY</code>。', P(['ins'], ['xa', 'folio']));
S('wb', '寫回', '專人在背景把它寫下去。', 'flusher 的 <code>wb_do_writeback()</code> 依理由挑 inode 寫出。', P(['wb'], ['disk']));
S('wake', '缺記憶體', '空頁太少，背景 thread 起來收。', 'kswapd 的 <code>balance_pgdat()</code> 回收到某個 zone 回到 high 水位。cgroup 超限時則由行程自己回收。', P(['scan'], ['rc']));
S('refs', '過關', '拿下來的候選，剛用過的放回去。', '<code>shrink_folio_list()</code> 逐一檢查鎖、writeback、參照、映射、dirty。', P(['scan'], ['in', 'folio']));
S('swap', 'anon 換出', '沒有檔案可退的，先給它一個座位。', 'anon folio 先 <code>folio_alloc_swap()</code> 分一個槽，unmap 後寫出。', P(['wb'], ['disk']));
S('freeze', '移出', '確定沒人用，原位留一張紙條。', '<code>__remove_mapping()</code> 把引用計數凍到 0，格子換成 shadow。', P(['drop'], ['xa']), '凍結');
S('back', '回來', '剛丟就要用，代表丟錯了。', '再次讀入時，<code>workingset_refault()</code> 看 shadow 的距離，近的直接進 active。', P(['io', 'act'], ['ac']), '讀回來');
S('kill', 'OOM', '怎麼丟都不夠，才殺一個行程。', '回收沒有進展且重試用盡，<code>__alloc_pages_may_oom()</code> 呼叫 <code>out_of_memory()</code>。', P([], ['rc']));
T.emit(path.join(__dirname, 'overview.html'));
