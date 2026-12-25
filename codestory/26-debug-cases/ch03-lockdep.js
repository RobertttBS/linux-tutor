'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const M = 'apps/ch26-lockdep/ledger.c';
const L = 'kernel/locking/lockdep.c';

// 補圖用的小工具：文字、方框、長條、箭頭
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const TL = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const E = (from, to) => ({ from, to });

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('<p>oops 和 KASAN 都在出事當下留下證據。這回的症狀是「偶爾卡住」。案例是一個記帳 module <code>ledger</code>：存款、對帳、排一筆紀錄、寫出紀錄。lockdep 的原理在 Ch9 第 5 回、用法在 Ch17 第 6 回，這回從症狀走到改哪一行。</p>')

.section('先看卡住的現場', {
  goal: '知道誰卡在哪個函式，並承認光看現場還缺什麼。',
  problem: '回報是：「跑壓力測試時偶爾有兩個行程永遠不動，<code>kill -9</code> 也殺不掉。」在沒開檢查的 <code>B1</code> 上，把 <code>deposit</code> 和 <code>audit</code> 同時丟進去。為了讓時間窗大一點，module 有參數 <code>delay_ms</code>，拿到第一把鎖後先睡 200 ms。' })
.p('兩個行程都進了 <code>D</code> 狀態。<code>/proc/&lt;pid&gt;/stack</code>：')
.p('<pre>pid 84 State: D (disk sleep)\n  do_deposit+0x3c/0x80 [ledger]\n  cmd_write+0x98/0x2d8 [ledger]\npid 85 State: D (disk sleep)\n  do_audit+0x3c/0x70 [ledger]\n  cmd_write+0x114/0x2d8 [ledger]</pre>')
.p('<code>D</code> 是不可中斷睡眠，訊號叫不醒它，所以 <code>kill -9</code> 沒用。兩邊都停在自己函式裡的某個 <code>mutex_lock()</code>。這告訴你「在等鎖」，沒告訴你「誰握著什麼」。從等鎖的人找到持有者的方法，見 Ch17 第 6 回。')
.code({ file: M, fn: 'static noinline void do_deposit(', from: 'mutex_lock(&account_lock);', to: 'mutex_lock(&audit_lock);', title: 'do_deposit()（案例程式，節錄）', focus: { a: 'mutex_lock(&account_lock);', b: 'mutex_lock(&audit_lock);' } })
.code({ file: M, fn: 'static noinline void do_audit(', from: '#else', to: '#endif', title: 'do_audit()（案例程式，節錄：原版那一支）', focus: { a: { has: 'mutex_lock(&audit_lock);', near: 61 }, b: { has: 'mutex_lock(&account_lock);', near: 63 } } })
.p('兩個函式拿鎖的順序相反。看下圖上下兩半：一樣的兩個指令，差別只在有沒有重疊。')
.fig({ type: 'timeline', id: 'abba', title: '錯開就沒事，重疊才會卡住',
  alt: '依序執行時，存款做完才對帳，兩把鎖都拿得到。同時執行時，兩邊各拿一把再等對方那把，永遠等下去',
  width: 390, height: 290, legend: '不按比例。存款是 deposit 指令，對帳是 audit 指令；account、audit 是鎖名，省略 _lock。拿到的鎖會一直握著，做完才放。睡 200 ms 是 delay_ms 放大的時間窗。',
  items: { t1: TL(6, 18, '依序跑：兩把都拿得到'), l1: TL(6, 52, '存款'), a1: bar(70, 150, 52, '拿 account', 'accent'), a2: bar(154, 218, 52, '拿 audit', 'warn'),
    l2: TL(6, 90, '對帳'), b1: bar(232, 296, 90, '拿 audit', 'warn'), b2: bar(300, 380, 90, '拿 account', 'accent'),
    t2: TL(6, 142, '同時跑：B1 上卡住'), l3: TL(6, 176, '存款'), c1: bar(70, 232, 176, '拿 account，睡 200 ms', 'accent'), c2: bar(236, 380, 176, '等 audit', 'red'),
    l4: TL(6, 214, '對帳'), d1: bar(70, 232, 214, '拿 audit，睡 200 ms', 'warn'), d2: bar(236, 380, 214, '等 account', 'red'),
    r: TL(70, 250, '兩邊都要對方先放手，誰也不會放', { tone: 'red' }), r2: TL(70, 274, '兩個 pid 都停在 D 狀態') },
  edges: {}, hot: ['c2', 'd2'] })
.p('要卡住，兩邊得剛好都拿到第一把、還沒拿第二把。')
.p('在玩具程式裡看得出來。在大型子系統裡，兩條路徑可能隔著幾層 callback。而且這次重現靠的是人工放大的時間窗；沒有 <code>delay_ms</code> 時，可能跑幾天都不中。')
.conclude('<b>現場只能證明「這一次」在等什麼</b>。要抓的是規則被違反，不是等它撞上。',
  { proof: '<code>B1</code> 並行跑後兩個 pid 都是 <code>State: D</code>；同一台上 <code>deposit</code>、<code>audit</code> 依序跑則正常結束，沒有任何訊息。' })

.section('不必撞車就讓 kernel 指出順序錯誤', {
  goal: '依序各跑一次，就拿到一份指名兩把鎖和兩條路徑的回報。',
  problem: '依序執行永遠不會死結。需要一個工具記住「拿 A 時又拿了 B」，之後看到相反的方向就喊。' })
.p('<code>B2</code> 開了 <code>CONFIG_PROVE_LOCKING</code>。<code>deposit</code> 跑完，記下邊 <code>account_lock → audit_lock</code>。接著跑 <code>audit</code>，它拿第二把鎖的那一刻：')
.p('<pre>WARNING: possible circular locking dependency detected\ntest/71 is trying to acquire lock:\n… (account_lock){+.+.}-{4:4}, at: do_audit+0x48/0x78 [ledger]\nbut task is already holding lock:\n… (audit_lock){+.+.}-{4:4}, at: do_audit+0x34/0x78 [ledger]\nwhich lock already depends on the new lock.\nthe existing dependency chain (in reverse order) is:\n-&gt; #1 (audit_lock){+.+.}-{4:4}:  … mutex_lock_nested / do_deposit+0x4c / cmd_write\n-&gt; #0 (account_lock){+.+.}-{4:4}: … mutex_lock_nested / do_audit+0x48 / cmd_write\nPossible unsafe locking scenario:\n       CPU0                    CPU1\n  lock(audit_lock);\n                               lock(account_lock);\n                               lock(audit_lock);\n  lock(account_lock);\n *** DEADLOCK ***\nlocks held by test/71: 2\n  #0: … (sb_writers#4) at: vfs_write\n  #1: … (audit_lock) at: do_audit+0x34/0x78 [ledger]</pre>')
.p('由上往下讀四段。<b>第一段</b>是現在想拿什麼、手上有什麼。<b>第二段</b>是 kernel 早就知道的反向依賴。<code>#1</code> 的 stack 是關鍵：它指出<b>另一條路徑</b> <code>do_deposit</code>，那次早就跑完了。<b>第三段</b>是假想的兩顆 CPU 時序。<b>第四段</b>是目前持有的鎖；<code>sb_writers</code> 是 <code>write()</code> 路徑拿的，跟本案無關。')
.p('把這幾段的鎖和函式接起來，就看得出為什麼叫 circular：')
.fig({ type: 'tree', id: 'splat', title: '把回報的幾段拼起來，就是一個圈',
  alt: '舊的一段來自 do_deposit：拿著 account_lock 又拿 audit_lock。現在這段是 do_audit：拿著 audit_lock 又要 account_lock。兩條接成一圈',
  width: 390, height: 322, legend: '順著箭頭讀：拿著上一把鎖，在中間那個函式裡，去拿下一把。想拿的鎖在回報裡寫 trying to acquire，握著的寫 already holding。偏移取自 B2 的回報。',
  items: { ac: B(195, 40, 184, 52, 'account_lock', { sub: 'do_audit 現在想拿' }), dep: B(92, 160, 164, 62, 'do_deposit+0x4c', { sub: '#1 的 stack，早就跑完' }),
    aud: B(298, 160, 164, 62, 'do_audit+0x48', { sub: '#0 的 stack，現在', tone: 'accent' }), au: B(195, 280, 184, 52, 'audit_lock', { sub: 'do_audit 現在握著' }) },
  edges: { a: E('ac', 'dep'), b: E('dep', 'au'), c: E('au', 'aud'), d: E('aud', 'ac') }, hot: ['dep', 'aud'] })
.p('讀 splat 要抄下的就是這四格，再加一個偏移：手上的 <code>audit_lock</code> 是在 <code>do_audit+0x34</code> 拿到的。')
.p('回報來自建立新邊之前的圖搜尋。<code>check_prev_add()</code> 先問「從要拿的鎖出發，走得回手上的鎖嗎」：')
.code({ file: L, fn: 'check_prev_add(struct task_struct *curr, struct held_lock *prev,', from: '* Prove that the new <prev> -> <next> dependency would not', to: 'return 0;', toNear: 3211, title: 'check_prev_add()（節錄）', focus: { p: 'ret = check_noncircular(next, prev, trace);' } })
.p('lockdep 怎麼一條一條加邊、怎麼找到環，見 Ch9 第 5 回。')
.p('圖上的節點是<b>鎖類別</b>，不是個別的鎖。同一個初始化位置的所有鎖算一類。所以一千個帳戶物件各有一把 <code>lock</code> 時，跑過一次就涵蓋全部。反過來，同類的兩把鎖巢狀取得需要另外標註（Ch9 第 5 回）。')
.conclude('<b>splat 裡「舊的那條」stack 和「現在這條」一樣重要</b>。修法是讓兩條路用同一個順序。',
  { proof: 'verify：<code>circular: acquiring=account_lock holding=audit_lock debug_locks=1</code>。', cite: [L, 'ret = check_noncircular(next, prev, trace);'] })

.section('抓出在不能睡的地方睡覺', {
  goal: '找出持有 spinlock 時呼叫可能睡眠函式的那一行。',
  problem: '第二個指令組合：<code>queue</code> 排一筆紀錄，<code>flush</code> 把它寫出。<code>B1</code> 上完全正常。<code>B2</code> 上跑一次就出現另一種回報。' })
.p('<pre>BUG: sleeping function called from invalid context at include/linux/sched/mm.h:322\nin_atomic(): 1, irqs_disabled(): 0, non_block: 0, pid: 71, name: test\npreempt_count: 1, expected: 0\nlocks held by test/71: 2\n  #1: … (pending_lock){+.+.}-{3:3}, at: do_flush+0x2c/0x208 [ledger]\nCall trace: … __might_sleep / __kmalloc_node_track_caller_noprof / kvasprintf / kasprintf\n  record_line+0x44 [ledger] / do_flush+0xfc [ledger] / cmd_write …</pre>')
.p('第一行的檔名和行號是<b>檢查點</b>的位置，不是 bug 的位置。bug 要從 call trace 往下找第一個你的函式：<code>record_line</code>，它被 <code>do_flush</code> 呼叫。<code>preempt_count: 1</code> 表示現在不能被排走。<code>locks held</code> 告訴你是哪把鎖造成的。')
.code({ file: M, fn: 'static noinline void do_flush(', from: '#else', to: '#endif', title: 'do_flush()（案例程式，節錄：原版那一支）', focus: { l: { has: 'spin_lock(&pending_lock);', near: 126 }, r: { has: 'record_line(p->amount);', near: 129 }, u: { has: 'spin_unlock(&pending_lock);', near: 132 } } })
.code({ file: M, fn: 'static noinline void record_line(', from: '#else', to: '#endif', title: 'record_line()（案例程式，節錄：原版那一支）', focus: { k: 'last_line = kasprintf(GFP_KERNEL, "amount=%ld", amount);' } })
.p('<code>record_line</code> 看起來只是格式化字串。<code>GFP_KERNEL</code> 卻表示「記憶體不夠時可以睡著去回收」。檢查不等真的睡著才觸發。配置函式一進來就呼叫 <code>might_alloc()</code>：')
.code({ file: 'include/linux/sched/mm.h', fn: 'static inline void might_alloc(gfp_t gfp_mask)', focus: { s: 'might_sleep_if(gfpflags_allow_blocking(gfp_mask));' } })
.p('所以每次走到都會抓到，不用等記憶體真的吃緊。修法有兩種：改 <code>GFP_ATOMIC</code>，或把配置移出鎖外。<code>GFP_ATOMIC</code> 配置失敗機率高很多，是沒有其他辦法時才用。本例移出鎖外。')
.p('第一個想到的改法：用 <code>list_splice_init()</code> 把整批搬到區域串列，解鎖後逐筆呼叫<b>原本的</b> <code>record_line()</code>。睡眠回報消失，單一行程的測試也通過。但它是錯的。拆鎖之前要先回答：<b>這把鎖原本還保護了什麼？</b>看鎖內碰過的每一個資料，不只看鎖的名字。')
.fig({ type: 'table', id: 'owns', title: 'ledger：每把鎖實際保護的欄位（原版）', cols: ['鎖', '保護的資料', '怎麼看出來'], rows: [
  { cells: ['<code>account_lock</code>＋<code>audit_lock</code>', '<code>balance</code>、<code>audited</code>', '<code>do_deposit()</code>、<code>do_audit()</code> 在兩把鎖內讀寫'] },
  { cells: ['<code>cfg_lock</code>＋<code>log_lock</code>', '<code>cfg_gen</code>、<code>log_gen</code>', '<code>do_reload()</code>、<code>do_rotate()</code>'] },
  { cells: ['<code>pending_lock</code>', '<code>pending_list</code>', '名字和 <code>do_queue()</code> 都看得出來'] },
  { cells: ['<code>pending_lock</code>', '<code>last_line</code>', '沒寫在任何地方。只因為 <code>record_line()</code> 恰好在鎖內被呼叫'], cls: 'hot' } ] })
.p('迴圈搬出去後，兩個同時跑的 <code>flush</code> 各有自己的 <code>batch</code>，卻共用 <code>last_line</code>：')
.fig({ type: 'anim', id: 'race', title: '只搬迴圈：兩個 flush 搶同一個指標',
  alt: '兩個 flush 都在鎖外處理 last_line。A 放掉 X，B 又放一次 X；接著 A 存入 Y，B 用 Z 蓋掉 Y，Y 再也沒有人指著',
  width: 390, height: 280, legend: '這是 NAIVE=y 版，程式碼節錄自 2 個函式，「…」是省略的參數。X、Y、Z 是三個字串。灰色是還沒配置，或已經釋放。',
  code: { cite: M, lines: ['// do_flush()', 'spin_unlock(&pending_lock);', '// record_line()，這時沒有拿鎖', 'kfree(last_line);', 'last_line = kasprintf(GFP_KERNEL, …);'], src: [[], null, [], null, 'last_line = kasprintf(GFP_KERNEL, "amount=%ld", amount);'] },
  items: { a: B(72, 36, 128, 52, 'flush A', { sub: '有自己的 batch' }), b: B(318, 36, 128, 52, 'flush B', { sub: '有自己的 batch' }), ll: B(195, 128, 140, 48, 'last_line', { tone: 'accent' }),
    x: B(66, 238, 112, 56, 'X', { sub: '上一行' }), y: B(195, 238, 112, 56, 'Y', { sub: '還沒有', tone: 'mute' }), z: B(324, 238, 112, 56, 'Z', { sub: '還沒有', tone: 'mute' }) },
  edges: { px: E('ll', 'x'), py: E('ll', 'y'), pz: E('ll', 'z') }, hidden: ['py', 'pz'],
  steps: [
    { say: '兩個 flush 各搬走自己那批，都解鎖了。last_line 卻只有一個，兩邊共用。', line: 1, hot: ['a', 'b'] },
    { say: 'A 先放掉舊字串 X。新的還沒存進去，所以 last_line 還指著 X。', line: 3, set: { a: { sub: '放掉 X' }, x: { sub: '已釋放', tone: 'mute' } }, hot: ['a', 'x'] },
    { say: 'B 也走到同一行，讀到的還是 X，又放一次。KASAN 回報 double-free。', line: 3, set: { b: { sub: '又放掉 X', tone: 'red' }, x: { sub: '放了兩次', tone: 'red' } }, hot: ['b', 'x'] },
    { say: 'A 配置好 Y，存進 last_line。', line: 4, set: { a: { sub: '存入 Y' }, y: { sub: 'A 的新字串', tone: 'ok' } }, show: ['py'], hide: ['px'], hot: ['a', 'py'] },
    { say: 'B 存進自己的 Z，蓋掉 Y。沒有人指著 Y，它再也放不掉，這就是洩漏。', line: 4, set: { b: { sub: '存入 Z', tone: 'plain' }, y: { sub: '沒有人指著', tone: 'red' }, z: { sub: 'B 的新字串', tone: 'ok' } }, show: ['pz'], hide: ['py'], hot: ['b', 'pz', 'y'] } ] })
.p('第 5 步的洩漏是讀程式碼推得的，沒有量。第 3 步的重複釋放就不一樣：')
.p('這不是推論。<code>make FIX=y NAIVE=y</code> 編出這個版本，在 <code>B2</code> 用 4 個 shell 迴圈同時 <code>queue</code>、<code>flush</code>：')
.p('<pre>BUG: KASAN: double-free in record_line+0x2c/0x60 [ledger]\n== KASAN reports: 1\n== double-free reports: 1</pre>')
.p('修法是兩件事一起做。慢的配置在鎖外做，結果放區域變數。共享指標仍在鎖內交換。換出來的舊值只剩自己拿得到，鎖外釋放：')
.code({ file: M, fn: 'static noinline void record_line(', from: 'char *line = kasprintf', to: 'kfree(line);', title: 'record_line()（案例程式，節錄：修正版那一支）', focus: { a: 'char *line = kasprintf', s: 'swap(last_line, line);', f: { has: 'kfree(line);', near: 104 } } })
.p('再讓兩個 flush 同時跑一次，看哪些事可以重疊、哪些不行：')
.fig({ type: 'timeline', id: 'splice', title: '慢的事可以重疊，換指標一定一前一後',
  alt: '兩個 flush 的配置在鎖外，可以同時進行。交換 last_line 在鎖內，A 先換出 X，B 後換出 Y，每個舊字串只有一個人拿到',
  width: 390, height: 244, legend: 'A、B 是兩個 flush，各只畫一筆紀錄，不按比例。黃色是拿著 pending_lock，不能睡；藍色是沒拿鎖，可以睡。交換是存入新字串，換出舊字串。',
  items: { l1: TL(6, 34, 'A'), a1: bar(26, 80, 34, '搬串列', 'warn'), a2: bar(84, 182, 34, '配置 Y', 'accent'), a3: bar(186, 232, 34, '交換', 'warn'), a4: bar(236, 306, 34, '放掉 X', 'accent'),
    l2: TL(6, 86, 'B'), b1: bar(84, 138, 86, '搬串列', 'warn'), b2: bar(142, 232, 86, '配置 Z', 'accent'), b3: bar(236, 282, 86, '交換', 'warn'), b4: bar(286, 356, 86, '放掉 Y', 'accent'),
    h: TL(6, 130, 'last_line 指著誰'), c1: bar(26, 207, 160, 'X'), c2: bar(211, 257, 160, 'Y'), c3: bar(261, 384, 160, 'Z'),
    r: TL(26, 202, '換出來的 X 只有 A 拿到，Y 只有 B 拿到', { tone: 'ok' }), r2: TL(26, 226, '所以每個舊字串剛好放一次', { tone: 'ok' }) },
  edges: {}, hot: ['a3', 'b3'] })
.p('鎖內的 <code>list_splice_init()</code> 和 <code>swap()</code> 只改幾個指標，很快也不會睡。釋放紀錄的 <code>kfree(p)</code> 也在鎖外，圖上沒畫。')
.p('兩個 flush 併發時，最後留在 <code>last_line</code> 的是後交換的那一行，不保證是金額佇列裡的最後一筆。本例只要求指標不壞。若順序也是約定，需要再用一把 mutex 讓整個 flush 序列化。')
.conclude('<b>手法：鎖內只搬指標，鎖外做慢事；拆鎖前先列出它保護的每一個欄位</b>。回報的行號是檢查點，往下找第一個自己的函式。',
  { proof: '只跑 <code>queue</code>、<code>flush</code> 的映像印出睡眠回報。併發映像：只搬迴圈的版本 1 份 <code>double-free</code>；交換指標的版本 0 份 KASAN 回報。' })

.section('知道 lockdep 什麼時候已經閉嘴', {
  goal: '不把「沒有回報」誤認成「沒有問題」。',
  problem: '<code>ledger</code> 其實還埋了第三個 bug：<code>reload</code> 和 <code>rotate</code> 用相反順序拿另外兩把鎖。完整腳本跑完，回報只有一份循環依賴。' })
.p('<code>print_circular_bug()</code> 印之前先把 lockdep 關掉：')
.code({ file: L, fn: 'static noinline void print_circular_bug(struct lock_list *this,', from: 'if (!debug_locks_off_graph_unlock() || debug_locks_silent)', to: 'return;', title: 'print_circular_bug()（節錄）', focus: { o: 'if (!debug_locks_off_graph_unlock() || debug_locks_silent)' } })
.p('之後的 <code>lock_acquire</code> 直接返回，不再記任何邊。<code>/proc/lockdep_stats</code> 的 <code>debug_locks</code> 從 1 變 0。kernel 因其他錯誤設 taint 時，多半也走同一個開關：')
.code({ file: 'kernel/panic.c', fn: 'void add_taint(unsigned flag, enum lockdep_ok lockdep_ok)', from: 'if (lockdep_ok == LOCKDEP_NOW_UNRELIABLE && __debug_locks_off())', to: 'pr_warn("Disabling lock debugging due to kernel taint\\n");', focus: { c: 'if (lockdep_ok == LOCKDEP_NOW_UNRELIABLE && __debug_locks_off())' } })
.p('睡眠檢查是<b>另一套機制</b>（<code>CONFIG_DEBUG_ATOMIC_SLEEP</code>，看 <code>preempt_count</code>），lockdep 關掉後仍然有效，只是列不出手上的鎖，改印 <code>INFO: lockdep is turned off.</code>。')
.fig({ type: 'table', id: 'quiet', title: '同一個 module，四種開機順序', cols: ['這次開機跑了什麼', 'reload／rotate 的回報', '睡眠回報'], rows: [
  { cells: ['deposit、audit、reload、rotate、flush', '沒有（已關）', '有，沒有鎖清單'] },
  { cells: ['只跑 reload、rotate', '有', '—'], cls: 'ok' },
  { cells: ['只跑 queue、flush', '—', '有，列出 pending_lock'] },
  { cells: ['先觸發第 1 回的 oops，再跑 deposit、audit', '沒有任何循環回報', '—'], cls: 'bad' } ] })
.aside('<p><code>__might_resched()</code> 對睡眠回報做速率限制：一秒內只印一次。迴圈裡有多筆時，不會洗版，但「只出現一次」也不表示只犯一次。它印完用 <code>LOCKDEP_STILL_OK</code> 加 <code>W</code> taint，所以不會反過來關掉 lockdep。</p>', { kind: 'deep' })
.conclude('<b>一次開機只信第一份 lockdep 回報</b>。修完重開機，確認 <code>debug_locks: 1</code>，才能說沒有回報。',
  { proof: '完整腳本結束時 <code>debug_locks: 0</code>、循環回報 1 份；只跑 <code>reload</code>、<code>rotate</code> 的開機出現 <code>cfg_lock</code>／<code>log_lock</code> 的回報；oops 後循環回報 0 份。', cite: ['kernel/sched/core.c', 'if (time_before(jiffies, prev_jiffy + HZ) && prev_jiffy)', 9216] })

.verify('<p><code>verify/run.sh ch26-lockdep-b2</code>：</p><pre>ch26 circular: acquiring=account_lock holding=audit_lock debug_locks=1\nch26 add_taint(TAINT_WARN): preempt_count=1 debug_locks=0\nch26 circular_reports=1 warn_taints=1\nch26 end: debug_locks=0 taint_W=1</pre><p>修正版（三處都改）同一個腳本：<code>debug_locks: 1</code> 從頭到尾、<code>possible circular reports: 0</code>、沒有 <code>BUG:</code>。第二行證明睡眠檢查在 lockdep 關掉之後照樣觸發。</p>')
.next('前三個案例都有東西幫你喊出來。下一個案例什麼都沒喊：程式照常回傳成功，只有計數器不對。')
.emit();
