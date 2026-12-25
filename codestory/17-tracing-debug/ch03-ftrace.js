'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const FT = 'arch/arm64/kernel/ftrace.c';
const EA = 'arch/arm64/kernel/entry-ftrace.S';
const TP = 'include/linux/tracepoint.h';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('<p>上回讀懂了當掉那一刻的快照。快照看不到「走到這裡之前做了什麼」，也幫不了沒有當掉、只是變慢或行為不對的問題。這回讓核心在執行時留下軌跡。</p>')

.section('讓每個函式入口預先留好位置', {
  goal: '任何時候想追蹤某個函式，都有地方可以插進去，不必重新編譯。',
  problem: '最直覺的追蹤是在每個函式開頭呼叫一個 hook，hook 裡檢查旗標。核心有幾萬個函式，每次呼叫都多一次函式呼叫和一次記憶體讀取，出貨的系統不會接受。' })
.p('arm64 開了 ftrace 後，編譯器用 <code>-fpatchable-function-entry</code> 在每個函式入口放<b>兩個 NOP</b>，並記下位置：')
.code({ file: 'arch/arm64/Makefile', fn: 'ifeq ($(CONFIG_DYNAMIC_FTRACE_WITH_CALL_OPS),y)', from: 'ifeq ($(CONFIG_DYNAMIC_FTRACE_WITH_CALL_OPS),y)', to: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2', end: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2',
  focus: { four: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=4,2', two: { has: 'CC_FLAGS_FTRACE := -fpatchable-function-entry=2', near: 143 } } })
.p('<code>=4,2</code> 是「總共 4 個 NOP，其中 2 個放在函式入口<b>之前</b>」。前面那 8 個位元組不是指令，是一個<b>資料欄位</b>（第三節說明用途）。<code>B1</code> 走這一行。開機時 ftrace 把入口第一個 NOP 改成 <code>mov x9, x30</code>，永遠保留：')
.code({ file: FT, fn: 'int ftrace_init_nop(struct module *mod, struct dyn_ftrace *rec)', focus: { old: 'old = aarch64_insn_gen_nop();', mov: 'new = aarch64_insn_gen_move_reg(AARCH64_INSN_REG_9,', mod: 'return ftrace_modify_code(pc, old, new, true);' } })
.fig({ type: 'memory', id: 'site', title: '一個函式入口', states: [
    { name: '關閉', note: '多執行 mov 和 nop 兩條指令，沒有分支、沒有讀記憶體。', regions: [
      { id: 'lit', label: '-8：ops 指標', w: 3, cls: 'meta' }, { id: 'i0', label: 'mov x9, x30', w: 3, cls: 'info' }, { id: 'i1', label: 'nop', w: 2, cls: 'dim' }, { id: 'body', label: '函式本體', w: 5, cls: 'data' } ], ptrs: [ { id: 'fn', label: '函式位址', at: 'i0' } ] },
    { name: '開啟', note: '只有第二條指令變成 bl；前面的指標換成要服務的 ops。', regions: [
      { id: 'lit', label: '-8：ops 指標', w: 3, cls: 'hot' }, { id: 'i0', label: 'mov x9, x30', w: 3, cls: 'info' }, { id: 'i1', label: 'bl ftrace_caller', w: 2, cls: 'hot' }, { id: 'body', label: '函式本體', w: 5, cls: 'data' } ], ptrs: [ { id: 'fn', label: '函式位址', at: 'i0' } ] } ] })
.p('<code>mov x9, x30</code> 為什麼要先放好？<code>bl</code> 會覆蓋 <code>x30</code>，原本的返回位址得先存起來。函式呼叫約定中 <code>x9</code> 在入口不帶任何東西，所以隨時可用。')
.conclude('<b>手法：編譯期留洞，執行期填洞。</b>關閉時的成本只是兩條不碰記憶體的指令。',
  { proof: '模組函式關閉追蹤時讀到 <code>aa1e03e9</code>（<code>mov x9, x30</code>）、<code>d503201f</code>（<code>nop</code>）。<code>B1</code> 上可追蹤的紀錄有 65345 筆。', cite: [FT, '* | Compiled | Disabled   | Enabled    |'] })

.section('在別的 CPU 正在執行時換掉一條指令', {
  goal: '開啟追蹤只改一條指令，別的 CPU 執行到它時看到的不是舊的就是新的。',
  problem: '程式碼正在被其他 CPU 執行。一次改兩條以上，有 CPU 可能剛好執行完第一條舊的、接著讀到第二條新的。把前一條固定下來後，需要改的就只剩一條 4 位元組對齊的指令。' })
.code({ file: FT, fn: 'int ftrace_make_call(struct dyn_ftrace *rec, unsigned long addr)', focus: { ops: 'ret = ftrace_rec_update_ops(rec);', old: 'old = aarch64_insn_gen_nop();', new: 'new = aarch64_insn_gen_branch_imm(pc, addr, AARCH64_INSN_BRANCH_LINK);', mod: 'return ftrace_modify_code(pc, old, new, true);' } })
.p('順序是<b>先放好 ops 指標，再改指令</b>。真正寫入前還要核對舊指令：')
.code({ file: FT, fn: 'static int ftrace_modify_code(unsigned long pc, u32 old, u32 new,', focus: { rd: 'if (aarch64_insn_read((void *)pc, &replaced))', cmp: 'if (replaced != old)', wr: 'if (aarch64_insn_patch_text_nosync((void *)pc, new))' } })
.p('讀到的不是預期的指令就放棄。改錯位址的後果是任意毀損核心程式碼，所以寧可失敗。<code>ftrace_make_nop()</code> 反向做同一件事。')
.aside('<p><code>bl</code> 只能跳 ±128 MB。模組離得太遠時，<code>ftrace_find_callable_addr()</code> 改指到模組自帶的 PLT 跳板。所以同一個追蹤入口，模組和核心本體看到的 <code>bl</code> 目標可能不同。</p>', { kind: 'deep' })
.conclude('<b>手法：把多步驟的修改安排成最後只剩一次原子切換</b>，之前的步驟單獨存在也無害。',
  { proof: '同一個模組函式開啟後第二條指令變成 <code>954085b3</code>（<code>bl</code>），關閉後變回 <code>d503201f</code>，第一條始終不變。', cite: [FT, '* Replace a single instruction, which may be a branch or NOP.'] })

.section('讓共用的跳板知道要叫誰', {
  goal: '一段組語服務所有被追蹤的函式，而且不同函式可以掛不同的 callback。',
  problem: '可能有人只追 open 相關函式，另一個工具只追排程器。跳板如果用全域清單逐一比對，被追蹤的每次呼叫都很貴。要能從「是哪個呼叫點」直接拿到對象。' })
.p('答案就在函式前面那 8 位元組：每個呼叫點自己帶一個 <code>ftrace_ops</code> 指標。跳板用返回位址往回算就找得到：')
.code({ file: EA, fn: 'SYM_CODE_START(ftrace_caller)', end: 'SYM_CODE_END(ftrace_caller)', from: 'bic	x11, x30, 0x7', to: 'ldr	x11, [x11, #-(4 * AARCH64_INSN_SIZE)]		// op', title: 'ftrace_caller（節錄：找 ops）', focus: { a: 'bic	x11, x30, 0x7', l: 'ldr	x11, [x11, #-(4 * AARCH64_INSN_SIZE)]		// op' } })
.p('接著存下函式的參數暫存器（<code>x0</code>～<code>x8</code>）、建兩層 frame record，然後呼叫 <code>ops-&gt;func</code>：')
.code({ file: EA, fn: 'SYM_CODE_START(ftrace_caller)', end: 'SYM_CODE_END(ftrace_caller)', from: '/* Prepare arguments for the tracer func */', to: 'blr	x4					// op->func(ip, parent_ip, op, regs)', title: 'ftrace_caller（節錄：呼叫 callback）', focus: { ip: 'sub	x0, x30, #AARCH64_INSN_SIZE		// ip (callsite\'s BL insn)', par: 'mov	x1, x9					// parent_ip (callsite\'s LR)', call: 'blr	x4					// op->func(ip, parent_ip, op, regs)' } })
.p('<code>ip</code> 是被追蹤的函式，<code>parent_ip</code> 是它的呼叫者（剛才存在 <code>x9</code> 的值）。這就是 function tracer 每一行 <code>A &lt;- B</code> 的來源。一個呼叫點只有一個使用者時，指標直接指到它的 ops；有好幾個時指到 <code>ftrace_list_ops</code>，由它逐一分派。')
.p('callback 本身可能又呼叫到被追蹤的函式。所以每個 callback 開頭都要防遞迴：')
.code({ file: 'kernel/trace/trace_functions.c', fn: 'function_trace_call(unsigned long ip, unsigned long parent_ip,', near: 200, focus: { bit: 'bit = ftrace_test_recursion_trylock(ip, parent_ip);', rec: 'trace_function(tr, ip, parent_ip, trace_ctx, NULL);', un: 'ftrace_test_recursion_unlock(bit);' } })
.conclude('<b>把「要叫誰」放在呼叫點旁邊</b>，熱路徑省掉查表。寫 ftrace callback 時一定要做遞迴保護。',
  { proof: '開啟追蹤後，模組函式前的 8 位元組從 <code>ffff8000814e2528</code>（<code>&amp;ftrace_nop_ops</code>）換成另一個位址；<code>enabled_functions</code> 列出它掛在 <code>global_ops</code>，函式是 <code>function_trace_call</code>。', cite: [FT, 'ops = &ftrace_list_ops;'] })

.section('在語意明確的位置放固定的探測點', {
  goal: '在「發生了一件事」的地方留下帶欄位的紀錄，沒人訂閱時幾乎沒有成本。',
  problem: '函式入口追蹤只知道「呼叫了某函式」。想知道 fork 出的子行程 PID 是多少、排程從誰切到誰，需要程式作者在對的位置交出對的值。函式還可能被改名或內聯掉。' })
.p('這就是 <code>tracepoint</code>：原始碼裡一行 <code>trace_sched_process_fork(current, p);</code>，展開後是一個受 <b>static key</b> 控制的分支：')
.code({ file: TP, fn: '#define __DECLARE_TRACE(name, proto, args, cond, data_proto)', near: 309, end: 'static inline void trace_call__##name(proto)', from: 'static inline void trace_##name(proto)				\\', to: '__do_trace_##name(args);			\\', title: '__DECLARE_TRACE（節錄）',
  focus: { key: 'if (static_branch_unlikely(&__tracepoint_##name.key))	\\' } })
.p('<code>static_branch_unlikely()</code> 和 <code>if (flag)</code> 不同：它編出一個 <b>NOP</b>，不讀任何變數。啟用時把那個 NOP 改寫成跳到冷區的 <code>b</code>：')
.code({ file: 'arch/arm64/kernel/jump_label.c', fn: 'bool arch_jump_label_transform_queue(struct jump_entry *entry,', focus: { b: 'insn = aarch64_insn_gen_branch_imm(jump_entry_code(entry),', nop: 'insn = aarch64_insn_gen_nop();', w: 'aarch64_insn_patch_text_nosync(addr, insn);' } })
.fig({ type: 'table', id: 'cmp', title: '兩種追蹤來源', cols: ['', 'function tracer', 'tracepoint'], rows: [
    { cells: ['位置', '幾乎每個函式入口', '作者挑的位置'] },
    { cells: ['資料', '函式與呼叫者', '自訂欄位（comm、pid…）'] },
    { cells: ['關閉時', 'mov + nop', 'nop'] },
    { cells: ['穩定性', '函式名隨版本變動', '較穩定，但核心沒有保證永遠不變'] } ] })
.aside('<p>自己的子系統要加 tracepoint 時，在 <code>include/trace/events/</code> 寫 <code>TRACE_EVENT()</code>。加之前先想清楚：使用者空間工具會依賴欄位名稱，事後改動常引起爭議。</p>', { kind: 'deep' })
.conclude('<b>同一個「改指令代替判斷旗標」的技巧</b>，也用在 tracepoint（以及其他 static key）。',
  { proof: 'GDB 掃 <code>__jump_table</code>：<code>sched_process_fork</code> 只有一個分支點，在 <code>kernel_clone+224</code>，指令是 <code>d503201f</code>（NOP），key 為 0。開啟 event 後 <code>trace</code> 出現 <code>sched_process_fork: comm=test pid=70 child_comm=test child_pid=82</code>。', cite: ['kernel/tracepoint.c', 'static_branch_enable(&tp->key);'] })

.section('讓記錄本身便宜，而且不追到自己', {
  goal: '高頻事件寫得進去，寫的人不互相爭鎖，追蹤程式也不會遞迴爆掉。',
  problem: '開了 function tracer，每秒可能有上百萬筆。若寫進一個全域 buffer，CPU 之間一直搶同一條 cache line，量到的行為已經不是原本的行為。而寫 buffer 的程式本身也是核心函式，被追蹤到就無限遞迴。' })
.p('trace ring buffer <b>每顆 CPU 一份</b>。寫入分保留和提交兩步，和 printk 一樣，但寫者只跟「打斷自己的人」協調：')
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
.p('當掉時，<code>oops_enter()</code> 已停止寫入。加上開機參數 <code>ftrace_dump_on_oops</code>，核心會把 buffer 印到 console：')
.code({ file: 'kernel/trace/trace.c', fn: 'static int trace_die_panic_handler(struct notifier_block *self,', near: 9474, focus: { dump: 'ftrace_dump(DUMP_PARAM);' } })
.aside('<p>開機早期的問題用 <code>ftrace=function_graph</code>、<code>trace_event=…</code> 這類開機參數，在 user space 起來之前就開始記。</p>', { kind: 'deep' })
.conclude('<b>手法：把診斷能力做成檔案介面</b>，任何 shell 都能用。開機參數和 oops 時傾印讓它在 shell 不可用時也有效。',
  { proof: '以 <code>set_graph_function=__arm64_sys_openat</code> 讀一個檔案，<code>trace</code> 出現縮排的呼叫樹（如 <code>do_truncate()</code> → <code>notify_change()</code> → <code>tracefs_setattr()</code>）。', cite: ['Documentation/admin-guide/kernel-parameters.txt', 'ftrace_dump_on_oops[=2(orig_cpu) | =<instance>][,<instance> |'] })

.verify('<p>跑 <code>apps/ch17-ftrace</code>（完整輸出 <code>apps/ch17-ftrace/output-b1.txt</code>）和 <code>verify/run.sh ch17-ftrace-b1</code>：</p>' +
 '<pre>== tracer off\n+0: aa1e03e9\n+4: d503201f\n== tracer on\n+0: aa1e03e9\n+4: 954085b3\npatch_target [patch] (1)  O  ops: global_ops+0x0/0xc8 (function_trace_call+0x0/0x178)\n  cat-74 [000] .....  patch_target &lt;-show_get</pre>' +
 '<pre>ch17 kernel_clone +0=aa1e03e9 +4=d503201f +8=d503233f\nch17 kernel_clone literal==&amp;ftrace_nop_ops 1\nch17 ftrace records=65345\nch17 fork tracepoint sites=1 key.enabled=0</pre>' +
 '<p>開關只改第二條指令，呼叫者 <code>show_get</code> 被正確記下。<code>QEMU</code> 是軟體模擬，<code>trace</code> 裡的耗時數字不能代表實機。</p>')
.next('ftrace 只能看函式邊界和作者預留的點。想看函式中間某一行的狀態，需要能插在任意指令上的探針。下一回看 kprobe。')
.emit();
