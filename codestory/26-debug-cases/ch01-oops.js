'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const M = 'apps/ch26-oops/tally.c';
const F = 'arch/arm64/mm/fault.c';
const T = 'arch/arm64/kernel/traps.c';
const X = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => X(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const E = (from, to, label) => ({ from, to, ...(label ? { label } : {}) });

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('先分清楚手上的是哪一種當掉', {
  goal: '讀紀錄的前幾行，就知道是什麼錯、誰觸發的、機器還剩多少可信。',
  problem: '案例程式是一個很小的計數器 module <code>tally</code>。寫 <code>add</code>、<code>hit</code>、<code>reset</code> 指令到 <code>cmd</code>，讀 <code>show</code> 列出結果。測試員回報：「<code>reset</code> 之後 <code>cat show</code> 就 <code>Segmentation fault</code>。」使用者程式的 segfault 照理跟 kernel 無關，先看 <code>dmesg</code>。' })
.p('載入 module 後，重現步驟只有八行，在 <code>/sys/kernel/debug/tally</code> 裡執行：')
.p('<pre>echo "add rx" &gt; cmd\necho "add tx" &gt; cmd\necho "hit rx" &gt; cmd\necho "hit rx" &gt; cmd\necho "hit tx" &gt; cmd\ncat show\necho "reset rx" &gt; cmd\ncat show</pre>')
.p('前五行建立兩個計數器並累加，第一次 <code>cat show</code> 正常印出 <code>rx 2</code>、<code>tx 1</code>。<code>reset rx</code> 之後再 <code>cat show</code>，就出事了。')
.p('先看沒開 KASAN 的 <code>B1</code>。第一行是 <code>Unable to handle kernel NULL pointer dereference at virtual address 0000000000000010</code>：程式去讀位址 <code>0x10</code>。同一個 bug 在 <code>B2</code> 上，紀錄開頭長這樣：')
.p('<pre>Unable to handle kernel paging request at virtual address dfff800000000002\nKASAN: null-ptr-deref in range [0x0000000000000010-0x0000000000000017]\nMem abort info:\n  ESR = 0x0000000096000006\n  EC = 0x25: DABT (current EL), IL = 32 bits\n  FSC = 0x06: level 2 translation fault\n[dfff800000000002] address between user and kernel address ranges\nInternal error: Oops: 0000000096000006 [#1]  SMP\nModules linked in: tally(O)\nCPU: 0 UID: 0 PID: 78 Comm: cat Tainted: G           O        7.4.0 #1 PREEMPT(full)\npc : show_show+0x88/0x110 [tally]\nlr : show_show+0x3c/0x110 [tally]</pre>')
.p('前兩行最容易讀錯：位址變了。位址 <code>dfff800000000002</code> 不是你的程式算出來的指標。<code>B2</code> 開了 inline KASAN：每次讀寫前，編譯器先去讀一個「影子位元組」，它的位址是 <code>(addr &gt;&gt; 3) + 0xdfff800000000000</code>。這次要讀的 <code>addr</code> 是 <code>0x10</code>，影子位址就是 <code>…002</code>，那裡沒有映射，所以先在影子上 fault。第二行是 kernel 幫你反算回原本的位址。')
.code({ file: F, fn: 'static void die_kernel_fault(', focus: { first: 'pr_alert("Unable to handle kernel %s at virtual address %016lx\\n", msg,', k: 'kasan_non_canonical_hook(addr);', d: 'die("Oops", regs, esr);' } })
.p('<code>B1</code> 和 <code>B2</code> 的第一行，分類也不同。它由 <code>__do_kernel_fault()</code> 決定：位址小於一頁叫 NULL pointer dereference，其他的轉譯錯誤叫 paging request。')
.code({ file: F, fn: 'static void __do_kernel_fault(', from: 'if (is_el1_permission_fault(addr, esr, regs)) {', to: "msg = \"paging request\";", title: '__do_kernel_fault()（節錄：決定訊息文字）', focus: { n: '} else if (addr < PAGE_SIZE) {', p: 'msg = "paging request";' } })
.fig({ type: 'table', id: 'head', title: '前幾行各回答一個問題', cols: ['看哪裡', '本例', '它告訴你'], rows: [
  { cells: ['第一行的分類與位址', 'KASAN 範圍 <code>0x10–0x17</code>', 'NULL 指標加上一個小偏移：多半是「NULL 結構指標的某個欄位」'] },
  { cells: ['<code>[#1]</code>', '第一次', '這是第一個 oops。<code>[#2]</code> 以後先回頭找 <code>#1</code>'] },
  { cells: ['<code>Comm</code>、<code>PID</code>', '<code>cat</code>、78', '當時這顆 CPU 上的 task。本例的 call trace 從 system call 一路走到 <code>show_show</code>，所以是 <code>cat</code> 觸發的'] },
  { cells: ['<code>Tainted</code>', '<code>O</code>', '載入過 tree 外的 module；沒有 <code>D</code>、<code>W</code>、<code>B</code>，之前沒出過事'] },
  { cells: ['<code>pc</code>', '<code>show_show+0x88</code> <code>[tally]</code>', '出錯的指令在哪個函式、哪個 module'] } ] })
.p('<code>Comm</code> 印的只是 <code>current</code>。如果在中斷裡出錯，它是剛好被打斷的 task，和錯誤可能無關。要看 call trace 才知道是誰走進來的。', { cite: ['lib/dump_stack.c', 'current->pid, current->comm,'] })
.aside('<p>「oops 就是整台當機」不對。<code>die()</code> 自己在兩種情況 panic：出錯時在中斷脈絡，或開了 <code>panic_on_oops</code>。其他情況交給 <code>make_task_dead()</code> 結束目前的 task。它裡面還有幾種會 panic：目前是 idle task，或累計 oops 次數到了 <code>kernel.oops_limit</code>。被結束的若是 init，<code>do_exit()</code> 也會 panic。都不是的話，只有這個 task 死掉，所以 shell 收到的是 <code>Segmentation fault</code>，結束碼 139。同一個映像加開機參數 <code>oops=panic</code> 重跑，紀錄停在 <code>Kernel panic - not syncing: Oops: Fatal exception</code>。</p>', { kind: 'note' })
.code({ file: T, fn: 'void die(const char *str, struct pt_regs *regs, long err)', from: 'add_taint(TAINT_DIE, LOCKDEP_NOW_UNRELIABLE);', to: 'make_task_dead(SIGSEGV);', title: 'die()（節錄：oops 之後的三種下場）', focus: { t: 'add_taint(TAINT_DIE, LOCKDEP_NOW_UNRELIABLE);', i: 'if (in_interrupt())', p: 'if (panic_on_oops)', m: 'make_task_dead(SIGSEGV);' } })
.conclude('<b>先讀分類、序號、task 和 taint</b>，再看任何 stack。開了 KASAN 時，NULL 解參考會以影子位址的形式出現。',
  { proof: '<code>verify/run.sh ch26-oops-b2</code>：<code>fault msg=\'paging request\' addr=dfff800000000002 comm=cat</code>。<code>B1</code> 同一步驟印 <code>NULL pointer dereference … 0000000000000010</code>。', cite: [T, 'if (panic_on_oops)'] })

.section('把函式加偏移換成原始碼的一行', {
  goal: '知道出錯的是哪個檔案的第幾行，包括被 inline 掉的函式。',
  problem: '<code>show_show+0x88/0x110</code> 的意思是：函式 <code>show_show</code> 開頭往後 <code>0x88</code> 個位元組，函式總長 <code>0x110</code>。但 <code>show_show</code> 只有十行，裡面沒有任何 <code>-&gt;hits</code>。編譯器把小函式併進來了。你需要有除錯資訊的那一份 <code>.ko</code>。' })
.p('<code>scripts/faddr2line</code> 吃「物件檔」加「函式+偏移」。module 的符號在 <code>.ko</code> 裡，不在 <code>vmlinux</code>：')
.p('<pre>$ scripts/faddr2line ~/build/ch26-lab/b2/bug/tally.ko show_show+0x88/0x110\nshow_show+0x88/0x110:\ntally_line at …/tally.c:121\n(inlined by) show_show at …/tally.c:130</pre>')
.p('讀法由上往下：出錯的指令屬於 <code>tally_line()</code> 第 121 行，而 <code>tally_line()</code> 被併進 <code>show_show()</code> 第 130 行。所以 call trace 上不會有 <code>tally_line</code>。原始碼：')
.code({ file: M, fn: 'static void tally_line(', focus: { l: 'seq_printf(m, "%s %llu\\n", t->name, t->stats->hits);' }, title: 'tally_line()（案例程式）' })
.p('看下圖：<code>pc</code> 落在 <code>show_show()</code> 的機器碼裡，那一段卻是從 <code>tally_line()</code> 來的。')
.fig({ type: 'tree', id: 'inl', title: 'trace 只寫 show_show，出錯那段卻來自 tally_line',
  alt: 'show_show 的機器碼分三段：拿鎖和取第一筆、印出這一筆、換下一筆和解鎖。pc 的偏移 0x88 落在中間那段，它來自被併進來的 tally_line，第 121 行',
  width: 390, height: 262, legend: 'tally_line 在第 130 行被呼叫，編譯器把它併進 show_show（inline）。偏移取自 B2 的 tally.ko。函式進出的指令，和尾端幾條 KASAN 回報用的指令，沒有標出來。',
  items: { h1: X(170, 18, 'show_show 的機器碼'), h2: X(328, 18, '來自 tally.c'),
    a: B(170, 66, 146, 56, '拿鎖，取第一筆', { sub: '+0x00 到 +0x47' }), b: B(170, 144, 146, 56, '印出這一筆', { sub: '+0x48 到 +0x9f', tone: 'red' }), c: B(170, 222, 146, 56, '下一筆，解鎖', { sub: '從 +0xa0 開始' }),
    pc: B(35, 144, 62, 48, 'pc', { sub: '+0x88', tone: 'red' }),
    sa: B(328, 66, 112, 56, 'show_show', { sub: '第 128、129 行' }), sb: B(328, 144, 112, 56, 'tally_line', { sub: '第 121 行', tone: 'accent' }), sc: B(328, 222, 112, 56, 'show_show', { sub: '第 129、131 行' }) },
  edges: { p: E('pc', 'b'), x: E('a', 'sa'), y: E('b', 'sb'), z: E('c', 'sc') }, hot: ['p', 'y'] })
.p('這些偏移只對這一次 build 有效：重編過一次，偏移就可能對到別的指令。出貨或送測的每一版都要留下 <code>vmlinux</code> 和 <code>.ko</code>，kernel 的行查前者，module 的行查後者。')
.p('整段 trace 一次翻譯用 <code>scripts/decode_stacktrace.sh</code>。它從標準輸入讀紀錄，三個參數是 <code>vmlinux</code>、原始碼根目錄（<code>auto</code> 自動推）、module 目錄：')
.p('<pre>$ scripts/decode_stacktrace.sh ~/build/b2/vmlinux auto ~/build/ch26-lab/b2/bug &lt; oops.txt\npc : show_show (…/tally.c:121 …/tally.c:130) tally\nlr : show_show (…/tally.c:128) tally\n seq_read_iter (fs/seq_file.c:231)\n seq_read (fs/seq_file.c:163)\n full_proxy_read (fs/debugfs/file.c:379 (discriminator 7))\n vfs_read (fs/read_write.c:552)\n ksys_read (fs/read_write.c:696)</pre>')
.p('同一件事 GDB 也能做，而且能繼續往下看指令。直接載入 <code>.ko</code>，不必開機：<code>gdb -batch -ex "list *(show_show+0x88)" tally.ko</code> 印出 <code>tally.c:121</code> 前後十行。')
.aside('<p>call trace 裡 <code>(P)</code> 表示這一層的位址直接取自例外當下的 <code>pt_regs</code>，不是從 stack 回溯出來的。arm64 的其他標記有 <code>(C)</code>（取自呼叫者）、<code>(T)</code>（取自睡眠中 task 的存檔）、<code>F</code>（經 ftrace graph 還原）、<code>K</code>（經 kretprobe 還原）。x86 紀錄裡常見的 <code>?</code> 前綴，arm64 不印。</p>', { kind: 'deep' })
.conclude('<b>偏移加上同一次 build 的除錯資訊，才等於一行原始碼</b>。inline 的函式要看 <code>(inlined by)</code> 鏈。',
  { proof: '<code>faddr2line</code>、<code>decode_stacktrace.sh</code>、<code>gdb list</code> 三者都指到 <code>tally.c:121</code>。', cite: ['scripts/faddr2line', 'If the address is part of an inlined function, the full inline call chain is'] })

.section('指出是哪一個指標變成 NULL', {
  goal: '一行上有兩個箭頭時，用指令和暫存器確定壞的是哪一個。',
  problem: '第 121 行有 <code>t-&gt;name</code> 和 <code>t-&gt;stats-&gt;hits</code>。<code>t</code> 是 NULL，還是 <code>t-&gt;stats</code> 是 NULL？只看原始碼只能猜。紀錄裡還有兩樣沒用到的東西：暫存器，和 <code>Code:</code> 那一行。' })
.p('<code>Code:</code> 是出錯指令和它前面四條的機器碼，括號裡的是出錯那條。kernel 直接從記憶體讀回來印出：')
.code({ file: T, fn: 'void dump_kernel_instr(', focus: { l: 'for (i = -4; i < 1; i++) {', p: 'printk(KERN_EMERG "Code: %s\\n", str);' } })
.p('這五個字怎麼對回函式裡的位置，見 Ch17 第 2 回的圖。')
.p('用 <code>scripts/decodecode</code> 反組譯（把紀錄那一行餵給它）：')
.p('<pre>   0:  35000321  cbnz  w1, 0x64\n   4:  f9400a61  ldr   x1, [x19, #16]\n   8:  91004020  add   x0, x1, #0x10\n   c:  d343fc03  lsr   x3, x0, #3\n  10:* 38f46863  ldrsb w3, [x3, x20]   &lt;-- trapping instruction</pre>')
.p('由下往上讀。出錯指令讀 <code>x3 + x20</code>。<code>x20</code> 是 <code>dfff800000000000</code>，就是影子偏移。<code>x3</code> 是 <code>x0 &gt;&gt; 3</code>。<code>x0</code> 是 <code>x1 + 0x10</code>。<code>x1</code> 從 <code>[x19, #16]</code> 讀出來。紀錄裡的暫存器：<code>x19 = ffff000011f47f00</code>、<code>x1 = 0</code>、<code>x0 = 0x10</code>。')
.p('所以 <code>x19</code> 是一個正常的指標，它偏移 16 的欄位是 0，而程式要讀那個 0 再加 16 的位置。欄位在哪個偏移，用 <code>pahole</code> 問 <code>.ko</code>，不要自己算：')
.p('<pre>$ pahole -C tally tally.ko\nstruct list_head  node;    /*  0 16 */\nstruct tally_stats *stats; /* 16  8 */\nchar              name[16];/* 24 16 */\n$ pahole -C tally_stats tally.ko\nu64 first_ns;  /*  0  8 */\nu64 last_ns;   /*  8  8 */\nu64 hits;      /* 16  8 */</pre>')
.p('看下圖：從出錯的位址開始，一步一步倒推，就走到壞掉的欄位。')
.fig({ type: 'tree', id: 'obj', title: '從出錯的位址倒著走，走到 t->stats',
  alt: '出錯位址 dfff800000000002 是影子，換回來是 0x10，也就是 x0。x0 是 x1 加 16，所以 x1 是 0。x1 讀自 x19 加 16，那是 tally 的 stats 欄位。x19 本身是正常的指標',
  width: 390, height: 324, legend: '暫存器的值取自 oops 紀錄，欄位偏移取自 pahole。紅色是出錯的位址和壞掉的值，綠色是正常的指標。左邊的 16 是 hits 在 tally_stats 裡的偏移，和 stats 的偏移 16 只是巧合。',
  items: { h1: X(98, 18, '線索，由上往下推'),
    f: B(98, 58, 176, 52, '出錯的位址', { sub: 'dfff800000000002', tone: 'red' }), t1: L(110, 101, '從影子換算回來'),
    x0: B(98, 144, 176, 52, 'x0 = 0x10', { sub: '程式要讀的位址' }), t2: L(110, 187, '減 hits 的 16'),
    x1: B(98, 230, 176, 52, 'x1 = 0', { sub: 't->stats 的值', tone: 'red' }),
    x19: B(306, 58, 152, 52, 'x19，就是 t', { sub: 'ffff000011f47f00', tone: 'ok' }),
    box: B(306, 218, 152, 188), nm: X(306, 138, 'struct tally'), nd: B(306, 176, 132, 44, 'node', { sub: '偏移 0' }), st: B(306, 230, 132, 44, 'stats', { sub: '偏移 16', tone: 'red' }), na: B(306, 284, 132, 44, 'name', { sub: '偏移 24，「rx」' }) },
  edges: { a: E('f', 'x0'), b: E('x0', 'x1'), c: E('x1', 'st', '讀自'), d: E('x19', 'box', '指向') }, hot: ['x1', 'st'] })
.p('<code>t</code> 指著一個完好的 <code>struct tally</code>，壞的只有裡面的 <code>stats</code>。')
.p('這一步也回答了「<code>x0 = 0x10</code> 為什麼和 <code>stats</code> 欄位的偏移一樣是 16」：只是巧合。<code>0x10</code> 是 <code>hits</code> 在 <code>tally_stats</code> 裡的偏移。')
.aside('<p>KASAN 的檢查先於真正的讀取。出錯時，<code>ldr x3, [x1, #16]</code> 還沒執行。所以 <code>B2</code> 的 <code>pc</code> 停在影子載入，<code>B1</code> 的 <code>pc</code> 停在真正的 <code>ldr</code>。兩個 build 的偏移不能混用。</p>', { kind: 'deep' })
.conclude(`<b>用指令回推暫存器，用 <code>pahole</code> 對偏移</b>：壞的是 ${'<span data-ref="obj-st">t-&gt;stats</span>'}，不是 ${'<span data-ref="obj-x19">t</span>'}。`,
  { proof: '紀錄中 <code>x19=ffff000011f47f00</code>、<code>x1=0000000000000000</code>、<code>x0=0000000000000010</code>；<code>pahole</code> 顯示 <code>stats</code> 在 16、<code>hits</code> 在 16。' })

.section('看懂第一個錯誤之後冒出來的第二份回報', {
  goal: '分辨根因和後遺症，不去追一個不存在的 bug。',
  problem: '<code>cat</code> 死了，shell 還在。測試員繼續下指令 <code>echo "hit tx" &gt; cmd</code>。結果它再也不回來，而且紀錄裡多了一份更嚇人的回報：<code>BUG: KASAN: slab-use-after-free in mutex_can_spin_on_owner</code>，被釋放的物件是 <code>task_struct</code>。排程器壞了嗎？' })
.p('沒有。回到 <code>show_show()</code>：它先拿 <code>tally_lock</code> 才走訪串列。oops 發生在持鎖期間。<code>make_task_dead()</code> 結束 task 時，沒有任何機制替它解鎖。')
.code({ file: M, fn: 'static int show_show(', focus: { l: 'mutex_lock(&tally_lock);', c: 'tally_line(m, t);', u: 'mutex_unlock(&tally_lock);' }, title: 'show_show()（案例程式）' })
.p('<code>mutex</code> 的 owner 欄位存的是持有者的 <code>task_struct</code> 指標。下一個來拿鎖的人，先看持有者是否正在某顆 CPU 上跑，是的話就原地自旋等一下：')
.code({ file: 'kernel/locking/mutex.c', fn: 'static inline int mutex_can_spin_on_owner(struct mutex *lock)', from: '* We already disabled preemption which is equal to the RCU read-side', to: 'retval = owner_on_cpu(owner);', title: 'mutex_can_spin_on_owner()（節錄）', focus: { a: '* We already disabled preemption which is equal to the RCU read-side', o: 'retval = owner_on_cpu(owner);' } })
.p('註解說明它的前提：在 RCU 讀端臨界區內，owner 的 <code>task_struct</code> 不會消失。這個前提假設持有者還活著。死掉的 <code>cat</code> 早就被回收、<code>task_struct</code> 早就釋放了，鎖裡卻還留著它的位址。')
.p('看下圖：<code>cat</code> 一步步消失，鎖裡的 owner 卻從頭到尾沒有變。')
.fig({ type: 'anim', id: 'fallout', title: '人死了，鎖還寫著它的名字',
  alt: 'cat 拿著鎖當掉，鎖沒有解開，owner 還指著 cat 的 task_struct。task_struct 釋放後，echo 來拿鎖，沿著 owner 讀到已釋放的記憶體，最後永遠睡著',
  width: 390, height: 308, legend: '程式碼節錄自 mutex_can_spin_on_owner()，只有第 6、7 步走到，其他步驟沒有重點行。灰色是還沒出現或已經不在的東西。D 是連 signal 都叫不醒的睡眠。',
  code: { cite: 'kernel/locking/mutex.c', lines: ['owner = __mutex_owner(lock);', 'if (owner)', '    retval = owner_on_cpu(owner);'] },
  items: { cat: B(76, 36, 132, 52, 'cat', { sub: '讀 show' }), echo: B(314, 36, 132, 52, 'echo', { sub: '還沒來', tone: 'mute' }),
    lk: B(195, 156, 156, 52, 'tally_lock', { sub: '沒有人拿' }), ts: B(195, 264, 196, 52, 'cat 的 task_struct', { sub: '使用中' }) },
  edges: { h: E('cat', 'lk', '拿著'), o: E('lk', 'ts', 'owner'), w: E('echo', 'lk', '要拿') }, hidden: ['h', 'o', 'w'],
  steps: [
    { say: 'show_show() 先拿鎖。鎖裡的 owner 記下持有者：cat 的 task_struct。', set: { lk: { sub: '鎖住', tone: 'accent' } }, show: ['h', 'o'], hot: ['h', 'o'] },
    { say: '印到 rx 時 oops。kernel 結束 cat，它走不到 mutex_unlock()。', set: { cat: { sub: '當掉，被結束', tone: 'red' } }, hot: ['cat'] },
    { say: '結束 task 的程式不會替它解鎖。拿鎖的人沒了，鎖還是鎖住，owner 也沒清。', set: { lk: { sub: '鎖住，沒人會解', tone: 'red' } }, hot: ['lk', 'o'] },
    { say: 'shell 替 cat 收屍，這個 task 從系統裡消失。task_struct 要等 RCU 寬限期（現有讀者都離開）過後才釋放。', hide: ['h'], set: { cat: { sub: '不存在了', tone: 'mute' }, ts: { sub: '等著釋放' } }, hot: ['cat'] },
    { say: '寬限期過了，task_struct 被釋放。owner 還是指著這塊記憶體。', set: { ts: { sub: '已釋放', tone: 'mute' } }, hot: ['ts', 'o'] },
    { say: '下一個指令 echo 也要這把鎖。鎖有人拿，它先從 owner 找出持有者。', line: 0, set: { echo: { sub: 'hit tx', tone: 'accent' } }, show: ['w'], hot: ['w', 'o'] },
    { say: '它想看持有者是不是正在跑，讀到的卻是釋放掉的記憶體。KASAN 印出第二份回報。', line: 2, set: { ts: { sub: '釋放後又被讀', tone: 'red' } }, hot: ['ts'] },
    { say: 'echo 改成睡著等。會叫醒它的是解鎖的人，而那個人已經不在了。', set: { echo: { sub: '永遠睡著（D）', tone: 'red' } }, hot: ['echo', 'lk'] } ] })
.p('第二份回報和睡不醒的 <code>echo</code>，都來自第 3 步那把沒人解的鎖。')
.p('lockdep 不是應該在「task 結束時還握著鎖」時警告嗎？有這個檢查，在 <code>do_exit()</code> 裡：')
.code({ file: 'kernel/locking/lockdep.c', fn: 'static void print_held_locks_bug(void)', from: 'if (!debug_locks_off())', to: 'return;', title: 'print_held_locks_bug()（節錄）', focus: { d: 'if (!debug_locks_off())' } })
.p('它只有在 lockdep 還開著時才印。而第 1 節看到的 <code>die()</code>，在呼叫 <code>make_task_dead()</code> <b>之前</b>就用 <code>LOCKDEP_NOW_UNRELIABLE</code> 把 lockdep 關了。所以這次沒有任何持鎖警告。')
.conclude('<b>第一個 oops 之後的每一份回報都先當後遺症看</b>：查它牽涉的東西，死掉的 task 有沒有碰過。保存第一份紀錄，重開機再繼續查。',
  { proof: 'verify：<code>make_task_dead comm=cat debug_locks=0 tainted_DIE=1</code>；<code>second report: size=1 write=0 owner_is_dead_task=1</code>。被卡住的 <code>echo</code> 是 <code>State: D</code>，stack 停在 <code>cmd_write</code>。', cite: ['kernel/exit.c', 'debug_check_no_locks_held();'] })

.section('找到讓指標變成 NULL 的人並恢復規則', {
  goal: '修掉的是被破壞的規則，不只是當掉的那一行。',
  problem: '當掉的地方是 <code>show</code>，但 <code>show</code> 沒有改任何東西。要問的是：誰會把 <code>stats</code> 寫成 NULL？在整個 module 搜 <code>stats =</code>，只有 <code>add</code>、<code>hit</code> 和 <code>reset</code> 三處。' })
.code({ file: M, fn: 'static void tally_reset(', focus: { f: 'kfree(t->stats);', n: 't->stats = NULL;' }, title: 'tally_reset()（案例程式，含 FIXED 版）' })
.p('<code>reset</code> 引入了一個新狀態：「在串列上、但沒有 <code>stats</code>」。<code>hit</code> 知道這個狀態，會重新配置。<code>show</code> 不知道。修法有兩個：')
.fig({ type: 'table', id: 'fix', title: '兩種修法', cols: ['修法', '改哪裡', '代價'], rows: [
  { cells: ['每個讀者檢查 NULL', '<code>show</code>，以及以後每一個新讀者', '規則靠人記；下一個讀者還會忘'] },
  { id: 'fx2', cells: ['讓狀態不存在', '<code>reset</code> 改成 <code>memset</code> 清零', '多留 24 位元組；規則變回一句話'], cls: 'ok' } ] })
.p('本例選第二個：串列上的每個 <code>tally</code> 一定有 <code>stats</code>。<code>make FIX=y</code> 編出來的版本，<code>reset</code> 走 <code>#ifdef FIXED</code> 那一支。')
.conclude('<b>手法：問「哪個不變量被打破」，在破壞它的地方修</b>，而不是在踩到它的地方補 NULL 檢查。',
  { proof: '修正版同一串指令：第二次 <code>show</code> 印 <code>rx 0</code>、<code>tx 1</code>，<code>tainted=4096</code>（只有 <code>O</code>），<code>debug_locks: 1</code>，<code>hit tx returned</code>。' })

.verify('<p><code>apps/ch26-lab/build.sh</code> 之後，跑 <code>verify/run.sh ch26-oops-b2</code>。GDB 停在 fault、<code>make_task_dead</code> 和第二份回報：</p>' +
  '<pre>ch26 fault msg=\'paging request\' addr=dfff800000000002 comm=cat\nch26 before die: tainted=4096 debug_locks=1\nch26 make_task_dead comm=cat debug_locks=0 tainted_DIE=1 in_interrupt=0\nch26 second report: size=1 write=0 owner_is_dead_task=1\nch26 second report ip in mutex_can_spin_on_owner=1</pre>' +
  '<p>對照目標：出錯指令對到 <code>tally.c:121</code>，壞指標是 <code>t-&gt;stats</code>，寫壞它的是 <code>tally_reset()</code>。第二份回報由第一份造成。</p>')
.next('這次 kernel 當場抱怨。下一個案例更麻煩：程式照跑、沒有任何訊息，但讀出來的資料是別人的。')
.emit();
