'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const M = 'apps/ch26-lockdep/ledger.c';
const L = 'kernel/locking/lockdep.c';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('<p>oops 和 KASAN 都在出事當下留下證據。這回的症狀是「偶爾卡住」。案例是一個記帳 module <code>ledger</code>：存款、對帳、排一筆紀錄、寫出紀錄。lockdep 的原理在 Ch9、用法在 Ch17，這回從症狀走到改哪一行。</p>')

.section('先看卡住的現場', {
  goal: '知道誰卡在哪個函式，並承認光看現場還缺什麼。',
  problem: '回報是：「跑壓力測試時偶爾有兩個行程永遠不動，<code>kill -9</code> 也殺不掉。」在沒開檢查的 <code>B1</code> 上，把 <code>deposit</code> 和 <code>audit</code> 同時丟進去。為了讓時間窗大一點，module 有參數 <code>delay_ms</code>，拿到第一把鎖後先睡 200 ms。' })
.p('兩個行程都進了 <code>D</code> 狀態。<code>/proc/&lt;pid&gt;/stack</code>：')
.p('<pre>pid 84 State: D (disk sleep)\n  do_deposit+0x3c/0x80 [ledger]\n  cmd_write+0x98/0x2d8 [ledger]\npid 85 State: D (disk sleep)\n  do_audit+0x3c/0x70 [ledger]\n  cmd_write+0x114/0x2d8 [ledger]</pre>')
.p('<code>D</code> 是不可中斷睡眠，訊號叫不醒它，所以 <code>kill -9</code> 沒用。兩邊都停在自己函式裡的某個 <code>mutex_lock()</code>。這告訴你「在等鎖」，沒告訴你「誰握著什麼」。')
.code({ file: M, fn: 'static noinline void do_deposit(', from: 'mutex_lock(&account_lock);', to: 'mutex_lock(&audit_lock);', title: 'do_deposit()（案例程式，節錄）', focus: { a: 'mutex_lock(&account_lock);', b: 'mutex_lock(&audit_lock);' } })
.code({ file: M, fn: 'static noinline void do_audit(', from: '#else', to: '#endif', title: 'do_audit()（案例程式，節錄：原版那一支）', focus: { a: { has: 'mutex_lock(&audit_lock);', near: 61 }, b: { has: 'mutex_lock(&account_lock);', near: 63 } } })
.fig({ type: 'flow', id: 'abba', title: '兩個 task 各拿一把，等另一把', nodes: [
    { id: 'd', label: 'deposit', sub: '握 account_lock', kind: 'code', col: 1, row: 1 },
    { id: 'a', label: 'audit', sub: '握 audit_lock', kind: 'code', col: 2, row: 2 } ],
  edges: [ { from: 'd', to: 'a', kind: 'pass', label: '等 audit_lock', route: 'hv' }, { from: 'a', to: 'd', kind: 'back', label: '等 account_lock', route: 'hv' } ] })
.p('在玩具程式裡看得出來。在大型子系統裡，兩條路徑可能隔著幾層 callback。而且這次重現靠的是人工放大的時間窗；沒有 <code>delay_ms</code> 時，可能跑幾天都不中。')
.conclude('<b>現場只能證明「這一次」在等什麼</b>。要抓的是規則被違反，不是等它撞上。',
  { proof: '<code>B1</code> 並行跑後兩個 pid 都是 <code>State: D</code>；同一台上 <code>deposit</code>、<code>audit</code> 依序跑則正常結束，沒有任何訊息。' })

.section('不必撞車就讓 kernel 指出順序錯誤', {
  goal: '依序各跑一次，就拿到一份指名兩把鎖和兩條路徑的回報。',
  problem: '依序執行永遠不會死結。需要一個工具記住「拿 A 時又拿了 B」，之後看到相反的方向就喊。' })
.p('<code>B2</code> 開了 <code>CONFIG_PROVE_LOCKING</code>。<code>deposit</code> 跑完，記下邊 <code>account_lock → audit_lock</code>。接著跑 <code>audit</code>，它拿第二把鎖的那一刻：')
.p('<pre>WARNING: possible circular locking dependency detected\ntest/71 is trying to acquire lock:\n… (account_lock){+.+.}-{4:4}, at: do_audit+0x48/0x78 [ledger]\nbut task is already holding lock:\n… (audit_lock){+.+.}-{4:4}, at: do_audit+0x34/0x78 [ledger]\nwhich lock already depends on the new lock.\nthe existing dependency chain (in reverse order) is:\n-&gt; #1 (audit_lock){+.+.}-{4:4}:  … mutex_lock_nested / do_deposit+0x4c / cmd_write\n-&gt; #0 (account_lock){+.+.}-{4:4}: … mutex_lock_nested / do_audit+0x48 / cmd_write\nPossible unsafe locking scenario:\n       CPU0                    CPU1\n  lock(audit_lock);\n                               lock(account_lock);\n                               lock(audit_lock);\n  lock(account_lock);\n *** DEADLOCK ***\nlocks held by test/71: 2\n  #0: … (sb_writers#4) at: vfs_write\n  #1: … (audit_lock) at: do_audit+0x34/0x78 [ledger]</pre>')
.p('由上往下讀四段。<b>第一段</b>是現在想拿什麼、手上有什麼。<b>第二段</b>是 kernel 早就知道的反向依賴。<code>#1</code> 的 stack 是關鍵：它指出<b>另一條路徑</b> <code>do_deposit</code>，那次早就跑完了。<b>第三段</b>是假想的兩顆 CPU 時序。<b>第四段</b>是目前持有的鎖；<code>sb_writers</code> 是 <code>write()</code> 路徑拿的，跟本案無關。')
.fig({ type: 'table', id: 'read', title: '讀 splat 要抄下的東西', cols: ['段落', '本例', '用途'] , rows: [
  { cells: ['trying to acquire', '<code>account_lock</code> 於 <code>do_audit+0x48</code>', '新邊的終點'] },
  { cells: ['already holding', '<code>audit_lock</code> 於 <code>do_audit+0x34</code>', '新邊的起點'] },
  { cells: ['<code>#1</code> 的 stack', '<code>do_deposit</code>', '舊的反向邊是誰建立的'] } ] })
.p('回報來自建立新邊之前的圖搜尋。<code>check_prev_add()</code> 先問「從要拿的鎖出發，走得回手上的鎖嗎」：')
.code({ file: L, fn: 'check_prev_add(struct task_struct *curr, struct held_lock *prev,', from: '* Prove that the new <prev> -> <next> dependency would not', to: 'return 0;', toNear: 3211, title: 'check_prev_add()（節錄）', focus: { p: 'ret = check_noncircular(next, prev, trace);' } })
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
.fig({ type: 'table', id: 'race', title: '只搬迴圈：兩個 flush 的時間軸', cols: ['時間', 'flush A', 'flush B', 'last_line'], rows: [
  { cells: ['1', '<code>kfree(last_line)</code>，釋放 X', '', '仍指向 X'] },
  { cells: ['2', '', '<code>kfree(last_line)</code>，再釋放 X', 'double free'], cls: 'bad' },
  { cells: ['3', '<code>kasprintf()</code>，存入 Y', '', 'Y'] },
  { cells: ['4', '', '<code>kasprintf()</code>，存入 Z', 'Z；Y 沒人指著，洩漏'], cls: 'bad' } ] })
.p('這不是推論。<code>make FIX=y NAIVE=y</code> 編出這個版本，在 <code>B2</code> 用 4 個 shell 迴圈同時 <code>queue</code>、<code>flush</code>：')
.p('<pre>BUG: KASAN: double-free in record_line+0x2c/0x60 [ledger]\n== KASAN reports: 1\n== double-free reports: 1</pre>')
.p('修法是兩件事一起做。慢的配置在鎖外做，結果放區域變數。共享指標仍在鎖內交換。換出來的舊值只剩自己拿得到，鎖外釋放：')
.code({ file: M, fn: 'static noinline void record_line(', from: 'char *line = kasprintf', to: 'kfree(line);', title: 'record_line()（案例程式，節錄：修正版那一支）', focus: { a: 'char *line = kasprintf', s: 'swap(last_line, line);', f: { has: 'kfree(line);', near: 104 } } })
.fig({ type: 'table', id: 'splice', title: '修法：每一步持不持鎖', cols: ['步驟', '持有 pending_lock', '可以睡嗎'], rows: [
  { cells: ['<code>list_splice_init(&amp;pending_list, &amp;batch)</code>', '是', '否；只改幾個指標'] },
  { cells: ['<code>kasprintf()</code> 到區域變數', '否', '是'], cls: 'ok' },
  { cells: ['<code>swap(last_line, line)</code>', '是', '否；只換指標'] },
  { cells: ['<code>kfree(line)</code>（舊值）、<code>kfree(p)</code>', '否', '是'], cls: 'ok' } ] })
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
  { cells: ['先觸發第一回的 oops，再跑 deposit、audit', '沒有任何循環回報', '—'], cls: 'bad' } ] })
.aside('<p><code>__might_resched()</code> 對睡眠回報做速率限制：一秒內只印一次。迴圈裡有多筆時，不會洗版，但「只出現一次」也不表示只犯一次。它印完用 <code>LOCKDEP_STILL_OK</code> 加 <code>W</code> taint，所以不會反過來關掉 lockdep。</p>', { kind: 'deep' })
.conclude('<b>一次開機只信第一份 lockdep 回報</b>。修完重開機，確認 <code>debug_locks: 1</code>，才能說沒有回報。',
  { proof: '完整腳本結束時 <code>debug_locks: 0</code>、循環回報 1 份；只跑 <code>reload</code>、<code>rotate</code> 的開機出現 <code>cfg_lock</code>／<code>log_lock</code> 的回報；oops 後循環回報 0 份。', cite: ['kernel/sched/core.c', 'if (time_before(jiffies, prev_jiffy + HZ) && prev_jiffy)', 9216] })

.verify('<p><code>verify/run.sh ch26-lockdep-b2</code>：</p><pre>ch26 circular: acquiring=account_lock holding=audit_lock debug_locks=1\nch26 add_taint(TAINT_WARN): preempt_count=1 debug_locks=0\nch26 circular_reports=1 warn_taints=1\nch26 end: debug_locks=0 taint_W=1</pre><p>修正版（三處都改）同一個腳本：<code>debug_locks: 1</code> 從頭到尾、<code>possible circular reports: 0</code>、沒有 <code>BUG:</code>。第二行證明睡眠檢查在 lockdep 關掉之後照樣觸發。</p>')
.next('前三個案例都有東西幫你喊出來。下一個案例什麼都沒喊：程式照常回傳成功，只有計數器不對。')
.emit();
