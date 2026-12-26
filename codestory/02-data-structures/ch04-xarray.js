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
.code({ file: XH, fn: 'struct xa_node {', focus: { sh: { has: 'unsigned char	shift;', refs: ['walk-t0', 'walk-t1', 'walk-t2'] }, sl: 'void __rcu	*slots[XA_CHUNK_SIZE];' } })
.p('<code>shift</code> 說明這個節點看索引的哪一段。取格子就是一行：')
.code({ file: XC, fn: 'static unsigned int get_offset(unsigned long index, struct xa_node *node)', focus: { o: 'return (index >> node->shift) & XA_CHUNK_MASK;' } })
.p('64 格來自 <code>XA_CHUNK_SHIFT</code> = 6（<code>B1</code> 沒開 <code>CONFIG_BASE_SMALL</code>）。', { cite: [XH, '(IS_ENABLED(CONFIG_BASE_SMALL) ? 4 : 6)'] })
.p('看索引 4230 的三段 bit 各選中哪一格。同一種顏色是同一段：')
.fig({ type: 'tree', id: 'walk',
  title: '索引 4230 的三段 bit，就是三層的格子號碼',
  alt: '索引切成 1、2、6，依序選三層節點的格子，最後到物件',
  width: 390, height: 415,
  items: {
    w0: { shape: 'box', x: 70, y: 40, w: 120, h: 50, label: 'bit 17…12', sub: '值 = 1', tone: 'accent' },
    n0: { shape: 'box', x: 230, y: 135, w: 300, h: 48 },
    t0: { shape: 'text', x: 8, y: 135, label: 'shift 12', size: 14, anchor: 'start' },
    s00: { shape: 'box', x: 106, y: 135, w: 38, h: 30, label: '0', tone: 'plain' },
    s01: { shape: 'box', x: 147, y: 135, w: 38, h: 30, label: '1', tone: 'accent' },
    s02: { shape: 'box', x: 188, y: 135, w: 38, h: 30, label: '2', tone: 'plain' },
    s03: { shape: 'box', x: 229, y: 135, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s04: { shape: 'box', x: 270, y: 135, w: 38, h: 30, label: '6', tone: 'plain' },
    s05: { shape: 'box', x: 311, y: 135, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s06: { shape: 'box', x: 352, y: 135, w: 38, h: 30, label: '63', tone: 'plain' },
    w1: { shape: 'box', x: 195, y: 40, w: 120, h: 50, label: 'bit 11…6', sub: '值 = 2', tone: 'ok' },
    n1: { shape: 'box', x: 230, y: 220, w: 300, h: 48 },
    t1: { shape: 'text', x: 8, y: 220, label: 'shift 6', size: 14, anchor: 'start' },
    s10: { shape: 'box', x: 106, y: 220, w: 38, h: 30, label: '0', tone: 'plain' },
    s11: { shape: 'box', x: 147, y: 220, w: 38, h: 30, label: '1', tone: 'plain' },
    s12: { shape: 'box', x: 188, y: 220, w: 38, h: 30, label: '2', tone: 'ok' },
    s13: { shape: 'box', x: 229, y: 220, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s14: { shape: 'box', x: 270, y: 220, w: 38, h: 30, label: '6', tone: 'plain' },
    s15: { shape: 'box', x: 311, y: 220, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s16: { shape: 'box', x: 352, y: 220, w: 38, h: 30, label: '63', tone: 'plain' },
    w2: { shape: 'box', x: 320, y: 40, w: 120, h: 50, label: 'bit 5…0', sub: '值 = 6', tone: 'warn' },
    n2: { shape: 'box', x: 230, y: 305, w: 300, h: 48 },
    t2: { shape: 'text', x: 8, y: 305, label: 'shift 0', size: 14, anchor: 'start' },
    s20: { shape: 'box', x: 106, y: 305, w: 38, h: 30, label: '0', tone: 'plain' },
    s21: { shape: 'box', x: 147, y: 305, w: 38, h: 30, label: '1', tone: 'plain' },
    s22: { shape: 'box', x: 188, y: 305, w: 38, h: 30, label: '2', tone: 'plain' },
    s23: { shape: 'box', x: 229, y: 305, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s24: { shape: 'box', x: 270, y: 305, w: 38, h: 30, label: '6', tone: 'warn' },
    s25: { shape: 'box', x: 311, y: 305, w: 38, h: 30, label: '⋯', tone: 'plain' },
    s26: { shape: 'box', x: 352, y: 305, w: 38, h: 30, label: '63', tone: 'plain' },
    obj: { shape: 'box', x: 270, y: 388, w: 120, h: 40, label: '物件', tone: 'plain' } },
  edges: {
    e0: { from: 's01', to: 'n1' },
    e1: { from: 's12', to: 'n2' },
    e2: { from: 's24', to: 'obj' } },
  legend: '4230 = 1 × 4096 + 2 × 64 + 6。每個節點有 64 格，只畫幾格。shift 是取格子號碼前要右移的 bit 數。從最上面的節點開始查。',
})
.p('最上層用最高的一段選格子。三段走完，手上就是物件。')
.conclude('索引的每 6 bit 是一層的格子號碼，查找是「移位、遮罩、讀一格」的重複。',
  { proof: 'module 放入索引 0…1023：<code>levels=2 nodes=17</code>（16 個葉節點加 1 個根）。' })

.section('讓樹只長到需要的高度', {
  goal: '空陣列不配置任何節點；索引變大時，樹往上長。',
  problem: '固定高度要能放 64 位元索引，需要 11 層。多數陣列只有幾百個連續索引。' })
.p('起點是一個很小的結構，只有鎖、旗標和一個根指標：')
.code({ file: XH, fn: 'struct xarray {', focus: { head: 'void __rcu *	xa_head;' } })
.p('<code>xa_head</code> 有三種可能：<code>NULL</code>（空）、唯一的 entry（只有索引 0 時，直接存物件指標）、指向 <code>xa_node</code>。', { cite: [XH, 'If the only non-NULL entry in the array is at index 0, @xa_head is that'] })
.p('一格裡可能是物件，也可能是下一層節點。怎麼分辨？<b>看低兩位</b>：', { cite: [XH, '* The bottom two bits of the entry determine how the XArray interprets'] })
.fig({ type: 'table', id: 'low', cols: ['低兩位', '這一格是什麼'], rows: [
  { cells: ['<code>00</code>', '物件指標'] },
  { cells: ['<code>10</code>', '內部項目，多半是下一層節點'] },
  { cells: ['<code>01</code> 或 <code>11</code>', '直接存在格子裡的整數值（或帶標籤的指標）'] } ] })
.p('節點位址對齊，低兩位本來是 00；存進樹裡時 OR 上 2，變成二進位 <code>10</code>：')
.code({ file: XH, fn: 'static inline void *xa_mk_node(const struct xa_node *node)', focus: { m: 'return (void *)((unsigned long)node | 2);' } })
.p('一般物件指標至少 4 byte 對齊，低兩位是 00。這跟上回的顏色是同一招。整數值用 <code>xa_mk_value()</code> 存：左移一位，最低位放 1，不必配置物件。',
  { cite: ['Documentation/core-api/xarray.rst', 'Normal pointers may be stored in the XArray directly.  They must be 4-byte'] })
.p('索引超過目前範圍時，<code>xas_expand()</code> 在舊根上面疊新節點：舊根變成新節點的第 0 格。')
.code({ file: XC, fn: 'static int xas_expand(struct xa_state *xas, void *head)', from: 'while (max > max_index(head)) {', to: 'rcu_assign_pointer(xa->xa_head, head);', skip: [['/* Propagate the aggregated mark info to the new child */', 'mark_inc(mark);']],
  focus: { z: 'RCU_INIT_POINTER(node->slots[0], head);', pub: 'rcu_assign_pointer(xa->xa_head, head);' } })
.p('新節點填好之後，才用 <code>rcu_assign_pointer()</code> 換掉根。不拿鎖的讀者看到的永遠是舊樹或完整的新樹。')
.p('依序放進索引 0、5、70。看新節點加在哪裡，還有 <code>xa_head</code> 什麼時候換：')
.fig({ type: 'anim', id: 'grow',
  title: '索引變大時，樹從上面長高，舊的不搬',
  alt: 'XArray 依序放入索引 0、5、70，先加一個節點，再在上面加一層',
  width: 390, height: 345,
  items: {
    xh: { shape: 'box', x: 52, y: 28, w: 88, h: 36, label: 'xa_head', tone: 'warn' },
    r1: { shape: 'box', x: 262, y: 115, w: 236, h: 62 },
    r1t: { shape: 'text', x: 262, y: 97, label: '節點 shift 6', size: 14 },
    r10: { shape: 'box', x: 182, y: 127, w: 52, h: 28, label: '0' },
    r11: { shape: 'box', x: 328, y: 127, w: 52, h: 28, label: '1' },
    n0: { shape: 'box', x: 160, y: 215, w: 136, h: 62 },
    n0t: { shape: 'text', x: 160, y: 197, label: '節點 shift 0', size: 14 },
    n00: { shape: 'box', x: 124, y: 227, w: 44, h: 28, label: '0' },
    n05: { shape: 'box', x: 196, y: 227, w: 44, h: 28, label: '5' },
    n2: { shape: 'box', x: 328, y: 215, w: 112, h: 62 },
    n2t: { shape: 'text', x: 328, y: 197, label: '節點 shift 0', size: 14 },
    n26: { shape: 'box', x: 328, y: 227, w: 44, h: 28, label: '6' },
    a: { shape: 'box', x: 52, y: 315, w: 88, h: 40, label: '物件 0', tone: 'accent' },
    b: { shape: 'box', x: 196, y: 315, w: 88, h: 40, label: '物件 5', tone: 'accent' },
    c: { shape: 'box', x: 328, y: 315, w: 96, h: 40, label: '物件 70', tone: 'accent' } },
  edges: {
    ha: { from: 'xh', to: 'a' },
    n0a: { from: 'n00', to: 'a' },
    hn: { from: 'xh', to: 'n0' },
    n5b: { from: 'n05', to: 'b' },
    rn: { from: 'r10', to: 'n0' },
    hr: { from: 'xh', to: 'r1' },
    r2: { from: 'r11', to: 'n2' },
    n2c: { from: 'n26', to: 'c' } },
  hidden: ['r1', 'r1t', 'r10', 'r11', 'n0', 'n0t', 'n00', 'n05', 'n2', 'n2t', 'n26', 'b', 'c', 'n0a', 'hn', 'n5b', 'rn', 'hr', 'r2', 'n2c'],
  code: { cite: XC, lines: [
    'RCU_INIT_POINTER(node->slots[0], head);',
    'rcu_assign_pointer(xa->xa_head, head);',
    'rcu_assign_pointer(*slot, xa_mk_node(node));',
    'rcu_assign_pointer(*slot, entry);' ] },
  steps: [
    { say: '只有索引 0。xa_head 直接指向物件 0，一個節點都沒有。' },
    { say: '要放索引 5。先配一個節點，第 0 格指向物件 0。xa_head 還沒變，讀者走的仍是舊路。', line: 0, show: ['n0', 'n0t', 'n00', 'n05', 'n0a'], hot: ['n0a'] },
    { say: '節點填好了，才把 xa_head 換過去。', line: 1, show: ['hn'], hide: ['ha'], hot: ['hn'] },
    { say: '第 5 格指向物件 5。這個節點管索引 0 到 63。', line: 3, show: ['b', 'n5b'], hot: ['n5b'] },
    { say: '要放索引 70，超過 63。在上面加一個節點，第 0 格指向目前的頂端（head），也就是舊節點。xa_head 還沒變。', line: 0, show: ['r1', 'r1t', 'r10', 'r11', 'rn'], hot: ['rn'] },
    { say: '節點填好了，再換一次 xa_head。樹變成兩層。', line: 1, show: ['hr'], hide: ['hn'], hot: ['hr'] },
    { say: '70 = 1 × 64 + 6。上層第 1 格是空的，配一個新的下層節點，接上去。', line: 2, show: ['n2', 'n2t', 'n26', 'r2'], hot: ['r2'] },
    { say: '下層第 6 格指向物件 70。從頭到尾，舊節點和物件都沒有搬過。', line: 3, show: ['c', 'n2c'], hot: ['n2c'] } ],
  legend: '每個節點有 64 格，只畫用到的。第 2、3、5、6 步是 xas_expand()，第 7 步是 xas_create()，第 4、8 步是 xas_store()。省略 parent 指標、mark，以及節點指標低位 OR 的 2。',
})
.p('兩次長高都是同樣兩步：新節點的第 0 格先指向舊根，再換 <code>xa_head</code>。')
.conclude('<b>手法：高度隨最大索引長；長高只是在頂端加節點，舊資料原地不動。</b>',
  { proof: '1024 個索引，間距 1：2 層 17 個節點。間距 4096：4 層 2065 個節點，每個 576 B。' })

.section('讓讀的一方不拿鎖', {
  goal: '查找和修改可以同時發生，讀者不會拿到被釋放的節點或錯的物件。',
  problem: '寫的一方會換節點、移除 entry。讀者如果不拿鎖，手上的指標可能剛好被換掉。' })
.p('RCU 讓讀者不拿鎖（Ch10 細講）：讀者在 <code>rcu_read_lock()</code> 和 <code>rcu_read_unlock()</code> 之間時，寫者拿掉的節點還不會釋放。一般介面 <code>xa_load()</code> 自己包了這一對：')
.code({ file: XC, fn: 'void *xa_load(struct xarray *xa, unsigned long index)', focus: { l: 'rcu_read_lock();', w: 'entry = xa_zero_to_null(xas_load(&xas));', re: '} while (xas_retry(&xas, entry));' } })
.p('寫者拿掉節點時，如果格子裡還放著物件，會把它換成一個特殊值，叫 retry entry，意思是「這裡過期了」。還站在舊節點上的讀者看到它，<code>xas_retry()</code> 就讓讀者從根重走。',
  { cite: [XC, 'RCU_INIT_POINTER(node->slots[offset], XA_RETRY_ENTRY);'] })
.p('RCU 只保證節點記憶體還在，不保證<b>物件</b>還在原處。page cache 是 XArray 最大的使用者，它的查找多做兩步：')
.code({ file: 'mm/filemap.c', fn: 'void *filemap_get_entry(struct address_space *mapping, pgoff_t index)', from: 'rcu_read_lock();', to: 'out:',
  focus: { get: 'if (!folio_try_get(folio))', chk: 'if (unlikely(folio != xas_reload(&xas))) {' } })
.p('先試著加引用計數（<code>folio_try_get</code>，已經歸零就失敗）。再重讀同一格，確認還是同一個 folio。任一步失敗就重來。')
.fig({ type: 'chain', id: 'steps', items: [ { id: 's1', fn: 'rcu_read_lock()', depth: 0 }, { id: 's2', fn: 'xas_load()', depth: 1, note: '找到 folio' }, { id: 's3', fn: 'folio_try_get()', depth: 1, note: '拿 reference，可能失敗', cls: 'hot' }, { id: 's4', fn: 'xas_reload()', depth: 1, note: '再讀一次，要相同', cls: 'hot' }, { id: 's5', fn: 'rcu_read_unlock()', depth: 0 } ] })
.aside('<p><b>鎖的規則：</b><code>xa_load()</code> 這類讀取用 RCU；<code>xa_store()</code>、<code>xa_erase()</code> 自己拿 <code>xa_lock</code>；<code>__xa_store()</code> 這類雙底線版本假設呼叫者已經拿著。中斷也會改陣列時，要用 <code>_irq</code> 或 <code>_bh</code> 版本。</p><p><b><code>xa_load()</code> 返回時已經放掉 RCU。</b>要使用拿到的物件，得自己在外層保護。物件用 RCU 釋放時，外層包 <code>rcu_read_lock()</code>，在裡面加引用計數（已經歸零就算失敗）。否則先拿 <code>xa_lock()</code>，加完引用計數再放。</p>', { kind: 'warn' })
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
  '<pre>ch02 idr_base=0 xa_head low bits=2\nch02 root shift=0 count&lt;64: 1\nch02 index 1: offset=1 entry low bits=0\nch02 index 1 -&gt; struct pid nr=1, comm of that task: swapper/0</pre>' +
  '<p>開機這個時間點 PID 不到 64 個，一個節點就放完（<code>shift=0</code>）。<code>count</code> 每次開機略有不同，實測過 60 和 61，所以只檢查它小於 64（這一行的新寫法未驗證）。<code>apps/ch02-lab</code> 則看得到長高：</p>' +
  '<pre>stride=1     ch02 xarray head_is_node=1 levels=2 nodes=17\nstride=4096  ch02 xarray head_is_node=1 levels=4 nodes=2065</pre>' +
  '<p>XArray 適合<b>密集</b>的索引。稀疏時幾乎每個物件獨佔一條路徑。</p>')
.next('XArray 用一個整數找一個物件。如果要問的是「這個位址落在哪一段區間」呢？下回看 maple tree。')
.emit();
