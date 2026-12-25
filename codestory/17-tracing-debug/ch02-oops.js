'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const TR = 'arch/arm64/kernel/traps.c';
const FA = 'arch/arm64/mm/fault.c';
const ST = 'arch/arm64/kernel/stacktrace.c';
const EX = 'kernel/exit.c';
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('<p>上回看到訊息怎麼寫進 ring buffer，以及 WARN、oops 會把 console 升到緊急模式。這回看它們印出來的內容是怎麼產生的、每一行代表什麼。</p>')

.section('讓「不該發生」的檢查幾乎不花空間和時間', {
  goal: '幾萬個斷言散在 kernel 裡，平常只花一次條件判斷，觸發時能說出在哪一行。',
  problem: '每個斷言都寫一段「呼叫 printk，帶檔名、行號」，程式碼會變大，熱路徑的指令快取也被佔掉。斷言幾乎永遠不觸發，這些指令是白放的。' })
.p('arm64 的做法是：觸發時只執行<b>一條</b> <code>brk</code> 指令（軟體斷點）。檔名、行號、旗標放在另一個區段 <code>__bug_table</code>，平常不會被讀到：')
.code({ file: 'arch/arm64/include/asm/asm-bug.h', fn: '#define ASM_BUG_FLAGS(flags)', end: 'brk	BUG_BRK_IMM', focus: { ent: '__BUG_ENTRY(flags)				\\', brk: { has: 'brk	BUG_BRK_IMM', near: 46 } } })
.p('CPU 執行到 <code>brk</code> 就進入例外處理。處理程式拿例外發生的位址去 <code>__bug_table</code> 查，才知道這是哪一種斷言：')
.code({ file: 'lib/bug.c', fn: 'static enum bug_trap_type __report_bug(', from: 'warning  = bug->flags & BUGFLAG_WARNING;', to: 'return BUG_TRAP_TYPE_BUG;',
  title: '__report_bug()（節錄：查到表格之後）',
  skip: [['if (warning && kunit_is_suppressed_warning(true))', 'disable_trace_on_warning();'], ['if (!no_cut) {', '__warn_printf(fmt, has_args ? regs : NULL);']],
  focus: { once: 'if (warning && once) {', warn: '__warn(file, line, (void *)bugaddr, BUG_GET_TAINT(bug), regs,', bug: 'pr_crit("kernel BUG at %s:%u!\\n", file, line);' } })
.p('<code>WARN_ON_ONCE()</code> 的「只一次」不是在呼叫端記，而是在<b>表格項目的旗標</b>上記 <code>BUGFLAG_DONE</code>。所以第二次仍會 trap，只是處理程式什麼都不印。回傳值照舊，<code>if (WARN_ON_ONCE(x))</code> 每次都成立。')
.p('看下圖：一個斷言拆成兩半，平常只會經過上面那一半。')
.fig({ type: 'tree', id: 'bug', title: '出事才執行一條 brk，檔名和行號放在別處',
  alt: '程式碼裡只有條件判斷和一條 brk。檔名、行號、旗標在 __bug_table 的一筆紀錄裡，紀錄裡的 bug_addr 指回那條 brk',
  width: 390, height: 292, legend: '只畫 4 個欄位。bug_addr 和 file 在表裡存的是相對距離。',
  items: { o1: B(195, 62, 374, 88), n1: L(18, 34, '程式碼'), c: B(88, 72, 130, 40, '判斷條件'), k: B(290, 72, 150, 40, 'brk #0x800', { tone: 'warn' }),
    o2: B(195, 214, 374, 140), n2: L(18, 162, '__bug_table 的一筆'), f1: B(280, 196, 170, 44, 'bug_addr', { sub: 'brk 的位址', tone: 'accent' }), f2: B(100, 196, 150, 44, 'file', { sub: '檔名' }), f3: B(100, 252, 150, 44, 'line', { sub: '行號' }), f4: B(280, 252, 170, 44, 'flags', { sub: 'ONCE 印過沒，也記這裡', tone: 'ok' }) },
  edges: { t: { from: 'c', to: 'k', label: '成立' }, p: { from: 'f1', to: 'k', label: '指回去' } }, hot: ['k', 'p'] })
.p('例外處理程式拿 <code>brk</code> 的位址，逐筆比對 <code>bug_addr</code>，相同的那一筆就是它要的資料。')
.fig({ type: 'table', id: 'bw', title: 'BUG 與 WARN 的後果完全不同', cols: ['巨集', '印什麼', '之後'], rows: [
    { cells: ['<code>WARN_ON()</code>、<code>WARN()</code>', '位置、暫存器、call trace，taint 加 <code>W</code>', '繼續執行'], cls: 'ok' },
    { cells: ['<code>BUG_ON()</code>、<code>BUG()</code>', '<code>kernel BUG at …</code> 再走 oops', '當前 task 被殺，或 panic'], cls: 'bad' } ] })
.aside('<p>開了 <code>panic_on_warn</code>，或 <code>kernel.warn_limit</code> 到達上限，<code>WARN</code> 也會 panic。所以 WARN 的條件不可以是使用者能隨意觸發的事，否則等於給使用者一個當機按鈕。</p>', { kind: 'warn', title: '寫 code 時' })
.conclude('<b>手法：把很少走到的資訊搬到查表用的區段</b>，熱路徑只留一條指令。寫新程式用 <code>WARN_ON_ONCE()</code> 加錯誤回傳，不用 <code>BUG_ON()</code>。',
  { proof: '<code>BUG_ON</code> 測試的 oops 裡，<code>Code:</code> 行括號內是 <code>(d4210000)</code>，就是 <code>brk #0x800</code>（<code>BUG_BRK_IMM</code>）。', cite: ['arch/arm64/include/asm/brk-imm.h', '#define BUG_BRK_IMM'] })

.section('讓非法的記憶體存取也走到同一個出口', {
  goal: '解參考壞指標時，訊息先說「是哪一類錯」，再走跟 BUG 一樣的流程。',
  problem: 'NULL、野指標、寫到唯讀區，硬體回報的都是同一類 data abort。有些是可預期的（copy_from_user 碰到壞的使用者位址），不能一律當成當機。' })
.p('kernel 態的缺頁解不開時到 <code>__do_kernel_fault()</code>。它先給「預期中的失敗」一條出路，剩下的才分類：')
.code({ file: FA, fn: 'static void __do_kernel_fault(unsigned long addr, unsigned long esr,', from: 'if (!is_el1_instruction_abort(esr) && fixup_exception(regs, esr))', to: 'die_kernel_fault(msg, addr, esr, regs);', toNear: 464,
  skip: [['if (is_spurious_el1_translation_fault(addr, esr, regs)) {', 'return;'], ['if (efi_runtime_fixup_exception(regs, msg))', 'return;', 460]],
  title: '__do_kernel_fault()（節錄）',
  focus: { fix: 'if (!is_el1_instruction_abort(esr) && fixup_exception(regs, esr))', null: '} else if (addr < PAGE_SIZE) {', kf: 'if (kfence_handle_page_fault(addr, esr & ESR_ELx_WNR, regs))' } })
.p('<code>fixup_exception()</code> 查例外表：<code>copy_from_user()</code> 這類指令事先登記了「失敗時跳去哪」。查得到就靜靜返回，怎麼跳過去見 Ch5 第 3 回。查不到才依位址和權限決定訊息。位址<b>小於一頁</b>就叫 NULL pointer dereference，所以 <code>NULL->value</code> 顯示的位址是欄位的偏移（本例 8）。')
.p('<code>die_kernel_fault()</code> 印出 <code>Unable to handle kernel …</code>、ESR 解碼、page table 走訪，再呼叫 <code>die()</code>：')
.code({ file: FA, fn: 'static void die_kernel_fault(const char *msg, unsigned long addr,', focus: { a: 'pr_alert("Unable to handle kernel %s at virtual address %016lx\\n", msg,', e: 'mem_abort_decode(esr);', d: 'die("Oops", regs, esr);' } })
.fig({ type: 'struct', id: 'esr', name: 'ESR 解碼中值得看的欄位', fields: [
    { id: 'e-ec', name: 'EC', val: '0x25', note: 'DABT (current EL)：kernel 自己的資料存取' },
    { id: 'e-fsc', name: 'FSC', val: '0x06', note: 'level 2 translation fault：PMD 是空的' },
    { id: 'e-wnr', name: 'WnR', val: '0', note: '0 是讀，1 是寫' } ] })
.conclude('訊息第一行的分類就是第一個線索：<b>位址很小是 NULL 加偏移</b>，權限錯誤再分寫唯讀、執行不可執行、讀不可讀三種，其他是野指標。',
  { proof: '<code>mode=null</code> 印出 <code>NULL pointer dereference at virtual address 0000000000000008</code>、<code>WnR = 0</code>；<code>value</code> 在 <code>struct box</code> 的偏移正是 8。', cite: [FA, 'msg = "NULL pointer dereference";'] })

.section('在印現場之後決定機器能不能繼續', {
  goal: '一次印齊現場，標記 kernel「已經不可信」，再決定殺掉一個 task 還是整台停下。',
  problem: 'kernel 壞在某個 process 的系統呼叫裡時，殺掉它，其他工作還能收尾、log 還能存下來。壞在中斷裡就沒有「可以殺掉的人」。這個決定要寫在一個地方。' })
.p('所有 oops 匯集到 <code>die()</code>：')
.code({ file: TR, fn: 'void die(const char *str, struct pt_regs *regs, long err)', focus: { lock: 'raw_spin_lock_irqsave(&die_lock, flags);', enter: 'oops_enter();', taint: 'add_taint(TAINT_DIE, LOCKDEP_NOW_UNRELIABLE);', irq: 'if (in_interrupt())', pan: 'if (panic_on_oops)', dead: 'make_task_dead(SIGSEGV);' } })
.p('<code>die_lock</code> 讓兩顆 CPU 同時當掉時不會把輸出絞在一起。<code>oops_enter()</code> 做的事影響你之後能拿到什麼：')
.code({ file: 'kernel/panic.c', fn: 'void oops_enter(void)', focus: { tr: 'tracing_off();', ld: 'debug_locks_off();' } })
.p('它<b>停掉 ftrace</b>，讓 ring buffer 保留當掉前的軌跡，不被當掉後的動作沖掉。也<b>關掉 lockdep</b>。之後 <code>__die()</code> 依序印 <code>Internal error</code>、module 清單、暫存器、<code>Code:</code>。')
.fig({ type: 'flow', id: 'fate', title: 'die() 的結局', nodes: [
    { id: 'i', label: '在中斷裡？', kind: 'note', col: 1, row: 1 },
    { id: 'p1', label: 'panic', sub: 'Fatal exception in interrupt', kind: 'bad', col: 2, row: 1 },
    { id: 'o', label: 'panic_on_oops？', kind: 'note', col: 1, row: 2 },
    { id: 'p2', label: 'panic', sub: 'Fatal exception', kind: 'bad', col: 2, row: 2 },
    { id: 'k', label: '只殺當前 task', sub: '其他繼續跑', kind: 'ok', col: 1, row: 3 } ],
  edges: [ { from: 'i', to: 'p1', kind: 'pass', label: '是' }, { from: 'i', to: 'o', kind: 'pass', label: '否' }, { from: 'o', to: 'p2', kind: 'pass', label: '是' }, { from: 'o', to: 'k', kind: 'pass', label: '否' } ] })
.aside('<p>taint 是一組位元，記錄「這個 kernel 發生過什麼」：<code>D</code> 當過、<code>W</code> 警告過、<code>O</code> 載過樹外 module、<code>B</code> 碰過壞記憶體。它印在 <code>Tainted:</code> 行。看別人的 bug report 時先看它：帶 <code>D</code> 表示這不是第一個 oops。</p>', { kind: 'deep', title: '進階（可跳過）：Tainted 那一行怎麼讀' })
.conclude('預設（沒開 <code>panic_on_oops</code>）下，process context 的 oops <b>只殺掉當前 task</b>。例外：出事的是 idle task 或 init（PID 1），或 oops 累計次數達到 <code>kernel.oops_limit</code>（預設 10000），也會 panic。機器還活著不代表沒事。',
  { proof: '<code>mode=null</code> 之後 <code>insmod</code> 回傳 139（<code>SIGSEGV</code>），shell 繼續執行下一行；<code>tainted=4224</code>，即 <code>D</code>（128）加 <code>O</code>（4096）。', cite: ['kernel/panic.c', 'TAINT_FLAG(DIE,'] })

.section('從當下的暫存器找回呼叫路徑', {
  goal: '知道 Call trace 是怎麼拼出來的，以及它什麼時候會少一層。',
  problem: '出事時只有一組暫存器和一條 stack。stack 上混著區域變數和舊資料，不能把看起來像位址的值都當成呼叫者。需要一條可靠的鏈。' })
.p('arm64 的函式開頭把舊的 <code>x29</code>（frame pointer）和 <code>x30</code>（返回位址）成對存到 stack，再讓 <code>x29</code> 指向它。這一對叫 frame record，彼此串成鏈表：')
.code({ file: 'arch/arm64/include/asm/stacktrace/frame.h', fn: 'struct frame_record {', end: '};', focus: { f: 'u64 fp;', l: 'u64 lr;' } })
.p('回溯就是沿著鏈走：')
.code({ file: ST, fn: 'kunwind_next_frame_record(struct kunwind_state *state)', from: 'if (fp & 0x7)', to: 'state->common.pc = new_pc;',
  title: 'kunwind_next_frame_record()（節錄）',
  focus: { al: 'if (fp & 0x7)', bound: 'info = unwind_find_stack(&state->common, fp, sizeof(*record));', nfp: 'new_fp = READ_ONCE(record->fp);', npc: 'new_pc = READ_ONCE(record->lr);' } })
.p('起點是例外當下的 <code>pc</code> 和 <code>x29</code>。注意 <b><code>x30</code> 沒有用來拼 trace</b>。如果出錯的函式沒有呼叫任何人，編譯器不替它建立 frame record：<code>x29</code> 還指著<b>呼叫者</b>的紀錄，裡面的 <code>lr</code> 是呼叫者的呼叫者。中間那一層就不見了。')
.p('看下圖：<code>box_sum()</code> 呼叫葉函式 <code>box_value()</code>。一開始 <code>box_sum()</code> 已把舊的 <code>x29</code>、<code>x30</code> 存成一筆紀錄（存進去的 <code>x30</code> 就叫 <code>lr</code>），<code>x29</code> 指著這筆。注意每個返回位址存在 stack 上，還是只在 <code>x30</code> 裡。')
.fig({ type: 'anim', id: 'leaf', title: '回溯只走 stack 上的紀錄，沒存進去的那層就不見',
  alt: 'box_value 沒有把返回位址存到 stack。回溯印出 pc 之後沿 x29 找紀錄，讀到的是 oops_init，只在 x30 裡的 box_sum 沒有印出來',
  width: 390, height: 356, legend: '程式碼節錄自 2 個函式，省略位址檢查。數字取自 mode=leaf 的輸出。',
  code: { cite: 'arch/arm64/kernel/stacktrace.c', lines: ['// 起點：例外當下的暫存器', 'state->common.fp = regs->regs[29];', 'state->common.pc = regs->pc;', '// 往上一層，每層跑一次', 'record = (struct frame_record *)fp;', 'new_fp = READ_ONCE(record->fp);', 'new_pc = READ_ONCE(record->lr);'],
    src: [[], null, null, [], null, null, null] },
  items: { sn: L(8, 16, 'stack 上的紀錄'), rn: L(236, 16, '暫存器'),
    ro: B(104, 58, 196, 50, 'oops_init 存的', { sub: 'lr：do_one_initcall+0x5c' }), rs: B(104, 146, 196, 50, 'box_sum 存的', { sub: 'lr：oops_init+0x12c' }),
    pc: B(310, 58, 148, 48, 'pc', { sub: 'box_sum' }), fp: B(310, 146, 148, 48, 'x29', { sub: '最近一筆紀錄' }), lr: B(310, 222, 148, 48, 'x30', { sub: 'oops_init+0x12c' }),
    tn: L(8, 268, '印出來的 Call trace'), t1: L(20, 294, '　'), t2: L(20, 318, '　'), t3: L(20, 342, '　'), gap: L(186, 306, '← 中間少了 box_sum', { tone: 'red' }) },
  edges: { up: { from: 'rs', to: 'ro', label: 'fp' }, x: { from: 'fp', to: 'rs' } },
  hidden: ['gap'],
  steps: [
    { say: 'box_sum() 用 bl 呼叫 box_value()：pc 跳過去，返回位址只寫進 x30。stack 沒有變。', set: { pc: { sub: 'box_value' }, lr: { sub: 'box_sum+0x18', tone: 'warn' } }, hot: ['pc', 'lr'] },
    { say: 'box_value() 不呼叫別人，編譯器沒讓它存紀錄。它讀 NULL，出錯。', set: { pc: { sub: 'box_value+0x8', tone: 'red' } }, hot: ['pc'] },
    { say: '開始回溯。第一行直接用 pc。', line: 2, set: { t1: { label: 'box_value+0x8' } }, hot: ['pc', 't1'] },
    { say: '再沿 x29 找到最近一筆紀錄。它是 box_sum() 存的。', line: 4, hot: ['fp', 'x', 'rs'] },
    { say: '這筆的 fp 指出上一筆在哪，先記下來，等一下往上走要用。', line: 5, hot: ['rs', 'up'] },
    { say: '讀紀錄裡的 lr，印出 oops_init。這是 box_sum() 要返回的地方，不是 box_sum() 自己。', line: 6, set: { t2: { label: 'oops_init+0x12c' } }, hot: ['rs', 't2'] },
    { say: '換到上一筆，同樣讀 lr，印出 do_one_initcall。再往上也一樣。', line: 6, set: { t3: { label: 'do_one_initcall+0x5c' } }, hot: ['ro', 't3'] },
    { say: 'box_sum 的位址只在 x30 裡，回溯沒有讀 x30，所以少了這一層。', show: ['gap'], hot: ['lr', 'gap'] } ] })
.p('所以 trace 的第二行不一定是直接呼叫者。少掉的那一層要從 <code>lr</code>（就是 <code>x30</code>）補回來。')
.p('兩個測試函式鏈證明這件事。<code>box_sum()</code> 呼叫葉函式 <code>box_value()</code>；<code>box_total()</code> 呼叫會印訊息的 <code>box_log_value()</code>：')
.fig({ type: 'table', id: 'lf', title: '同樣的 NULL，兩種 trace', cols: ['出錯函式', 'Call trace 開頭', 'lr 暫存器'], rows: [
    { cells: ['葉函式 <code>box_value</code>', '<code>box_value</code> → <code>oops_init</code>（少了 <code>box_sum</code>）', '<code>box_sum+0x18</code>'], cls: 'bad' },
    { cells: ['非葉 <code>box_log_value</code>', '<code>box_log_value</code> → <code>box_total</code> → <code>oops_init</code>', '<code>box_log_value+0x28</code>（剛才 <code>bl</code> 留下的舊值）'], cls: 'ok' } ] })
.aside('<p>第二列說明反面：非葉函式裡 <code>lr</code> 常是上一次呼叫的返回點，不能當呼叫者看。所以判斷規則是：<code>lr</code> 指向<b>別的函式</b>而 trace 裡沒有它，才補上那一層。另外，內聯的函式本來就不會出現在 trace 裡，要靠下一節的 decode 才看得到。</p>', { kind: 'deep', title: '進階（可跳過）：lr 什麼時候可信' })
.conclude('<b>Call trace 是線索，不是完整的呼叫紀錄</b>。葉函式出錯時，拿 <code>lr</code> 補上直接呼叫者。',
  { proof: '<code>mode=leaf</code>：<code>pc : box_value+0x8</code>、<code>lr : box_sum+0x18</code>，但 Call trace 第二行直接是 <code>oops_init</code>。', cite: [ST, 'state->common.pc = regs->pc;', 87] })

.section('從「函式加偏移」回到原始碼的某一行', {
  goal: '把 box_value+0x8 換成檔名和行號，並看到出錯的那條指令。',
  problem: 'oops 只給符號名和位元組偏移。一個函式幾百行、內聯了好幾層時，偏移對人沒有意義。' })
.p('換算需要<b>跟當掉時完全相同</b>的那份帶除錯資訊的 <code>vmlinux</code> 或 <code>.ko</code>。原始碼樹裡兩支腳本：')
.fig({ type: 'table', id: 'tools', title: '兩支 decode 腳本', cols: ['腳本', '輸入', '用途'], rows: [
    { cells: ['<code>scripts/faddr2line</code>', '一個物件檔和 <code>func+0x8/0x18</code>', '查單一位置，含內聯鏈'] },
    { cells: ['<code>scripts/decode_stacktrace.sh</code>', 'vmlinux、原始碼路徑、module 目錄；log 從 stdin', '整段 log 一次解，也反組譯 <code>Code:</code>'] } ] })
.p('<code>Code:</code> 行是出錯指令和它前面四條，括號內是 <code>pc</code> 指的那一條：')
.code({ file: TR, fn: 'void dump_kernel_instr(unsigned long kaddr)', from: 'for (i = -4; i < 1; i++) {', to: 'printk(KERN_EMERG "Code: %s\\n", str);', title: 'dump_kernel_instr()（節錄）', focus: { loop: 'for (i = -4; i < 1; i++) {', paren: 'p += sprintf(p, i == 0 ? "(%08x) " : "%08x ", val);' } })
.p('這五個字是從記憶體<b>當下</b>讀的。它和磁碟上的 <code>vmlinux</code> 不一定一樣：函式入口可能被 ftrace 改過、分支點可能被 static key 改過（第 3 回）。對不起來時，先想到這件事，再懷疑拿錯檔。另外，出錯指令靠近函式開頭時，前面的字可能不是指令：<code>mode=leaf</code> 印出 <code>814e2528 ffff8000 aa1e03e9 d503201f (f9400400)</code>，前兩個字是函式前面那 8 位元組的 <code>ftrace_ops</code> 指標（第 3 回）。')
.p('看下圖：把這五個字排回記憶體位置，<code>+0</code> 是 <code>box_value</code> 的開頭。')
.fig({ type: 'tree', id: 'words', title: 'Code: 的五個字，對回函式的開頭',
  alt: '五個字依序是函式前面 8 個位元組的指標、mov、nop、以及 pc 指的 ldr。前兩個字不是指令',
  width: 390, height: 216, legend: '取自 mode=leaf 的輸出。灰色兩格不是指令，合起來是一個指標 ffff8000814e2528，低 32 位元排在前面。',
  items: { o0: T(41, 18, '−8', { size: 13 }), o1: T(118, 18, '−4', { size: 13 }), o2: T(195, 18, '+0', { size: 13 }), o3: T(272, 18, '+4', { size: 13 }), o4: T(349, 18, '+8', { size: 13 }),
    w0: B(41, 58, 74, 48, '低半', { sub: '814e2528', tone: 'mute' }), w1: B(118, 58, 74, 48, '高半', { sub: 'ffff8000', tone: 'mute' }), w2: B(195, 58, 74, 48, 'mov', { sub: 'aa1e03e9' }), w3: B(272, 58, 74, 48, 'nop', { sub: 'd503201f' }), w4: B(349, 58, 74, 48, 'ldr', { sub: 'f9400400', tone: 'red' }),
    a: B(79, 172, 150, 50, '函式前面', { sub: 'ftrace_ops 的位址' }), b: B(210, 172, 96, 50, '函式入口', { sub: 'box_value' }), c: B(330, 172, 112, 50, 'pc', { sub: '括號裡那個', tone: 'red' }) },
  edges: { a0: { from: 'a', to: 'w0' }, a1: { from: 'a', to: 'w1' }, b2: { from: 'b', to: 'w2' }, c4: { from: 'c', to: 'w4' } }, hot: ['w4', 'c4'] })
.p('<code>pc</code> 是 <code>box_value+0x8</code>，往前四個字就越過了函式開頭。偏移小於 <code>0x10</code> 時都要留意這件事。開頭的 <code>mov</code> 和 <code>nop</code> 是替 ftrace 預留的，第 3 回說明。')
.conclude('回到原始碼需要<b>同一次 build 的除錯資訊</b>。出貨時要把 <code>vmlinux</code> 和 <code>.ko</code> 照版本存起來。',
  { proof: '<code>faddr2line oops.ko box_value+0x8/0x18</code> 回 <code>oops.c:21</code>；<code>decode_stacktrace.sh</code> 把 <code>(f9400400)</code> 解成 <code>ldr x0, [x0, #8]</code>，標為 trapping instruction。', cite: ['scripts/faddr2line', '# Translate stack dump function offsets.'] })

.section('分辨哪一段訊息才是原因', {
  goal: '看到一長串警告時，知道從哪裡讀起。',
  problem: '一次錯誤常帶出一串後續訊息，螢幕上最後出現、最顯眼的那段往往是結果。' })
.p('<code>BUG_ON</code> 測試很清楚：第一段之後，又冒出兩個和你的程式無關的 WARN。原因在殺 task 的路徑。<code>make_task_dead()</code> 是從例外處理<b>中途</b>直接走人，例外入口做過的狀態修改沒有機會復原：')
.code({ file: EX, fn: 'void __noreturn make_task_dead(int signr)', from: 'if (unlikely(irqs_disabled())) {', to: 'preempt_count_set(PREEMPT_ENABLED);', title: 'make_task_dead()（節錄）', focus: { irq: 'pr_info("note: %s[%d] exited with irqs disabled\\n",', pc: 'pr_info("note: %s[%d] exited with preempt_count %d\\n",' } })
.p('它只補救得了中斷旗標和 <code>preempt_count</code>。<code>brk</code> 的入口還呼叫過 <code>ct_nmi_enter()</code>（通知 RCU 這顆 CPU 在工作中），這個沒人配對，之後 CPU 進 idle 就 WARN。被殺的 task <b>手上的鎖和 reference 也不會釋放</b>，之後別人卡住也是同一件事的後果。')
.fig({ type: 'chain', id: 'seq', items: [
    { id: 'q0', fn: 'kernel BUG at oops.c:82!', depth: 0, note: '原因。taint 只有 O', cls: 'hot' },
    { id: 'q1a', fn: 'note: insmod[76] exited with irqs disabled', depth: 0, note: '善後：補救中斷旗標' },
    { id: 'q1', fn: 'note: insmod[76] exited with preempt_count 1', depth: 0, note: '善後：補救 preempt_count' },
    { id: 'q2', fn: 'WARNING: … at __switch_to（Unexpected DAIF value）', depth: 0, note: '結果。taint 已有 D', cls: 'dim' },
    { id: 'q3', fn: 'WARNING: kernel/context_tracking.c', depth: 0, note: '結果。taint 有 D 和 W', cls: 'dim' } ] })
.conclude('<b>永遠從第一段異常讀起</b>。之後的訊息帶 <code>D</code> 或 <code>W</code> taint，可能只是後遺症；修完第一個、重開機、再看。',
  { proof: '<code>mode=bug</code> 的輸出依序是上圖五行；第一段的 <code>Tainted:</code> 只有 <code>O</code>，後兩段多了 <code>D</code>。', cite: [EX, 'pr_info("note: %s[%d] exited with irqs disabled\\n",'] })

.verify('<p>在 <code>B1</code> 上分別跑 <code>apps/ch17-oops</code> 的 <code>warn</code>、<code>null</code>、<code>leaf</code>、<code>bug</code>（完整輸出在 <code>apps/ch17-oops/output-*-b1.txt</code>）：</p>' +
 '<pre>tools/module.sh apps/ch17-oops b1\ntools/vm.sh env MODS=apps/ch17-oops/oops.ko \\\n  TEST=apps/ch17-oops/run.sh \\\n  tools/qemu.sh b1 \\\n  -append "console=ttyAMA0 nokaslr panic=-1 ch17=leaf"</pre>' +
 '<pre>WARNING: oops.c:66 at oops_init+0xdc/0xf98 [oops], CPU#1: insmod/75\nUnable to handle kernel NULL pointer dereference at virtual address 0000000000000008\nInternal error: Oops: 0000000096000006 [#1]  SMP\npc : box_value+0x8/0x18 [oops]\nlr : box_sum+0x18/0x48 [oops]\nkernel BUG at oops.c:82!</pre>' +
 '<p><code>warn</code> 的三次 <code>WARN_ON_ONCE()</code> 只印一次報告，但三次回傳值都是 true。行號和位址會隨你的編譯器而不同。</p>')
.next('oops 是事後的快照。要知道「怎麼走到這裡的」，需要在執行時留下軌跡。下一回看 ftrace 怎麼讓每個函式都可以被追蹤，又不拖慢沒在追蹤的 kernel。')
.emit();
