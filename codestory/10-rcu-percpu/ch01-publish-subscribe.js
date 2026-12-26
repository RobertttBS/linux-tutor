'use strict';
const { P, series, r, UPD, LIST, PLUG, walk } = require('./common.js');

P.chapter({ series, n: 1 })
.section('讀者進出臨界區時不寫任何共享資料', {
  goal: '讀者標記「我在讀」的成本，只是改自己 task 裡的一個整數。',
  problem: '課本的讀寫鎖允許多個讀者並行，但每個讀者進出都要用 atomic 指令改鎖的讀者數。資料沒人改，鎖卻一直在改。CPU 越多，那條 cache line 搬得越兇。要拿掉這個成本，讀者就不能寫任何別的 CPU 看得到的東西。' })
.p('RCU（read-copy-update）的讀端長得像拿鎖：<code>rcu_read_lock()</code> 和 <code>rcu_read_unlock()</code> 夾住一段程式。這段叫<b>讀端臨界區</b>。它不是鎖：不會等任何人，也擋不住寫者。')
.code({ file: UPD, fn: 'static __always_inline void rcu_read_lock(void)', focus: { c: '__rcu_read_lock();', w: 'RCU_LOCKDEP_WARN(!rcu_is_watching(),' }, note: '<code>__acquire_shared</code>、<code>rcu_lock_acquire</code> 是給靜態檢查與 lockdep 用的標記，B1 沒開 lockdep。' })
.p('真正的動作在 <code>__rcu_read_lock()</code>。arm64 的 defconfig 開了 <code>CONFIG_PREEMPT=y</code>，所以走 <code>CONFIG_PREEMPT_RCU</code> 的版本：', { cite: [['arch/arm64/configs/defconfig', 'CONFIG_PREEMPT=y'], ['kernel/rcu/Kconfig', 'default y if (PREEMPT || PREEMPT_RT || PREEMPT_DYNAMIC)']] })
.code({ file: PLUG, fn: 'static void rcu_preempt_read_enter(void)', focus: { inc: { has: 'WRITE_ONCE(current->rcu_read_lock_nesting', refs: ['i-ldr', 'i-add', 'i-str'] } } })
.p('<code>current</code> 是目前這個 task 的 <code>task_struct</code>。整個上鎖就是「讀、加一、寫回」自己的欄位，沒有 atomic，沒有 memory barrier 指令。原始碼裡接著的 <code>barrier()</code> 只管編譯器，不產生指令。', { cite: [PLUG, 'barrier();  /* critical section after entry code. */'] })
.fig({ type: 'table', id: 'asm', title: '__rcu_read_lock() 的全部指令（B1）', cols: ['指令', '做什麼'], rows: [
  { id: 'i-mrs', cells: ['<code>mrs x1, sp_el0</code>', '取得 current'] },
  { id: 'i-ldr', cells: ['<code>ldr w0, [x1, #956]</code>', '讀巢狀計數'] },
  { id: 'i-add', cells: ['<code>add w0, w0, #0x1</code>', '加一'] },
  { id: 'i-str', cells: ['<code>str w0, [x1, #956]</code>', '寫回自己的 task_struct'] },
  { id: 'i-ret', cells: ['<code>ret</code>', '返回'] } ],
  caption: '偏移量 956 依組態而定。' })
.p('跟讀寫鎖比一下成本落在哪裡。讀寫鎖的讀者要拿到鎖所在的 cache line 的獨佔權才能改它，所以讀者彼此之間也在排隊搬那一行。這裡寫的是 <code>task_struct</code>，它本來就只有跑這個 task 的 CPU 在改。<b>省掉的不是指令數，是 cache line 的跨核搬移。</b>代價轉給寫者：它不知道有哪些讀者，只能等。')
.aside('<p>不是所有組態都長這樣。沒開 <code>CONFIG_PREEMPT_RCU</code> 時，<code>__rcu_read_lock()</code> 就是 <code>preempt_disable()</code>。很多文章說「RCU 讀端就是關搶佔」，只在那種組態成立。兩種版本對呼叫者的規則相同：<b>臨界區裡不能自願睡覺</b>。第 4 回看差別。</p>', { kind: 'note', title: '「rcu_read_lock() 就是關搶佔」？' })
.conclude('讀端進出只改 <code>current-&gt;rcu_read_lock_nesting</code>；<b>多少顆 CPU 同時讀都不會互相拖慢</b>。', { proof: '<code>verify/run.sh ch10-asm-b1</code> 反組譯出 <code>__rcu_read_lock</code> 只有上表五個指令。' })

.section('讀者看到新指標時一定看到初始化好的內容', {
  goal: '新版本在被別人看見之前，欄位已經全部寫好。',
  problem: '寫者不改舊資料。它配置一塊新的、填好欄位、再把全域指標指過去。但「填欄位」和「寫指標」是兩個不同位址的寫入，編譯器和 arm64 CPU 都可以讓後者先被別人看到。讀者就會拿到一塊內容是垃圾的結構。' })
.p('所以發布指標不能用一般的指定。<code>rcu_assign_pointer()</code> 是這個專用的寫法：')
.code({ file: UPD, fn: '#define rcu_assign_pointer(p, v)', end: 'smp_store_release(&p, RCU_INITIALIZER((typeof(p))_r_a_p__v)); \\', focus: { n: { has: 'WRITE_ONCE((p), (typeof(p))(_r_a_p__v));' }, rel: { has: 'smp_store_release(&p, RCU_INITIALIZER', refs: ['pub-gn2'] } } })
.p(`<code>smp_store_release</code> 的意思是：<b>這個寫入之前的所有記憶體存取，都排在它前面</b>。arm64 用一個指令完成，就是 <code>stlr</code>（store-release）。例外是發布 <code>NULL</code>：沒有內容要保護，用一般寫入。`)
.p('實驗 module 的寫者是這樣用的。先在鎖外配置和初始化，鎖內只換指標：')
.code({ file: UPD, fn: '#define rcu_replace_pointer(rcu_ptr, ptr, c)', end: 'rcu_assign_pointer((rcu_ptr), (ptr));', focus: { o: 'typeof(ptr) __tmp = rcu_dereference_protected((rcu_ptr), (c));', a: 'rcu_assign_pointer((rcu_ptr), (ptr));' }, title: 'rcu_replace_pointer()（節錄）：讀出舊的、發布新的' })
.p('先看不用它會怎樣。兩組的中間都有一個讀者，在同一個時刻進來，看他讀到什麼：')
.fig({ type: 'timeline', id: 'pub',
  title: '同一個時刻來的讀者，差在誰先被看到',
  alt: '兩組時間軸。一般寫入時，gconf 可能先指向新物件，內容後到，中間來的讀者讀到垃圾。用 rcu_assign_pointer 時內容先到，中間來的讀者還是走舊的，之後來的讀者讀到 val=2',
  width: 390, height: 316,
  legend: '橫軸是讀者那顆 CPU 看到的先後，不按比例。上半是可能發生的順序，不是每次都這樣。',
  items: {
    t1: { shape: 'text', x: 8, y: 18, label: '一般寫入：可能顛倒', anchor: 'start', size: 15 },
    lg1: { shape: 'text', x: 8, y: 50, label: 'gconf', anchor: 'start', size: 14 },
    go1: { shape: 'bar', x: 72, y: 50, w: 88, h: 28, label: '指向舊的' }, gn1: { shape: 'bar', x: 160, y: 50, w: 222, h: 28, label: '指向新的', tone: 'accent' },
    lv1: { shape: 'text', x: 8, y: 86, label: '新物件', anchor: 'start', size: 14 },
    vo1: { shape: 'bar', x: 72, y: 86, w: 196, h: 28, label: '內容還是垃圾', tone: 'warn' }, vn1: { shape: 'bar', x: 268, y: 86, w: 114, h: 28, label: 'val=2', tone: 'ok' },
    lr1: { shape: 'text', x: 8, y: 122, label: '讀者', anchor: 'start', size: 14 },
    bad: { shape: 'bar', x: 168, y: 122, w: 92, h: 28, label: '讀到垃圾', tone: 'red' },
    t2: { shape: 'text', x: 8, y: 190, label: 'rcu_assign_pointer()：內容一定先到', anchor: 'start', size: 15 },
    lg2: { shape: 'text', x: 8, y: 222, label: 'gconf', anchor: 'start', size: 14 },
    go2: { shape: 'bar', x: 72, y: 222, w: 196, h: 28, label: '指向舊的' }, gn2: { shape: 'bar', x: 268, y: 222, w: 114, h: 28, label: '指向新的', tone: 'accent' },
    lv2: { shape: 'text', x: 8, y: 258, label: '新物件', anchor: 'start', size: 14 },
    vo2: { shape: 'bar', x: 72, y: 258, w: 88, h: 28, label: '垃圾', tone: 'warn' }, vn2: { shape: 'bar', x: 160, y: 258, w: 222, h: 28, label: 'val=2', tone: 'ok' },
    lr2: { shape: 'text', x: 8, y: 294, label: '讀者', anchor: 'start', size: 14 },
    old: { shape: 'bar', x: 168, y: 294, w: 92, h: 28, label: '讀到舊的', tone: 'ok' }, good: { shape: 'bar', x: 276, y: 294, w: 106, h: 28, label: '讀到 val=2', tone: 'ok' } },
  edges: {}, hot: ['bad', 'old'] })
.p(`${r('pub-bad', '讀到垃圾')}的原因是指標先被看到、內容後到。release 讓內容先到，所以${r('pub-gn2', '看到新指標')}時，<code>val</code> 一定寫好了。已經拿到舊指標的讀者繼續看舊的，內容也完整。`)
.p('寫者之間<b>沒有</b>任何 RCU 提供的互斥。兩個寫者同時 <code>rcu_replace_pointer()</code> 會拿到同一個舊指標，然後釋放兩次。寫端要自己拿鎖；第三個參數就是讓 lockdep 檢查「你真的拿了」。', { cite: [LIST, 'The caller must take whatever precautions are necessary', 117] })
.conclude('<b>發布是一次 release 寫入</b>；讀者只可能看到舊指標或新指標，兩者指到的內容都完整。', { proof: '<code>objdump -d apps/ch10-lab/rcu10.ko</code>：每個 <code>rcu_assign_pointer</code> 編成 <code>stlr</code>（例如 <code>c89ffc20 stlr x0, [x1]</code>）。' })

.section('讓讀者取到的指標保持可靠', {
  goal: '讀者只讀一次指標，而且之後的欄位存取排在讀指標之後。',
  problem: '寫端用了 release，讀端照理要配一個 acquire 或 barrier。但讀端正是我們想省成本的地方。另外，一般的 C 讀取允許編譯器重讀：第一次拿到舊指標、第二次拿到新指標，一段臨界區裡看到兩個版本。' })
.code({ file: UPD, fn: '#define __rcu_dereference_check(p, local, c, space)', end: '#define __rcu_dereference_protected(p, local, c, space)', to: 'rcu_check_sparse(p, space);', title: '__rcu_dereference_check()（節錄）', focus: { once: { has: 'READ_ONCE(p);', refs: ['d-once'] }, warn: { has: 'RCU_LOCKDEP_WARN(!(c)', refs: ['d-chk'] } } })
.fig({ type: 'table', id: 'deref', cols: ['這一行', '解決什麼'], rows: [
  { id: 'd-once', cells: ['<code>READ_ONCE(p)</code>', '只讀一次，編譯器不能重讀或拆開'] },
  { id: 'd-chk', cells: ['<code>RCU_LOCKDEP_WARN</code>', '開 <code>CONFIG_PROVE_RCU</code> 時，檢查呼叫者真的在臨界區裡'] },
  { id: 'd-dep', cells: ['位址相依', '下一個讀取要用這個指標算位址，CPU 做不到先後顛倒'] } ] })
.p(`沒有 acquire 也沒有 barrier。靠的是 ${r('d-dep', '<b>address dependency</b>')}：讀 <code>p-&gt;val</code> 的位址是從 <code>p</code> 算出來的，CPU 在拿到 <code>p</code> 之前不知道要讀哪裡。編譯後就是兩個普通的 <code>ldr</code>。`)
.p('這個保證很脆弱：編譯器如果能猜出指標的值，就可能把相依切斷。所以規則是：<b>RCU 指標一定用 <code>rcu_dereference()</code> 家族讀</b>，而且不要拿它做奇怪的整數運算。', { cite: ['Documentation/RCU/rcu_dereference.rst', 'You must use one of the rcu_dereference() family of primitives'] })
.aside('<p><code>rcu_dereference_protected(p, c)</code> 給寫端用：已經拿著鎖，指標不會變，所以連 <code>READ_ONCE</code> 都不需要。<code>rcu_access_pointer(p)</code> 只看指標值（例如比 <code>NULL</code>），不解參照。用錯家族，<code>sparse</code> 和 lockdep 會抱怨。</p>', { kind: 'deep', title: '進階（可跳過）：家族成員怎麼選' })
.conclude('<b>訂閱是一次 <code>READ_ONCE</code></b>，順序由位址相依保證，arm64 上沒有多任何指令。', { proof: '<code>rcu10.ko</code> 的 <code>gp_reader</code>：<code>ldr x21, [x0]</code> 取指標，<code>ldr w1, [x21]</code> 取欄位，中間沒有 barrier。在 <code>B2</code> 上跑 <code>mode=nolock</code> 印出 <code>suspicious rcu_dereference_check() usage!</code>。' })

.section('摘下節點時不弄斷正在走的人', {
  goal: '一邊有人走串列，一邊有人插入、替換、刪除，走的人不會走到垃圾位址。',
  problem: '單一指標換掉很簡單。串列節點有 <code>next</code> 和 <code>prev</code> 兩個指標。刪節點時，可能有讀者<b>正站在那個節點上</b>，下一步要讀它的 <code>next</code>。如果刪除時把它清掉或填毒值，讀者就炸了。' })
.p('插入的順序是：新節點的指標先填好，最後才用 release 讓前一個節點指到它。', { walk: walk('6', '看換指標那一步') })
.code({ file: LIST, fn: 'static inline void __list_add_rcu(struct list_head *new,', focus: { fill: 'new->next = next;', pub: 'rcu_assign_pointer(list_next_rcu(prev), new);', back: 'next->prev = new;' } })
.p('替換也一樣。新節點接上舊節點的前後，再一次切過去：')
.code({ file: LIST, fn: 'static inline void list_replace_rcu(struct list_head *old,', focus: { n: { has: 'new->next = old->next;', refs: ['lst-B2'] }, pub: { has: 'rcu_assign_pointer(list_next_rcu(new->prev), new);', refs: ['lst-A', 'lst-A-B2'] }, poi: { has: 'old->prev = LIST_POISON2;', refs: ['lst-Bo'] } } })
.p('圖中兩個讀者各自沿著 <code>next</code> 往右走，看他們能不能都走到 C：')
.fig({ type: 'tree', id: 'lst',
  title: '把 B 換成 B2 之後，站在 B 上的人還走得出去',
  alt: 'A 指向 B2，B2 指向 C。沒有節點指向 B，但舊讀者站在 B 上，B 的 next 仍指向 C',
  width: 390, height: 300, legend: '實線箭頭是 next，虛線是讀者現在的位置。省略 A、B2、C 的 prev。',
  items: {
    nr: { shape: 'box', x: 62, y: 28, w: 108, h: 36, label: '新讀者', tone: 'accent' },
    A: { shape: 'box', x: 62, y: 116, w: 76, h: 48, label: 'A' }, B2: { shape: 'box', x: 195, y: 116, w: 84, h: 48, label: 'B2', tone: 'ok' }, C: { shape: 'box', x: 335, y: 116, w: 76, h: 48, label: 'C' },
    Bo: { shape: 'box', x: 195, y: 206, w: 124, h: 50, label: 'B', sub: 'prev 是毒值', tone: 'warn' },
    or: { shape: 'box', x: 195, y: 278, w: 108, h: 36, label: '舊讀者', tone: 'accent' } },
  edges: { 'A-B2': { from: 'A', to: 'B2' }, 'B2-C': { from: 'B2', to: 'C' }, 'B-C': { from: 'Bo', to: 'C', label: '沒動' }, n: { from: 'nr', to: 'A', dashed: true }, o: { from: 'or', to: 'Bo', dashed: true } },
  hot: ['B-C'] })
.p(`${r('lst-Bo', '舊節點 B')} 的 <code>next</code> 原封不動，仍指向 ${r('lst-C', 'C')}。站在 B 上的讀者繼續走得下去。只有 <code>prev</code> 被填毒值，因為這種串列的 RCU 讀者<b>只准往前走</b>（要往回走，得改用 <code>list_bidir_del_rcu()</code> 那一組）。<code>list_del_rcu()</code> 是同樣的規則。`, { cite: [[LIST, 'In particular, it means that we can not poison the forward', 160], [LIST, 'static inline void list_bidir_del_rcu(struct list_head *entry)']] })
.code({ file: LIST, fn: '#define list_for_each_entry_rcu(pos, head, member, cond...)', end: 'pos = list_entry_rcu(pos->member.next, typeof(*pos), member))', focus: { rd: 'pos = list_entry_rcu((head)->next, typeof(*pos), member);', nx: 'pos = list_entry_rcu(pos->member.next, typeof(*pos), member))' }, title: '讀端的走訪：每一步都是 READ_ONCE' })
.p('真實例子：載入中的 kernel module 清單。「這個位址是不是某個 module 的 per-CPU 變數」這類查詢用 RCU 走，載入和卸載用 <code>list_add_rcu()</code>、<code>list_del_rcu()</code> 改。', { cite: [['kernel/module/main.c', 'list_add_rcu(&mod->list, &modules);'], ['kernel/module/main.c', 'list_for_each_entry_rcu(mod, &modules, list) {', 516]] })
.aside('<p>讀者可能看到的是「某個時間點之前或之後」的串列，不是一張一致的快照。走訪途中插入的節點，可能看到，也可能看不到。如果你的演算法要求「數出來的總數精確」，RCU 不是答案，要拿鎖。</p>', { kind: 'warn', title: 'RCU 不給你快照' })
.conclude('<b>手法：刪除分成「摘下」和「釋放」兩個時刻</b>；摘下時保留往前的路。', { proof: '<code>mode=list</code>：舊讀者依序印 <code>A、B、C</code>，同時新讀者看到 <code>A B2 C</code>；摘下的 B 是 <code>next-&gt;name=C prev=dead000000000122</code>。' })

.section('讓拿到的物件活過臨界區', {
  goal: '出了臨界區還要用的物件，先換成一個 reference 再離開。',
  problem: 'RCU 只保證指標在<b>臨界區裡</b>有效。但很多呼叫者查到物件後要做會睡的事，例如配置記憶體、等 I/O。抱著裸指標離開臨界區，寫者的寬限期一過就可能把它釋放。' })
.p('做法是在臨界區裡對物件的 reference count 加一。問題是：你查到它的時候，寫者可能已經把它摘下，而且最後一個 reference 剛好放掉，count 是 0。這時不能讓它「復活」。所以要用「<b>不是 0 才加</b>」：')
.code({ file: 'kernel/cred.c', fn: 'const struct cred *get_task_cred(struct task_struct *task)', focus: { l: 'rcu_read_lock();', d: { has: 'cred = __task_cred((task));', refs: ['zero-got', 'zero-re'] }, t: { has: '} while (!get_cred_rcu(cred));', refs: ['zero-z'] }, u: 'rcu_read_unlock();' }, title: '取得另一個 task 的憑證（cred）' })
.code({ file: 'include/linux/cred.h', fn: 'static inline const struct cred *get_cred_rcu(const struct cred *cred)', focus: { z: { has: 'if (!atomic_long_inc_not_zero(&nonconst_cred->usage))', refs: ['zero-z'] } } })
.p('count 大於 0 時加一成功，離開臨界區後仍可用。下圖是另一種情況，看讀者手上的物件在哪一刻變成 0：')
.fig({ type: 'timeline', id: 'zero',
  title: '拿到指標以後，count 可能剛好歸零',
  alt: '讀者在臨界區裡拿到舊 cred 後，寫者換掉指標並放掉舊的，舊 cred 的 count 變成 0。讀者加不上去，重讀指標拿到新 cred，把它的 count 從 2 加到 3。舊 cred 的記憶體在讀者離開臨界區之後才回收',
  width: 390, height: 296,
  legend: '舊 cred 的 2 個 reference 都由寫者放掉。不按比例，count 是舉例。假設沒有別人持有舊 cred，寫者只換這一次。',
  items: {
    cs: { shape: 'box', x: 184, y: 41, w: 352, h: 74 },
    lr: { shape: 'text', x: 16, y: 19, label: '讀者：整段都在臨界區裡', anchor: 'start', size: 14 },
    got: { shape: 'bar', x: 16, y: 52, w: 194, h: 28, label: '拿到舊 cred' }, z: { shape: 'bar', x: 210, y: 52, w: 92, h: 28, label: '是 0，加不上', tone: 'warn' }, re: { shape: 'bar', x: 302, y: 52, w: 52, h: 28, label: '重讀', tone: 'ok' },
    lw: { shape: 'text', x: 8, y: 100, label: '寫者', anchor: 'start', size: 14 },
    w1: { shape: 'bar', x: 78, y: 126, w: 60, h: 28, label: '換指標', tone: 'accent' }, w2: { shape: 'bar', x: 138, y: 126, w: 66, h: 28, label: '放掉舊的', tone: 'accent' },
    lo: { shape: 'text', x: 8, y: 166, label: '舊 cred', anchor: 'start', size: 14 },
    o2: { shape: 'bar', x: 8, y: 192, w: 196, h: 28, label: 'count 2' }, o0: { shape: 'bar', x: 204, y: 192, w: 178, h: 28, label: 'count 0，記憶體還在', tone: 'mute' },
    of: { shape: 'text', x: 382, y: 222, label: '讀者離開之後才回收', anchor: 'end', size: 14 },
    ln: { shape: 'text', x: 8, y: 248, label: '新 cred', anchor: 'start', size: 14 },
    n2: { shape: 'bar', x: 78, y: 274, w: 250, h: 28, label: 'count 2' }, n3: { shape: 'bar', x: 328, y: 274, w: 54, h: 28, label: '變 3', tone: 'ok' } },
  edges: {}, hot: ['z'] })
.p(`count ${r('zero-z', '已經是 0')} 就不能再加，讀者${r('zero-re', '重讀指標')}，改拿新的 cred，加一後帶走。`)
.p('這裡能安全地讀一個「正在死亡」物件的 count，正是因為 RCU：它的記憶體在臨界區結束前不會被重用。')
.p('另一個常見錯法是<b>同一段臨界區裡解參照兩次</b>：<code>if (rcu_dereference(gp)-&gt;len &gt; n) memcpy(buf, rcu_dereference(gp)-&gt;data, ...)</code>。兩次可能拿到不同版本，長度和資料對不上。讀一次，存進區域變數，之後只用那個變數。')
.aside('<p>臨界區本身可以巢狀。計數是整數，只有最外層的 <code>rcu_read_unlock()</code> 讓它回到 0。因此函式可以放心自己加一層，不用知道呼叫者有沒有拿過。</p><p>不能做的事：在臨界區裡呼叫 <code>synchronize_rcu()</code>。寫者等所有讀者離開，而自己就是讀者，永遠等不到。</p>', { kind: 'deep', title: '進階（可跳過）：巢狀與自我死結' })
.conclude('<b>手法：RCU 保護「查找」，reference count 保護「持有」</b>；兩者用 inc-not-zero 接起來。', { proof: '未確認（執行期）：本回沒有量測 count 為 0 的那條路。查法是用 GDB 停在 <code>get_task_cred()</code>，看迴圈有沒有因為 count 是 0 而重來（斷點要加這個條件，因為每次呼叫都會經過迴圈）。自然發生的機會很小，可能抓不到。' })

.verify('<p>跑 <code>apps/ch10-lab/lab.sh b1</code>，看 <code>mode=list</code>：</p><pre>ch10 old reader: at A\nch10 old reader: at B\nch10 new reader sees: A B2 C\nch10 removed B: next-&gt;name=C prev=dead000000000122\nch10 old reader: at C\nch10 writer: grace period over, kfree B</pre><p>對照總目標：讀者沒拿任何鎖，寫者在它走到一半時替換了節點，兩邊各自看到一條完整的串列。最後一行是下一回的主題：B 要等多久才能釋放。</p>')
.next('指標換掉了，舊版本還在。<b>誰還拿著它？</b>讀者什麼都沒登記。下一回看寫者怎麼在這種情況下知道可以 <code>kfree</code> 了。')
.emit();
