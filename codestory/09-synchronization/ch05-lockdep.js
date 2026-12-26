'use strict';
const C = require('./common.js');
const P = C.b2(); const r = C.r;
const LD = 'kernel/locking/lockdep.c';
const MX = 'include/linux/mutex.h';
const DOC = 'Documentation/locking/lockdep-design.rst';

P.chapter({ series: C.series, n: 5 })
.recall('上回說到，spinlock 和 mutex 保證互斥與一定程度的公平。它們完全不管你拿鎖的順序對不對。')

.section('把千萬個鎖收成幾百個類別', {
  goal: '檢查規則時以「哪一種鎖」為單位，不是以「哪一把鎖」。',
  problem: '系統裡有數十萬個 inode，每個都嵌著鎖。逐把記錄順序，記憶體放不下，而且 A、B 兩個 inode 犯的錯要等到同一對物件剛好用反序才看得到。實際的規則是寫在程式裡的：「先拿目錄的鎖，再拿檔案的鎖」。' })
.p('lockdep 用 <b>lock class</b>：同一個初始化位置建立的鎖算同一類。作法是讓初始化巨集在呼叫處放一個 static 變數，它的<b>位址</b>就是類別身分：')
.code({ file: MX, fn: '#define mutex_init(mutex)', end: '} while (0)', focus: { k: { has: 'static struct lock_class_key __key;', refs: ['k-key'] }, n: '__mutex_init((mutex), #mutex, &__key);' } })
.fig({ type: 'flow', id: 'cls', title: '多個實例，一個類別', nodes: [
    { id: 'k-a', label: '物件 A 的鎖', col: 1, row: 1, kind: 'mem' }, { id: 'k-b', label: '物件 B 的鎖', col: 2, row: 1, kind: 'mem' },
    { id: 'k-key', label: 'static __key', sub: '一個初始化位置', col: 1, row: 2, span: 2, kind: 'note' },
    { id: 'k-cls', label: 'struct lock_class', sub: 'locks_after / locks_before / usage_mask', col: 1, row: 3, span: 2, kind: 'stack' } ],
  edges: [ { from: 'k-a', to: 'k-key', kind: 'pass' }, { from: 'k-b', to: 'k-key', kind: 'pass' }, { from: 'k-key', to: 'k-cls', kind: 'pass' } ] })
.p('類別第一次被用到時，<code>register_lock_class()</code> 建一個 <code>struct lock_class</code>。它有兩條邊串列：<code>locks_after</code>（拿著我時又拿過誰）和 <code>locks_before</code>，還有一個記錄使用情境的 <code>usage_mask</code>。')
.aside('<p>靜態宣告的鎖（<code>DEFINE_MUTEX</code>）直接用鎖本身的位址當 key。同一類的兩把鎖需要巢狀拿時（例如父目錄和子目錄），要用 <code>mutex_lock_nested(lock, subclass)</code> 告訴 lockdep 層級，否則它會以為你遞迴拿同一把鎖。</p><p>初始化後也可以用 <code>lockdep_set_class()</code> 換掉類別。inode 就是這樣：<code>i_lock</code> 和 <code>i_rwsem</code> 的 key 放在檔案系統類型（<code>file_system_type</code>）裡，所以不同類型檔案系統的 inode 不同類。目錄的 <code>i_rwsem</code> 預設再另成一類。</p>', { kind: 'deep' })
.conclude('<b>手法：把「實例」抽象成「類別」，一次觀察就涵蓋所有實例。</b>代價是類別內的順序要你用 subclass 自己宣告。',
  { proof: 'B2 開機後 <code>/proc/lockdep_stats</code> 顯示 <code>lock-classes: 732</code>，上限 8192。', cite: [[DOC, 'The basic object the validator operates upon'], ['fs/inode.c', 'lockdep_set_class(&inode->i_rwsem, &sb->s_type->i_mutex_key);'], ['fs/inode.c', '&type->i_mutex_dir_key);']] })

.section('記下誰在誰之後，出現環就回報', {
  goal: '不需要兩條路徑真的同時跑，只要各跑過一次就抓到 AB-BA。',
  problem: '死結要兩顆 CPU 在很窄的時間窗交錯才發生。測試跑幾百萬次都可能碰不到。可是規則錯誤本身每次執行都存在。' })
.p('每個 task 有一個「目前拿著的鎖」stack。拿新鎖時，對 stack 裡的前一把 <code>prev</code> 和新鎖 <code>next</code> 加一條邊 <code>prev → next</code>。加之前先檢查：<b>從 <code>next</code> 出發能不能走回 <code>prev</code></b>？能的話就有環。')
.code({ file: LD, fn: 'check_prev_add(struct task_struct *curr, struct held_lock *prev,', from: 'ret = check_noncircular(next, prev, trace);', to: 'if (!check_irq_usage(curr, prev, next))', title: 'check_prev_add()（節錄：加邊之前）', focus: {
    c: { has: 'ret = check_noncircular(next, prev, trace);', refs: ['ring-w', 'ring-A', 'ring-B'] }, i: 'if (!check_irq_usage(curr, prev, next))' } })
.p('<code>check_noncircular()</code> 對相依圖做廣度優先搜尋。通過之後才把邊寫進兩個類別的串列。')
.p('下圖是實驗 module 的兩條路徑。看右邊：鎖放掉以後，什麼東西還留著。')
.fig({ type: 'anim', id: 'ring',
  title: '兩條路徑各走一次，圖上就看得到環',
  alt: '左邊是手上的鎖，右邊是記下來的順序。第一條路徑留下 A 到 B 的線，第二條路徑想加 B 到 A 的線時繞成一圈，於是回報',
  width: 390, height: 272,
  code: { cite: 'kernel/locking/lockdep.c', lines: [
    'ret = check_noncircular(next, prev, trace);',
    'if (unlikely(bfs_error(ret) || ret == BFS_RMATCH))',
    '    return 0;',
    'ret = add_lock_to_list(hlock_class(next), hlock_class(prev),'] },
  legend: 'A、B 是 lock_a、lock_b 的類別，從頭到尾只有一個 thread。程式碼的 prev 是手上的鎖，next 是想拿的鎖。省略同類遞迴、中斷的檢查，以及反方向的 locks_before。',
  items: {
    s: { shape: 'box', x: 66, y: 117, w: 112, h: 114 },
    sn: { shape: 'text', x: 66, y: 20, label: '手上的鎖', size: 14 },
    h1: { shape: 'box', x: 66, y: 142, w: 88, h: 40, label: '空', tone: 'mute' },
    h2: { shape: 'box', x: 66, y: 92, w: 88, h: 40, label: '空', tone: 'mute' },
    gn: { shape: 'text', x: 262, y: 20, label: '記下來的順序', size: 14 },
    A: { shape: 'circle', x: 180, y: 104, label: 'A', r: 24 },
    B: { shape: 'circle', x: 344, y: 104, label: 'B', r: 24 },
    w: { shape: 'box', x: 262, y: 200, w: 140, h: 46, label: 'B 之後拿 A', sub: '想加，還沒加', tone: 'warn' },
    res: { shape: 'text', x: 195, y: 252, label: '　', size: 15 } },
  edges: {
    'A-B': { from: 'A', to: 'B', label: 'A 之後拿 B' },
    'B-w': { from: 'B', to: 'w', dashed: true },
    'w-A': { from: 'w', to: 'A', dashed: true } },
  hidden: ['A-B', 'B-w', 'w-A', 'w'],
  steps: [
    { say: '還沒拿鎖。右邊的 A、B 之間沒有線。' },
    { say: '第一條路徑先拿 A。', set: { h1: { label: 'A', tone: 'accent' } } },
    { say: '拿著 A，想再拿 B。先檢查：從 B 沿著線走得到 A 嗎？沒有線，走不到。', line: 0,
      set: { h2: { label: '想拿 B', tone: 'warn' } }, hot: ['B'] },
    { say: '檢查通過，記下「A 之後拿 B」，然後才真的去拿 B。', line: 3, set: { h2: { label: 'B', tone: 'accent' } }, show: ['A-B'], hot: ['A-B'] },
    { say: '兩把都放掉。手上空了，記下來的線還在。',
      set: { h1: { label: '空', tone: 'mute' }, h2: { label: '空', tone: 'mute' } }, hot: ['A-B'] },
    { say: '第二條路徑反過來，先拿 B。', set: { h1: { label: 'B', tone: 'accent' } } },
    { say: '拿著 B，想再拿 A。虛線是想加的順序。先檢查：從 A 沿著線走得到 B 嗎？', line: 0,
      set: { h2: { label: '想拿 A', tone: 'warn' } }, show: ['w', 'B-w', 'w-A'], hot: ['A'] },
    { say: '走得到。加上虛線就繞成一圈，所以回報，虛線不加進去。這時沒有人卡住。', line: 1,
      set: { A: { tone: 'red' }, B: { tone: 'red' }, w: { tone: 'red' }, res: { label: '回報：可能死結' } }, hot: ['A-B', 'B-w', 'w-A'] }] })
.p('記下來的線屬於類別，全系統共用，放鎖或換 thread 都不會消失。所以兩條路徑不必同時跑，各走過一次就夠。回報發生在真的去拿 A 之前，印完之後程式照樣往下拿鎖。')
.p('實驗 module 在<b>同一個 thread</b>先走 A→B，放掉，再走 B→A。報告的重點段落：')
.p('<pre>WARNING: possible circular locking dependency detected\ninsmod/77 is trying to acquire lock:\n... (lock_a){+.+.}-{4:4}, at: path_ba+0x3c/0x70 [ld]\nbut task is already holding lock:\n... (lock_b){+.+.}-{4:4}, at: path_ba+0x30/0x70 [ld]\nwhich lock already depends on the new lock.\n\n       CPU0                    CPU1\n       ----                    ----\n  lock(lock_b);\n                               lock(lock_a);\n                               lock(lock_b);\n  lock(lock_a);\n\n *** DEADLOCK ***\n\nch09 lockdep path_ba done</pre>')
.p('每把鎖印一行。以 <code>(lock_a){+.+.}-{4:4}, at: path_ba+0x3c/0x70 [ld]</code> 為例：', { cite: [LD, 'printk(KERN_CONT "){%s}-{%d:%d}", usage,'] })
.fig({ type: 'table', id: 'line', cols: ['欄位', '意思'], rows: [
    { cells: ['<code>(lock_a)</code>', '鎖類別的名字'] },
    { cells: ['<code>{+.+.}</code>', '以前在什麼中斷狀態下拿過它。四格的意思見第 3 節'] },
    { cells: ['<code>{4:4}</code>', '鎖的等級，4 是會睡的鎖。第 6 回第 4 節講'] },
    { cells: ['<code>at: path_ba+0x3c/0x70 [ld]</code>', '在哪裡拿的：函式、位移、函式長度、module'] } ] })
.p('整份的讀法：先看「trying to acquire」和「already holding」，這是你現在犯的事。接著的 dependency chain 列出<b>以前</b>是誰建立了反方向的邊（stack 裡有 <code>path_ab</code>）。CPU0/CPU1 表是它幫你構造的觸發情境。最後一行證明程式沒有卡住。')
.aside('<p>同一類鎖遞迴（<code>check_deadlock()</code>）是更簡單的情況：stack 裡已經有同類別就直接回報。用 <code>trylock</code> <b>新拿</b>的那把鎖不加相依邊，因為拿不到會返回，不形成等待。但已經用 <code>trylock</code> 拿在手上的鎖，之後再阻塞地拿別的鎖，邊照樣會加（<code>check_prevs_add()</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：把「時間上的交錯」換成「圖上的環」。</b>觸發條件從極少見的交錯，變成兩條路徑各執行一次。',
  { proof: '單一 thread 跑完兩條路徑，沒有死結（印出 <code>path_ba done</code>），仍回報 circular dependency。', cite: [DOC, 'Multi-lock dependency rules:'] })

.section('檢查中斷會不會打斷持鎖的自己', {
  goal: '只用一把鎖也能死結的情況，一樣提早抓到。',
  problem: 'process context 拿著一把鎖時來了中斷，handler 又拿同一把：handler 等持有者，持有者在等 handler 返回。順序圖看不到，因為只有一把鎖。' })
.p('同一顆 CPU 等自己手上的鎖，Ch8 第 3 回畫過。那裡打斷的是 softirq，換成硬中斷也一樣會卡死。')
.p('lockdep 在每個類別的 <code>usage_mask</code> 記兩類事實：「曾在 hardirq/softirq <b>裡</b>拿過」和「曾在<b>開著</b> hardirq/softirq 時拿過」。兩者同時成立就是錯。新的使用位元要寫入前，先看互斥的那一位：')
.code({ file: LD, fn: 'valid_state(struct task_struct *curr, struct held_lock *this,', focus: { b: { has: 'if (unlikely(hlock_class(this)->usage_mask & (1 << bad_bit))) {', refs: ['u-mask'] }, p: 'print_usage_bug(curr, this, bad_bit, new_bit);' } })
.fig({ type: 'table', id: 'usage', cols: ['先看到', '後看到', '判定'], rows: [
    { id: 'u-mask', cells: ['在 hardirq 裡拿過（irq-safe）', '中斷開著時拿（irq-unsafe）', '<b>inconsistent lock state</b>'], cls: 'bad' },
    { cells: ['只在 process context，中斷開著', '同左', '沒問題'], cls: 'ok' },
    { cells: ['hardirq 裡拿過', 'process context 用 <code>spin_lock_irqsave</code>', '沒問題'], cls: 'ok' } ] })
.p('實驗的 <code>irq</code> 情境：先讓一個 hard irq_work 拿 <code>raw_stat_lock</code>，再在 process context 用不關中斷的 <code>raw_spin_lock()</code> 拿一次。')
.p('<pre>WARNING: inconsistent lock state\ninconsistent {IN-HARDIRQ-W} -> {HARDIRQ-ON-W} usage.\ninsmod/77 [HC0[0]:SC0[0]:HE1:SE1] takes:\n... (raw_stat_lock){?...}-{2:2}, at: ld_init+0x8c/0xf68 [ld]</pre>')
.p('解讀：<code>{IN-HARDIRQ-W}</code> 是以前的事實，<code>{HARDIRQ-ON-W}</code> 是現在的。<code>HE1</code> 代表此刻 hardirq 是開的。<code>{?...}</code> 第一格的 <code>?</code> 代表「中斷裡拿過，也開中斷拿過」。修法是 process 端改用 <code>spin_lock_irqsave()</code>（或 guard 版本）。')
.aside('<p>花括號裡四格依序是 hardirq、hardirq-read、softirq、softirq-read。<code>+</code> 開中斷時拿過，<code>-</code> 在中斷裡拿過，<code>.</code> 關中斷拿、也不在中斷裡。</p><p>多把鎖版本的規則：irq-safe 的鎖不能依賴 irq-unsafe 的鎖。<code>check_irq_usage()</code> 在加邊時檢查。</p>', { kind: 'deep' })
.conclude('<b>中斷裡會拿的鎖，process context 一定要用 <code>_irq</code>/<code>_irqsave</code> 版本拿。</b>',
  { proof: '實驗回報 <code>inconsistent {IN-HARDIRQ-W} -&gt; {HARDIRQ-ON-W} usage</code>，當時 <code>HE1</code>。', cite: [DOC, 'A softirq-unsafe lock-class is automatically hardirq-unsafe'] })

.section('讓檢查便宜到開機就能一直跑', {
  goal: '每次拿鎖都要檢查，但不能每次都搜尋圖。',
  problem: '上面的圖搜尋很貴。kernel 每秒拿鎖無數次，不快取就完全不能用。' })
.p('同樣的「拿鎖順序」會重複出現。lockdep 為目前 stack 算一個 64 位元雜湊（chain key），只有<b>第一次</b>看到的鏈才做完整檢查：')
.code({ file: LD, fn: 'static int validate_chain(struct task_struct *curr,', skip: C.comments(LD, 'static int validate_chain(struct task_struct *curr,', 'return 1;', 3905), focus: {
    cache: { has: 'lookup_chain_cache_add(curr, hlock, chain_key)) {', refs: ['h-hit'] }, self: 'int ret = check_deadlock(curr, hlock);', prevs: { has: 'if (!check_prevs_add(curr, hlock))', refs: ['h-full'] } } })
.fig({ type: 'flow', id: 'hash', nodes: [
    { id: 'h-key', label: '目前 stack 的 chain key', col: 1, row: 1, kind: 'mem' }, { id: 'h-hit', label: '查過了？', col: 1, row: 2, kind: 'note' },
    { id: 'h-ret', label: '直接放行', col: 2, row: 2, kind: 'ok' }, { id: 'h-full', label: '拿 graph_lock，搜尋、加邊', col: 1, row: 3, kind: 'code' } ],
  edges: [ { from: 'h-key', to: 'h-hit', kind: 'pass' }, { from: 'h-hit', to: 'h-ret', kind: 'pass', label: '是' }, { from: 'h-hit', to: 'h-full', kind: 'pass', label: '否' } ] })
.p('快取命中時不拿任何鎖。即使如此，lockdep 仍明顯拖慢系統、把鎖結構撐大，所以它是除錯 build 的選項，不在發行版開。')
.aside('<p>每個 <code>task_struct</code> 最多記 48 層（<code>MAX_LOCK_DEPTH</code>），每筆 <code>struct held_lock</code> 40 位元組。類別、邊、鏈都是固定大小的靜態陣列；滿了就印 <code>BUG: MAX_LOCKDEP_... too low!</code> 並關掉自己。</p>', { kind: 'deep' })
.conclude('<b>手法：昂貴的驗證以「輸入的雜湊」快取，每種情況只付一次。</b>',
  { proof: 'B2 上 <code>sizeof(struct mutex)</code> 從 24 變 136；<code>MAX_LOCK_DEPTH</code> = 48（<code>ch09-size-b2</code>）。', cite: [DOC, 'sequence of locks taken after each other) only once.'] })

.section('知道它看不到什麼', {
  goal: '正確解讀「lockdep 沒叫」。',
  problem: '工具有盲區。把安靜當成正確，會在最意外的地方死結。' })
.p('第一，<b>只回報一次</b>。第一個問題後它呼叫 <code>debug_locks_off()</code> 關掉自己：')
.code({ file: 'lib/debug_locks.c', fn: 'int debug_locks_off(void)', focus: { off: 'if (debug_locks && __debug_locks_off()) {', v: 'console_verbose();' } })
.p('所以開機過程中有別人先觸發一個 splat，你的 patch 就沒被檢查到。測試前看一眼 <code>/proc/lockdep_stats</code> 的 <code>debug_locks</code>，必須是 1。')
.fig({ type: 'table', id: 'blind', cols: ['看得到', '看不到'], rows: [
    { cells: ['跑過的路徑上的鎖順序', '沒執行到的路徑（錯誤處理最常見）'] },
    { cells: ['中斷脈絡與鎖的組合', '你用 <code>trylock</code> 迴圈、bit 自旋等自製的等待'] },
    { cells: ['類別之間的順序', '同類實例間你自己定的先後（結果會不準）'] } ] })
.p('最後一列不是「沒有訊息」。同類的鎖巢狀拿，不標註就會被誤報成遞迴；用 <code>mutex_lock_nested()</code> 標錯層級，則誤報和漏報都可能。', { cite: [[LD, 'if (hlock_class(prev) != hlock_class(next))'], [DOC, 'you can get false positives or false negatives.']] })
.p('第二，要主動用它。函式假設呼叫者持有某把鎖時，寫 <code>lockdep_assert_held(&amp;lock)</code>。它在一般 build 不花任何成本，在 B2 這類 build 會在違規時告警，也是給讀程式的人的文件。')
.conclude('<b>送 patch 前用 lockdep kernel 把你改過的路徑（含錯誤路徑）跑過，並確認 <code>debug_locks</code> 還是 1。</b>',
  { proof: '每個情境跑完 <code>/proc/lockdep_stats</code> 的 <code>debug_locks</code> 由 1 變 0。' })

.verify('<p>跑本章的 lab（B2）。五個情境各開機一次，完整輸出在 <code>apps/ch09-lockdep/output-*.txt</code>。其中 <code>abba</code>、<code>irq</code> 對應本回：</p><pre>abba: WARNING: possible circular locking dependency detected     debug_locks: 0\nirq:  WARNING: inconsistent lock state                          debug_locks: 0</pre><p>兩個情境都沒有真的死結，程式都跑到 <code>ch09 lockdep end</code>。</p>')
.next('知道底層怎麼運作，最後回到寫程式的人：今天要加一把鎖，選哪種、怎麼寫才不漏解鎖、在即時 kernel 上會不會壞。')
.emit();
