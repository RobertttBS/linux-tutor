'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const GT = 'include/linux/gfp_types.h';
const SL = 'mm/slub.c';

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('上回說到，SLUB 把小物件的配置做成從陣列取指標。整條路上，配置器的每個決定（能不能睡、能拿多深、重試多久）都看呼叫端給的 <code>gfp_t</code>。這回換你站在呼叫端。')

.section('看懂五個常用旗標各少了什麼', {
  goal: '看到任何一個 <code>GFP_*</code>，就知道它放棄了哪些能力。',
  problem: '旗標有二十幾個位元，名字看起來像優先權。用錯的後果很不對稱：太寬鬆會死鎖，太嚴會在壓力下失敗。' })
.p('常用的幾個其實是少數位元的組合。定義就在一起：')
.code({ file: GT, fn: '#define GFP_ATOMIC	(__GFP_HIGH|__GFP_KSWAPD_RECLAIM)', from: '#define GFP_ATOMIC', to: '#define GFP_NOFS	(__GFP_RECLAIM | __GFP_IO)', end: '#define GFP_NOFS',
  focus: { a: '#define GFP_ATOMIC', k: '#define GFP_KERNEL	(', nw: '#define GFP_NOWAIT', io: '#define GFP_NOIO', fs: '#define GFP_NOFS' } })
.fig({ type: 'table', id: 'flags', cols: ['旗標', 'kswapd', 'direct reclaim', 'I/O', '檔案系統', '保留量'], rows: [
    { cells: ['<code>GFP_KERNEL</code>', '可', '可', '可', '可', '一般'] },
    { cells: ['<code>GFP_NOFS</code>', '可', '可', '可', '否', '一般'] },
    { cells: ['<code>GFP_NOIO</code>', '可', '可', '否', '否', '一般'] },
    { cells: ['<code>GFP_NOWAIT</code>', '可', '否', '—', '—', '一般，且不印警告'] },
    { cells: ['<code>GFP_ATOMIC</code>', '可', '否', '—', '—', '可動用保留'], cls: 'hot' } ] })
.p('選法只要問兩件事：現在能不能睡？睡著做回收會不會回到我自己？能睡就用 <code>GFP_KERNEL</code>。不能睡先考慮 <code>GFP_NOWAIT</code>，真的不能失敗且有道理才用 <code>GFP_ATOMIC</code>。')
.aside('<p><code>GFP_ATOMIC</code> 和 <code>GFP_NOWAIT</code> 都不支援 NMI；在 <code>PREEMPT_RT</code> 下，持有 <code>raw_spin_lock</code> 或 <code>preempt_disable()</code> 的區段也不支援。NMI 和類似環境用 <code>kmalloc_nolock()</code>。使用者空間觸發的配置要加 <code>__GFP_ACCOUNT</code>（<code>GFP_KERNEL_ACCOUNT</code>），算到該 cgroup。</p>', { kind: 'deep' })
.conclude('<b>GFP 是呼叫端對環境的宣告，不是重要性的等級。</b>',
  { proof: '<code>GFP_ATOMIC</code> 只有 <code>__GFP_HIGH|__GFP_KSWAPD_RECLAIM</code>，沒有 <code>__GFP_DIRECT_RECLAIM</code>。', cite: [GT, 'GFP_ATOMIC users can not sleep and need the allocation to succeed'] })

.section('用範圍標記取代逐一修改旗標', {
  goal: '持有檔案系統鎖的整段程式，裡面所有配置自動變成 NOFS。',
  problem: '檔案系統拿著自己的鎖時，回收可能回頭呼叫同一個檔案系統寫出資料，要拿同一把鎖，死鎖。問題是這段程式呼叫了很深的函式，每個配置點都要改旗標，而且其中很多是別人寫的。' })
.p('解法是在行程上掛一個旗標，配置器入口自動套用：')
.code({ file: 'include/linux/sched/mm.h', fn: 'static inline gfp_t current_gfp_context(gfp_t flags)', focus: { io: 'flags &= ~(__GFP_IO | __GFP_FS);', fs: 'flags &= ~__GFP_FS;' } })
.p('用法是成對的 save/restore。save 回傳的是這次新設上去的位元（原本就有的不算），restore 只清掉這些，所以可以巢狀。要注意：<code>NOFS</code> 解得開死鎖的前提，是回收端看到沒有 <code>__GFP_FS</code> 就不去碰那把鎖。檔案系統的回收端有做這個檢查。')
.code({ file: 'include/linux/sched/mm.h', fn: 'static inline unsigned memalloc_flags_save(unsigned flags)', focus: { o: 'unsigned oldflags = ~current->flags & flags;', s: 'current->flags |= flags;' } })
.fig({ type: 'flow', id: 'scope', title: '範圍裡的每次配置都被降級', nodes: [
    { id: 'a', label: 'nofs_save()', sub: 'memalloc_ 開頭', kind: 'code', col: 1, row: 1 },
    { id: 'b', label: '深處的 kmalloc', sub: 'GFP_KERNEL 沒改', kind: 'code', col: 2, row: 1 },
    { id: 'c', label: 'current_gfp_context()', sub: '拿掉 __GFP_FS', kind: 'note', col: 2, row: 2 },
    { id: 'd', label: 'nofs_restore()', sub: 'memalloc_ 開頭', kind: 'code', col: 3, row: 1 } ],
  edges: [ { from: 'a', to: 'b', kind: 'call' }, { from: 'b', to: 'c', kind: 'call' }, { from: 'b', to: 'd', kind: 'call' } ] })
.aside('<p>文件建議：標出「哪一段不能重入」，並寫一行原因，勝過到處寫 <code>GFP_NOFS</code>。自己新寫的程式不要直接用 <code>GFP_NOFS</code>/<code>GFP_NOIO</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：把限制掛在執行緒上，讓它自動傳到所有被呼叫者</b>，而不是改每個參數。',
  { proof: '<code>__alloc_frozen_pages_noprof()</code> 在開始時呼叫 <code>gfp = current_gfp_context(gfp);</code>。', cite: ['mm/page_alloc.c', 'gfp = current_gfp_context(gfp);', 5507] })

.section('按大小和連續性需求選 API', {
  goal: '一眼決定用 kmalloc、slab cache、vmalloc、kvmalloc 還是直接要頁。',
  problem: '四種介面背後成本差很多：<code>kmalloc</code> 快而且實體連續，但大塊容易失敗；<code>vmalloc</code> 大塊容易成功，但要建 page table。' })
.p('<code>kmalloc</code> 按大小分一組預建的 cache；超過 cache 上限（8 KiB）直接向 buddy 要：')
.code({ file: 'include/linux/slab.h', fn: 'static __always_inline __alloc_size(1) void *_kmalloc_noprof(size_t size, gfp_t flags, kmalloc_token_t token)', focus: { c: 'if (__builtin_constant_p(size) && size) {', l: 'return __kmalloc_large_noprof(size, flags);', idx: 'index = kmalloc_index(size);' } })
.p('大小是常數時，編譯器直接選好 cache，執行期連查表都省了。要配置一個物件，新程式碼用型別化的寫法，旗標省略就是 <code>GFP_KERNEL</code>：')
.code({ file: 'include/linux/slab.h', fn: '#define __alloc_objs(KMALLOC, GFP, TYPE, COUNT)', focus: { s: 'const size_t __obj_size = size_mul(sizeof(TYPE), COUNT);', c: '(TYPE *)KMALLOC(__obj_size, GFP);' } })
.p('<code>size_mul()</code> 讓乘法溢位飽和而不是繞回小數字。回傳值有正確型別，不用自己寫 <code>sizeof</code>。')
.p('<code>kvmalloc</code> 先試 kmalloc，失敗才 vmalloc。重點在它對第一次嘗試做的調整：')
.code({ file: SL, fn: 'static gfp_t kmalloc_gfp_adjust(gfp_t flags, size_t size)', focus: { w: 'flags |= __GFP_NOWARN;', d: 'flags &= ~__GFP_DIRECT_RECLAIM;' } })
.p('大塊時第一次不做 direct reclaim：有後備方案就不值得花力氣。')
.fig({ type: 'table', id: 'api', cols: ['需要', '用什麼', '注意'], rows: [
    { cells: ['小物件、buffer', '<code>kzalloc_obj()</code>、<code>kzalloc()</code>', '實體連續'] },
    { cells: ['很多同型物件、要 ctor 或 RCU 型別安全', '<code>kmem_cache_create()</code>', '清理時先還完物件'] },
    { cells: ['可能很大、不需實體連續', '<code>kvmalloc()</code> + <code>kvfree()</code>', '別用在 spinlock 內'] },
    { cells: ['大、只在行程環境', '<code>vmalloc()</code>', '<code>vfree()</code> 可能睡'] },
    { cells: ['整頁、要自己映射或做 DMA', '<code>alloc_pages()</code>、DMA API', 'DMA 用 <code>dma_alloc_*</code>'] },
    { cells: ['不能失敗、可以睡', '<code>mempool</code>', '庫存空了就睡著等'] },
    { cells: ['不能睡', '事先配好；或 <code>mempool</code> 並處理 NULL', '沒有「一定成功」的介面'], cls: 'hot' } ] })
.aside('<p><code>vfree()</code> 在中斷裡被呼叫時改走 <code>vfree_atomic()</code> 延後處理。<code>vmalloc</code> 現在會先嘗試大 order 的頁，拿得到就是連續的，但<b>介面不保證</b>。把 <code>vmalloc</code> 的位址拿去做 DMA 或 <code>virt_to_phys()</code> 是錯的。</p>', { kind: 'warn' })
.conclude('<b>手法：給呼叫端按需求分級的介面，並提供「先便宜再昂貴」的組合版</b>（<code>kvmalloc</code>）。',
  { proof: 'module <code>mode=api</code>：<code>kmalloc(100)</code> 實得 128；<code>kmalloc(8193)</code> 實得 16384；<code>kmalloc(8M)</code> 回 NULL，<code>kvmalloc(8M)</code> 成功。', cite: ['Documentation/core-api/memory-allocation.rst', 'If you are not sure whether the allocation size is too large for'] })

.section('給不能失敗的路徑事先留一池', {
  goal: '回收路徑上的配置，在記憶體耗盡時仍然前進得了。',
  problem: '把髒頁寫回磁碟要配置 I/O 請求結構。如果這時配置失敗，就無法寫出、無法回收、更沒有記憶體。<code>__GFP_NOFAIL</code> 只會原地重試，解不開這個環。' })
.p('<b>mempool</b> 在平常就配好一批元素放著。要用時先走一般配置，失敗才動用庫存。保證只在旗標帶 <code>__GFP_DIRECT_RECLAIM</code>（能睡）時成立；不能睡時庫存空了就回 <code>NULL</code>，呼叫端要處理：')
.code({ file: 'mm/mempool.c', fn: 'void *mempool_alloc_noprof(struct mempool *pool, gfp_t gfp_mask)', from: 'repeat_alloc:', to: 'return element;', title: 'mempool_alloc()（節錄）', skip: [['if (should_fail_ex(&fail_mempool_alloc, 1, FAULT_NOWARN)) {', '} else {']],
  focus: { a: 'element = pool->alloc(gfp_temp, pool->pool_data);', p: 'if (!mempool_alloc_from_pool(pool, &element, 1, 0, gfp_temp)) {', w: 'if (gfp_mask & __GFP_DIRECT_RECLAIM) {' } })
.p('第一次嘗試的旗標刻意很弱，拿掉回收和 I/O，也禁止動保留量：')
.code({ file: 'mm/mempool.c', fn: 'static inline gfp_t mempool_adjust_gfp(gfp_t *gfp_mask)', focus: { a: '*gfp_mask |= __GFP_NOMEMALLOC | __GFP_NORETRY | __GFP_NOWARN;', b: 'return *gfp_mask & ~(__GFP_DIRECT_RECLAIM | __GFP_IO);' } })
.fig({ type: 'flow', id: 'mp', title: 'mempool 的三層', nodes: [
    { id: 'n', label: '一般配置（輕量）', sub: '失敗才往右', kind: 'code', col: 1, row: 1 },
    { id: 'p', label: '庫存', sub: '固定數量', kind: 'mem', col: 2, row: 1 },
    { id: 'w', label: '睡著等別人還', sub: '醒來重新配置', kind: 'note', col: 3, row: 1 } ],
  edges: [ { from: 'n', to: 'p', kind: 'call' }, { from: 'p', to: 'w', kind: 'call' } ] })
.aside('<p>保證前進的前提是「用掉的元素一定會在有限時間內還回來」。如果一個路徑需要同一個池兩個元素才能完成第一個，多個執行緒互等就卡死。block 層和檔案系統用這個手法時，池的大小是按這個前提算的。</p>', { kind: 'warn' })
.conclude('<b>手法：用固定預留量換「保證前進」</b>，前提是呼叫端能睡、元素一定會歸還。',
  { proof: '未確認：本章沒有實測 mempool 耗盡。可開 <code>CONFIG_FAULT_INJECTION</code> 的 <code>fail_mempool_alloc</code> 強迫走庫存。', cite: ['mm/mempool.c', 'Wait for someone else to return an element to @pool, but wake'] })

.section('讓釋放端只靠位址就找到歸屬', {
  goal: '<code>kfree()</code> 只收一個指標，也能還到正確的地方。',
  problem: '<code>kfree()</code> 不收大小，也不收 cache。物件可能來自 SLUB，也可能是超過 8 KiB、直接向 buddy 要的整頁。位址本身要能回答這個問題。' })
.p('答案就是回 1 的戶口：位址換成 <code>struct page</code>，看它是不是 slab。')
.code({ file: SL, fn: 'void kfree(const void *object)', focus: { z: 'if (unlikely(ZERO_OR_NULL_PTR(object)))', pg: 'page = virt_to_page(object);', sl: 'slab = page_slab(page);', big: 'free_large_kmalloc(page, (void *)object);', f: 'slab_free(s, slab, x, _RET_IP_);' } })
.p('<code>NULL</code> 直接返回，所以錯誤路徑不用先判斷。是 slab 就從 <code>slab-&gt;slab_cache</code> 得到 cache；不是就當大塊 <code>kmalloc</code> 釋放。')
.fig({ type: 'table', id: 'pair', cols: ['用什麼配的', '用什麼還', '錯用的結果'], rows: [
    { cells: ['<code>kmalloc</code>、<code>kmem_cache_alloc</code>', '<code>kfree</code> / <code>kvfree</code>；cache 物件慣用 <code>kmem_cache_free</code>', '—'] },
    { cells: ['<code>vmalloc</code>', '<code>vfree</code> / <code>kvfree</code>', '用 <code>kfree</code> 會找錯歸屬'], cls: 'hot' },
    { cells: ['<code>kvmalloc</code>', '<code>kvfree</code>', '同上'] },
    { cells: ['<code>alloc_pages</code>', '<code>__free_pages</code>（同一個 order）', 'order 不同會留下或多還頁'] } ] })
.aside('<p>錯誤路徑的常見寫法是 <code>goto</code> 依配置的反順序釋放；新程式碼也可以用 <code>__free(kfree)</code> 這類 scope 清理標記，讓變數離開作用域時自動釋放。重複釋放和用完還讀，用 B2 的 KASAN 抓（見下一節）。</p>', { kind: 'deep' })
.conclude('<b>手法：讓中繼資料可以由位址推出</b>，釋放介面就不必讓呼叫端記帳。',
  { proof: 'module <code>mode=api</code> 對 <code>kmalloc</code>、<code>vmalloc</code>、<code>kvmalloc</code> 的結果一律用 <code>kvfree()</code>，沒有任何告警。', cite: ['mm/slub.c', '/* kmalloc_nolock() doesn\'t support large kmalloc */'] })

.section('用除錯核心抓出寫錯的旗標', {
  goal: '在沒有發生死鎖的那一次，就抓到會死鎖的寫法。',
  problem: '錯的旗標平常完全正常。只有記憶體剛好吃緊、剛好走到回收、剛好回收到同一把鎖時才出事。靠測試幾乎碰不到。' })
.p('兩個檢查點掛在每次配置的入口，和回收有沒有真的發生無關：')
.code({ file: 'include/linux/sched/mm.h', fn: 'static inline void might_alloc(gfp_t gfp_mask)', focus: { a: 'fs_reclaim_acquire(gfp_mask);', r: 'fs_reclaim_release(gfp_mask);', s: 'might_sleep_if(gfpflags_allow_blocking(gfp_mask));' } })
.p('第一個向 lockdep 假裝「這裡會拿 <code>fs_reclaim</code> 這把虛擬鎖」，於是任何「回收時會拿的鎖」和「配置時手上的鎖」之間的循環都看得到。第二個在不能睡的環境配置可睡記憶體時告警。')
.fig({ type: 'flow', id: 'dd', title: 'lockdep 推出的死鎖環', nodes: [
    { id: 'm', label: 'my_mutex', kind: 'mem', col: 1, row: 1 },
    { id: 'f', label: 'fs_reclaim', sub: '虛擬鎖', kind: 'note', col: 3, row: 1 },
    { id: 'a', label: '路徑 A', sub: '持 mutex 時 kmalloc', kind: 'code', col: 2, row: 1 },
    { id: 'b', label: '路徑 B', sub: '回收中拿 mutex', kind: 'code', col: 2, row: 2 } ],
  edges: [ { from: 'm', to: 'a', kind: 'data' }, { from: 'a', to: 'f', kind: 'call', label: '回收' }, { from: 'f', to: 'b', kind: 'call' }, { from: 'b', to: 'm', kind: 'back', label: '要 mutex' } ] })
.aside('<p>修法不是改用 <code>GFP_ATOMIC</code>（那只是把死鎖換成偶發失敗）。通常是：在拿鎖前先配好；或讓回收端改用 trylock，或檢查 <code>sc-&gt;gfp_mask</code> 後放棄。<code>memalloc_nofs_save()</code> 單獨用不夠：它讓 lockdep 安靜，但直接回收仍會呼叫 shrinker，回收端不檢查旗標的話死鎖還在。<code>memalloc_noreclaim_save()</code> 也不是修法：範圍內的配置不看水位、能吃光保留量。</p>', { kind: 'warn' })
.conclude('<b>手法：讓檢查對「可能發生」的路徑生效</b>，不必真的走到。寫 driver 時用除錯 kernel 跑一次錯誤路徑。',
  { proof: 'B2 上兩個錯法都被抓到，B1 上一個字都沒有（見驗收）。', cite: ['include/linux/sched/mm.h', 'Similar to might_sleep() and other annotations, this can be used in functions'] })

.verify('<p><code>apps/ch11-lab/debug.sh</code> 依序跑 module 的三個錯誤 mode：<code>atomic_sleep</code>（spinlock 中 <code>GFP_KERNEL</code>）、<code>reclaim_loop</code>（模擬回收路徑和配置路徑互鎖）、<code>uaf</code>（<code>kfree</code> 之後讀）。</p>' +
  '<pre>tools/module.sh apps/ch11-lab b2\ntools/vm.sh env SMP=1 MODS=apps/ch11-lab/mm11.ko TEST=apps/ch11-lab/debug.sh tools/qemu.sh b2</pre>' +
  '<p>B2 上的輸出（節錄；行程號和位址每次不同）：</p><pre>BUG: sleeping function called from invalid context at include/linux/sched/mm.h:322\nin_atomic(): 1, irqs_disabled(): 0\n #0: (my_spin){+.+.}-{3:3}, at: mm11_init\n\nWARNING: possible circular locking dependency detected\ninsmod is trying to acquire lock: (my_mutex), at: mm11_init\nbut task is already holding lock: (fs_reclaim), at: mm11_init\n\nBUG: KASAN: slab-use-after-free in mm11_init\nRead of size 1 at addr ... \nAllocated by task ... / Freed by task ...\n which belongs to the cache kmalloc-64 of size 64</pre>' +
  '<p>B1 上同樣三個 mode 只印出 <code>returned a pointer</code>、<code>reclaim_loop done</code>、<code>uaf read done</code>。對照目標：宣告的環境和實際不符，是靠除錯 kernel 在<b>沒有出事的那一次</b>抓到的。提交任何碰鎖或配置的 patch 之前，用這樣的 build 跑過。</p>')
.emit();
