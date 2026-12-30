'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const LIST = 'include/linux/list.h';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('讓串列完全不需要認識資料型別', {
  goal: '有一種串列節點，任何結構都能用，而且串列程式只要寫一次。',
  problem: '課本的串列節點長這樣：一個資料欄位加 <code>next</code>。資料型別一換，節點型別和所有操作函式都要重寫。C 沒有泛型。改用 <code>void *data</code> 也行，但每個元素要多配置一個節點、多追一次指標。' })
.p('Linux 的答案是把資料欄位整個拿掉。節點只剩兩個指標：')
.code({ file: 'include/linux/types.h', fn: 'struct list_head {', focus: { np: 'struct list_head *next, *prev;' } })
.p('串列的頭也是同一個型別。初始化就是讓頭<b>指向自己</b>：')
.code({ file: LIST, fn: 'static inline void INIT_LIST_HEAD(', focus: { self: 'WRITE_ONCE(list->next, list);', self2: 'WRITE_ONCE(list->prev, list);' },
  note: '<code>WRITE_ONCE</code> 要求編譯器用一次完整的寫入完成指派，不可以拆開或重複寫。' })
.p('所以串列是一個<b>環</b>：最後一個節點的 <code>next</code> 指回頭。空串列不是 <code>NULL</code>，而是頭自己指自己。')
.fig({ type: 'tree', id: 'ring', title: '有兩個元素的串列是一個環', alt: 'head 的 next 指向節點 A，A 的 next 指向節點 B，B 的 next 指回 head', width: 390, height: 210,
    legend: '只畫 next。prev 是反方向的同一個環。',
    items: { h: { shape: 'box', x: 195, y: 34, w: 170, h: 50, label: 'head', sub: '只有指標，沒有資料' }, a: { shape: 'box', x: 316, y: 174, w: 130, h: 50, label: '節點 A', sub: 'next, prev', tone: 'accent' }, b: { shape: 'box', x: 74, y: 174, w: 130, h: 50, label: '節點 B', sub: 'next, prev', tone: 'accent' } },
    edges: { ha: { from: 'h', to: 'a', label: 'next' }, ab: { from: 'a', to: 'b', label: 'next' }, bh: { from: 'b', to: 'h', label: 'next', dashed: true } } })
.conclude('節點型別裡沒有任何資料，所以一份串列程式能服務所有結構。',
  { proof: '<code>struct list_head</code> 只有 <code>next</code> 和 <code>prev</code>，在 arm64 上共 16 位元組。', cite: ['include/linux/types.h', 'struct list_head *next, *prev;'] })

.section('讓插入不需要任何特例', {
  goal: '插到空串列、插到中間、插到尾端，都走同一段程式。',
  problem: '課本的單向串列插入要分情況：串列是空的嗎？插在頭嗎？每個分支都是一個可能寫錯的地方。這裡有一個環和一個永遠存在的頭，想想看還需要分支嗎？' })
.p('插入只有一個內部函式。呼叫者給它「前一個」和「後一個」：')
.code({ file: LIST, fn: 'static __always_inline void __list_add(', focus: {
    chk: 'if (!__list_add_valid(new, prev, next))',
    a: 'next->prev = new;', b: 'new->next = next;', c: 'new->prev = prev;', d: 'WRITE_ONCE(prev->next, new);' } })
.p('看四行各改了哪一個指標，以及順著 <code>next</code> 走的人什麼時候才會經過新節點：')
.fig({ type: 'anim', id: 'ins', title: '插入一個節點，四個指標依序接上',
  alt: '雙向串列插入：先改後一個的 prev，再填新節點，最後改前一個的 next',
  width: 390, height: 285,
  legend: '沒畫 A、B 接到其他節點的指標。省略 WRITE_ONCE 和 __list_add_valid() 檢查。',
  code: { cite: 'include/linux/list.h', lines: ['next->prev = new;', 'new->next = next;', 'new->prev = prev;', 'prev->next = new;'], src: [null, null, null, 'WRITE_ONCE(prev->next, new);'] },
  items: {
    A: { shape: 'box', x: 72, y: 60, w: 136, h: 104, tone: 'plain' },
    At: { shape: 'text', x: 72, y: 22, label: '前一個 A', size: 14 },
    An: { shape: 'box', x: 105, y: 52, w: 58, h: 30, label: 'next' },
    Ap: { shape: 'box', x: 39, y: 90, w: 58, h: 30, label: 'prev' },
    B: { shape: 'box', x: 318, y: 60, w: 136, h: 104, tone: 'plain' },
    Bt: { shape: 'text', x: 318, y: 22, label: '後一個 B', size: 14 },
    Bn: { shape: 'box', x: 351, y: 52, w: 58, h: 30, label: 'next' },
    Bp: { shape: 'box', x: 285, y: 90, w: 58, h: 30, label: 'prev' },
    N: { shape: 'box', x: 195, y: 225, w: 136, h: 104, tone: 'accent' },
    Nt: { shape: 'text', x: 195, y: 187, label: '新節點', size: 14 },
    Nn: { shape: 'box', x: 228, y: 217, w: 58, h: 30, label: 'next' },
    Np: { shape: 'box', x: 162, y: 255, w: 58, h: 30, label: 'prev' } },
  edges: {
    'A-B': { from: 'An', to: 'B' },
    'B-A': { from: 'Bp', to: 'A' },
    'B-N': { from: 'Bp', to: 'N' },
    'N-B': { from: 'Nn', to: 'B' },
    'N-A': { from: 'Np', to: 'A' },
    'A-N': { from: 'An', to: 'N' } },
  hidden: ['B-N', 'N-B', 'N-A', 'A-N'],
  steps: [
    { say: 'A 和 B 相鄰。新節點還沒有人指到，它自己的指標也還沒填。', hot: ['N'] },
    { say: 'B 的 prev 改指新節點。順著 next 走的人仍由 A 直接到 B。', line: 0, show: ['B-N'], hide: ['B-A'], hot: ['B-N'] },
    { say: '新節點的 next 指向 B。', line: 1, show: ['N-B'], hot: ['N-B'] },
    { say: '新節點的 prev 指向 A。新節點自己的兩個指標都填好了。', line: 2, show: ['N-A'], hot: ['N-A'] },
    { say: '最後才把 A 的 next 改指新節點。從這一刻起，順著 next 走的人才會經過它。', line: 3, show: ['A-N'], hide: ['A-B'], hot: ['A-N'] } ] })
.p('四行指派接好四個指標。沒有 <code>if (空串列)</code>：空串列時 <code>prev</code> 和 <code>next</code> 都是頭自己，同樣四行就對了。<b>最後一行才改 <code>prev-&gt;next</code></b>，也就是順著 <code>next</code> 走的人最後才看得到新節點。')
.p('<code>list_add_tail()</code> 只是選對那兩個參數。頭的 <code>prev</code> 就是尾端，所以不用從頭走到尾：')
.code({ file: LIST, fn: 'static inline void list_add_tail(struct list_head *new, struct list_head *head)', focus: { t: '__list_add(new, head->prev, head);' } })
.aside('<p><code>__list_add_valid()</code> 在開了 <code>CONFIG_LIST_HARDENED</code> 時，會檢查 <code>next-&gt;prev == prev</code> 和 <code>prev-&gt;next == next</code>，抓到被踩壞的串列。<code>B1</code> 沒開，它是一個只回傳 <code>true</code> 的函式，編譯後不留下程式碼。</p><p>只改最後一行的順序<b>還不足以</b>讓別的 CPU 不拿鎖走訪。那需要 memory barrier，kernel 另外提供 <code>list_add_rcu()</code>（RCU 章再講）。</p>', { kind: 'deep' })
.conclude('<b>手法：用一個永遠存在的哨兵節點（頭），把邊界情況變成一般情況。</b>',
  { proof: '在 GDB 看到 <code>init_task.tasks.prev-&gt;next == &amp;init_task.tasks</code> 為 <code>1</code>：尾端的下一個就是頭。' })

.section('從節點走回包住它的物件', {
  goal: '手上只有一個 <code>list_head</code> 的位址，也能拿到整個物件。',
  problem: '走訪串列時拿到的是節點位址，但你要的是物件。節點裡沒有「資料指標」。編譯器倒是知道一件事：這個節點在結構裡的第幾個位元組。' })
.p('節點位址減掉這個偏移，就是物件開頭。這個巨集叫 <code>container_of</code>：')
.code({ file: 'include/linux/container_of.h', fn: '#define container_of(ptr, type, member) ({', from: '#define container_of(ptr, type, member) ({', to: '(type *)((void *)(ptr) - offsetof(type, member)); })',
  focus: { check: 'static_assert(__same_type(*(ptr), typeof_member(type, member)) ||', math: '(type *)((void *)(ptr) - offsetof(type, member)); })' } })
.p(`<code>offsetof(type, member)</code> 是編譯期常數，所以整個動作在執行時只是<b>一次減法</b>。<code>static_assert</code> 那一行補上型別檢查：指標型別和成員型別不同，編譯就失敗。它<b>只比型別</b>：<code>tasks</code>、<code>children</code>、<code>sibling</code> 都是 <code>list_head</code>，成員名寫錯成另一個，編譯照樣通過。`)
.p('串列用的 <code>list_entry()</code> 就是它換個名字，走訪巨集再包一層：')
.code({ file: LIST, fn: '#define list_for_each_entry(pos, head, member)', end: 'pos = list_next_entry(pos, member))',
  focus: { first: 'for (pos = list_first_entry(head, typeof(*pos), member);', stop: '!list_entry_is_head(pos, head, member);' } })
.p('停止條件是「走回頭了」，不是 <code>NULL</code>。')
.fig({ type: 'memory', id: 'obj', title: '一個物件和它裡面的節點', regions: [
    { id: 'o-pre', label: '前面的欄位', sub: 'offsetof = 1128', w: 6, cls: 'info' },
    { id: 'o-node', label: 'tasks', sub: 'next, prev', w: 2, cls: 'hot' },
    { id: 'o-post', label: '後面的欄位', w: 4, cls: 'dim' } ],
  ptrs: [ { id: 'o-obj', label: 'task（算出來的）', at: 'o-pre' }, { id: 'o-ptr', label: 'ptr（手上的）', at: 'o-node' } ],
  caption: '寬度只是示意。1128 是 B1 上 task_struct 裡 tasks 的偏移，換個 .config 就可能不同。' })
.aside('<p>原始碼的註解寫著：新程式不要用 <code>container_of()</code>，它會把 <code>const</code> 弄丟。改用 <code>container_of_const()</code>，它用 <code>_Generic</code> 依指標是否 <code>const</code> 選回傳型別。</p>', { kind: 'deep' })
.conclude(`走回物件的成本是一次減法：${r('o-obj', '物件位址')} = ${r('o-ptr', '節點位址')} − <code>offsetof</code>。`,
  { proof: 'GDB 用 <code>init_task.tasks.next</code> 減 1128，讀到 <code>pid=1</code>。', cite: ['include/linux/container_of.h', 'Do not use container_of() in new code.'] })

.section('讓同一個物件同時掛在多條串列上', {
  goal: '一個 process 同時出現在「系統裡所有 process」和「父行程的子行程」兩條串列。',
  problem: '課本的串列「包住」資料，一筆資料要進兩條串列，就得放兩個指向它的節點，建立時配置兩次，刪除時還要先找到節點。kernel 在很多路徑上不能讓配置失敗。' })
.p('節點嵌在物件裡，要進幾條串列，就<b>嵌幾個節點</b>。<code>task_struct</code> 有好幾個：')
.fig({ type: 'struct', id: 'ts', name: 'struct task_struct（節錄）', fields: [
    { id: 'f-tasks', name: 'tasks', type: 'list_head', note: '全系統的 process 串列，頭是 init_task.tasks', cls: 'hot' },
    { gap: '…' },
    { id: 'f-children', name: 'children', type: 'list_head', note: '我的子行程串列的「頭」', cls: 'meta' },
    { id: 'f-sibling', name: 'sibling', type: 'list_head', note: '掛在父行程 children 上的「節點」', cls: 'hot' },
    { gap: '…' },
    { id: 'f-tnode', name: 'thread_node', type: 'list_head', note: '掛在同一個 thread group 的串列' } ] })
.p('注意 <code>children</code> 和 <code>sibling</code> 的分工：同一個型別，一個當<b>頭</b>，一個當<b>節點</b>。從每個箭頭的起點和終點，看它接的是哪一個欄位：')
.fig({ type: 'tree', id: 'two', title: '同一個物件，同時在兩條串列上',
  alt: '四個 task_struct：tasks 由上往下串起全部；init_task 的 children 接到 PID 1、PID 2 的 sibling；kthreadd 的 children 接到它的子行程的 sibling',
  width: 390, height: 448,
  legend: '一個大框是一個 task_struct，只畫用到的欄位。左欄的 tasks 是一條串列；從某個 children 接到 sibling 的是另一條，每個父行程各有一條。只畫 next，省略指回頭的箭頭和後面的 process。',
  items: {
    p0: { shape: 'box', x: 195, y: 50, w: 374, h: 84 },
    t0: { shape: 'text', x: 372, y: 25, label: 'init_task（PID 0）', size: 14, anchor: 'end' },
    k0: { shape: 'box', x: 66, y: 64, w: 92, h: 34, label: 'tasks', tone: 'accent' },
    c0: { shape: 'box', x: 324, y: 64, w: 92, h: 34, label: 'children', tone: 'ok' },
    p1: { shape: 'box', x: 195, y: 166, w: 374, h: 84 },
    t1: { shape: 'text', x: 372, y: 141, label: 'PID 1', size: 14, anchor: 'end' },
    k1: { shape: 'box', x: 66, y: 180, w: 92, h: 34, label: 'tasks', tone: 'accent' },
    s1: { shape: 'box', x: 195, y: 180, w: 92, h: 34, label: 'sibling', tone: 'warn' },
    p2: { shape: 'box', x: 195, y: 282, w: 374, h: 84 },
    t2: { shape: 'text', x: 372, y: 257, label: 'PID 2 kthreadd', size: 14, anchor: 'end' },
    k2: { shape: 'box', x: 66, y: 296, w: 92, h: 34, label: 'tasks', tone: 'accent' },
    s2: { shape: 'box', x: 195, y: 296, w: 92, h: 34, label: 'sibling', tone: 'warn' },
    c2: { shape: 'box', x: 324, y: 296, w: 92, h: 34, label: 'children', tone: 'ok' },
    p3: { shape: 'box', x: 195, y: 398, w: 374, h: 84 },
    t3: { shape: 'text', x: 372, y: 373, label: 'kthreadd 的子行程', size: 14, anchor: 'end' },
    k3: { shape: 'box', x: 66, y: 412, w: 92, h: 34, label: 'tasks', tone: 'accent' },
    s3: { shape: 'box', x: 195, y: 412, w: 92, h: 34, label: 'sibling', tone: 'warn' } },
  edges: {
    t01: { from: 'k0', to: 'k1' },
    t12: { from: 'k1', to: 'k2' },
    t23: { from: 'k2', to: 'k3' },
    q1: { from: 'c0', to: 's1' },
    q2: { from: 's1', to: 's2' },
    q3: { from: 'c2', to: 's3' } } })
.p('PID 1 和 PID 2 同時在 <code>tasks</code> 串列和 <code>init_task</code> 的 <code>children</code> 串列上，兩條串列各走各的欄位。最下面那個 process 也在 <code>tasks</code> 串列上，卻不在 <code>init_task</code> 的 <code>children</code> 串列上，因為它的父行程是 kthreadd。')
.p('建立新 process 時，<code>copy_process()</code> 兩行就把它掛上兩條串列：')
.code({ file: 'kernel/fork.c', fn: '__latent_entropy struct task_struct *copy_process(', from: 'if (thread_group_leader(p)) {', fromNear: 2533, to: '__this_cpu_inc(process_counts);', title: 'copy_process()（節錄：thread group leader 分支的前半）', near: 2440, skip: [['if (is_child_reaper(pid)) {', 'p->signal->autoreap = 1;']],
  focus: { sib: { has: 'list_add_tail(&p->sibling, &p->real_parent->children);', refs: ['f-sibling', 'f-children'] }, tasks: { has: 'list_add_tail_rcu(&p->tasks, &init_task.tasks);', refs: ['f-tasks'] } } })
.p(`第一行把 ${r('f-sibling', '<code>p-&gt;sibling</code>')} 掛到父行程的 ${r('f-children', '<code>children</code>')}。第二行把 ${r('f-tasks', '<code>p-&gt;tasks</code>')} 掛到全系統串列。<b>兩次插入都不配置記憶體，所以這裡沒有任何失敗路徑。</b>`)
.aside('<p>第二行是 <code>_rcu</code> 版本：讀全系統串列的人（<code>for_each_process</code>）可以不拿鎖。代價是拿掉節點後不能馬上釋放物件，要等所有讀者離開。</p>', { kind: 'deep' })
.conclude('<b>手法：讓物件自帶「被組織起來」所需的欄位</b>。加入串列、hlist、rbtree 都不用配置記憶體，所以不會失敗。',
  { proof: 'GDB 裡 <code>init_task.children.next</code> 減 1384、<code>init_task.tasks.next</code> 減 1128，得到同一個 <code>task_struct</code>。' })

.section('讓移除不用搜尋，也讓誤用馬上爆炸', {
  goal: '拿著物件就能 O(1) 把它從串列拿掉，拿掉後誰再去走它會立刻出錯。',
  problem: '課本的單向串列刪除要先找到前一個節點。更麻煩的是刪除後的節點仍指著舊鄰居，用錯了不會當場出事，很久以後才壞在別的地方。' })
.p('雙向串列讓節點自己知道鄰居，接起來就好：')
.code({ file: LIST, fn: 'static inline void __list_del(struct list_head * prev, struct list_head * next)', focus: { a: 'next->prev = prev;', b: 'WRITE_ONCE(prev->next, next);' } })
.p('<code>list_del()</code> 接完之後，故意把拿掉的節點寫成兩個<b>毒值</b>：')
.code({ file: LIST, fn: 'static inline void list_del(struct list_head *entry)', focus: { p1: 'entry->next = LIST_POISON1;', p2: 'entry->prev = LIST_POISON2;' } })
.p('毒值是固定的非法位址。之後有人解參考它，會當場 fault，而且 oops 訊息裡的位址一看就知道是「用到已刪除的節點」。')
.aside('<p>如果節點之後還要再用，改用 <code>list_del_init()</code>：拿掉後讓節點指向自己，<code>list_empty()</code> 就能問「它還在串列上嗎」。行程結束時，<code>__unhash_process()</code> 對 <code>sibling</code> 用 <code>list_del_init</code>，對 <code>tasks</code> 用 <code>list_del_rcu</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：讓錯誤用法盡早、用可辨認的方式失敗</b>（poisoning）。',
  { proof: '跑 <code>apps/ch02-poison</code> 這個 module：<code>next=dead000000000100 prev=dead000000000122</code>，再解參考就得到 <code>Unable to handle kernel paging request at virtual address dead000000000100</code>。', cite: ['include/linux/poison.h', '#define LIST_POISON1'] })

.verify('<p>用 QEMU 開 <code>B1</code>，GDB 停在第一次 <code>kernel_execve</code>（這次呼叫來自一個 kernel 內部的 helper，PID 1 還沒執行 <code>/init</code>），跑 <code>verify/run.sh ch02-list-b1</code>：</p>' +
  '<pre>ch02 offsetof tasks=1128 sibling=1384 thread_node=1512\nch02 init_task.tasks.next -> pid=1 comm=swapper/0\nch02 next on tasks -> pid=2 comm=kthreadd\nch02 init_task.children.next -> pid=1, same object as tasks: 1\nch02 init_task.tasks.prev->next == &amp;init_task.tasks: 1</pre>' +
  '<p>對照總目標：PID 1 同時在兩條串列上（第 4 行），兩條串列用的節點偏移不同（1128、1384），走回的是同一個物件。PID 1 的名字還是 <code>swapper/0</code>，因為它還沒執行 <code>/init</code>，名字沿用建立它的那個 thread。</p>')
.next('串列解決了「把物件串起來」。下一個問題是「用鍵找到物件」：hash table 需要很多串列頭，每個頭多一個指標就多一倍記憶體。下回看 <code>hlist</code> 怎麼省。')
.emit();
