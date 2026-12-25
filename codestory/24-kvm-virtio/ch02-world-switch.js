'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const ARM = 'arch/arm64/kvm/arm.c', VSW = 'arch/arm64/kvm/hyp/vhe/switch.c', NSW = 'arch/arm64/kvm/hyp/nvhe/switch.c';
const ENTRY = 'arch/arm64/kvm/hyp/entry.S', VEC = 'arch/arm64/kvm/hyp/hyp-entry.S';

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('<p>上回用四樣東西組出一台機器：VM fd、vCPU fd、memory slot、<code>struct kvm_run</code>。<code>KVM_RUN</code> 一呼叫，guest 的指令就在真的 CPU 上跑。</p><p>這回看「換人」的那一刻。一顆 CPU 只有一套暫存器，host 和 guest 要怎麼輪流用？</p>')

.section('給 hypervisor 一個比兩邊 kernel 都高的位置', {
  goal: 'guest kernel 在它原本的特權層執行，而危險的動作仍然由 host 決定。',
  problem: '課本的做法是把 guest kernel 降到使用者權限，特權指令觸發 trap，再一條一條模擬。這要求所有敏感指令都會 trap，而且每次系統呼叫都要繞一圈。硬體能不能直接多給一層？' })
.p('arm64 在 EL0（使用者）、EL1（kernel）之上還有 <b>EL2</b>。guest 的 kernel 照常在 EL1。EL2 用一個暫存器 <code>HCR_EL2</code> 決定哪些事要擋下來交給 EL2。進 guest 時用的預設值：')
.code({ file: 'arch/arm64/include/asm/kvm_arm.h', fn: '#define HCR_GUEST_FLAGS', end: 'HCR_EL2_FMO | HCR_EL2_IMO | HCR_EL2_PTW', focus: { vm: 'HCR_EL2_TSC | HCR_EL2_TSW | HCR_EL2_TWE | HCR_EL2_TWI | HCR_EL2_VM', irq: 'HCR_EL2_FMO | HCR_EL2_IMO' } })
.p('<code>VM</code> 打開第二層位址轉換（第 4 回）。<code>IMO</code>、<code>FMO</code> 讓實體中斷一律進 EL2，guest 擋不住。<code>TWI</code>、<code>TWE</code> 擋 <code>WFI</code>、<code>WFE</code>。<code>TSC</code> 擋 <code>SMC</code>。沒被擋的指令，guest 直接執行，沒有任何模擬。')
.fig({ type: 'flow', id: 'el', title: '兩種配置：host 放在哪一層', nodes: [
    { id: 'v-el2', label: 'VHE：host kernel', sub: 'EL2', kind: 'code', col: 1, row: 1 },
    { id: 'v-el1', label: 'VHE：guest', sub: 'EL1 / EL0', kind: 'hw', col: 1, row: 2 },
    { id: 'n-el2', label: 'nVHE：一小段 hyp code', sub: 'EL2', kind: 'hook', badge: 'EL2', col: 2, row: 1 },
    { id: 'n-el1', label: 'nVHE：host kernel 與 guest', sub: '輪流用 EL1', kind: 'code', col: 2, row: 2 } ],
  edges: [ { from: 'v-el1', to: 'v-el2', kind: 'call', label: 'trap' }, { from: 'n-el1', to: 'n-el2', kind: 'call', label: 'HVC 或 trap' } ] })
.aside('<p><code>TWI</code>、<code>TWE</code> 不是永遠開著。每次把 vCPU 放上 CPU 時重新決定：預設政策下，這顆實體 CPU 只有一個可跑的 task 時可能不擋（<code>WFI</code> 還要再看 vGIC 的條件），讓 guest 直接睡。開機參數 <code>kvm-arm.wfi_trap_policy</code> 可以改。所以「guest 每次 idle 都會退出」不是保證。</p>', { kind: 'deep' })
.conclude('<b>硬體多給一層 EL2 和一組「要擋什麼」的開關</b>，guest kernel 不需要修改，也不需要降權模擬。',
  { proof: 'GDB 在 <code>__guest_enter</code> 量到 <code>HCR_EL2.VM=1</code>、<code>TGE=0</code>；回到 <code>handle_exit</code> 時是 <code>VM=0</code>、<code>TGE=1</code>（<code>verify/run.sh ch24-world-b3</code>）。', cite: [[ARM, 'kvm_vcpu_should_clear_twi(vcpu))', 740], [ARM, 'early_param("kvm-arm.wfi_trap_policy"']] })

.section('讓 host kernel 本身住進 EL2', {
  goal: '同一份 kernel，硬體支援時在 EL2 跑，換人時少繞一層。',
  problem: 'Linux kernel 是照 EL1 寫的。如果 hypervisor 只能在 EL2，KVM 就要拆成兩半：大部分在 EL1，一小段在 EL2，每次進出 guest 多一次層級切換。能不能讓整個 host 搬上 EL2？' })
.p('<b>VHE</b>（Virtualization Host Extensions）讓寫給 EL1 的 kernel 不改指令就能在 EL2 跑：系統暫存器的存取會自動轉向 EL2 的版本。沒有 VHE 的 CPU 用 <b>nVHE</b>。兩者在 C 程式裡只差一個巨集：')
.code({ file: 'arch/arm64/include/asm/kvm_hcall.h', fn: '#define kvm_call_hyp_ret(f, ...)', near: 119, end: '})', focus: { vhe: 'ret = f(__VA_ARGS__);', nv: 'ret = kvm_call_hyp_nvhe(f, ##__VA_ARGS__);' } })
.p('VHE 是普通函式呼叫。nVHE 走 <code>HVC</code> 指令陷入 EL2，由 EL2 那一段程式代跑。進 guest 的入口就用它：')
.code({ file: ARM, fn: 'static int noinstr kvm_arm_vcpu_enter_exit(struct kvm_vcpu *vcpu)', focus: { c: 'ret = kvm_call_hyp_ret(__kvm_vcpu_run, vcpu);' } })
.p('nVHE 的 EL2 程式有自己的位址映射，不能任意呼叫 host kernel 的函式。build 時它被編成另一份，符號加上 <code>__kvm_nvhe_</code> 前綴。所以 <code>vmlinux</code> 裡同時有 <code>__guest_enter</code> 和 <code>__kvm_nvhe___guest_enter</code>。')
.aside('<p>除錯時的陷阱：兩份的 DWARF 資訊都叫 <code>__guest_enter</code>。GDB 用名字下斷點可能停在沒人執行的那一份。用 <code>nm vmlinux</code> 取位址再下斷點（本章的 <code>ch24-world-b3</code> 就是這樣做）。nVHE 版的位址是 host 的 VA，在 EL2 執行時用的是另一套 VA，斷點不會中。</p>', { kind: 'warn' })
.conclude('VHE 讓進 guest 是一個函式呼叫，nVHE 是一次 <code>HVC</code> 再加 EL2 代辦。',
  { proof: '<code>ch24-nvhe-b3</code>（<code>-cpu cortex-a57</code>）量到 <code>kvm_arch_vcpu_ioctl_run</code> 在 EL1；<code>ch24-world-b3</code>（<code>-cpu max</code>）量到在 EL2。開機訊息分別是 <code>Hyp nVHE mode initialized successfully</code> 和 <code>VHE mode initialized successfully</code>。', cite: ['arch/arm64/include/asm/virt.h', 'return read_sysreg(CurrentEL) == CurrentEL_EL2;'] })

.section('把昂貴的切換挪到很少發生的時刻', {
  goal: '每一次進出 guest 只換非換不可的暫存器。',
  problem: 'host 和 guest 各有一套 EL1 系統暫存器、第二層 page table、timer、中斷控制器狀態。每次退出都全部換掉很慢。但多數退出只是處理一下就回去，host 的 user 程式根本沒機會跑。' })
.p('KVM 分兩層：<b><code>vcpu_load</code> / <code>vcpu_put</code></b> 在 vCPU thread 放上或離開實體 CPU 時做；<b>world switch</b> 在每次進出 guest 時做。VHE 下 guest 的 EL1 系統暫存器和第二層 page table 可以在 load 時就裝好，因為 host 在 EL2 用的是另一套：')
.code({ file: VSW, fn: 'void kvm_vcpu_load_vhe(struct kvm_vcpu *vcpu)', focus: { sys: '__vcpu_load_switch_sysregs(vcpu);', s2: '__load_stage2(vcpu->arch.hw_mmu);' } })
.p('nVHE 做不到：host kernel 也在 EL1，暫存器只有一套。所以它在每次進出時完整地存取：')
.code({ file: NSW, fn: 'int __kvm_vcpu_run(struct kvm_vcpu *vcpu)', from: 'mmu = kern_hyp_va(vcpu->arch.hw_mmu);', to: '__deactivate_traps(vcpu);', title: 'nVHE __kvm_vcpu_run()（節錄：中段）', skip: [['__hyp_vgic_restore_state(vcpu);', '__debug_switch_to_guest(vcpu);']],
  focus: { s2: '__load_stage2(mmu);', en: 'exit_code = __guest_enter(vcpu);', sv: '__sysreg_save_state_nvhe(guest_ctxt);' } })
.fig({ type: 'table', id: 'cost', title: '什麼時候換什麼', cols: ['狀態', 'VHE', 'nVHE'], rows: [
    { cells: ['guest 的 EL1 系統暫存器', 'vcpu_load / put', '每次進出'] },
    { cells: ['stage-2 page table（VTTBR_EL2）', 'vcpu_load', '每次進入裝上，退出換回 host'] },
    { cells: ['HCR_EL2 與例外向量', '每次進出', '每次進出'] },
    { cells: ['一般暫存器', '每次進出', '每次進出'] } ] })
.p('浮點和向量暫存器更晚：先設 trap，guest 第一次用到時才換（lazy FP）。那次 trap 在 EL2 端就處理掉，直接回 guest。')
.aside('<p><code>do { ... } while (fixup_guest_exit(...))</code> 就是「EL2 端自己收掉」的入口。回傳 true 代表不必回到 host kernel 的 C 程式，直接再 <code>__guest_enter</code>。FP、部分系統暫存器 trap 走這裡。在這裡加新的 handler 要守的規矩：執行環境不能睡眠；nVHE 下連一般 kernel 函式都不能呼叫。</p>', { kind: 'deep' })
.conclude('<b>手法：把切換成本分層</b>，越常走的路徑換越少，貴的部分留到真的離開時。',
  { proof: '<code>ch24-world-b3</code> 量到：第一次 <code>KVM_RUN</code> 前 <code>VTTBR_EL2</code> 是 0；退出到 <code>handle_exit</code> 時仍非 0，因為 VHE 到 put 時才換。', cite: [VSW, 'sysreg_save_guest_state_vhe(guest_ctxt);'] })

.section('跳進 guest 的那幾條指令', {
  goal: '暫存器換成 guest 的值，CPU 降到 EL1 開始執行。',
  problem: 'C 程式不能換掉自己正在用的暫存器。進去之後，下次出事時還要找得回 host 的暫存器和「要返回哪裡」。' })
.p('<code>__guest_enter</code> 是組語。先把 hyp 端的 callee-saved 暫存器存起來，再檢查有沒有已經在排隊的中斷：有就不用進去了。')
.code({ file: ENTRY, fn: 'SYM_FUNC_START(__guest_enter)', from: '// Store the hyp regs', to: 'ret', toNear: 49, end: 'SYM_FUNC_END(__guest_enter)', title: '__guest_enter（前半）',
  focus: { sv: 'save_callee_saved_regs x1', isr: 'mrs	x1, isr_el1', q: 'mov	x0, #ARM_EXCEPTION_IRQ' } })
.p('接著把 guest 的暫存器一個個載入，最後一條是 <code>eret</code>：')
.code({ file: ENTRY, fn: 'SYM_FUNC_START(__guest_enter)', from: '// Restore guest regs x18-x29, lr', to: 'eret', end: 'SYM_FUNC_END(__guest_enter)', title: '__guest_enter（跳進去）', focus: { r: 'restore_callee_saved_regs x29', e: 'eret' } })
.p('<code>eret</code> 讓 CPU 依 <code>ELR_EL2</code> 和 <code>SPSR_EL2</code> 跳到 guest 的 PC、切到 guest 的特權層。<b>對呼叫者來說，<code>__guest_enter()</code> 是一個很久以後才回傳的函式</b>，回傳值是退出原因。')
.conclude('進 guest 就是「換暫存器，然後 <code>eret</code>」；C 端看到的是一個有回傳值的函式。',
  { proof: '<code>ch24-world-b3</code> 依序停在 <code>__guest_enter</code>、<code>__guest_exit</code>、<code>handle_exit</code>，前兩站的向量表是 <code>__kvm_hyp_vector</code>。', cite: [ENTRY, 'u64 __guest_enter(struct kvm_vcpu *vcpu);'] })

.section('出事時跳回剛才的地方', {
  goal: 'guest 一觸發 trap 或中斷，CPU 落在 KVM 的程式上，並讓 <code>__guest_enter()</code> 回傳原因。',
  problem: 'guest 出事時，CPU 不知道什麼是「回傳」。它只會跳到例外向量。向量表要換成 KVM 的，裡面要能分辨原因，再走回剛才的呼叫點。' })
.p('進 guest 前，<code>__activate_traps()</code> 把向量表換成 <code>__kvm_hyp_vector</code>。VHE 版寫的是 <code>vbar_el1</code>，但 host 在 EL2，這個寫入實際落在 <code>VBAR_EL2</code>。guest 的同步例外進到 <code>el1_sync</code>，中斷進到 <code>el1_irq</code>：')
.code({ file: VEC, fn: 'el1_trap:', from: 'el1_trap:', to: 'b	__guest_exit', toNear: 91, end: 'el2_sync:', title: 'hyp 向量：把原因放進 x0，跳 __guest_exit',
  focus: { t: 'mov	x0, #ARM_EXCEPTION_TRAP', i: 'mov	x0, #ARM_EXCEPTION_IRQ', s: 'mov	x0, #ARM_EXCEPTION_EL1_SERROR' } })
.p('<code>__guest_exit</code> 做進入的反向動作：存 guest 暫存器、還原 hyp 的 callee-saved 暫存器和返回位址、<code>ret</code>。<b>這個 <code>ret</code> 回到的就是當初呼叫 <code>__guest_enter()</code> 的下一行</b>。')
.fig({ type: 'flow', id: 'rt', title: '一次進出', nodes: [
    { id: 'c', label: '__kvm_vcpu_run_vhe', sub: '呼叫 __guest_enter', kind: 'code', col: 1, row: 1 },
    { id: 'g', label: 'guest', sub: 'EL1 執行', kind: 'hw', col: 2, row: 1 },
    { id: 'v', label: 'el1_sync / el1_irq', sub: '向量', kind: 'note', col: 2, row: 2 },
    { id: 'x', label: '__guest_exit', sub: '存 guest，ret', kind: 'code', col: 1, row: 2 } ],
  edges: [ { from: 'c', to: 'g', kind: 'call', label: 'eret' }, { from: 'g', to: 'v', kind: 'pass', label: 'trap' }, { from: 'v', to: 'x', kind: 'call' }, { from: 'x', to: 'c', kind: 'back', label: '回傳原因' } ] })
.conclude('<b>手法：把非同步的「例外」包成同步的「函式回傳」</b>，上層只要寫一個迴圈。',
  { proof: '<code>ch24-exit-b3</code> 的 mmio 情境裡，每次停在 <code>handle_exit</code> 時第二個參數都是 <code>__guest_enter()</code> 傳回來的原因碼。', cite: [ARM, 'ret = handle_exit(vcpu, ret);'] })

.section('讓換人的過程不被打擾', {
  goal: '暫存器換到一半時，沒有中斷、沒有排程、沒有追蹤程式插進來。',
  problem: '換到一半的 CPU，一部分暫存器是 host 的，一部分是 guest 的。這時跑任何一般的 kernel 程式，都會用到錯的值。連 ftrace 插在函式開頭的那段程式也算。' })
.p('進入前的最後幾步在通用程式裡。順序是：關搶佔、關中斷、把要注入的中斷寫進 GIC、記帳切到 guest 時間、進 guest：')
.code({ file: ARM, fn: 'int kvm_arch_vcpu_ioctl_run(struct kvm_vcpu *vcpu)', from: '/* From here onwards, we are commited to entering the guest */', to: 'vcpu->stat.exits++;', title: '進出 guest 的那一段（節錄）',
  focus: { v: 'kvm_vgic_flush_hwstate(vcpu);', t: 'guest_timing_enter_irqoff();', e: 'ret = kvm_arm_vcpu_enter_exit(vcpu);', n: 'vcpu->stat.exits++;' } })
.p('真正跨越邊界的 <code>kvm_arm_vcpu_enter_exit()</code> 標了 <code>noinstr</code>：編譯器和 ftrace 不可以在裡面插任何程式。它前後的 <code>guest_state_enter_irqoff()</code> 和 <code>guest_state_exit_irqoff()</code> 告訴 lockdep、RCU 等子系統「接下來這顆 CPU 在跑 guest」。')
.p('<b>改這段程式時的三個規矩</b>：第一，<code>local_irq_disable()</code> 之後到進 guest 之前，不能呼叫會睡眠的函式。第二，<code>noinstr</code> 區域呼叫的函式也必須是 <code>noinstr</code> 或 <code>__always_inline</code>。第三，回來後要先把硬體狀態同步回記憶體（PMU、vGIC、timer、FP），才能開搶佔。開了搶佔，別的 task 可能馬上用掉這些硬體。')
.fig({ type: 'chain', id: 'order', items: [
    { id: 'o1', fn: 'preempt_disable(); local_irq_disable()', depth: 0, note: '從這裡開始不能睡' },
    { id: 'o2', fn: 'kvm_vgic_flush_hwstate()', depth: 0, note: '中斷寫進 GIC' },
    { id: 'o3', fn: 'kvm_arm_vcpu_enter_exit()', depth: 0, cls: 'hot', note: 'noinstr' },
    { id: 'o4', fn: 'kvm_vgic_sync_hwstate()', depth: 0, note: '把 GIC 狀態收回來' },
    { id: 'o5', fn: 'local_irq_enable(); preempt_enable()', depth: 0 } ] })
.conclude('<b>手法：把「狀態不一致」的區間縮到最小，並且用型別與標記（noinstr）讓工具幫你守。</b>',
  { proof: '原始碼可直接核對的順序：<code>preempt_disable()</code> → <code>local_irq_disable()</code> → <code>kvm_arm_vcpu_enter_exit()</code>。這是靜態讀碼，沒有另外量測。', cite: [[ARM, 'static int noinstr kvm_arm_vcpu_enter_exit(struct kvm_vcpu *vcpu)'], [ARM, 'guest_state_enter_irqoff();']] })

.verify('<p>兩種 CPU 各跑一次量測（<code>verify/run.sh ch24-world-b3 ch24-nvhe-b3</code>）：</p>' +
  '<pre>ch24 vhe kvm_arch_vcpu_ioctl_run  EL2 TGE=1 VM=0 vttbr_set=0 vbar=vectors\nch24 vhe __guest_enter            EL2 TGE=0 VM=1 vttbr_set=1 vbar=__kvm_hyp_vector\nch24 vhe __guest_exit             EL2 TGE=0 VM=1 vttbr_set=1 vbar=__kvm_hyp_vector\nch24 vhe handle_exit              EL2 TGE=1 VM=0 vttbr_set=1 vbar=vectors\nch24 nvhe kvm_arch_vcpu_ioctl_run EL1\nch24 nvhe handle_exit EL1</pre>' +
  '<p>對照目標：進 guest 前換掉了 <code>HCR_EL2</code> 和向量表，出來後換回來。VHE 全程在 EL2；nVHE 的 host 在 EL1。</p>')
.next('CPU 回到 host 了，手上只有一個原因碼。下回看 KVM 怎麼決定：自己收掉再進去，還是回使用者空間。')
.emit();
