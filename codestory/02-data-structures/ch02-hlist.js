'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const LIST = 'include/linux/list.h';

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('上回說到，<code>list_head</code> 嵌在物件裡，串列的頭也是一個 <code>list_head</code>：兩個指標，共 16 位元組。這次的串列頭不只一個，而是幾萬個。')

.section('讓每個 bucket 的頭只佔一個指標', {
  goal: 'hash table 有幾萬個串列頭，每個頭只花 8 位元組。',
  problem: '課本的 chaining hash table 是「一個陣列，每格接一條串列」。kernel 的 inode 快取有上萬格，多數格子很短或是空的。如果每格放一個 <code>list_head</code>，多出來的 <code>prev</code> 只為了找尾端，而 hash bucket 幾乎用不到尾端。' })
.p('kernel 另外做了一對型別。<b>頭和節點不是同一個型別</b>：')
.code({ file: 'include/linux/types.h', fn: 'struct hlist_head {', focus: { h: { has: 'struct hlist_node *first;', refs: ['t-hl'] } } })
.code({ file: 'include/linux/types.h', fn: 'struct hlist_node {', focus: { n: { has: 'struct hlist_node *next, **pprev;', refs: ['t-hl'] } } })
.p(`${r('t-hl', '頭')}只有 <code>first</code>。${r('t-hl', '節點')}有 <code>next</code> 和 <code>pprev</code>；<code>pprev</code> 是下一節的主角。靜態大小的表可以直接用 <code>DEFINE_HASHTABLE</code> 宣告，它就是一個 <code>hlist_head</code> 陣列：`)
.code({ file: 'include/linux/hashtable.h', fn: '#define DEFINE_HASHTABLE(name, bits)', end: '{ [0 ... ((1 << (bits)) - 1)] = HLIST_HEAD_INIT }',
  focus: { arr: 'struct hlist_head name[1 << (bits)] =' } })
.fig({ type: 'table', id: 'sizes', title: '一個頭佔多少（B1，arm64）', cols: ['型別', '頭', '節點', '65536 個頭'], rows: [
  { id: 't-hl', cells: ['<code>hlist_head</code> / <code>hlist_node</code>', '8', '16', '512 KiB'], cls: 'ok' },
  { id: 't-list', cells: ['<code>list_head</code>', '16', '16', '1 MiB'] } ], caption: '節點一樣大。省下的全在頭。最後一欄是乘法。' })
.conclude(`省掉一個指向尾端的指標，${r('t-hl', 'bucket 頭')}從 16 位元組變 8 位元組。`,
  { proof: 'GDB：<code>sizeof(struct hlist_head)=8</code>、<code>sizeof(struct list_head)=16</code>；開機訊息 <code>Inode-cache hash table entries: 65536 (order: 7, 524288 bytes)</code>。', cite: [LIST, 'too wasteful.'] })

.section('讓刪除不必知道自己是不是第一個', {
  goal: '手上只有節點，用同一段程式就能把它從 bucket 裡拿掉。',
  problem: '頭和節點型別不同，節點的 <code>prev</code> 就不能指向頭。第一個節點的前面是頭的 <code>first</code>，其他節點的前面是別的節點的 <code>next</code>。如果節點記「前一個節點」，刪第一個節點就要特別處理，還得知道是哪個 bucket。' })
.p('解法：節點不記「前一個是誰」，改記<b>「指向我的那個指標在哪裡」</b>。那個指標可能是頭的 <code>first</code>，也可能是前一個節點的 <code>next</code>。兩者型別相同，都是 <code>struct hlist_node *</code>。所以 <code>pprev</code> 是指標的指標。')
.p('下圖刪掉第一個節點 A。看 <code>pprev</code> 的箭頭：它停在一個小格上，不是停在整個節點上。')
.fig({ type: 'anim', id: 'unlink',
  title: 'pprev 指向「存著我的位址」的那一格',
  alt: '從 bucket 刪除第一個節點 A：head.first 改指節點 B，B 的 pprev 改指 head.first',
  width: 390, height: 290,
  legend: '大框是節點，小框是存指標的一格。B 是最後一個，next 是 NULL，不畫箭頭。省略 WRITE_ONCE。第 4 步拿掉 A 的箭頭只是為了畫面清楚，這段程式不清 A 的欄位。',
  code: { cite: 'include/linux/list.h', lines: ['*pprev = next;', 'if (next)', '    next->pprev = pprev;'],
    src: ['WRITE_ONCE(*pprev, next);', null, 'WRITE_ONCE(next->pprev, pprev);'] },
  items: {
    A: { shape: 'box', x: 190, y: 56, w: 260, h: 88 },
    At: { shape: 'text', x: 190, y: 30, label: '節點 A', size: 14 },
    Ap: { shape: 'box', x: 105, y: 74, w: 70, h: 34, label: 'pprev', tone: 'accent' },
    An: { shape: 'box', x: 275, y: 74, w: 70, h: 34, label: 'next', tone: 'plain' },
    hf: { shape: 'box', x: 60, y: 226, w: 106, h: 40, label: 'head.first', tone: 'warn' },
    B: { shape: 'box', x: 286, y: 226, w: 192, h: 96 },
    Bt: { shape: 'text', x: 286, y: 197, label: '節點 B', size: 14 },
    Bp: { shape: 'box', x: 233, y: 248, w: 70, h: 34, label: 'pprev', tone: 'accent' },
    Bn: { shape: 'box', x: 335, y: 248, w: 70, h: 34, label: 'next', tone: 'plain' } },
  edges: {
    'h-A': { from: 'hf', to: 'A' }, 'A-B': { from: 'An', to: 'B' }, 'A-h': { from: 'Ap', to: 'hf' },
    'B-A': { from: 'Bp', to: 'An' }, 'h-B': { from: 'hf', to: 'B' }, 'B-h': { from: 'Bp', to: 'hf' } },
  hidden: ['h-B', 'B-h'],
  steps: [
    { say: 'pprev 指的不是前一個節點，而是「存著我的位址」的那一格。A 的那一格是 head.first，B 的是 A 的 next。', hot: ['A-h', 'B-A'] },
    { say: '要刪 A。順著 A 的 pprev 找到 head.first，把這一格改成 A 的 next，也就是 B。', line: 0, show: ['h-B'], hide: ['h-A'], hot: ['h-B'] },
    { say: 'A 後面有 B。現在接到 B 的是 head.first，所以 B 的 pprev 接手 A 的 pprev 的值。', line: 2, show: ['B-h'], hide: ['B-A'], hot: ['B-h'] },
    { say: 'A 已經不在串列上。全程沒有問「A 是不是第一個」：pprev 指到哪一格，就改哪一格。',
      set: { A: { tone: 'mute' }, An: { tone: 'mute' }, Ap: { tone: 'mute' } }, hide: ['A-B', 'A-h'] } ],
})
.p('A 的 <code>pprev</code> 指到頭裡的一格，B 的 <code>pprev</code> 原本指到節點裡的一格。程式只管改那一格，不管它屬於誰：')
.code({ file: LIST, fn: 'static inline void __hlist_del(struct hlist_node *n)', focus: {
  a: { has: 'WRITE_ONCE(*pprev, next);', refs: ['unlink-hf'] }, b: { has: 'WRITE_ONCE(next->pprev, pprev);', refs: ['unlink-Bp'] } } })
.p('沒有「我是第一個嗎」的分支，也不需要 bucket 的位址。只有一個 <code>if</code> 處理「後面沒有人」。插入也一樣簡單：')
.code({ file: LIST, fn: 'static inline void hlist_add_head(struct hlist_node *n, struct hlist_head *h)', focus: {
  p1: { has: 'WRITE_ONCE(first->pprev, &n->next);', refs: ['unlink-Bp'] }, p2: { has: 'WRITE_ONCE(n->pprev, &h->first);', refs: ['unlink-Ap'] } } })
.p(`舊的第一個節點把 ${r('unlink-Bp', '<code>pprev</code>')} 改指 <code>n-&gt;next</code>，新節點的 ${r('unlink-Ap', '<code>pprev</code>')} 指向 <code>head.first</code>。`)
.aside('<p>手法的本質是「記住要改寫的那個位置」，而不是「記住鄰居」。你自己寫單向串列的刪除時，用 <code>struct node **pp</code> 走訪，也能去掉「刪的是頭」那個特例。</p>', { kind: 'note' })
.conclude('<b>手法：存「要改寫的指標的位址」</b>，頭和節點就能用同一段程式處理。',
  { proof: 'GDB：<code>root_user.uidhash_node.pprev == &amp;uidhash_table[0].first</code> 為 <code>1</code>，<code>*pprev == &amp;root_user.uidhash_node</code> 為 <code>1</code>。' })

.section('看清楚這個省法放棄了什麼', {
  goal: '你知道什麼時候該用 hlist，什麼時候不該用。',
  problem: '省記憶體一定有代價。頭只有 <code>first</code>，節點的 <code>pprev</code> 只能用來改寫，不能方便地走回上一個物件。' })
.p('一個具體的使用者：kernel 用 UID 找 <code>user_struct</code>，表有 128 格。查找就是走一條 bucket：')
.code({ file: 'kernel/user.c', fn: 'static struct user_struct *uid_hash_find(', focus: { walk: 'hlist_for_each_entry(user, hashent, uidhash_node) {', ref: 'refcount_inc(&user->__count);' } })
.p('走訪巨集的停止條件是 <code>NULL</code>，不像 <code>list_head</code> 走回頭。找到後先加引用計數 才回傳，否則別人可能在你用之前把它釋放。這張表用 <code>uidhash_lock</code> 保護，呼叫者必須先拿鎖。',
  { cite: [['kernel/user.c', 'These routines must be called with the uidhash spinlock held!'], [LIST, '#define hlist_for_each_entry(pos, head, member)']] })
.fig({ type: 'table', id: 'lost', title: '放棄的東西', cols: ['想做的事', 'list_head', 'hlist'], rows: [
  { cells: ['插在開頭', 'O(1)', 'O(1)'] }, { cells: ['拿著節點刪除', 'O(1)', 'O(1)'] },
  { cells: ['找尾端', 'O(1)：<code>head-&gt;prev</code>', '要走完整條'], cls: 'bad' },
  { cells: ['反向走訪', '可以', '不行'], cls: 'bad' } ] })
.aside('<p><code>include/linux/list_bl.h</code> 再進一步：把 bucket 頭 <code>first</code> 的最低位當成 spinlock。節點位址有對齊，最低位本來是 0。每個 bucket 各有一把鎖，而頭仍然是 8 位元組。dentry 快取用的就是它。</p>', { kind: 'deep' })
.conclude('<b>手法：先問哪個操作根本用不到，再拿掉支援它的欄位。</b>',
  { proof: '<code>hlist_head</code> 沒有尾端指標（<code>sizeof</code> = 8）；GDB 看到只有一個節點的 bucket 0 裡 <code>root_user.uidhash_node.next</code> 是 <code>NULL</code>。', cite: [LIST, 'You lose the ability to access the tail in O(1).'] })

.section('讓移除後的節點狀態不被誤判', {
  goal: '挑對刪除函式，之後的檢查才不會答錯。',
  problem: '節點拿掉之後，程式常要問「它還在表上嗎」。重複呼叫 <code>hlist_del()</code> 會寫到毒值位址而 fault。' })
.p('<code>hlist_unhashed()</code> 只看 <code>pprev</code> 是不是 <code>NULL</code>。兩種刪除留下的值不同：')
.code({ file: LIST, fn: 'static inline void hlist_del(struct hlist_node *n)', focus: { p: 'n->pprev = LIST_POISON2;' } })
.code({ file: LIST, fn: 'static inline void hlist_del_init(struct hlist_node *n)', focus: { c: 'if (!hlist_unhashed(n)) {', i: 'INIT_HLIST_NODE(n);' } })
.fig({ type: 'table', id: 'del', title: '刪除後節點裡是什麼', cols: ['函式', 'next', 'pprev', 'hlist_unhashed()'], rows: [
  { cells: ['<code>hlist_del</code>', 'poison', 'poison', '回傳 false（誤以為還在）'], cls: 'bad' },
  { cells: ['<code>hlist_del_init</code>', 'NULL', 'NULL', 'true'], cls: 'ok' },
  { cells: ['<code>hlist_del_rcu</code>', '<b>保留</b>', 'poison', 'false'] } ] })
.p('<code>hlist_del_rcu</code> 故意保留 <code>next</code>：不拿鎖的讀者可能正站在這個節點上，要靠它走下去。',
  { cite: ['include/linux/rculist.h', 'static inline void hlist_del_rcu(struct hlist_node *n)'] })
.p('<code>uid_hash_remove()</code> 選的是 <code>hlist_del_init</code>。')
.code({ file: 'kernel/user.c', fn: 'static void uid_hash_remove(struct user_struct *up)', focus: { d: 'hlist_del_init(&up->uidhash_node);' } })
.conclude('<b>常見錯法：用 <code>hlist_del()</code> 之後拿 <code>hlist_unhashed()</code> 判斷</b>；要重複判斷或重新插入，用 <code>hlist_del_init()</code>。',
  { proof: 'module <code>apps/ch02-lab</code> 印出：<code>after hlist_del=0 after hlist_del_init=1</code>。' })

.verify('<p>用 <code>B1</code>，跑 <code>verify/run.sh ch02-hlist-b1</code>（停在第一次 <code>kernel_execve</code>）：</p>' +
  '<pre>ch02 sizeof list_head=16 hlist_head=8 hlist_node=16\nch02 inode hash buckets=65536 bytes=524288\nch02 uidhash buckets=128\nch02 root_user in bucket 0\nch02 pprev == &amp;bucket.first: 1\nch02 *pprev == &amp;node: 1\nch02 root_user.next is NULL: 1</pre>' +
  '<p>對照目標：頭 8 位元組（第 1 行）；第一個節點的 <code>pprev</code> 指向 bucket 頭本身（第 5、6 行），所以刪它不需要特例。</p>')
.next('hash table 查得快，但鍵之間沒有順序。要「找最小的那個」或「照順序走」，就需要一棵平衡樹。下回看 kernel 的紅黑樹。')
.emit();
