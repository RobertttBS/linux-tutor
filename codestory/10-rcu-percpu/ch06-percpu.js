'use strict';
const { P, series, r, PCPU, ENTRY } = require('./common.js');
const DEFS = 'include/linux/percpu-defs.h';
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });

P.chapter({ series, n: 6 })
.recall('上回說到：SRCU 的讀端能便宜，是因為每顆 CPU 只寫自己的計數器。第 3 回的 <code>rcu_data</code> 也是每顆一份。這個手法叫 per-CPU 變數。')
.section('每顆 CPU 拿到同一個變數的自己那一份', {
  goal: '一行宣告，在 N 顆 CPU 上得到 N 份互不相干的儲存位置。',
  problem: '常見的寫法是 <code>int count[NR_CPUS]</code>。相鄰元素落在同一條 cache line，每顆 CPU 寫自己的那格，仍然把整行搶來搶去（false sharing）。要讓不同 CPU 的資料在不同的記憶體區塊。' })
.p('<code>DEFINE_PER_CPU(type, name)</code> 把變數放進一個特別的 linker section。開機時 <code>setup_per_cpu_areas()</code> 把整個 section <b>複製給每顆 CPU 一份</b>，記下每份跟原版的距離：', { cite: [DEFS, '#define DEFINE_PER_CPU(type, name)'] })
.code({ file: 'mm/arch_numa.c', fn: 'void __init setup_per_cpu_areas(void)', from: 'rc = pcpu_embed_first_chunk(PERCPU_MODULE_RESERVE,', to: '__per_cpu_offset[cpu] = delta + pcpu_unit_offsets[cpu];', skip: [['#ifdef CONFIG_NEED_PER_CPU_PAGE_FIRST_CHUNK', 'panic("Failed to initialize percpu areas (err=%d).", rc);', 184]], title: 'setup_per_cpu_areas()（arm64 用的版本，節錄）', focus: { c: 'rc = pcpu_embed_first_chunk(PERCPU_MODULE_RESERVE,', o: { has: '__per_cpu_offset[cpu] = delta + pcpu_unit_offsets[cpu];', refs: ['pa-o0', 'pa-o1'] } } })
.p('所以「我的那一份」等於「變數的位址加上本 CPU 的 offset」。arm64 把 offset 放在系統暫存器 <code>tpidr_el1</code>（VHE 時是 <code>tpidr_el2</code>），一個 <code>mrs</code> 就拿到，不用讀記憶體。', { cite: [PCPU, '__KERN_ASM_CPU_OFFSET("%0")'] })
.p('看同一個變數位址怎麼分到兩份。數字是第 2 節實驗用的計數器 <code>cnt_op</code>：')
.fig({ type: 'tree', id: 'pa', title: '同一個變數位址，加不同的 offset，到不同的那一份', alt: 'cnt_op 的變數位址加上 CPU0 的 offset 得到 CPU0 那份，加上 CPU1 的 offset 得到 CPU1 那份',
  width: 390, height: 306, legend: '位址只列末 8 位，每次開機不同。變數位址是用實測的位址減 offset 算出來的。',
  items: { v: B(195, 34, 210, 52, 'cnt_op 的變數位址', { sub: '…827985d8' }),
    o0: B(98, 160, 160, 52, 'CPU0 的 offset', { sub: '…bd614000', tone: 'accent' }), o1: B(292, 160, 160, 52, 'CPU1 的 offset', { sub: '…bd638000', tone: 'accent' }),
    c0: B(98, 272, 160, 52, 'CPU0 那份', { sub: '…3fdac5d8', tone: 'ok' }), c1: B(292, 272, 160, 52, 'CPU1 那份', { sub: '…3fdd05d8', tone: 'ok' }) },
  edges: { a0: { from: 'v', to: 'o0', label: '加上' }, a1: { from: 'v', to: 'o1', label: '加上' }, e0: { from: 'o0', to: 'c0', label: '得到' }, e1: { from: 'o1', to: 'c1', label: '得到' } }, hot: ['o0', 'o1'],
  caption: '兩份相差 0x24000 = 147456 位元組，剛好等於兩個 offset 的差。' })
.p('程式裡只有一個變數位址，換 CPU 只要換 offset。')
.p('module 裡的 <code>DEFINE_PER_CPU</code> 用第一塊區域裡預留的空間；執行期用 <code>alloc_percpu()</code> 配置的，走同一套「基底加 offset」。讀別顆 CPU 的那份用 <code>per_cpu_ptr(&amp;var, cpu)</code>，彙總統計就是迴圈加起來。', { cite: ['include/linux/percpu.h', '#define alloc_percpu(type)'] })
.code({ file: DEFS, fn: '#define per_cpu_ptr(ptr, cpu)', near: 232, end: 'SHIFT_PERCPU_PTR((ptr), per_cpu_offset((cpu)));', focus: { s: 'SHIFT_PERCPU_PTR((ptr), per_cpu_offset((cpu)));' }, title: 'per_cpu_ptr()（節錄）' })
.conclude('<b>手法：同一份版面複製 N 份，用一個 offset 暫存器切換</b>。', { proof: '<code>mode=percpu</code>：兩顆 CPU 的 offset 是 <code>ffff7fffbd614000</code> 與 <code>ffff7fffbd638000</code>，各自的計數加起來才是總數。' })

.section('更新自己那份時一次到位', {
  goal: '加一這種操作不會被搶佔、中斷或搬移拆開。',
  problem: '「自己那份」也有人打架。C 的 <code>v++</code> 是讀、加、寫三步。中間被中斷，中斷處理常式也加了一次，回來寫回舊值加一，一次更新就丟了。被搶佔換另一個 task 也一樣。' })
.p('<code>this_cpu_*</code> 系列保證整個操作對本 CPU 是不可分割的：')
.fig({ type: 'table', id: 'ops', title: '三個層級', cols: ['寫法', '保護', '用在'], rows: [
  { id: 'o-this', cells: ['<code>this_cpu_inc(x)</code>', '自己處理搶佔與中斷', '一般情況'] },
  { id: 'o-under', cells: ['<code>__this_cpu_inc(x)</code>', '呼叫者保證；開 <code>DEBUG_PREEMPT</code> 時檢查', '已經關搶佔或關中斷的區段'] },
  { id: 'o-raw', cells: ['<code>raw_cpu_inc(x)</code>', '沒有，也不檢查', '能容忍不精確的地方'] } ] })
.code({ file: DEFS, fn: '#define __this_cpu_add(pcp, val)', end: 'raw_cpu_add(pcp, val);', focus: { chk: { has: '__this_cpu_preempt_check("add");', refs: ['o-under'] }, raw: { has: 'raw_cpu_add(pcp, val);', refs: ['o-raw'] } }, title: '__this_cpu_add()（節錄）' })
.p('實驗用 4 個 kthread 跑在 2 顆 CPU 上，各做 100000 次。一邊用 <code>this_cpu_inc()</code>，一邊拆成 <code>this_cpu_read()</code>、<code>udelay(1)</code>、<code>this_cpu_write()</code>。<code>udelay</code> 只是把窗口放大：')
.fig({ type: 'table', id: 'res', cols: ['寫法', '應得', '實得'], rows: [
  { cells: ['<code>this_cpu_inc</code>', '400000', '400000'], cls: 'ok' }, { cells: ['read、加、write', '400000', '201163'], cls: 'bad' } ] })
.p('每個單獨的 <code>this_cpu_read</code>、<code>this_cpu_write</code> 都是安全的。<b>兩個安全的操作接起來並不安全。</b>需要多步時，用 <code>preempt_disable()</code>（中斷也會碰就用 <code>local_irq_save()</code>）或 <code>local_lock</code> 包起來。')
.aside('<p><code>this_cpu_*</code> 只跟本 CPU 上的自己人協調，不是跨 CPU 的 atomic 操作。別的 CPU 用 <code>per_cpu_ptr()</code> 寫你的那份，就可能打架。文件的說法是 remote write 強烈不建議；需要時用 IPI 叫那顆 CPU 自己改。</p>', { kind: 'warn', title: '不要寫別人的那份' })
.conclude('<b>手法：資料只由擁有它的 CPU 寫，於是不需要跨 CPU 的鎖</b>，只要擋住本 CPU 上的重入。', { proof: '<code>mode=percpu</code>：<code>expected=400000 this_cpu_inc=400000 read+write=201163</code>（後者每次不同）。', cite: ['Documentation/core-api/this_cpu_ops.rst', 'Remote write accesses to percpu data structures are highly discouraged'] })

.section('算完位址後搬家也寫對地方', {
  goal: '不關搶佔，也不會寫到前一顆 CPU 的那份。',
  problem: '一個 <code>this_cpu_add</code> 在 arm64 要三步：讀 <code>tpidr_el1</code>、加上變數位址、對結果做原子加。第二步之後被搶佔、在別顆 CPU 醒來，暫存器裡還是<b>舊 CPU 的位址</b>。用 <code>preempt_disable()</code> 包起來可以解決，但熱路徑要多付一進一出的成本。' })
.p('7.4 的做法是 <b>PCPU GPR critical section</b>：進去前用一個 16 bit 的欄位記下「哪三個暫存器分別放原始指標、offset、位址」，出來清成 0。中間被打斷，由返回路徑修正。')
.p('這裡的「臨界區」跟前五回的讀端臨界區不同：它<b>不擋搶佔</b>。那個欄位像一張紙條，只表示「這三個暫存器現在有特殊意義，被打斷時要幫我修」。', { cite: [PCPU, 'At the start of the critical section, and upon any (preemptible) exception'] })
.code({ file: PCPU, fn: '#define ____PCPU_GPRS_BEGIN(gprs, pcp, off, addr)', end: '__KERN_ASM_CPU_OFFSET(off) "\\n"', focus: { mk: { has: '"	strh	w" off ", " gprs "\\n"', refs: ['g-mark'] }, off: { has: '__KERN_ASM_CPU_OFFSET(off) "\\n"', refs: ['g-mrs'] } }, title: '臨界區開頭（節錄）' })
.p('編譯出來的樣子。<code>__srcu_read_lock()</code> 裡的 <code>this_cpu_inc</code>：')
.fig({ type: 'table', id: 'gpr', title: '__srcu_read_lock 裡的序列（B1）', cols: ['指令', '作用'], rows: [
  { cells: ['<code>mov w5, #0x10a1</code>', 'pcp=x1、off=x5、addr=x4，各占 5 bit'] },
  { id: 'g-mark', cells: ['<code>strh w5, [x3, #20]</code>', '寫進 <code>thread_info.pcpu_gprs</code>：臨界區開始'] },
  { id: 'g-mrs', cells: ['<code>mrs x5, tpidr_el1</code>', '目前 CPU 的 offset'] },
  { cells: ['<code>add x4, x1, x5</code>', '位址'] },
  { cells: ['<code>ldxr / add / stxr / cbnz</code>', '原子加'] },
  { cells: ['<code>strh wzr, [x3, #20]</code>', '臨界區結束'] } ], caption: 'cortex-a57 沒有 LSE，所以走 LL/SC；有 LSE 的 CPU 會換成一個 ldadd。' })
.p('臨界區裡發生例外時，進入路徑把這個欄位存到 <code>pt_regs</code> 並清零；返回 kernel context 前，C 程式照它修暫存器：', { cite: ['arch/arm64/kernel/entry.S', '.macro pcpu_gprs_entry, tsk:req, regs:req, tmp:req'] })
.code({ file: ENTRY, fn: 'static __always_inline void irqentry_exit_pcpu_adjust(struct pt_regs *regs)', focus: { z: { has: 'if (likely(!gprs))', refs: ['fix-nt'] }, pcp: 'pcp = pt_regs_read_reg(regs, reg_pcp);', off: { has: 'pt_regs_write_reg(regs, reg_off, off);', refs: ['fix-off'] }, addr: { has: 'pt_regs_write_reg(regs, reg_addr, addr);', refs: ['fix-ad'] } } })
.p('把整個過程連起來看，注意 <code>addr</code> 指向哪一份。圖裡的「紙條」就是 <code>pcpu_gprs</code> 欄位：')
.fig({ type: 'anim', id: 'fix', title: '算好位址後被搬走，回來前先改位址', alt: 'task 在 CPU0 算好位址後被搬到 CPU1，返回路徑重算 off 和 addr，加一落在 CPU1 那份',
  width: 390, height: 300, legend: '計數值是舉例。換 CPU 的情形是依程式碼推演，實驗沒有抓到。程式碼只列返回路徑那一段。',
  code: { cite: 'arch/arm64/kernel/entry-common.c', lines: ['off = __kern_my_cpu_offset();', 'pt_regs_write_reg(regs, reg_off, off);', 'addr = pcp + off;', 'pt_regs_write_reg(regs, reg_addr, addr);'] },
  items: { tf: B(195, 98, 370, 90), tt: T(16, 38, 'task 在 CPU0', { anchor: 'start' }), nt: T(374, 38, '紙條：空', { anchor: 'end' }),
    pcp: B(74, 100, 104, 52, 'pcp', { sub: '變數位址' }), off: B(190, 100, 104, 52, 'off', { sub: '還沒算', tone: 'mute' }), ad: B(312, 100, 116, 52, 'addr', { sub: '還沒算', tone: 'mute' }),
    v0: B(100, 246, 160, 56, 'CPU0 那份', { sub: '計數 7' }), v1: B(290, 246, 160, 56, 'CPU1 那份', { sub: '計數 3' }) },
  edges: { a0: { from: 'ad', to: 'v0' }, a1: { from: 'ad', to: 'v1' } }, hidden: ['a0', 'a1'],
  steps: [
    { say: '要加一。先留一張紙條，寫明哪三個暫存器放 pcp、off、addr。', set: { nt: { label: '紙條：有' } }, hot: ['nt'] },
    { say: '讀出目前 CPU 的 offset，也就是 CPU0 的，放進 off。', set: { off: { sub: 'CPU0 的', tone: 'plain' } }, hot: ['off'] },
    { say: 'pcp 加 off 得到 addr，指向 CPU0 那份。', set: { ad: { sub: 'CPU0 那份', tone: 'plain' } }, show: ['a0'], hot: ['ad', 'a0'] },
    { say: '還沒加，就被中斷並搶佔，之後換到 CPU1。off 和 addr 都過期了，addr 仍指向 CPU0 那份。', set: { tt: { label: 'task 換到 CPU1' }, ad: { tone: 'red' }, off: { tone: 'red' } }, hot: ['tt', 'a0'] },
    { say: '回到 task 之前，返回路徑看到紙條，先把 off 換成 CPU1 的。', line: 1, set: { off: { sub: 'CPU1 的', tone: 'ok' } }, hot: ['off'] },
    { say: '再用 pcp 加新的 off 重算 addr。現在指向 CPU1 那份。', line: 3, set: { ad: { sub: 'CPU1 那份', tone: 'ok' } }, hide: ['a0'], show: ['a1'], hot: ['ad', 'a1'] },
    { say: 'task 接著做加一，落在 CPU1 那份。CPU0 那份沒有被碰。', set: { v1: { sub: '計數 4', tone: 'ok' } }, hot: ['v1'] },
    { say: '做完把紙條清掉。', set: { nt: { label: '紙條：空' } }, hot: ['nt'] } ] })
.p('所以加一落在新 CPU 的那份。圖中省略一件事：進入例外時，紙條先存進 <code>pt_regs</code> 並清零，返回時再放回 task，因此中斷處理常式自己也能用 <code>this_cpu_*</code>。', { cite: ['arch/arm64/kernel/entry.S', '.macro pcpu_gprs_exit, tsk:req, regs:req, tmp:req'] })
.p(`不管有沒有真的換 CPU，都照目前的 CPU 重算，多寫一次無害。因為只需要 ${r('fix-pcp', '原始指標')} 不變，其他兩個隨時能重建。`, { cite: [ENTRY, 'For simplicity we always update the GPRs when a critical section is active'] })
.p('LL/SC 版本的迴圈跳回的是 <code>ldxr</code>，不重跑前面幾步。這沒問題：位址暫存器已經被修好，而例外返回會讓 <code>stxr</code> 失敗重試。原子操作本身不怕中斷插入，怕的只是位址指錯人。')
.aside('<p>read 和 write 版本不需要 addr 暫存器：它們用 <code>ldr w, [pcp, off]</code> 這種兩暫存器定址，修 off 一個就夠，addr 欄填 <code>xzr</code>（31），修正函式看到就跳過。欄位為 0 可以代表「沒有臨界區」，是因為三個暫存器必須相異，不可能全是 x0；assembler 有斷言。</p>', { kind: 'deep', title: '進階（可跳過）：兩個細節' })
.conclude('<b>手法：快路徑只留下一張「可以重算什麼」的紙條</b>，真的被打斷才由例外返回路徑花力氣。', { proof: '<code>apps/ch10-lab/pcpu.sh</code> 抓到一次：<code>gprs=0x2984</code>（pcp=x4、off=x12、addr=x10），中斷落在 <code>mod_node_state</code> 的 <code>strh wzr</code> 之前；修正後 off 等於本 CPU 的 offset，addr 等於 pcp+off。這次沒有觀察到 task 真的換了 CPU。' })

.section('拿指標出來用時自己固定 CPU', {
  goal: '知道 <code>this_cpu_ptr()</code> 和單一操作的差別，寫出不會偷跑到別顆的程式。',
  problem: '上一節的保護只涵蓋 <code>this_cpu_*</code> 那一個操作。如果你取得指標、存進 C 變數、之後做幾件事，編譯器可以把它放在任何暫存器或 stack，返回路徑不認得。' })
.p('所以用指標時要自己固定：')
.code({ file: DEFS, fn: '#define get_cpu_ptr(var)', end: 'this_cpu_ptr(var);', focus: { off: 'preempt_disable();', ptr: 'this_cpu_ptr(var);' }, title: 'get_cpu_ptr()（節錄）' })
.fig({ type: 'table', id: 'use', title: '怎麼選', cols: ['你要做的事', '寫法'], rows: [
  { cells: ['單一計數加減', '<code>this_cpu_inc()</code>、<code>this_cpu_add()</code>'] },
  { cells: ['改同一份裡的多個欄位', '<code>get_cpu_ptr()</code> … <code>put_cpu_ptr()</code>'] },
  { cells: ['中斷也會改', '<code>local_irq_save()</code> 後用 <code>this_cpu_ptr()</code>'] },
  { cells: ['要能在 PREEMPT_RT 上睡', '<code>local_lock</code>'] },
  { cells: ['彙總全部', '<code>for_each_possible_cpu()</code> 加 <code>per_cpu_ptr()</code>'] } ] })
.p('彙總用 possible 而不是 online：下線的 CPU 上累積的值還在。彙總過程沒有鎖，得到的是近似值；要精確就得另外設計。')
.p('回頭看本章：per-CPU 讓寫入分散，代價是讀總和要掃全部。RCU 讓讀便宜，代價是寫和回收變慢。兩者是同一種交換：<b>把成本搬到發生得少的那一邊。</b>')
.conclude('<b>指標活著多久，CPU 就要固定多久</b>。', { proof: '未確認（執行期）：沒有開 <code>CONFIG_DEBUG_PREEMPT</code> 驗證違規寫法的警告。查法是在開了它的 build 上，可搶佔狀態呼叫 <code>this_cpu_ptr()</code>，看 <code>using smp_processor_id() in preemptible code</code>。' })

.section('讓總和便宜地近似可讀', {
  goal: '寫入仍然分散，讀總和不必每次掃全部 CPU。',
  problem: '全部 per-CPU 的計數，讀一次總和要碰 N 條 cache line。如果總和常被讀，例如檢查配額有沒有超過，掃描就太貴。反過來只用一個全域計數又回到爭用。' })
.p('<code>percpu_counter</code> 折衷：一個有鎖保護的全域 <code>count</code>，加上每顆 CPU 一個小的差額。差額累積到 <code>batch</code> 才併進全域。')
.code({ file: 'lib/percpu_counter.c', fn: 'void percpu_counter_add_batch(struct percpu_counter *fbc, s64 amount, s32 batch)', near: 90,
  focus: { r: 'count = this_cpu_read(*fbc->counters);', big: { has: 'if (unlikely(abs(count + amount) >= batch)) {', refs: ['pc-big'] }, again: 'count = __this_cpu_read(*fbc->counters);', fold: { has: 'fbc->count += count + amount;', refs: ['pc-big'] }, fast: { has: '} while (!this_cpu_try_cmpxchg(*fbc->counters, &count, count + amount));', refs: ['pc-small'] } } })
.fig({ type: 'table', id: 'pc', cols: ['路徑', '動到哪裡'], rows: [
  { id: 'pc-small', cells: ['差額還小', '只有本 CPU 的那格（一次 <code>cmpxchg</code>）'] },
  { id: 'pc-big', cells: ['差額到門檻', '拿全域鎖，併入 <code>count</code>，本地扣掉'] } ] })
.p('注意拿鎖之後<b>重讀</b>了一次本地差額。拿鎖之前可能被搬到別顆 CPU，或有中斷改過值；舊的 <code>count</code> 不能用。這就是「兩個安全操作接起來要重新確認」的實例。')
.p('讀的一方有兩個選擇：<code>percpu_counter_read()</code> 只讀全域值，快但最多差大約 CPU 數乘 batch；<code>percpu_counter_sum()</code> 拿鎖掃全部，準但貴。', { cite: ['include/linux/percpu_counter.h', 's64 __percpu_counter_sum(struct percpu_counter *fbc);'] })
.conclude('<b>手法：分散寫入加門檻合併</b>；誤差上限由 batch 控制，讀者自己選要快還是要準。', { proof: '未確認（執行期）：沒有量測 <code>percpu_counter</code> 的誤差。查法是寫 module 連續 <code>percpu_counter_add()</code> 後比較 <code>read</code> 與 <code>sum</code>。' })

.verify('<p><code>apps/ch10-lab/lab.sh b1</code> 的 <code>mode=percpu</code>：</p><pre>ch10 cpu0: offset=ffff7fffbd614000 cnt_op=196198 at ffff00003fdac5d8\nch10 cpu1: offset=ffff7fffbd638000 cnt_op=203802 at ffff00003fdd05d8\nch10 expected=400000 this_cpu_inc=400000 read+write=201163 migrated=1</pre><p>以及 <code>apps/ch10-lab/pcpu.sh</code> 的一次中斷修正。對照總目標：每顆 CPU 寫自己的副本、總和正確、沒有關搶佔；中斷落在臨界區時，返回路徑依目前 CPU 改寫 off 和 addr 兩個暫存器。分配比例、位址和暫存器編號每次或每個 build 不同。</p>')
.emit();
