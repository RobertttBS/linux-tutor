'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const MH = 'include/linux/maple_tree.h';
const MC = 'lib/maple_tree.c';
const URL = 'https://github.com/torvalds/linux/commit/54a611b605901c7d5d05b6b8f5d04a6ceb0962aa';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('上回說到，XArray 用整數索引的每 6 bit 當路線。記憶體映射不是一個點，是一段區間，而且區間之間有空洞。')

.section('讓一個節點管很多段區間', {
  goal: '用一個位址走幾個節點就找到包住它的區間。',
  problem: '一個 process 有許多不重疊的映射（VMA）。缺頁給你一個位址。紅黑樹每個節點只放一段，走十幾層，每層讀一個散在各處的物件。' })
.p('maple tree 是 B-tree：一個節點放一排分界值和一排子指標。節點固定 256 位元組：')
.code({ file: MH, fn: 'struct maple_range_64 {', focus: { piv: { has: 'unsigned long pivot[MAPLE_RANGE64_SLOTS - 1];', refs: ['mn-p1'] }, slot: { has: 'void __rcu *slot[MAPLE_RANGE64_SLOTS];', refs: ['mn-s1'] } } })
.p('這是葉節點常用的格式：16 個 <code>slot</code>、15 個 <code>pivot</code>。<b><code>pivot[i]</code> 是 <code>slot[i]</code> 那一段的最後一個索引（包含）</b>。')
.p('<code>mm_mt</code> 開了 <code>MT_FLAGS_ALLOC_RANGE</code>，它的非葉節點是另一種格式。只有 10 格，多一排 <code>gap[]</code>：記每個子樹裡最大的空洞。', { cite: ['include/linux/mm_types.h', '#define MM_MT_FLAGS'] })
.code({ file: MH, fn: 'struct maple_arange_64 {', focus: { g: 'unsigned long gap[MAPLE_ARANGE64_SLOTS];' } })
.p('兩種格式都有 <code>pivot</code> 和 <code>slot</code>，查找走同一個迴圈：在節點裡找第一個大於等於目標的 pivot。')
.code({ file: MC, fn: 'static inline void *mtree_lookup_walk(struct ma_state *mas)', from: 'do {', to: '} while (!ma_is_leaf(type));', toNear: 3010,
  focus: { scan: 'if (pivots[offset] >= mas->index)', next: 'next = mt_slot(mas->tree, slots, offset);' } })
.p('用位址 <code>0x1800</code> 走一次。看它跟哪幾個 pivot 比過，最後停在第幾格：')
.fig({ type: 'tree', id: 'mn', title: '用 pivot 找出位址落在第幾格', alt: '四段位址對齊葉節點的四個 pivot 和四個 slot。0x0fff 比 0x1800 小，0x1fff 夠大，所以選第 1 格，也就是 VMA A', width: 390, height: 326,
  items: {
    frame: { shape: 'box', x: 195, y: 221, w: 382, h: 198, tone: 'plain' },
    q: { shape: 'text', x: 150, y: 18, label: '找 0x1800', size: 14 },
    at: { shape: 'text', x: 16, y: 102, label: '位址空間（寬度不按比例）', size: 14, anchor: 'start' },
    pt: { shape: 'text', x: 18, y: 163, label: 'pivot[i]：這一段的最後一個位址', size: 14, anchor: 'start' },
    st: { shape: 'text', x: 18, y: 302, label: 'slot[i]：這一段放什麼', size: 14, anchor: 'start' },
    r0: { shape: 'bar', x: 16, y: 66, w: 88, h: 34, label: '空洞', tone: 'mute' },
    i0: { shape: 'text', x: 60, y: 138, label: '第 0 格', size: 14 },
    p0: { shape: 'box', x: 60, y: 204, w: 84, h: 50, label: '0x0fff', sub: '太小', tone: 'plain' },
    s0: { shape: 'box', x: 60, y: 266, w: 84, h: 38, label: 'NULL', tone: 'mute' },
    r1: { shape: 'bar', x: 106, y: 66, w: 88, h: 34, label: 'VMA A', tone: 'accent' },
    i1: { shape: 'text', x: 150, y: 138, label: '第 1 格', size: 14 },
    p1: { shape: 'box', x: 150, y: 204, w: 84, h: 50, label: '0x1fff', sub: '夠大，選它', tone: 'warn' },
    s1: { shape: 'box', x: 150, y: 266, w: 84, h: 38, label: 'VMA A', tone: 'accent' },
    r2: { shape: 'bar', x: 196, y: 66, w: 88, h: 34, label: '空洞', tone: 'mute' },
    i2: { shape: 'text', x: 240, y: 138, label: '第 2 格', size: 14 },
    p2: { shape: 'box', x: 240, y: 204, w: 84, h: 50, label: '0x3fff', sub: '不用看', tone: 'plain' },
    s2: { shape: 'box', x: 240, y: 266, w: 84, h: 38, label: 'NULL', tone: 'mute' },
    r3: { shape: 'bar', x: 286, y: 66, w: 88, h: 34, label: 'VMA B', tone: 'ok' },
    i3: { shape: 'text', x: 330, y: 138, label: '第 3 格', size: 14 },
    p3: { shape: 'box', x: 330, y: 204, w: 84, h: 50, label: '0x4fff', sub: '不用看', tone: 'plain' },
    s3: { shape: 'box', x: 330, y: 266, w: 84, h: 38, label: 'VMA B', tone: 'ok' },
  },
  edges: { eq: { from: 'q', to: 'r1' } }, hot: ['r1', 'p1', 's1'],
  legend: '外框是一個葉節點。示意值，只畫前 4 格；葉節點有 15 個 pivot、16 個 slot。',
  caption: '空洞也佔一格（NULL）。所以區間不相鄰時，格子用得比較快。' })
.p('第 1 格的 pivot 是第一個大於等於 <code>0x1800</code> 的，所以答案是同一格的 slot：VMA A。VMA A 的範圍是 <code>[0x1000, 0x2000)</code>，存進樹時最後一個位址是 <code>vm_end - 1</code>，所以 pivot 是 <code>0x1fff</code>。如果位址落在空洞，查到的就是 <code>NULL</code>。', { cite: ['mm/vma.h', '__mas_set_range(&vmi->mas, vma->vm_start, vma->vm_end - 1);', 736] })
.conclude('<b>手法：把比較用的值集中放在一個小節點裡</b>，讀一個節點就能在十到十六段裡分出方向。',
  { proof: 'module：<code>sizeof(struct maple_node)=256</code>，在 arm64 佔 4 條 64 B 的 cache line（葉節點的 <code>parent</code> 和 <code>pivot</code> 在前 2 條）。1024 個相鄰的單點區間，樹高 <code>3</code>；同樣資料的 rbtree 深度 <code>18</code>。' })

.section('知道 VMA 樹為什麼換掉舊結構', {
  goal: '你能說出舊做法要維護哪些東西，以及換成一棵樹換到什麼。',
  problem: '很多教材寫「VMA 用紅黑樹加串列」。7.4 的 <code>mm_struct</code> 裡沒有這兩個東西。' })
.p('現在只有一個欄位：')
.code({ file: 'include/linux/mm_types.h', fn: 'struct mm_struct {', from: 'struct maple_tree mm_mt;', to: 'struct maple_tree mm_mt;', focus: { mt: 'struct maple_tree mm_mt;' } })
.p(`引入它的 <a href="${URL}">commit 54a611b6</a> 說明：maple tree 是 RCU-safe 的區間 B-tree，分支數非葉節點 10、葉節點 16，樹比紅黑樹矮，cache miss 較少。第一個使用者是 VMA，取代原本的 augmented rbtree、VMA 快取和串列，長期目標是減少 <code>mmap_lock</code> 爭用。`)
.p('舊的 augmented rbtree 是第 3 回那一招：每個節點的摘要 <code>rb_subtree_gap</code> 記子樹裡最大的空洞，讓 <code>mmap()</code> 找空閒位址時能剪枝（見 <a href="https://github.com/torvalds/linux/blob/v6.0/include/linux/mm_types.h">v6.0 的 mm_types.h</a>）。現在這個摘要就是 <code>gap[]</code>，預設由高位址往低找，呼叫 <code>mas_empty_area_rev()</code>；由低往高找才用 <code>mas_empty_area()</code>：', { cite: [['Documentation/core-api/maple_tree.rst', 'mas_empty_area_rev() searches for a gap starting at the highest index given'], ['mm/util.c', 'mm_flags_set(MMF_TOPDOWN, mm);']] })
.code({ file: 'mm/vma.h', fn: 'static inline int vma_iter_area_highest(struct vma_iterator *vmi, unsigned long min,', focus: { e: 'return mas_empty_area_rev(&vmi->mas, min, max - 1, size);' } })
.p('走訪 VMA 用 iterator，不再沿串列走：')
.code({ file: 'include/linux/mm.h', fn: '#define for_each_vma(__vmi, __vma)', end: 'while (((__vma) = vma_next(&(__vmi))) != NULL)', focus: { n: 'while (((__vma) = vma_next(&(__vmi))) != NULL)' } })
.fig({ type: 'table', id: 'cmp', title: '舊和新', cols: ['需要', '以前', '現在'], rows: [
  { cells: ['用位址找', 'augmented rbtree 加 VMA 快取', 'maple tree'] }, { cells: ['找空位（<code>mmap()</code>）', 'augmented rbtree 的 <code>rb_subtree_gap</code>', '<code>maple_arange_64</code> 的 <code>gap[]</code>'] }, { cells: ['照順序走', '串列', '同一棵樹的 iterator'] }, { cells: ['改動時要同步', '多個結構', '一棵樹'], cls: 'ok' } ] })
.conclude('<b>手法：一個結構能回答全部查詢，就不必讓多個結構保持一致。</b>',
  { proof: 'module 走訪 <code>insmod</code> 行程的 <code>mm_mt</code>：<code>count=8 map_count=8 mt_height=1</code>，8 個 VMA 全在一個節點裡。' })

.section('讓缺頁不搶整個位址空間的鎖', {
  goal: '多條 thread 同時缺頁，只鎖各自的 VMA。',
  problem: '<code>mmap_lock</code> 是整個 <code>mm</code> 一把。讀鎖雖然能共享，計數仍要在多核之間搬 cache line，而且一個 <code>mmap()</code> 的寫鎖會擋住所有 fault。' })
.p('使用者程式自己觸發缺頁時，arm64 的 fault handler 先試不拿 <code>mmap_lock</code> 的路徑。kernel 在 <code>copy_to_user()</code> 裡觸發的缺頁不試，直接拿 <code>mmap_lock</code>。先試的路徑是這個函式：',
  { cite: ['arch/arm64/mm/fault.c', 'if (!(mm_flags & FAULT_FLAG_USER))'] })
.code({ file: 'mm/mmap_lock.c', fn: 'struct vm_area_struct *lock_vma_under_rcu(struct mm_struct *mm,', from: 'retry:', to: 'vma = vma_start_read(mm, vma);',
  focus: { rcu: 'rcu_read_lock();', walk: 'vma = mas_walk(&mas);', lk: 'vma = vma_start_read(mm, vma);' } })
.p('RCU 下走樹，找到 VMA 後鎖它自己。鎖到之後再檢查位址還在範圍內，因為中間 VMA 可能被改過：')
.code({ file: 'mm/mmap_lock.c', fn: 'struct vm_area_struct *lock_vma_under_rcu(struct mm_struct *mm,', from: '/* Check if the vma we locked is the right one. */', to: 'return vma;', focus: { c: 'if (unlikely(address < vma->vm_start || address >= vma->vm_end)) {' } })
.p('<code>vma_start_read()</code> 回 <code>-EAGAIN</code> 代表這個 VMA 剛被換掉，函式 <code>goto retry</code> 重走樹。其他失敗回傳 <code>NULL</code>，呼叫者改走拿 <code>mmap_lock</code> 的舊路徑。', { cite: ['arch/arm64/mm/fault.c', 'vma = lock_vma_under_rcu(mm, addr);'] })
.p('讀者不拿鎖，節點可能正被換掉。maple tree 的規定是：拿掉的節點把 <code>parent</code> 指向自己，讀者讀完就檢查這個標記：')
.code({ file: MC, fn: 'static __always_inline bool ma_dead_node(const struct maple_node *node)', focus: { rmb: 'smp_rmb();', eq: 'return (parent == node);' } })
.fig({ type: 'chain', id: 'flt', items: [ { id: 'f1', fn: 'rcu_read_lock()', depth: 0 }, { id: 'f2', fn: 'mas_walk()', depth: 1, note: '遇到死節點就重走' }, { id: 'f3', fn: 'vma_start_read()', depth: 1, note: '只鎖這一段', cls: 'hot' }, { id: 'f4', fn: 'rcu_read_unlock()', depth: 0 }, { id: 'f5', fn: '檢查 vm_start / vm_end', depth: 0, cls: 'hot' } ] })
.aside('<p><code>mm_mt</code> 的旗標是 <code>MT_FLAGS_ALLOC_RANGE | MT_FLAGS_LOCK_EXTERN | MT_FLAGS_USE_RCU</code>。寫的一方不用樹內建的 spinlock，用 <code>mmap_lock</code>。要改 VMA 樹，先拿 <code>mmap_lock</code> 寫鎖，再對要改的 VMA 呼叫 <code>vma_start_write()</code>。細節在 <code>Documentation/mm/process_addrs.rst</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：先樂觀地查、鎖小的、再驗證；失敗就退回大鎖。</b>',
  { proof: '路徑由原始碼讀出。命中率沒有實測：未確認，可開 <code>CONFIG_PER_VMA_LOCK_STATS</code> 後讀 <code>/proc/vmstat</code> 的 <code>vma_lock_*</code>。', cite: ['include/linux/mm_types.h', '#define MM_MT_FLAGS'] })

.section('用對查找函式', {
  goal: '查到的 VMA 真的包住你的位址。',
  problem: '<code>find_vma()</code> 的名字像「找包住 addr 的 VMA」，但它的合約不是這樣。' })
.code({ file: 'mm/mmap.c', fn: 'struct vm_area_struct *find_vma(struct mm_struct *mm, unsigned long addr)', focus: { a: 'mmap_assert_locked(mm);', f: 'return mt_find(&mm->mm_mt, &index, ULONG_MAX);' } })
.p('它回傳「包住 <code>addr</code>，<b>或 <code>addr</code> 之後的第一段</b>」。所以呼叫端要自己比較 <code>vm_start &lt;= addr</code>。也要先拿 <code>mmap_lock</code>。',
  { cite: ['mm/mmap.c', '* Returns: The VMA associated with addr, or the next VMA.'] })
.fig({ type: 'memory', id: 'gap', title: 'addr 落在空洞時', regions: [
  { id: 'g-a', label: 'VMA A', w: 4, cls: 'data' }, { id: 'g-h', label: '空洞', sub: 'addr 在這', w: 3, cls: 'bad' }, { id: 'g-b', label: 'VMA B', sub: 'find_vma 回傳它', w: 4, cls: 'hot' } ],
  ptrs: [ { id: 'g-addr', label: 'addr', at: 'g-h' } ] })
.conclude('<b>常見錯法：以為 <code>find_vma()</code> 回傳非 NULL 就代表 <code>addr</code> 合法。</b>',
  { proof: 'module 把 <code>addr</code> 設在第二段開頭前 1 byte，<code>find_vma</code> 回傳的 VMA 起點在 <code>addr</code> 之上（印出 <code>1</code>）。' })

.section('依問題挑結構', {
  goal: '寫新程式時，能從查詢方式挑出結構。',
  problem: '這一章有五種結構。選錯了，以後改很貴。' })
.p('先問三件事：用什麼找？要不要順序？誰在併發讀？')
.fig({ type: 'table', id: 'pick', title: '對照表', cols: ['你的查詢', '用', '要付的代價'], rows: [
  { cells: ['只需要「全部走一遍」或拿著物件刪掉', '<code>list_head</code>', '查找是 O(n)'] },
  { cells: ['任意鍵，只要相等查找', '<code>hlist</code> / <code>hashtable.h</code>', '沒有順序；表大小要自己定'] },
  { cells: ['任意鍵，要順序或最小值', 'rbtree', '自己寫比較和鎖；旋轉時無鎖讀者可能漏掉'] },
  { cells: ['整數索引，密集', 'XArray', '稀疏時很費記憶體'] },
  { cells: ['不重疊的區間', 'maple tree', '節點要配置，插入可能失敗'] } ] })
.p('最後一欄的「可能失敗」是重要差別。<code>list_add()</code> 不配置記憶體，不會失敗。<code>xa_store()</code> 和 <code>mtree_store_range()</code> 要檢查回傳值。',
  { cite: [['include/linux/xarray.h', 'static inline int xa_err(void *entry)'], [MC, 'int mtree_store_range(struct maple_tree *mt, unsigned long index,']] })
.conclude('<b>先看查詢型態和併發需求，再看複雜度。</b>',
  { proof: '同樣 1024 個鍵：rbtree 深度 18，XArray 2 層，maple tree 高 3（<code>apps/ch02-lab</code>）。' })

.verify('<p>在 <code>B1</code> 跑 <code>apps/ch02-lab</code>（<code>n=1024</code>）：</p>' +
  '<pre>stride=1     ch02 rbtree depth=18 …   ch02 maple height=3\nstride=4096  ch02 rbtree depth=18 …   ch02 maple height=4\nch02 vma comm=insmod count=8 map_count=8 mt_height=1\nch02 vma find_vma(start-1) returns a vma above addr: 1</pre>' +
  '<p>rbtree 的形狀只看鍵的大小順序，間距不影響。maple tree 在間距變大時多一層，因為每個空洞也佔一格。</p>')
.emit();
