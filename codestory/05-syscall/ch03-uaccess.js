'use strict';
const { P, r, series } = require('./common.js');
const UA = 'include/linux/uaccess.h';
const AU = 'arch/arm64/include/asm/uaccess.h';
const CFU = 'arch/arm64/lib/copy_from_user.S';
const FAULT = 'arch/arm64/mm/fault.c';

P.chapter({ series, n: 3 })
.recall('上回看到：號碼查表，<code>SYSCALL_DEFINE</code> 把 <code>pt_regs</code> 轉成有型別的參數，最後進到 <code>ksys_write(fd, buf, count)</code>。<code>buf</code> 是 user 給的一個數字，kernel 還沒檢查過它。')

.section('擋掉指向 kernel 的指標', {
  goal: 'user 給的緩衝區只要碰到 user 位址範圍之外，在任何存取之前就回 -EFAULT。',
  problem: 'kernel 的 page table 在 kernel 裡是有效的。如果 <code>buf</code> 填一個 kernel 位址，直接照讀就把 kernel 記憶體寫進 user 的檔案；<code>read()</code> 方向更糟，user 能覆寫 kernel。' })
.p('<code>write</code> 的路上，<code>vfs_write()</code> 在呼叫任何檔案的實作之前就先檢查：')
.code({ file: 'fs/read_write.c', fn: 'ssize_t vfs_write(struct file *file, const char __user *buf, size_t count, loff_t *pos)', to: 'ret = rw_verify_area(WRITE, file, pos, count);', title: 'vfs_write()（節錄：開頭的檢查）', focus: {
  ok: 'if (unlikely(!access_ok(buf, count)))' } })
.p('<code>access_ok()</code> 只做範圍運算，不碰記憶體，也不管那裡有沒有映射：')
.code({ file: 'include/asm-generic/access_ok.h', fn: 'static inline int __access_ok(const void __user *ptr, unsigned long size)', focus: {
  lim: 'unsigned long limit = TASK_SIZE_MAX;', chk: 'return (size <= limit) && (addr <= (limit - size));' } })
.p('寫法是 <code>addr &lt;= limit - size</code>，不是 <code>addr + size &lt;= limit</code>。後者相加會溢位繞回小數字，通過檢查。先用 <code>size &lt;= limit</code> 保證減法不會變負。')
.fig({ type: 'memory', id: 'as', title: '位址空間（不按比例）', regions: [
  { id: 'a-user', label: 'user', sub: '上限 2^52（檢查用）', w: 6, cls: 'ok' },
  { id: 'a-hole', label: '不能用的空洞', w: 3, cls: 'dim' },
  { id: 'a-kern', label: 'kernel', sub: '0xffff…', w: 4, cls: 'bad' } ],
  ptrs: [ { id: 'a-lim', label: 'TASK_SIZE_MAX', at: 'a-hole' } ],
  caption: 'access_ok 只接受整段落在左邊的緩衝區。檢查用的上限 TASK_SIZE_MAX 由 CONFIG_ARM64_VA_BITS（B1 是 52）決定。本機 cortex-a57 實際的 user 位址空間是 48-bit（TCR_EL1.T0SZ=16）；48 到 52 bit 之間的指標通過檢查，之後在存取時 fault。' })
.p('範圍檢查還不夠：CPU 可能在比較完成前就推測執行下去。arm64 在進複製常式前再把指標的 bit 55 清掉，kernel 位址的那一段就不可能被指到：')
.code({ file: AU, fn: 'static inline void __user *__uaccess_mask_ptr(const void __user *ptr)', focus: { bic: '"	bic	%0, %1, %2\\n"', b: '"i" (BIT(55))' } })
.aside('<p>arm64 的 <code>access_ok()</code> 多做一件事：開了 tagged address ABI 的 task，指標最高位元組可以帶標籤，檢查前先去掉。<code>TASK_SIZE_MAX</code> 是 <code>1 &lt;&lt; VA_BITS</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：檢查範圍時用減法，避免溢位；對推測執行另外用遮罩處理。</b>',
  { proof: 'lab 實測：<code>write(/dev/null, 0xffff800080010000, 100)</code> 回 <code>-1 Bad address</code>，即使 <code>/dev/null</code> 根本不會讀它。', cite: ['arch/arm64/include/asm/uaccess.h', 'Sanitize a uaccess pointer such that it cannot reach any kernel address.'] })

.section('把複製寫成只能碰 user 的指令', {
  goal: '真正讀 user 記憶體時，即使前面的檢查漏了，硬體也用 user 的權限擋。',
  problem: 'EL1 的一般 <code>ldr</code> 用 kernel 權限，什麼都能讀。檢查和存取是分開的兩段程式，中間有任何疏漏，錯誤就沒有第二道防線。' })
.p('各子系統用 <code>copy_from_user()</code> 這一族。它的通用本體如下：')
.code({ file: UA, fn: '_inline_copy_from_user(void *to, const void __user *from, unsigned long n)', focus: {
  mf: 'might_fault();', ok: 'if (!access_ok(from, n))', bar: 'barrier_nospec();', cp: 'res = raw_copy_from_user(to, from, n);', z: 'memset(to + (n - res), 0, res);' } })
.p('回傳值是<b>沒複製成功的位元組數</b>，不是錯誤碼。0 代表全部成功。失敗時把目的緩衝區剩下的部分補 0，避免呼叫者誤用 kernel stack 上的舊資料。')
.p('arm64 的 <code>raw_copy_from_user()</code> 遮罩指標後呼叫組語 <code>__arch_copy_from_user</code>。組語裡每一條「讀 user」的指令是 <code>ldtr</code> 系列：')
.code({ file: CFU, fn: '.macro ldrb1 reg, ptr, val', end: '.macro ldrh1 reg, ptr, val', title: 'copy_from_user.S：讀用 ldtrb，寫用 strb', focus: { r: 'user_ldst 9998f, ldtrb, \\reg, \\ptr, \\val', w: 'strb \\reg, [\\ptr], \\val' } })
.p('<code>ldtr</code> 是「unprivileged load」：在 EL1 執行，但用 EL0 的權限檢查 page table。讀 user 位址成功，讀只有 kernel 能讀的位址會 fault。寫 kernel 緩衝區的那一側仍是一般 <code>strb</code>。')
.p('另一道防線叫 <b>PAN</b>（Privileged Access Never）：CPU 有這個功能時，<code>PSTATE.PAN=1</code> 讓 EL1 的一般 load/store 碰 user 頁面就 fault，只有 <code>ldtr</code>/<code>sttr</code> 例外。於是「忘了用 <code>copy_from_user()</code>、直接解參考」的 bug 會當場爆出來。')
.p('下表比較這三種讀法。看每一列碰得到哪一種頁：')
.fig({ type: 'table', id: 'perm', title: '同樣在 kernel 裡執行，碰得到的頁不同', cols: ['讀取指令', 'user 頁', '只有 kernel 能讀的頁'], rows: [
  { cells: ['一般 <code>ldr</code>，沒有 PAN', '成功', '成功'], cls: 'bad' },
  { cells: ['一般 <code>ldr</code>，<code>PAN=1</code>', 'fault', '成功'] },
  { cells: ['<code>ldtr</code>', '成功', 'fault'], cls: 'ok' } ],
  caption: '假設頁已經映射，而且可讀。寫入的 str、sttr 同理。紅色那列什麼都碰得到，最危險；綠色是 copy_from_user() 用的。' })
.p('所以 <code>copy_from_user()</code> 讀 user 那一側用 <code>ldtr</code>：三種裡只有它碰得到 user 頁，又碰不到 kernel 的頁。')
.p('要注意你跑在哪顆 CPU 上。cortex-a57 是 ARMv8.0，<b>沒有 PAN</b>；<code>B1</code> 也沒開軟體模擬版（<code>CONFIG_ARM64_SW_TTBR0_PAN</code>）。同一個 kernel 用 <code>-cpu max</code> 開機，系統呼叫裡量到 <code>PSTATE.PAN = 1</code>。')
.aside('<p>課本常說「<code>copy_from_user</code> 先關掉 PAN、用一般指令複製、再打開」。arm64 的 <code>copy_from_user</code> 不是這樣：它用非特權指令，PAN 一直開著。<code>uaccess_ttbr0_enable()</code> 只在軟體 PAN 模式下有作用。</p><p>CPU 支援 <code>FEAT_MOPS</code> 時，開機把開頭的分支改寫掉，整段複製用 <code>cpyfprt</code> 系列指令完成，名字裡的 <code>rt</code> 一樣表示讀端用非特權權限。<code>-cpu max</code> 量到的就是它。</p>', { kind: 'deep' })
.conclude('複製常式本身只有 user 權限，檢查漏掉時硬體仍然擋得住。',
  { proof: '<code>B1</code> 上 fault 的那條指令反組譯是 <code>ldtr w3, [x1]</code>（<code>__arch_copy_from_user+220</code>）。' })

.section('讓 fault 變成一個回傳值', {
  goal: '讀到沒映射的位址時，kernel 跳到修復碼，而不是 oops。',
  problem: '<code>access_ok</code> 通過只代表位址在 user 範圍。那裡可能沒映射。查 page table 再讀也不行：另一個 thread 可以在兩步之間 <code>munmap</code>。唯一可靠的做法是直接讀，讓它 fault，再處理。' })
.p('組語巨集 <code>user_ldst</code> 在產生讀取指令的同時，往一個叫 <code>__ex_table</code> 的區段寫一筆記錄：')
.code({ file: 'arch/arm64/include/asm/asm-uaccess.h', fn: '.macro user_ldst l, inst, reg, addr, post_inc', end: '_asm_extable_uaccess	8888b, \\l;', focus: {
  i: { has: '8888:		\\inst		\\reg, [\\addr];', refs: ['fix-ins'] }, t: { has: '_asm_extable_uaccess	8888b, \\l;', refs: ['fix-key', 'fix-val'] } } })
.p(`每筆有「哪一條指令」、「fault 了跳到哪裡」，再加 <code>type</code> 和 <code>data</code>。<code>type</code> 決定用哪個 handler，<code>data</code> 是給 handler 的參數，例如哪個暫存器放錯誤碼。${r('fix-ins', '指令本身')}沒有多任何成本，沒 fault 時表完全用不到。`)
.p('fault 發生在 EL1，走向量表的 <code>1, h</code> 那一組，一路到缺頁 handler。handler 先照正常缺頁處理：找得到 VMA 就配頁、重做 <code>ldtr</code>。<b>user 緩衝區還沒配頁是正常情況，不是錯誤。</b>只有真的修不好才走到這裡：')
.code({ file: FAULT, fn: 'static void __do_kernel_fault(unsigned long addr, unsigned long esr,', from: 'const char *msg;', to: 'if (is_spurious_el1_translation_fault(addr, esr, regs)) {', title: '__do_kernel_fault()（節錄：第一件事）', focus: {
  fx: { has: 'if (!is_el1_instruction_abort(esr) && fixup_exception(regs, esr))', refs: ['fix-key'] } } })
.code({ file: 'arch/arm64/mm/extable.c', fn: 'static bool ex_handler_uaccess_err_zero(const struct exception_table_entry *ex,', focus: {
  pc: { has: 'regs->pc = get_ex_fixup(ex);', refs: ['fix-pc'] } } })
.p('<code>fixup_exception()</code> 用 fault 時的 pc 查表。查到就依 <code>type</code> 選 handler，改寫存下來的 <code>pt_regs-&gt;pc</code>。上面的是 <code>ldtr</code> 路徑用的 <code>EX_TYPE_UACCESS_ERR_ZERO</code>；MOPS 的複製指令用 <code>EX_TYPE_UACCESS_CPY</code>，走 <code>ex_handler_uaccess_cpy()</code>。兩者都是<b>改 pc</b>。例外返回時 CPU 從修復碼繼續。這跟第 1 回是同一個結構：改 <code>pt_regs</code> 就改了返回後的世界。')
.p('下圖用本回最後的實驗當例子。看「存的 pc」什麼時候改變：')
.fig({ type: 'anim', id: 'fix',
  title: '改掉存下來的 pc，就換了返回的地方',
  alt: '複製常式在 +220 fault，kernel 用存下來的 pc 查例外表，把它改成 +544，例外返回後 CPU 從修復碼繼續',
  width: 390, height: 336,
  legend: '複製 6 個位元組，user 位址是 0x10。「存的 pc」在這次 fault 新存的 pt_regs 裡，不是 svc 進來時存的那一份。例外表只畫一筆，省略 type 和 data。修復碼中間還會再試讀一次，圖中省略（見圖後的進階）。',
  code: { cite: 'arch/arm64/mm/extable.c', lines: [
    'ex = search_exception_tables(instruction_pointer(regs));',
    'regs->pc = get_ex_fixup(ex);' ] },
  items: {
    tab: { shape: 'box', x: 304, y: 265, w: 148, h: 130, tone: 'plain' },
    ct: { shape: 'text', x: 112, y: 18, label: '複製常式', size: 14 },
    ht: { shape: 'text', x: 304, y: 18, label: '例外處理', size: 14 },
    tt: { shape: 'text', x: 304, y: 216, label: '例外表的一筆', size: 14 },
    ins: { shape: 'box', x: 112, y: 140, w: 116, h: 54, label: '+220 ldtr', sub: '讀 user 0x10', tone: 'accent' },
    to: { shape: 'box', x: 112, y: 232, w: 116, h: 54, label: '+544', sub: '修復碼', tone: 'plain' },
    h: { shape: 'box', x: 304, y: 66, w: 124, h: 50, label: 'fault 處理', sub: '還沒開始', tone: 'plain' },
    pc: { shape: 'box', x: 304, y: 140, w: 124, h: 54, label: '存的 pc', sub: '還沒存', tone: 'mute' },
    key: { shape: 'box', x: 304, y: 252, w: 128, h: 32, label: '指令 +220' },
    val: { shape: 'box', x: 304, y: 306, w: 128, h: 32, label: '跳到 +544' },
    cpu: { shape: 'box', x: 25, y: 140, w: 40, h: 28, label: 'CPU', tone: 'black' } },
  edges: {
    'pc-ins': { from: 'pc', to: 'ins', label: '返回' },
    'pc-to': { from: 'pc', to: 'to', label: '返回' },
    'key-val': { from: 'key', to: 'val' } },
  hidden: ['pc-ins', 'pc-to'],
  steps: [
    { say: 'CPU 執行 +220 的 ldtr，要讀 user 位址 0x10。那裡沒有映射，引發 fault。', hot: ['ins'] },
    { say: 'CPU 進入例外，把當時的 pc（+220）存起來。照這個值返回，會重做同一條 ldtr。',
      set: { cpu: { x: 210, y: 66 }, pc: { sub: '+220', tone: 'warn' }, h: { sub: '執行中' } }, show: ['pc-ins'], hot: ['pc'] },
    { say: '先照一般缺頁找 VMA。找得到就配頁，再返回 +220 重做。這次找不到，沒有頁可以配。',
      set: { h: { sub: '找不到 VMA', tone: 'red' } }, hot: ['h'] },
    { say: '改用存的 pc（+220）查例外表。查到一筆：這條指令 fault 了，就跳到 +544。', line: 0,
      set: { key: { tone: 'warn' } }, hot: ['key'] },
    { say: '把存的 pc 從 +220 改成 +544。返回的地方跟著換了。', line: 1,
      set: { pc: { sub: '+544', tone: 'ok' } }, hide: ['pc-ins'], show: ['pc-to'], hot: ['pc'] },
    { say: '例外返回。CPU 照存的 pc 走，從 +544 的修復碼繼續，沒有 oops。',
      set: { cpu: { x: 25, y: 232 }, to: { tone: 'ok' } }, hot: ['to'] },
    { say: '修復碼用 x0 回傳還沒複製的長度：6。上層看到不是 0，最後 write 回 -EFAULT。',
      set: { to: { sub: '回傳 x0 = 6' } }, hot: ['to'] } ] })
.p('fault 處理從頭到尾沒有跳到修復碼，它只改了存下來的 pc，跳過去的是例外返回。')
.p('修復碼在複製常式最後面。它算出還剩多少沒複製，用 <code>x0</code> 回傳。')
.aside('<p>放棄之前，修復碼會再試一次。<code>+544</code> 是標籤 <code>9997</code>：如果一個位元組都還沒寫進目的緩衝區，就先用 <code>ldtrb</code> 從開頭試讀 1 個位元組。這條指令也登記在例外表裡。它也 fault 的話，同樣的機制把 pc 帶到 <code>+560</code>（標籤 <code>9998</code>），那裡才算剩下的長度。</p><pre>9997:	cmp	dst, dstin\n	b.ne	9998f\n	// Before being absolutely sure we couldn\'t copy anything, try harder\nUSER(9998f, ldtrb tmp1w, [srcin])\n	strb	tmp1w, [dst], #1\n9998:	sub	x0, end, dst			// bytes not copied\n	ret</pre><p>出處：<code>arch/arm64/lib/copy_from_user.S</code>，<code>__arch_copy_from_user</code> 結尾。</p>', { kind: 'deep', title: '進階（可跳過）：放棄之前再試讀 1 個位元組' })
.conclude('<b>手法：不事先檢查會不會 fault，改成登記「fault 了去哪」。</b>正常路徑零成本，也沒有檢查與使用之間的空窗。',
  { proof: 'GDB 把 <code>buf</code> 改成 <code>0x10</code>：<code>ESR=0x96000006</code>（EC <code>0x25</code>，kernel 自己的 data abort；translation fault level 2），<code>fixup_exception</code> 把 pc 從 <code>+220</code> 改到 <code>+544</code>，<code>write</code> 回 <code>-14</code>（<code>-EFAULT</code>）。' })

.section('讓沒登記的存取照樣爆炸', {
  goal: '修復只給宣告過要碰 user 的指令；其他 kernel 程式誤碰 user 或壞指標，仍然立刻 oops。',
  problem: '如果任何 kernel fault 都能默默跳過，bug 就藏起來了。缺頁 handler 還可能去睡著等 lock；一個本來就有 bug 的位置若持著同一個 lock，會直接死結。' })
.p('PAN 之類的權限 fault 進到 <code>do_page_fault()</code> 時，先問這條指令有沒有資格碰 user：')
.code({ file: FAULT, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'if (is_ttbr0_addr(addr) && is_el1_permission_fault(addr, esr, regs)) {', to: '"access to user memory outside uaccess routines",', title: 'do_page_fault()（節錄）', focus: {
  a: 'if (!insn_may_access_user(regs->pc, esr))' } })
.p('另一處在拿 <code>mmap_lock</code> 時。拿不到鎖、fault 又來自 kernel、pc 不在例外表裡，就不等了：')
.code({ file: 'mm/mmap_lock.c', fn: 'static inline bool get_mmap_lock_carefully(struct mm_struct *mm, struct pt_regs *regs)', focus: { t: 'if (likely(mmap_read_trylock(mm)))', ex: 'if (!search_exception_tables(ip))' } })
.fig({ type: 'table', id: 'out', cols: ['kernel 裡的 fault', '例外表有這條指令？', '結果'], rows: [
  { cells: ['user 位址，VMA 存在', '有', '正常配頁，重做指令'], cls: 'ok' },
  { cells: ['user 位址，沒有 VMA', '有', '跳修復碼，回 <code>-EFAULT</code>'], cls: 'ok' },
  { cells: ['直接解參考 user 指標', '沒有', '有 PAN：oops。沒有 PAN：頁已映射，或在 VMA 內還沒配頁但拿得到 <code>mmap_read_trylock</code>，都<b>默默成功</b>'], cls: 'bad' },
  { cells: ['NULL 或野指標', '沒有', 'oops'], cls: 'bad' } ] })
.p('第三列是 review 時要抓的 bug。在沒有 PAN 的機器上它看起來能動。靜態檢查靠 sparse 的 <code>__user</code> 標記。')
.aside('<p><b>寫 driver 碰 user 記憶體的規則。</b></p><ul><li>只能用 <code>copy_from_user()</code>、<code>get_user()</code> 這一族，並檢查回傳值；非 0 就回 <code>-EFAULT</code>。</li><li>它們可能睡覺（等缺頁讀磁碟）。不能持 spinlock、不能在中斷裡呼叫。開 <code>CONFIG_DEBUG_ATOMIC_SLEEP</code> 時 <code>might_fault()</code> 會警告。</li><li>同一份 user 資料只複製一次，之後用 kernel 裡那一份。讀兩次（double fetch）時，另一個 thread 能在中間改掉長度欄位。</li><li>用 <code>_from_user</code> 前面帶兩個底線的版本，代表你保證已經做過 <code>access_ok()</code>。</li></ul>', { kind: 'warn' })
.conclude('<b>手法：讓容錯是「逐條指令選擇加入」的</b>，其他地方維持快速失敗。',
  { proof: '原始碼：不在例外表的指令碰 user 頁面，走 <code>die_kernel_fault()</code>。' , cite: ['arch/arm64/mm/fault.c', '"access to user memory outside uaccess routines",'] })

.verify('<p><code>verify/run.sh ch05-uaccess-b1</code> 停在 <code>init</code> script 的一次 <code>write</code>，用 GDB 把 <code>regs-&gt;regs[1]</code>（<code>buf</code>）改成 <code>0x10</code>：</p><pre>ch05 write(fd=1, buf, len=6) from comm=uname\nch05 TCR_EL1.T0SZ=16\nch05 fault FAR_EL1=0x10 ESR=0x96000006 EC=0x25 FSC=0x6\nch05 faulting insn at(void *) 0xffff80008143215c &lt;__arch_copy_from_user+220&gt;\nch05 opcode is ldtr (0xb8400823): 1\nch05 pc rewritten to(void *) 0xffff8000814322a0 &lt;__arch_copy_from_user+544&gt;\nch05 at eret: x0=-14 ELR_EL1=0x4155a4 SPSR_EL1=0x20000000</pre><p><code>ch05-pan-b1</code>（<code>-cpu max</code>）同樣的實驗：</p><pre>ch05 -cpu max: PSTATE.PAN in syscall = 1\nch05 -cpu max: faulting opcode=0x19012446 ESR=0x96000006 saved PAN=1</pre><p>這顆 CPU 上 fault 的指令不是 <code>ldtr</code>，是 MOPS 的 <code>cpyfprt</code>。對照總目標：兩顆 CPU 上壞指標都只換來一個錯誤碼，process 回到 user 繼續跑。</p>')
.next('<code>ksys_write</code> 回傳了結果，它被放進 <code>regs[0]</code>。但 CPU 還不能直接 <code>eret</code>：期間可能有訊號到了、該讓出 CPU 了。下一回看回家路上的待辦。')
.emit();
