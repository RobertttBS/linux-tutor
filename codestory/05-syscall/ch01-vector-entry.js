'use strict';
const { P, r, series } = require('./common.js');
const E = 'arch/arm64/kernel/entry.S';
const PT = 'arch/arm64/include/asm/ptrace.h';

P.chapter({ series, n: 1 })

.section('認清 CPU 在 svc 那一刻做了什麼', {
  goal: '分清楚哪些事硬體已經做完，哪些事要 kernel 自己做。',
  problem: '課本寫「trap 進 kernel，保存現場，查表」。要寫得出來，得先知道 CPU 交到 kernel 手上時的狀態：現在用哪個堆疊？user 的 pc 存在哪？中斷開著嗎？暫存器裡是誰的值？' })
.p('arm64 的權限分級叫 <b>Exception Level</b>。user 程式在 EL0，kernel 在 EL1（或 EL2；QEMU 這台機器預設從 EL1 開始）。<code>svc #0</code> 是一條指令，作用是「我要主動引發一次例外」。')
.p('例外發生時，硬體只做少少幾件事：把 user 的 pc 放進系統暫存器 <code>ELR_EL1</code>、把處理器狀態放進 <code>SPSR_EL1</code>、把原因放進 <code>ESR_EL1</code>、升到 EL1、堆疊指標換成 <code>SP_EL1</code>、把中斷遮住，然後跳到固定位置。')
.fig({ type: 'table', id: 'hw', title: 'svc 之後，誰負責什麼', cols: ['事項', '誰做', '存在哪'], rows: [
  { id: 'hw-pc', cells: ['user 的返回位址', '硬體', '<code>ELR_EL1</code>'] },
  { id: 'hw-ps', cells: ['user 的狀態旗標', '硬體', '<code>SPSR_EL1</code>'] },
  { id: 'hw-why', cells: ['例外原因', '硬體', '<code>ESR_EL1</code>'] },
  { id: 'hw-sp', cells: ['換堆疊', '硬體', '改用 <code>SP_EL1</code>；user 的值留在 <code>SP_EL0</code>'] },
  { id: 'hw-gpr', cells: ['x0–x30', '<b>kernel</b>', '此刻仍是 user 的值'], cls: 'hot' } ],
  caption: '最後一列是 kernel 進門後的第一個工作。' })
.p('暫存器裡全是 user 的值，代表 kernel 進門時<b>沒有任何空的暫存器可用</b>。要用任何一個，得先把它存起來。這個限制決定了下面組語的寫法。')
.aside('<p>跟 x86 不同：arm64 不會自動把任何東西推上堆疊。硬體只寫系統暫存器。所以 entry code 要自己用 <code>mrs</code>（讀系統暫存器）把它們搬到堆疊上。</p>', { kind: 'deep' })
.conclude('硬體只記下 pc、狀態、原因，並換了堆疊；31 個通用暫存器要 kernel 自己存。',
  { proof: '向量入口第一條指令：<code>ESR_EL1 = 0x56000000</code>、<code>ELR_EL1 = 0x4155a4</code>、<code>SPSR_EL1 = 0x20000000</code>、PSTATE <code>0x3c5</code>（EL1，DAIF 四個遮罩位全是 1），x0=1、x8=64 仍是 user 的值。' })

.section('讓 CPU 落在對的入口', {
  goal: '不同來源、不同種類的例外，各自落在自己的程式。',
  problem: 'svc、page fault、硬體中斷都會打斷 CPU。來自 user 和來自 kernel 自己，要做的事也不同。如果只有一個入口，第一步就得先分類，但此時沒有空暫存器可以做比較。' })
.p('arm64 讓硬體先分好類。系統暫存器 <code>VBAR_EL1</code> 指向一張<b>向量表</b>，開機時寫一次：')
.code({ file: 'arch/arm64/kernel/head.S', fn: 'SYM_FUNC_START_LOCAL(__primary_switched)', end: 'SYM_FUNC_END(__primary_switched)', from: 'adr_l	x8, vectors', to: 'isb', title: '__primary_switched（節錄）', focus: { a: 'adr_l	x8, vectors', b: 'msr	vbar_el1, x8' } })
.p('表有 16 格。硬體用兩件事挑格子：<b>從哪裡來</b>（4 組）和<b>哪一種</b>（sync、IRQ、FIQ、SError）。')
.code({ file: E, fn: 'SYM_CODE_START(vectors)', end: 'SYM_CODE_END(vectors)', title: 'vectors', focus: {
  k: { has: 'kernel_ventry	1, h, 64, sync', refs: ['g-el1h'] }, u: { has: 'kernel_ventry	0, t, 64, sync', refs: ['g-el0'] } } })
.p('跟課本的向量表不同，每一格放的<b>不是位址，是指令</b>，最多 128 位元組。CPU 直接跳到「表的起點 + 格號 × 0x80」開始執行。')
.fig({ type: 'table', id: 'grp', cols: ['組', '意思', 'svc 走這裡？'], rows: [
  { id: 'g-el1t', cells: ['<code>1, t</code>', '來自 kernel，用的是 SP_EL0', 'kernel 不這樣跑，全部 panic'] },
  { id: 'g-el1h', cells: ['<code>1, h</code>', '來自 kernel，用的是 SP_EL1', '否'] },
  { id: 'g-el0', cells: ['<code>0, t, 64</code>', '來自 64 位元 user', '<b>是</b>，sync 那一格，偏移 <code>0x400</code>'], cls: 'hot' },
  { id: 'g-el32', cells: ['<code>0, t, 32</code>', '來自 32 位元 user', '否'] } ] })
.aside('<p>為什麼 SP_EL0 那一組 kernel 不用卻要填：硬體規定 16 格都存在。kernel 放的是會報告狀況後停下來的處理函式（<code>UNHANDLED</code> 巨集），真的走到表示有嚴重錯誤。</p>', { kind: 'deep' })
.conclude('<b>手法：讓硬體的分派替你做第一層判斷</b>，每個入口的程式碼就能假設自己的來源。',
  { proof: 'GDB 停在 <code>vectors+0x400</code>（第 9 格），<code>VBAR_EL1 == &amp;vectors</code> 為 1。', cite: ['arch/arm64/kernel/entry-common.c', 'UNHANDLED(el1t, 64, sync)'] })

.section('挪出存放現場的空間', {
  goal: '在 kernel stack 上切出一塊放暫存器的地方，同時抓出堆疊溢位。',
  problem: '來自 user 時 kernel stack 是空的，空間一定夠。來自 kernel 時不一定：遞迴太深的話，堆疊可能已經滿了。這時往下寫現場會再 fault，再進同一個入口，永遠出不來。檢查必須在寫任何東西之前，而且沒有空暫存器。' })
.p('每個向量格的內容由 <code>kernel_ventry</code> 這個<b>組語巨集</b>展開。巨集是組譯時的文字代換，不是函式呼叫。先看它切空間和檢查的部分：')
.code({ file: E, fn: '.macro kernel_ventry', end: '.org .Lventry_start\\@ + 128', from: 'sub	sp, sp, #PT_REGS_SIZE', to: 'b	el\\el\\ht\\()_\\regsize\\()_\\label', title: 'kernel_ventry（節錄：切空間與檢查）', focus: {
  sub: { has: 'sub	sp, sp, #PT_REGS_SIZE', refs: ['s-regs'] }, chk: 'tbnz	x0, #THREAD_SHIFT, 0f', go: 'b	el\\el\\ht\\()_\\regsize\\()_\\label' } })
.p('第一行把 <code>sp</code> 往下移一個 <code>pt_regs</code> 的大小。中間三行是一個小把戲：用加減法讓 <code>sp</code> 和 <code>x0</code> 暫時交換角色，才能對 <code>sp</code> 的值測試一個 bit（測 bit 的指令 <code>tbnz</code> 不能直接吃 <code>sp</code>），測完再換回來。沒有用到任何額外的暫存器。')
.p('測的是第 <code>THREAD_SHIFT</code>（14）個 bit。kernel stack 大小 16 KiB，配置時對齊到 32 KiB。所以合法範圍內這個 bit 一定是 0；往下掉出堆疊底端，它就變成 1。')
.fig({ type: 'memory', id: 'st', title: '一條 kernel stack（左邊是低位址）', regions: [
  { id: 's-guard', label: '下面的 16 KiB', sub: 'bit 14 = 1', w: 4, cls: 'bad' },
  { id: 's-free', label: '可用的堆疊', sub: 'bit 14 = 0', w: 6, cls: 'data' },
  { id: 's-regs', label: 'pt_regs', sub: '336 B', w: 2, cls: 'hot' } ],
  ptrs: [ { id: 's-top', label: '堆疊頂端', at: 's-regs:end' }, { id: 's-sp', label: 'sp（sub 之後）', at: 's-regs' } ],
  caption: '寬度不按比例。堆疊往左長。' })
.p('偵測到溢位時，入口改用每顆 CPU 一塊的 <code>overflow_stack</code>，然後走向 panic。救不回原本的執行，但能印出有用的訊息。')
.aside('<p><b>EL0 的入口還多兩件事。</b>第一條指令 <code>b .Lskip_tramp_vectors_cleanup</code> 直接跳過接下來的兩行。那兩行給另一張「跳板」向量表用：開了 KPTI（user 執行時不映射 kernel）的機器先進跳板，換好 page table 才跳進這裡，需要順便還原一個借用的暫存器。這台 cortex-a57 上 <code>VBAR_EL1</code> 直接指向 <code>vectors</code>，走的是跳過的路。另外，入口程式最後的 <code>.org</code> 讓組譯器在超過 128 位元組時報錯。</p>', { kind: 'deep' })
.conclude('<b>手法：用對齊把昂貴的範圍比較變成測一個 bit。</b>',
  { proof: '原始碼註解：對齊到 <code>2 * THREAD_SIZE</code> 就能用 <code>sp &amp; (1 &lt;&lt; THREAD_SHIFT)</code> 偵測溢位。向量入口的 <code>SP_EL1 % 16384 = 0</code>。', cite: ['arch/arm64/include/asm/memory.h', 'By aligning VMAP\'d stacks to 2 * THREAD_SIZE'] })

.section('把 user 的現場一個不少地存下來', {
  goal: '堆疊上有一份完整的 <code>pt_regs</code>，user 的任何暫存器之後都能還原，也能被 C 程式讀寫。',
  problem: '現在有空間了。要存 31 個通用暫存器、user 的 sp、pc、狀態旗標。C 程式之後要用欄位名稱取參數和放回傳值，所以組語寫入的順序必須跟 C 結構完全一致。' })
.p('C 這一側的結構是 <code>pt_regs</code>。前四個成員就是 user 的全部現場：')
.code({ file: PT, fn: 'struct pt_regs {', focus: {
  regs: { has: 'u64 regs[31];', refs: ['r-x'] }, sp: { has: 'u64 sp;', refs: ['r-sp'] }, orig: { has: 'u64 orig_x0;', refs: ['r-orig'] }, no: { has: 's32 syscallno;', refs: ['r-no'] } } })
.p('組語這一側是 <code>kernel_entry</code> 巨集。第一段把通用暫存器成對存進去，<code>stp</code> 一次寫兩個：')
.code({ file: E, fn: '.macro	kernel_entry, el', end: 'x23 - aborted PSTATE', from: 'stp	x0, x1, [sp, #16 * 0]', to: 'msr	sp_el0, tsk', title: 'kernel_entry（節錄：來自 EL0）', skip: [['stp	x4, x5, [sp, #16 * 2]', 'stp	x26, x27, [sp, #16 * 13]']], focus: {
  a: { has: 'stp	x0, x1, [sp, #16 * 0]', refs: ['r-x'] }, clr: 'clear_gp_regs', sp: { has: 'mrs	x21, sp_el0', refs: ['r-sp'] }, cur: 'msr	sp_el0, tsk' } })
.p('存完之後 <code>clear_gp_regs</code> 把 x0–x29 全部寫成 0。user 的值從此只存在記憶體裡的 <code>pt_regs</code>。')
.p(`接著 <code>SP_EL0</code> 有兩個用途輪替。先把它（user 的 sp）讀到 x21，再從 per-CPU 變數 <code>__entry_task</code> 取出目前的 <code>task_struct</code> 寫回 <code>SP_EL0</code>。第 4 章看過的 <code>current</code>，就是讀這個暫存器；每次進 kernel 時放進去一次；在 kernel 裡換任務時，<code>cpu_switch_to</code> 也用 <code>msr sp_el0</code> 換成下一個任務。`)
.p('第二段收硬體留下的 pc 和狀態，並先把 <code>syscallno</code> 設成「不是系統呼叫」：')
.code({ file: E, fn: '.macro	kernel_entry, el', end: 'x23 - aborted PSTATE', from: 'mrs	x22, elr_el1', to: 'str	w21, [sp, #S_SYSCALLNO]', title: 'kernel_entry（節錄：pc、狀態）', skip: [['stp	xzr, xzr, [sp, #S_STACKFRAME]', 'bl	__swpan_entry_el\\el']], focus: {
  e: 'mrs	x22, elr_el1', s: { has: 'stp	lr, x21, [sp, #S_LR]', refs: ['r-sp'] }, pc: { has: 'stp	x22, x23, [sp, #S_PC]', refs: ['r-pc'] }, no: { has: 'str	w21, [sp, #S_SYSCALLNO]', refs: ['r-no'] } } })
.fig({ type: 'struct', id: 'pr', name: 'pt_regs（write(1, buf, n) 進來時）', fields: [
  { id: 'r-x', name: 'regs[0..30]', val: 'x0=1（fd）… x8=64', note: 'user 的通用暫存器', cls: 'data' },
  { id: 'r-sp', name: 'sp', val: 'user 的堆疊', note: '從 SP_EL0 搬來' },
  { id: 'r-pc', name: 'pc, pstate', val: '0x4155a4、0x20000000', note: '從 ELR_EL1、SPSR_EL1 搬來' },
  { id: 'r-orig', name: 'orig_x0', val: '（下一回填）', note: 'x0 之後會被回傳值蓋掉，另存一份', cls: 'meta' },
  { id: 'r-no', name: 'syscallno', val: '-1', note: '確定是系統呼叫才改', cls: 'meta' },
  { gap: 'stackframe 等欄位；總共 336 位元組' } ] })
.p('最後 <code>entry_handler</code> 巨集把三件事串起來：存現場、<code>x0 = sp</code>（於是 C 函式的第一個參數就是 <code>pt_regs</code> 指標）、呼叫 C。')
.code({ file: E, fn: '.macro entry_handler el:req', end: 'SYM_CODE_END(el\\el\\ht\\()_\\regsize\\()_\\label)', title: 'entry_handler', focus: { k: 'kernel_entry \\el, \\regsize', a: 'mov	x0, sp', c: 'bl	el\\el\\ht\\()_\\regsize\\()_\\label\\()_handler', ret: 'b	ret_to_user' } })
.aside('<p><b>改這段程式要守的規則。</b>(1) <code>pt_regs</code> 的大小必須是 16 的倍數，因為 AArch64 要求 <code>sp</code> 以 16 對齊；原始碼用 <code>static_assert</code> 擋住。(2) <code>user_pt_regs</code> 那一段是 ptrace 和訊號的 user ABI，不能改順序。(3) 組語用的偏移（<code>S_PC</code> 這類）由 <code>asm-offsets.c</code> 從 C 結構產生，不手寫數字。(4) <code>kernel_entry</code> 裡還有 SSBD、指標驗證金鑰、MTE 的處理，大多用 <code>alternative</code>：開機時依 CPU 能力把指令改寫或填成 <code>nop</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：組語和 C 用同一個結構溝通</b>，之後的 C 程式不需要知道任何暫存器指令。',
  { proof: 'GDB 在 <code>el0t_64_sync_handler</code>：堆疊頂端 − <code>regs</code> = 336 = <code>sizeof(struct pt_regs)</code>，<code>regs-&gt;sp</code> 等於進門時的 <code>SP_EL0</code>，<code>syscallno = -1</code>，<code>SP_EL0</code> 讀出的 task 名稱是 <code>uname</code>。' })

.verify('<p>QEMU 開 <code>B1</code>，跑 <code>verify/run.sh ch05-entry-b1</code>。它停在第一個 <code>x8 == 64</code>（write）的向量入口，再停在 C 函式：</p><pre>ch05 vector entry: VBAR_EL1==vectors 1, offset 0x400\nch05 ESR_EL1=0x56000000 EC=0x15  ELR_EL1=0x4155a4  SPSR_EL1=0x20000000\nch05 PSTATE now=0x3c5 (DAIF=0x3c0 EL=1)\nch05 SP_EL1 % 16384 = 0, x0=1 x8=64\nch05 in C: SP_EL0 is current comm=uname, task stack top == SP at vector 1\nch05 pt_regs: sizeof=336, stack top - regs = 336\nch05 regs-&gt;sp == user sp 1, regs-&gt;pc == 0x4155a4, regs-&gt;pstate=0x20000000\nch05 regs[0]=1 regs[8]=64 orig_x0=1 syscallno=-1</pre><p>對照總目標：堆疊是這個 task 自己的 kernel stack（第 5 行），<code>pt_regs</code> 在最頂端（第 6 行），內容和 user 一致（第 7、8 行）。注意 <code>orig_x0=1</code> 不是這次寫的：<code>kernel_entry</code> 不碰這個欄位，讀到的是舊內容，下一回 C 程式才寫入。</p>')
.next('現場存好了，CPU 在 C 函式裡。但它還不知道自己為什麼進來，中斷也還關著。下一回從 <code>ESR_EL1</code> 開始，走到 <code>write</code> 那一個函式。')
.emit();
