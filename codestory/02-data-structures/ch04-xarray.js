'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const XH = 'include/linux/xarray.h';
const XC = 'lib/xarray.c';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('上回說到，rbtree 靠使用者寫的比較決定往左或往右。很多 kernel 物件的鍵本來就是整數：檔案的第幾頁、PID、各種 ID。整數可以直接拿來當路線。')

.section('讓索引自己決定往哪裡走', {
  goal: '查一個整數索引，每層只做移位和遮罩，不比較任何鍵。',
  problem: '陣列查得快，但索引範圍是 64 位元，不能整個配置。hash table 沒有順序。紅黑樹每層要讀一個物件、比一次鍵。' })
.p('把索引切成幾段，每段 6 bit，對應一層。節點就是一個 64 格的指標陣列：')
.code({ file: XH, fn: 'struct xa_node {', focus: { sh: { has: 'unsigned char	shift;', refs: ['x-root', 'x-leaf'] }, sl: 'void __rcu	*slots[XA_CHUNK_SIZE];' } })
.p('<code>shift</code> 說明這個節點看索引的哪一段。取格子就是一行：')
.code({ file: XC, fn: 'static unsigned int get_offset(unsigned long index, struct xa_node *node)', focus: { o: 'return (index >> node->shift) & XA_CHUNK_MASK;' } })
.p('64 格來自 <code>XA_CHUNK_SHIFT</code> = 6（<code>B1</code> 沒開 <code>CONFIG_BASE_SMALL</code>）。', { cite: [XH, '(IS_ENABLED(CONFIG_BASE_SMALL) ? 4 : 6)'] })
.fig({ type: 'memory', id: 'idx', title: '索引 4096 怎麼切（兩層節點之上再一層）', regions: [
  { id: 'x-top', label: 'bit 17…12', sub: 'offset = 1', w: 3, cls: 'meta' }, { id: 'x-root', label: 'bit 11…6', sub: 'offset = 0', w: 3, cls: 'info' }, { id: 'x-leaf', label: 'bit 5…0', sub: 'offset = 0', w: 3, cls: 'hot' } ],
  caption: '4096 = 1 × 64² + 0 × 64 + 0。shift 依序是 12、6、0。' })
.conclude('索引的每 6 bit 是一層的格子號碼，查找是「移位、遮罩、讀一格」的重複。',
  { proof: 'module 放入索引 0…1023：<code>levels=2 nodes=17</code>（16 個葉節點加 1 個根）。' })

.section('讓樹只長到需要的高度', {
  goal: '空陣列不配置任何節點；索引變大時，樹往上長。',
  problem: '固定高度要能放 64 位元索引，需要 11 層。多數陣列只有幾百個連續索引。' })
.p('起點是一個很小的結構，只有鎖、旗標和一個根指標：')
.code({ file: XH, fn: 'struct xarray {', focus: { head: 'void __rcu *	xa_head;' } })
.p('<code>xa_head</code> 有三種可能：<code>NULL</code>（空）、唯一的 entry（只有索引 0 時，直接存物件指標）、指向 <code>xa_node</code>。', { cite: [XH, 'If the only non-NULL entry in the array is at index 0, @xa_head is that'] })
.p('怎麼分辨指標和節點？<b>看低位</b>。節點位址對齊，低兩位本來是 00；存進樹裡時 OR 上 2，變成二進位 <code>10</code>：')
.code({ file: XH, fn: 'static inline void *xa_mk_node(const struct xa_node *node)', focus: { m: 'return (void *)((unsigned long)node | 2);' } })
.p('一般物件指標至少 4 byte 對齊，低兩位是 00。這跟上回的顏色是同一招。整數值也可以直接存（<code>xa_mk_value()</code>），不必配置物件。',
  { cite: ['Documentation/core-api/xarray.rst', 'Normal pointers may be stored in the XArray directly.  They must be 4-byte'] })
.p('索引超過目前範圍時，<code>xas_expand()</code> 在舊根上面疊新節點：舊根變成新節點的第 0 格。')
.code({ file: XC, fn: 'static int xas_expand(struct xa_state *xas, void *head)', from: 'while (max > max_index(head)) {', to: 'rcu_assign_pointer(xa->xa_head, head);', skip: [['/* Propagate the aggregated mark info to the new child */', 'mark_inc(mark);']],
  focus: { z: 'RCU_INIT_POINTER(node->slots[0], head);', pub: 'rcu_assign_pointer(xa->xa_head, head);' } })
.p('新節點填好之後，才用 <code>rcu_assign_pointer()</code> 換掉根。不拿鎖的讀者看到的永遠是舊樹或完整的新樹。')
.fig({ type: 'flow', id: 'grow', title: '往上長，不搬資料', nodes: [
  { id: 'g-old', label: '舊根', sub: 'shift 0', kind: 'mem', col: 1, row: 2 }, { id: 'g-new', label: '新根', sub: 'shift 6', kind: 'ok', col: 1, row: 1 }, { id: 'g-new2', label: '新葉', sub: 'shift 0', kind: 'mem', col: 2, row: 2 } ],
  edges: [ { from: 'g-new', to: 'g-old', kind: 'data', label: 'slots[0]' }, { from: 'g-new', to: 'g-new2', kind: 'data', label: 'slots[n]' } ] })
.conclude('<b>手法：高度隨最大索引長；長高只是在頂端加節點，舊資料原地不動。</b>',
  { proof: '1024 個索引，間距 1：2 層 17 個節點。間距 4096：4 層 2065 個節點，每個 576 B。' })

.section('讓讀的一方不拿鎖', {
  goal: '查找和修改可以同時發生，讀者不會拿到被釋放的節點或錯的物件。',
  problem: '寫的一方會換節點、移除 entry。讀者如果不拿鎖，手上的指標可能剛好被換掉。' })
.p('一般介面 <code>xa_load()</code> 自己包了 RCU：')
.code({ file: XC, fn: 'void *xa_load(struct xarray *xa, unsigned long index)', focus: { l: 'rcu_read_lock();', w: 'entry = xa_zero_to_null(xas_load(&xas));', re: '} while (xas_retry(&xas, entry));' } })
.p('<code>xas_retry()</code> 處理一個特殊值：寫者改樹時可能讓讀者看到 retry entry，看到就從根重走。')
.p('RCU 只保證節點記憶體還在，不保證<b>物件</b>還在原處。page cache 是 XArray 最大的使用者，它的查找多做兩步：')
.code({ file: 'mm/filemap.c', fn: 'void *filemap_get_entry(struct address_space *mapping, pgoff_t index)', from: 'rcu_read_lock();', to: 'out:',
  focus: { get: 'if (!folio_try_get(folio))', chk: 'if (unlikely(folio != xas_reload(&xas))) {' } })
.p('先試著加 refcount（<code>folio_try_get</code>，已經歸零就失敗）。再重讀同一格，確認還是同一個 folio。任一步失敗就重來。')
.fig({ type: 'chain', id: 'steps', items: [ { id: 's1', fn: 'rcu_read_lock()', depth: 0 }, { id: 's2', fn: 'xas_load()', depth: 1, note: '找到 folio' }, { id: 's3', fn: 'folio_try_get()', depth: 1, note: '拿 reference，可能失敗', cls: 'hot' }, { id: 's4', fn: 'xas_reload()', depth: 1, note: '再讀一次，要相同', cls: 'hot' }, { id: 's5', fn: 'rcu_read_unlock()', depth: 0 } ] })
.aside('<p><b>鎖的規則：</b><code>xa_load()</code> 這類讀取用 RCU；<code>xa_store()</code>、<code>xa_erase()</code> 自己拿 <code>xa_lock</code>；<code>__xa_store()</code> 這類雙底線版本假設呼叫者已經拿著。中斷也會改陣列時，要用 <code>_irq</code> 或 <code>_bh</code> 版本。</p>', { kind: 'warn' })
.conclude('<b>手法：RCU 找到物件後，「拿 reference，再驗證一次」</b>。',
  { proof: '程式本身可讀出這三步。併發情況沒有實測：未確認，可在 <code>filemap_get_entry</code> 的 <code>goto repeat</code> 下 kprobe 計數。', cite: ['Documentation/core-api/xarray.rst', 'Takes RCU read lock:'] })

.section('看出同一棵樹藏在哪些地方', {
  goal: '看到 page cache 或 ID 分配時，知道底下都是 XArray。',
  problem: '讀原始碼會遇到 <code>i_pages</code>、<code>idr_find</code>、<code>radix_tree_lookup</code> 三種名字。' })
.p('page cache 把每個檔案的頁放在 <code>address_space</code> 的 <code>i_pages</code>，索引是檔案內第幾頁：')
.code({ file: 'include/linux/fs.h', fn: 'struct address_space {', from: 'struct address_space {', to: 'struct xarray		i_pages;', title: 'struct address_space（節錄）', focus: { p: 'struct xarray		i_pages;' } })
.p('IDR 是「給我一個沒用過的整數 ID」的舊介面，文件標為 deprecated，新程式改用 XArray。讀舊程式仍會遇到，它的本體也是這棵樹：', { cite: ['Documentation/core-api/idr.rst', 'The IDR interface is deprecated'] })
.code({ file: 'include/linux/idr.h', fn: 'struct idr {', focus: { rt: 'struct radix_tree_root	idr_rt;' } })
.p('而 <code>radix_tree_root</code> 現在只是 <code>xarray</code> 的別名：')
.code({ file: 'include/linux/radix-tree.h', fn: '#define radix_tree_root		xarray', end: '#define radix_tree_root		xarray', focus: { a: '#define radix_tree_root		xarray' } })
.p('PID 用 IDR 找 <code>struct pid</code>。所以你可以在 GDB 裡用手走一次這棵樹：讀 <code>xa_head</code>，去掉低位得到節點，用索引 1 算格子。')
.fig({ type: 'flow', id: 'who', title: '名字不同，本體相同', nodes: [
  { id: 'w-pc', label: 'page cache', sub: 'i_pages', kind: 'code', col: 1, row: 1 }, { id: 'w-idr', label: 'IDR', sub: 'PID 等', kind: 'code', col: 2, row: 1 }, { id: 'w-old', label: 'radix tree API', sub: '舊名', kind: 'note', col: 3, row: 1 }, { id: 'w-xa', label: 'struct xarray', kind: 'mem', col: 2, row: 2 } ],
  edges: [ { from: 'w-pc', to: 'w-xa', kind: 'data' }, { from: 'w-idr', to: 'w-xa', kind: 'data' }, { from: 'w-old', to: 'w-xa', kind: 'data' } ] })
.conclude('新程式用整數查物件時用 XArray（配 ID 用 <code>xa_alloc()</code>，不要在新程式用 IDR）；看到 <code>radix_tree_*</code> 就當它是同一棵樹。',
  { proof: 'GDB 手走 <code>init_pid_ns.idr</code>：<code>xa_head</code> 低兩位是 <code>2</code>，索引 1 走到 <code>struct pid</code> 的 <code>nr=1</code>。', cite: ['Documentation/core-api/xarray.rst', 'important user of the XArray is the page cache.'] })

.verify('<p><code>verify/run.sh ch02-xarray-b1</code>：</p>' +
  '<pre>ch02 idr_base=0 xa_head low bits=2\nch02 root shift=0 count=61\nch02 index 1: offset=1 entry low bits=0\nch02 index 1 -&gt; struct pid nr=1, comm of that task: swapper/0</pre>' +
  '<p>開機這個時間點 PID 不到 64 個，一個節點就放完（<code>shift=0</code>、<code>count=61</code>）。<code>apps/ch02-lab</code> 則看得到長高：</p>' +
  '<pre>stride=1     ch02 xarray head_is_node=1 levels=2 nodes=17\nstride=4096  ch02 xarray head_is_node=1 levels=4 nodes=2065</pre>' +
  '<p>XArray 適合<b>密集</b>的索引。稀疏時幾乎每個物件獨佔一條路徑。</p>')
.next('XArray 用一個整數找一個物件。如果要問的是「這個位址落在哪一段區間」呢？下回看 maple tree。')
.emit();
