'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const FT = 'arch/arm64/kernel/ftrace.c';
const EA = 'arch/arm64/kernel/entry-ftrace.S';
const TP = 'include/linux/tracepoint.h';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('<p>上回讀懂了當掉那一刻的快照。快照看不到「走到這裡之前做了什麼」，也幫不了沒有當掉、只是變慢或行為不對的問題。這回讓 kernel 在執行時留下軌跡。</p>')

.section('讓每個函式入口預先留好位置', {
  goal: '任何時候想追蹤某個函式，都有地方可以插進去，不必重新編譯。',
  problem: '最直覺的追蹤是在每個函式開頭呼叫一個 hook，hook 裡檢查旗標。kernel 有幾萬個函式，每次呼叫都多一次函式呼叫和一次記憶體讀取，出貨的系統不會接受。' })
.p('arm64 開了 ftrace 後，編譯器用 <code>-fpatchable-function-entry</code> 在每個函式入口放<b>兩個 NOP</b>，並記下位置：')
.code({ file: 'arch/arm64/Makefile', fn: 'ifeq ($(CONFIG_DYNAMIC_FTRACE_WITH_CALL_OPS),y)', from: 'ifeq ($(CONFIG_DYNAMIC_FTRACE_WITH_CALL_OPS),y)', to: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2', end: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2',
  focus: { four: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=4,2', two: { has: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2', near: 143 } } })
.p('<code>=4,2</code> 是「總共 4 個 NOP，其中 2 個放在函式入口<b>之前</b>」。前面那 8 個位元組不是指令，是一個<b>資料欄位</b>（第三節說明用途）。<code>B1</code> 走這一行。開機時 ftrace 把入口第一個 NOP 改成 <code>mov x9, x30</code>，永遠保留：')
.code({ file: FT, fn: 'int ftrace_init_nop(struct module *mod, struct dyn_ftrace *rec)', focus: { old: 'old = aarch64_insn_gen_nop();', mov: 'new = aarch64_insn_gen_move_reg(AARCH64_INSN_REG_9,', mod: 'return ftrace_modify_code(pc, old, new, true);' } })
.p('下圖上下兩排是同一個函式，看打開追蹤後哪幾格不同：')
.fig({ type: 'tree', id: 'site', title: '開和關只差兩格',
  alt: '關閉時入口是 mov 和 nop，前面的指標指向什麼都不做的 ops。開啟時 nop 換成 bl，指標換成要服務的 ops，mov 不變',
  width: 390, height: 238, legend: '以 function tracer 為例。寬度不按比例：指標 8 個位元組，mov 和 nop 各 4 個。',
  items: {
    o0: { shape: 'text', x: 59, y: 18, label: '−8', size: 13 }, o1: { shape: 'text', x: 175, y: 18, label: '+0 函式位址', size: 13 }, o2: { shape: 'text', x: 288, y: 18, label: '+4', size: 13 },
    h1: { shape: 'text', x: 4, y: 46, label: '關閉', size: 14, anchor: 'start' },
    a0: { shape: 'box', x: 59, y: 86, w: 114, h: 50, label: 'ops 指標', sub: 'ftrace_nop_ops' }, a1: { shape: 'box', x: 175, y: 86, w: 112, h: 50, label: 'mov x9, x30' }, a2: { shape: 'box', x: 288, y: 86, w: 108, h: 50, label: 'nop' }, a3: { shape: 'box', x: 367, y: 86, w: 44, h: 50, label: '本體' },
    h2: { shape: 'text', x: 4, y: 146, label: '開啟', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 59, y: 186, w: 114, h: 50, label: 'ops 指標', sub: 'global_ops', tone: 'warn' }, b1: { shape: 'box', x: 175, y: 186, w: 112, h: 50, label: 'mov x9, x30' }, b2: { shape: 'box', x: 288, y: 186, w: 108, h: 50, label: 'bl', sub: 'ftrace_caller', tone: 'warn' }, b3: { shape: 'box', x: 367, y: 186, w: 44, h: 50, label: '本體' } },
  edges: { p: { from: 'a0', to: 'b0' }, i: { from: 'a2', to: 'b2' } }, hot: ['b0', 'b2'] })
.p('關閉時只多執行 <code>mov</code> 和 <code>nop</code> 兩條指令，沒有分支，也沒有讀記憶體。開啟時只有第二條指令變成 <code>bl</code>，前面的指標換成要服務的 ops。')
.p('<code>mov x9, x30</code> 為什麼要先放好？<code>bl</code> 會覆蓋 <code>x30</code>，原本的返回位址得先存起來。函式呼叫約定中 <code>x9</code> 在入口不帶任何東西，所以隨時可用。')
.conclude('<b>手法：編譯期留洞，執行期填洞。</b>關閉時的成本只是兩條不碰記憶體的指令。',
  { proof: 'module 函式關閉追蹤時讀到 <code>aa1e03e9</code>（<code>mov x9, x30</code>）、<code>d503201f</code>（<code>nop</code>）。<code>B1</code> 上可追蹤的紀錄有 65345 筆。', cite: [FT, '* | Compiled | Disabled   | Enabled    |'] })

.section('在別的 CPU 正在執行時換掉一條指令', {
  goal: '開啟追蹤只改一條指令，別的 CPU 執行到它時看到的不是舊的就是新的。',
  problem: '程式碼正在被其他 CPU 執行。一次改兩條以上，有 CPU 可能剛好執行完第一條舊的、接著讀到第二條新的。把前一條固定下來後，需要改的就只剩一條 4 位元組對齊的指令。' })
.p('先看兩條一起換會怎樣。假設入口還是兩條 <code>nop</code>：第 1 條要換成 <code>mov</code>，第 2 條要換成 <code>bl</code>。CPU 1 剛好在兩條指令之間被中斷打斷，CPU 0 趁這段時間改指令：')
.fig({ type: 'timeline', id: 'half', title: '兩條一起換，會有人只吃到一半',
  alt: '假設兩條一起換，CPU 1 可能先跑舊的 nop，被中斷打斷，回來跑新的 bl，返回位址沒有存就被蓋掉。先把 mov 固定，CPU 1 接著看到 nop 或 bl 都沒事',
  width: 390, height: 300, legend: '不按比例，①② 是函式入口的第 1、2 條指令。下半是 kernel 的做法，mov 在開機或載入 module 時就換好了。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, label: '假設：兩條一起換（kernel 不這樣做）', size: 14, anchor: 'start' },
    a0: { shape: 'text', x: 8, y: 54, label: 'CPU 1', size: 14, anchor: 'start' }, a1: { shape: 'bar', x: 66, y: 54, w: 78, h: 28, label: '跑 ① nop', tone: 'plain' }, a3: { shape: 'bar', x: 148, y: 54, w: 146, h: 28, label: '被中斷打斷', tone: 'mute' }, a2: { shape: 'bar', x: 298, y: 54, w: 86, h: 28, label: '跑 ② bl', tone: 'red' },
    b0: { shape: 'text', x: 8, y: 94, label: 'CPU 0', size: 14, anchor: 'start' }, b1: { shape: 'bar', x: 154, y: 94, w: 64, h: 28, label: '① mov', tone: 'accent' }, b2: { shape: 'bar', x: 222, y: 94, w: 64, h: 28, label: '② bl', tone: 'accent' },
    r1: { shape: 'text', x: 66, y: 128, label: 'x30 被 bl 蓋掉，x9 又沒存：回不去了', size: 14, anchor: 'start', tone: 'red' },
    h2: { shape: 'text', x: 8, y: 176, label: '實際：mov 早就在了，只換一條', size: 14, anchor: 'start' },
    c0: { shape: 'text', x: 8, y: 212, label: 'CPU 1', size: 14, anchor: 'start' }, c1: { shape: 'bar', x: 66, y: 212, w: 78, h: 28, label: '跑 ① mov', tone: 'ok' }, c3: { shape: 'bar', x: 148, y: 212, w: 146, h: 28, label: '被中斷打斷', tone: 'mute' }, c2: { shape: 'bar', x: 298, y: 212, w: 86, h: 28, label: '② nop/bl', tone: 'ok' },
    d0: { shape: 'text', x: 8, y: 252, label: 'CPU 0', size: 14, anchor: 'start' }, d1: { shape: 'bar', x: 222, y: 252, w: 64, h: 28, label: '② bl', tone: 'accent' },
    r2: { shape: 'text', x: 66, y: 286, label: '返回位址已在 x9，看到哪一個都沒事', size: 14, anchor: 'start', tone: 'ok' } },
  edges: {}, hot: ['a2', 'c2'] })
.p('所以 <code>mov</code> 要先固定下來。開啟追蹤時，指令只需要換一條：')
.code({ file: FT, fn: 'int ftrace_make_call(struct dyn_ftrace *rec, unsigned long addr)', focus: { ops: 'ret = ftrace_rec_update_ops(rec);', old: 'old = aarch64_insn_gen_nop();', new: 'new = aarch64_insn_gen_branch_imm(pc, addr, AARCH64_INSN_BRANCH_LINK);', mod: 'return ftrace_modify_code(pc, old, new, true);' } })
.p('順序是<b>先放好 ops 指標，再改指令</b>。真正寫入前還要核對舊指令：')
.code({ file: FT, fn: 'static int ftrace_modify_code(unsigned long pc, u32 old, u32 new,', focus: { rd: 'if (aarch64_insn_read((void *)pc, &replaced))', cmp: 'if (replaced != old)', wr: 'if (aarch64_insn_patch_text_nosync((void *)pc, new))' } })
.p('讀到的不是預期的指令就放棄。改錯位址的後果是任意毀損 kernel 程式碼，所以寧可失敗。<code>ftrace_make_nop()</code> 反向做同一件事。')
.aside('<p><code>bl</code> 只能跳 ±128 MB。module 離得太遠時，<code>ftrace_find_callable_addr()</code> 改指到 module 自帶的 PLT 跳板。所以同一個追蹤入口，module 和 kernel 本體看到的 <code>bl</code> 目標可能不同。</p>', { kind: 'deep' })
.conclude('<b>手法：把多步驟的修改安排成最後只剩一次原子切換</b>，之前的步驟單獨存在也無害。',
  { proof: '同一個 module 函式開啟後第二條指令變成 <code>954085b3</code>（<code>bl</code>），關閉後變回 <code>d503201f</code>，第一條始終不變。', cite: [FT, '* Replace a single instruction, which may be a branch or NOP.'] })

.section('讓共用的跳板知道要叫誰', {
  goal: '一段組語服務所有被追蹤的函式，而且不同函式可以掛不同的 callback。',
  problem: '可能有人只追 open 相關函式，另一個工具只追排程器。跳板如果用全域清單逐一比對，被追蹤的每次呼叫都很貴。要能從「是哪個呼叫點」直接拿到對象。' })
.p('答案就在函式前面那 8 位元組：每個呼叫點自己帶一個 <code>ftrace_ops</code> 指標。跳板用返回位址往回算就找得到：')
.code({ file: EA, fn: 'SYM_CODE_START(ftrace_caller)', end: 'SYM_CODE_END(ftrace_caller)', from: 'bic	x11, x30, 0x7', to: 'ldr	x11, [x11, #-(4 * AARCH64_INSN_SIZE)]		// op', title: 'ftrace_caller（節錄：找 ops）', focus: { a: 'bic	x11, x30, 0x7', l: 'ldr	x11, [x11, #-(4 * AARCH64_INSN_SIZE)]		// op' } })
.p('用數字算一次。函式 F 在 <code>0x1000</code>，ops 指標在它前面 8 個位元組，也就是 <code>0xff8</code>。<code>bl</code> 在 <code>0x1004</code>，所以 <code>x30</code> 是 <code>0x1008</code>。它已經是 8 的倍數，<code>bic</code> 不會改它；減 16 就是 <code>0xff8</code>。')
.p('接著存下函式的參數暫存器（<code>x0</code>～<code>x8</code>）、建兩層 frame record，然後呼叫 <code>ops-&gt;func</code>：')
.code({ file: EA, fn: 'SYM_CODE_START(ftrace_caller)', end: 'SYM_CODE_END(ftrace_caller)', from: '/* Prepare arguments for the tracer func */', to: 'blr	x4					// op->func(ip, parent_ip, op, regs)', title: 'ftrace_caller（節錄：呼叫 callback）', focus: { ip: 'sub	x0, x30, #AARCH64_INSN_SIZE		// ip (callsite\'s BL insn)', par: 'mov	x1, x9					// parent_ip (callsite\'s LR)', call: 'blr	x4					// op->func(ip, parent_ip, op, regs)' } })
.p('<code>ip</code> 是被追蹤的函式，<code>parent_ip</code> 是它的呼叫者（剛才存在 <code>x9</code> 的值）。這就是 function tracer 每一行 <code>A &lt;- B</code> 的來源。一個呼叫點只有一個使用者時，指標直接指到它的 ops；有好幾個時指到 <code>ftrace_list_ops</code>，由它逐一分派。')
.p('下面從函式被呼叫開始走一遍。看跳板怎麼只靠 <code>x30</code> 找到 ops，又怎麼回到函式本體。')
.fig({ type: 'anim', id: 'tramp', title: '從返回位址往回退，就找到要叫誰',
  alt: '函式入口先把返回位址存到 x9，bl 把 F+8 寫進 x30。跳板從 F+8 往回退 16 個位元組讀到 ops，存好 x9 和 x30，呼叫 callback，再還原 x30 並回到函式本體',
  width: 390, height: 326, legend: 'F 是函式位址，以 function tracer 為例。省略其他暫存器的存取、把 ops->func 讀進 x4，以及 ops 帶 direct call 時的另一條路。前兩步還沒進跳板，所以沒有重點行。',
  code: { cite: 'arch/arm64/kernel/entry-ftrace.S',
    lines: ['bic x11, x30, 0x7', 'ldr x11, [x11, #-(4 * …)] // 減 16', 'str x9,  [sp, #FREGS_LR]', 'str x30, [sp, #FREGS_PC]', 'sub x0, x30, … // ip：F+4', 'mov x1, x9 // parent_ip', 'blr x4 // op->func(…)', 'ldr x30, [sp, #FREGS_LR]', 'ldr x9,  [sp, #FREGS_PC]', 'ret x9'],
    src: [null, 'ldr	x11, [x11, #-(4 * AARCH64_INSN_SIZE)]		// op', null, null, 'sub	x0, x30, #AARCH64_INSN_SIZE		// ip (callsite\'s BL insn)', 'mov	x1, x9					// parent_ip (callsite\'s LR)', 'blr	x4					// op->func(ip, parent_ip, op, regs)', null, null, null] },
  items: {
    o0: { shape: 'text', x: 4, y: 30, label: 'F−8', size: 13, anchor: 'start' }, o1: { shape: 'text', x: 4, y: 82, label: 'F+0', size: 13, anchor: 'start' }, o2: { shape: 'text', x: 4, y: 134, label: 'F+4', size: 13, anchor: 'start' }, o3: { shape: 'text', x: 4, y: 206, label: 'F+8', size: 13, anchor: 'start' },
    i0: { shape: 'box', x: 110, y: 30, w: 130, h: 46, label: 'ops 指標' }, i1: { shape: 'box', x: 110, y: 82, w: 130, h: 46, label: 'mov x9, x30' }, i2: { shape: 'box', x: 110, y: 134, w: 130, h: 46, label: 'bl 跳板' }, i3: { shape: 'box', x: 110, y: 206, w: 130, h: 46, label: '函式本體' },
    tr: { shape: 'box', x: 312, y: 100, w: 140, h: 50, label: 'ftrace_caller', sub: '共用的跳板', tone: 'mute' }, cb: { shape: 'box', x: 312, y: 206, w: 140, h: 50, label: 'callback', sub: '記一筆', tone: 'mute' },
    x9: { shape: 'box', x: 66, y: 292, w: 116, h: 48, label: 'x9', sub: '沒有用到', tone: 'mute' }, x30: { shape: 'box', x: 192, y: 292, w: 116, h: 48, label: 'x30', sub: '呼叫者', tone: 'accent' }, sk: { shape: 'box', x: 320, y: 292, w: 124, h: 48, label: 'stack', sub: '還沒存', tone: 'mute' } },
  edges: { go: { from: 'i2', to: 'tr' }, find: { from: 'tr', to: 'i0' }, call: { from: 'tr', to: 'cb' }, back: { from: 'tr', to: 'i3' } }, hidden: ['go', 'find', 'call', 'back'],
  steps: [
    { say: '有人呼叫這個函式，x30 是呼叫者的返回位址。第一條指令把它抄到 x9。', set: { x9: { sub: '呼叫者', tone: 'accent' } }, hot: ['i1', 'x9'] },
    { say: 'bl 跳到跳板，同時把 x30 改成 bl 的下一條，也就是 F+8。', set: { x30: { sub: 'F+8', tone: 'warn' }, tr: { tone: 'plain' } }, show: ['go'], hot: ['x30', 'go'] },
    { say: '跳板拿 x30 的 F+8 減 16，得到 F−8，讀出這個函式自己的 ops 指標。不用查表。', line: 1, hide: ['go'], show: ['find'], hot: ['find', 'i0'] },
    { say: '等一下要呼叫別的函式，x9 和 x30 會被蓋掉。連續兩行 str 把兩個值存到 stack。', line: 3, hide: ['find'], set: { sk: { sub: '呼叫者、F+8', tone: 'accent' } }, hot: ['sk'] },
    { say: '呼叫 ops 裡的 callback，它記下一筆：F 被呼叫，以及是誰呼叫的。', line: 6, set: { cb: { tone: 'ok' }, x9: { sub: '可能被蓋掉', tone: 'mute' }, x30: { sub: '被 blr 蓋掉', tone: 'mute' } }, show: ['call'], hot: ['call', 'cb'] },
    { say: 'callback 回來後，從 stack 把 x30 還原成呼叫者的返回位址。', line: 7, set: { x30: { sub: '呼叫者', tone: 'accent' }, cb: { tone: 'mute' } }, hide: ['call'], hot: ['x30'] },
    { say: 'x30 要留給呼叫者的返回位址，所以跳板要回去的位置 F+8 改放在 x9。', line: 8, set: { x9: { sub: 'F+8', tone: 'warn' } }, hot: ['x9'] },
    { say: '跳回 F+8，函式照常執行。它看到的 x30 和沒被追蹤時一樣。', line: 9, show: ['back'], hot: ['back', 'i3'] } ] })
.p('跳板不必查表：<code>bl</code> 留下的 <code>x30</code> 指出是哪個函式進來，那個函式前面就放著自己的 ops 指標。第一行 <code>bic</code> 處理函式開頭多一條 <code>bti</code> 的情形：這時 <code>x30</code> 是 F+12，對齊到 8 之後一樣減 16。')
.p('callback 本身可能又呼叫到被追蹤的函式。所以每個 callback 開頭都要防遞迴：')
.code({ file: 'kernel/trace/trace_functions.c', fn: 'function_trace_call(unsigned long ip, unsigned long parent_ip,', near: 200, focus: { bit: 'bit = ftrace_test_recursion_trylock(ip, parent_ip);', rec: 'trace_function(tr, ip, parent_ip, trace_ctx, NULL);', un: 'ftrace_test_recursion_unlock(bit);' } })
.conclude('<b>把「要叫誰」放在呼叫點旁邊</b>，熱路徑省掉查表。寫 ftrace callback 時一定要做遞迴保護。',
  { proof: '開啟追蹤後，module 函式前的 8 位元組從 <code>ffff8000814e2528</code>（<code>&amp;ftrace_nop_ops</code>）換成另一個位址；<code>enabled_functions</code> 列出它掛在 <code>global_ops</code>，函式是 <code>function_trace_call</code>。', cite: [FT, 'ops = &ftrace_list_ops;'] })

.section('在語意明確的位置放固定的探測點', {
  goal: '在「發生了一件事」的地方留下帶欄位的紀錄，沒人訂閱時幾乎沒有成本。',
  problem: '函式入口追蹤只知道「呼叫了某函式」。想知道 fork 出的子行程 PID 是多少、排程從誰切到誰，需要程式作者在對的位置交出對的值。函式還可能被改名或內聯掉。' })
.p('這就是 <code>tracepoint</code>：原始碼裡一行 <code>trace_sched_process_fork(current, p);</code>，展開後是一個受 <b>static key</b> 控制的分支：')
.code({ file: TP, fn: '#define __DECLARE_TRACE(name, proto, args, cond, data_proto)', near: 309, end: 'static inline void trace_call__##name(proto)', from: 'static inline void trace_##name(proto)				\\', to: '__do_trace_##name(args);			\\', title: '__DECLARE_TRACE（節錄）',
  focus: { key: 'if (static_branch_unlikely(&__tracepoint_##name.key))	\\' } })
.p('<code>static_branch_unlikely()</code> 和 <code>if (flag)</code> 不同：它編出一個 <b>NOP</b>，不讀任何變數。啟用時把那個 NOP 改寫成跳到冷區的 <code>b</code>（改寫的過程見 Ch1 第 5 回的動畫）：')
.code({ file: 'arch/arm64/kernel/jump_label.c', fn: 'bool arch_jump_label_transform_queue(struct jump_entry *entry,', focus: { b: 'insn = aarch64_insn_gen_branch_imm(jump_entry_code(entry),', nop: 'insn = aarch64_insn_gen_nop();', w: 'aarch64_insn_patch_text_nosync(addr, insn);' } })
.fig({ type: 'table', id: 'cmp', title: '兩種追蹤來源', cols: ['', 'function tracer', 'tracepoint'], rows: [
    { cells: ['位置', '幾乎每個函式入口', '作者挑的位置'] },
    { cells: ['資料', '函式與呼叫者', '自訂欄位（comm、pid…）'] },
    { cells: ['關閉時', 'mov + nop', 'nop'] },
    { cells: ['穩定性', '函式名隨版本變動', '較穩定，但 kernel 沒有保證永遠不變'] } ] })
.aside('<p>自己的子系統要加 tracepoint 時，在 <code>include/trace/events/</code> 寫 <code>TRACE_EVENT()</code>。加之前先想清楚：使用者空間工具會依賴欄位名稱，事後改動常引起爭議。</p>', { kind: 'deep' })
.conclude('<b>同一個「改指令代替判斷旗標」的技巧</b>，也用在 tracepoint（以及其他 static key）。',
  { proof: 'GDB 掃 <code>__jump_table</code>：<code>sched_process_fork</code> 只有一個分支點，在 <code>kernel_clone+224</code>，指令是 <code>d503201f</code>（NOP），key 為 0。開啟 event 後 <code>trace</code> 出現 <code>sched_process_fork: comm=test pid=70 child_comm=test child_pid=82</code>。', cite: ['kernel/tracepoint.c', 'static_branch_enable(&tp->key);'] })

.section('讓記錄本身便宜，而且不追到自己', {
  goal: '高頻事件寫得進去，寫的人不互相爭鎖，追蹤程式也不會遞迴爆掉。',
  problem: '開了 function tracer，每秒可能有上百萬筆。若寫進一個全域 buffer，CPU 之間一直搶同一條 cache line，量到的行為已經不是原本的行為。而寫 buffer 的程式本身也是 kernel 函式，被追蹤到就無限遞迴。' })
.p('trace ring buffer <b>每顆 CPU 一份</b>。寫入分保留和提交兩步，和 printk 一樣（第 1 回的動畫），但寫者只跟「打斷自己的人」協調：')
.code({ file: 'kernel/trace/ring_buffer.c', fn: 'ring_buffer_lock_reserve(struct trace_buffer *buffer, unsigned long length)',
  focus: { pre: 'preempt_disable_notrace();', cpu: 'cpu_buffer = buffer->buffers[cpu];', rec: 'if (unlikely(trace_recursive_lock(cpu_buffer)))', rsv: 'event = rb_reserve_next_event(buffer, cpu_buffer, length);' } })
.p('注意用的是 <code>preempt_disable_notrace()</code>。一般版本本身可能被追蹤。同樣的道理，追蹤子系統的目錄在編譯時<b>拿掉 ftrace 的編譯旗標</b>：')
.code({ file: 'kernel/trace/Makefile', fn: 'ccflags-remove-$(CONFIG_FUNCTION_TRACER) += $(CC_FLAGS_FTRACE)', end: 'ccflags-remove-$(CONFIG_FUNCTION_TRACER) += $(CC_FLAGS_FTRACE)', focus: { rm: 'ccflags-remove-$(CONFIG_FUNCTION_TRACER) += $(CC_FLAGS_FTRACE)' } })
.p('個別函式用 <code>notrace</code> 排除。arm64 上它就是「這個函式的 patchable NOP 數設為 0」：沒有洞，就永遠追不到。')
.code({ file: 'include/linux/compiler_types.h', fn: '#if defined(CC_USING_HOTPATCH)', end: '#endif', focus: { p: '#define notrace			__attribute__((patchable_function_entry(0, 0)))' } })
.fig({ type: 'table', id: 'mode', title: 'buffer 滿了怎麼辦', cols: ['模式', '丟掉誰', '適合'], rows: [
    { cells: ['overwrite（預設）', '最舊的', '當掉前最後發生了什麼'] },
    { cells: ['producer/consumer', '最新的', '開頭那一段不能丟'] } ] })
.aside('<p>在熱路徑加臨時的除錯輸出，用 <code>trace_printk()</code>。它寫進這個 ring buffer，不碰 console，成本和時序干擾遠小於 printk。提交 patch 前必須拿掉。</p>', { kind: 'deep' })
.conclude('<b>手法：per-CPU buffer 加上遞迴防護</b>。寫追蹤或更底層的程式時，確認它呼叫到的東西是 <code>notrace</code> 或能承受遞迴。',
  { proof: '<code>trace</code> 每一行的 <code>[000]</code>、<code>[001]</code> 是寫入那筆的 CPU；本章輸出裡兩顆 CPU 的紀錄來自兩份 buffer，讀的時候才依時間合併。', cite: ['Documentation/trace/ring-buffer-design.rst', 'The ring buffer can be used in either an overwrite mode or in'] })

.section('用檔案介面操作追蹤器', {
  goal: '不寫任何程式，從 shell 追到一條呼叫路徑，並在當掉時把軌跡帶出來。',
  problem: '機器上不一定有追蹤工具。出問題時需要的是隨時可用的最小介面，而且當掉後 buffer 裡的東西要拿得出來。' })
.p('先確認 kernel 有編進追蹤器：arm64 的 defconfig 關掉了 <code>CONFIG_FTRACE</code>。自己編 kernel 時要打開 <code>FTRACE</code>、<code>FUNCTION_TRACER</code> 和 <code>FUNCTION_GRAPH_TRACER</code>，<code>DYNAMIC_FTRACE</code> 會跟著打開。本章的 <code>B1</code> 已經打開。', { cite: ['arch/arm64/configs/defconfig', '# CONFIG_FTRACE is not set'] })
.p('介面是 <code>/sys/kernel/tracing</code>（tracefs）下的檔案。下面是除錯時最常用的幾個：')
.fig({ type: 'table', id: 'fs', title: 'tracefs 常用檔案', cols: ['檔案', '作用'], rows: [
    { cells: ['<code>current_tracer</code>', '<code>function</code>、<code>function_graph</code>、<code>nop</code>'] },
    { cells: ['<code>set_ftrace_filter</code>', '只追這些函式（支援萬用字元）。先設它再開 tracer'] },
    { cells: ['<code>set_graph_function</code>', 'function_graph 只展開從這個函式往下的部分'] },
    { cells: ['<code>events/*/enable</code>', '開關 tracepoint'] },
    { cells: ['<code>trace</code>、<code>trace_pipe</code>', '讀快照、串流讀取'] },
    { cells: ['<code>tracing_on</code>', '暫停寫入 buffer，保留現有內容'] } ] })
.p('注意兩個陷阱。<b>切換 <code>current_tracer</code> 會清掉 buffer</b>，<code>tracing_on</code> 設 0 也擋不住。要先把 <code>trace</code> 讀完或另存，再切 tracer。', { cite: ['kernel/trace/trace.c', 'tracing_reset_online_cpus(&tr->array_buffer);', 4721] })
.p('不設 filter 就開 <code>function</code>，所有入口都被改寫，系統明顯變慢，時間相關的 bug 可能消失。')
.p('當掉時，<code>oops_enter()</code> 已停止寫入。加上開機參數 <code>ftrace_dump_on_oops</code>，kernel 會把 buffer 印到 console：')
.code({ file: 'kernel/trace/trace.c', fn: 'static int trace_die_panic_handler(struct notifier_block *self,', near: 9474, focus: { dump: 'ftrace_dump(DUMP_PARAM);' } })
.aside('<p>開機早期的問題用 <code>ftrace=function_graph</code>、<code>trace_event=…</code> 這類開機參數，在使用者空間起來之前就開始記。</p>', { kind: 'deep' })
.conclude('<b>手法：把診斷能力做成檔案介面</b>，任何 shell 都能用。開機參數和 oops 時傾印讓它在 shell 不可用時也有效。',
  { proof: '以 <code>set_graph_function=__arm64_sys_openat</code> 追蹤，<code>trace</code> 出現縮排的呼叫樹。開頭錄到的是 shell 執行 <code>echo &gt; trace</code> 時，開檔截斷的後半段：<code>do_truncate()</code> → <code>notify_change()</code> → <code>tracefs_setattr()</code>。這裡沒有限定 PID，所以操作 tracefs 的 shell 自己也會被錄到。', cite: ['Documentation/admin-guide/kernel-parameters.txt', 'ftrace_dump_on_oops[=2(orig_cpu) | =<instance>][,<instance> |'] })

.verify('<p>跑 <code>apps/ch17-ftrace</code>（完整輸出 <code>apps/ch17-ftrace/output-b1.txt</code>）和 <code>verify/run.sh ch17-ftrace-b1</code>：</p>' +
 '<pre>== tracer off\n+0: aa1e03e9\n+4: d503201f\n== tracer on\n+0: aa1e03e9\n+4: 954085b3\npatch_target [patch] (1)  O  ops: global_ops+0x0/0xc8 (function_trace_call+0x0/0x178)\n  cat-74 [000] .....  patch_target &lt;-show_get</pre>' +
 '<pre>ch17 kernel_clone +0=aa1e03e9 +4=d503201f +8=d503233f\nch17 kernel_clone literal==&amp;ftrace_nop_ops 1\nch17 ftrace records=65345\nch17 fork tracepoint sites=1 key.enabled=0</pre>' +
 '<p>開關只改第二條指令，呼叫者 <code>show_get</code> 被正確記下。<code>QEMU</code> 是軟體模擬，<code>trace</code> 裡的耗時數字不能代表實機。</p>')
.next('ftrace 只能看函式邊界和作者預留的點。想看函式中間某一行的狀態，需要能插在任意指令上的探針。下一回看 kprobe。')
.emit();
