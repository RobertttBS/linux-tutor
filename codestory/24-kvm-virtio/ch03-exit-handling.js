'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const ARM = 'arch/arm64/kvm/arm.c', HE = 'arch/arm64/kvm/handle_exit.c', MMIO = 'arch/arm64/kvm/mmio.c', KM = 'virt/kvm/kvm_main.c', EV = 'virt/kvm/eventfd.c';
// 圖用的簡寫
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const E = (from, to) => ({ from, to });

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('<p>上回：<code>__guest_enter()</code> 像一個很久才回傳的函式，回傳值說明為什麼離開 guest。</p><p>課本說「trap 之後由 hypervisor 模擬」。真正的問題是：<b>由哪一層模擬</b>。每往外一層就貴一些。這回沿著由內到外的順序走。</p>')

.section('讓能在 kernel 解決的事留在 kernel', {
  goal: '一次 <code>KVM_RUN</code> 裡可以進出 guest 很多次，user 只在真的需要時才被叫回來。',
  problem: '常見的說法是「每次 VM exit 都回到 QEMU」。回一次使用者空間要走完整的系統呼叫返回路徑，再 ioctl 一次回來。guest 的頁面錯誤、timer、中斷都很頻繁。' })
.p('<code>KVM_RUN</code> 的主體是一個 <code>while (ret &gt; 0)</code> 迴圈。最後一步是 <code>handle_exit()</code>：')
.code({ file: ARM, fn: 'int kvm_arch_vcpu_ioctl_run(struct kvm_vcpu *vcpu)', from: 'ret = 1;', to: 'ret = check_vcpu_requests(vcpu);', title: '迴圈的開頭（前半）', focus: { w: 'while (ret > 0) {', x: 'ret = kvm_xfer_to_guest_mode_handle_work(vcpu);', q: 'ret = check_vcpu_requests(vcpu);' } })
.p('回傳值的約定是整個 exit 處理的骨架：')
.fig({ type: 'table', id: 'ret', title: 'handle_exit() 與每個 handler 的回傳值', cols: ['回傳', '意思', '迴圈'], rows: [
    { cells: ['大於 0', '處理完了', '再進 guest'], cls: 'ok' },
    { cells: ['0', '已填好 <code>run-&gt;exit_reason</code>', '回 user'] },
    { cells: ['小於 0', '錯誤', '回 user，ioctl 回傳錯誤'], cls: 'bad' } ] })
.code({ file: HE, fn: 'int handle_exit(struct kvm_vcpu *vcpu, int exception_index)', from: 'switch (exception_index) {', to: 'case ARM_EXCEPTION_HYP_GONE:', title: 'handle_exit()（節錄：前半）', focus: { irq: 'case ARM_EXCEPTION_IRQ:', trap: 'return handle_trap_exceptions(vcpu);' } })
.p('<code>IRQ</code> 那一行直接回 1：中斷在開中斷的瞬間已經由 host 的中斷處理收走了，KVM 沒有事可做。只有 <code>TRAP</code> 需要看原因。')
.p('<code>handle_exit()</code> 不是第一關。看下圖三種退出各走到哪一層：')
.fig({ type: 'tree', id: 'layers', title: '退出後，能在哪一層處理完，就從那一層回去',
  alt: '三種退出走到不同深度。guest 用浮點而暫存器還沒換，在 EL2 端換好就回去。碰到沒接的頁，到 KVM 接上就回去。寫沒人認領的裝置位址，要到 user 模擬完，再呼叫 KVM_RUN 才回去',
  width: 390, height: 340, legend: '綠色是處理完的地方，接著就回 guest；越往下越貴。回 1 再進 guest，回 0 回 user。「EL2 端」指緊接在 guest 退出後的那段切換程式。',
  items: { l0: L(4, 34, 'guest'), l1: L(4, 124, 'EL2 端'), l2: L(4, 214, 'KVM'), l3: L(4, 304, 'user'),
    a0: B(106, 34, 92, 48, '用浮點', { sub: '還沒換' }), b0: B(210, 34, 92, 48, '碰到', { sub: '沒接的頁' }), c0: B(322, 34, 104, 48, '寫裝置', { sub: '沒人認領' }),
    a1: B(106, 124, 92, 52, '換浮點', { sub: '暫存器', tone: 'ok' }), b1: B(210, 124, 92, 52, '往外交'), c1: B(322, 124, 104, 52, '往外交'),
    b2: B(210, 214, 92, 52, '接上頁', { sub: '回 1', tone: 'ok' }), c2: B(322, 214, 104, 52, '填 kvm_run', { sub: '回 0' }), c3: B(322, 304, 104, 52, '模擬裝置', { sub: '再 KVM_RUN', tone: 'ok' }) },
  edges: { a: E('a0', 'a1'), b: E('b0', 'b1'), b2x: E('b1', 'b2'), c: E('c0', 'c1'), c2x: E('c1', 'c2'), c3x: E('c2', 'c3') }, hot: ['a1', 'b2', 'c3'] })
.p('第一關是 <code>fixup_guest_exit()</code>：浮點的 trap 由它呼叫的 <code>kvm_hyp_handle_fpsimd()</code> 處理，回 true 就直接再進 guest，不會到 <code>handle_exit()</code>。guest 的浮點值已經在 CPU 上時，用浮點不會 trap。')
.conclude('<b><code>KVM_RUN</code> 在 kernel 裡迴圈</b>；<code>handle_exit</code> 回正值就直接再進 guest。',
  { proof: '<code>run.sh mmio</code>：<code>exits</code> 多於 <code>KVM_RUN</code> 回傳的 5 次（多出的包含第一次指令抓取的 stage-2 fault）。', cite: [ARM, 'while (ret > 0) {'] })

.section('用原因碼查表派工', {
  goal: '每種 trap 有自己的 handler，加一種不必改迴圈。',
  problem: 'trap 的原因很多：<code>WFI</code>、讀寫系統暫存器、<code>HVC</code>、記憶體 abort。硬體把原因寫在 <code>ESR_EL2</code>，高位的 6 bit 叫 EC（Exception Class）。' })
.code({ file: HE, fn: 'static exit_handle_fn arm_exit_handlers[] = {', from: '[0 ... ESR_ELx_EC_MAX]', to: '[ESR_ELx_EC_DABT_LOW]', title: 'arm_exit_handlers[]（節錄）', skip: [['[ESR_ELx_EC_CP15_32]', '[ESR_ELx_EC_OTHER]']],
  focus: { d: '[0 ... ESR_ELx_EC_MAX]	= kvm_handle_unknown_ec,', wfx: '[ESR_ELx_EC_WFx]	= kvm_handle_wfx,', hvc: '[ESR_ELx_EC_HVC64]	= handle_hvc,', ab: '[ESR_ELx_EC_DABT_LOW]	= kvm_handle_guest_abort,' } })
.p('第一行是 C 的範圍初始化：先把整張表填成「不認識」，後面的條目覆蓋它。<b>新增一個 EC 只要加一行</b>，漏掉的原因會落到 <code>kvm_handle_unknown_ec</code>，不會呼叫空指標。')
.p('<code>_LOW</code> 表示例外來自比 EL2 低的層。guest 的資料 abort 和指令 abort 都進 <code>kvm_handle_guest_abort()</code>。它主要分兩類：IPA 在 memory slot 裡是「記憶體還沒接上」，不在的一般 load／store 是 MMIO。其他情況第 4 回再看。')
.conclude('<b>手法：用以硬體原因碼為索引的函式指標表派工，預設值填滿整張表。</b>',
  { proof: '<code>ch24-exit-b3</code> 在 mmio 情境量到的序列：<code>EC=0x20</code>（指令 abort，回 1）、四個 <code>EC=0x24</code>（資料 abort，回 0，<code>exit_reason=6</code> 即 MMIO）、<code>EC=0x16</code>（HVC，回 0，<code>exit_reason=24</code> 即 SYSTEM_EVENT）。' })

.section('讓沒有記憶體的位址變成裝置', {
  goal: 'guest 對某個位址的 load/store，被解讀成裝置操作，先問 kernel 裡的裝置，沒人認領才回 user。',
  problem: 'guest 只是執行了一條 <code>str</code>。沒有 slot 涵蓋那個位址。KVM 得從硬體給的資訊知道：寫還是讀、幾個 byte、哪個暫存器，然後找人處理。' })
.p('硬體在 ESR 裡附了指令的摘要（syndrome）。<code>io_mem_abort()</code> 用它解出方向、長度、暫存器，再查 kernel 的 <code>KVM_MMIO_BUS</code>：')
.code({ file: MMIO, fn: 'int io_mem_abort(struct kvm_vcpu *vcpu, phys_addr_t fault_ipa)', from: 'is_write = kvm_vcpu_dabt_iswrite(vcpu);', to: '/* Now prepare kvm_run for the potential return to userland. */', title: 'io_mem_abort()（節錄）',
  focus: { w: 'ret = kvm_io_bus_write(vcpu, KVM_MMIO_BUS, fault_ipa, len,' } })
.p('沒有人認領時，才填 <code>run-&gt;mmio</code> 回傳 0：')
.code({ file: MMIO, fn: 'int io_mem_abort(struct kvm_vcpu *vcpu, phys_addr_t fault_ipa)', from: 'if (!ret) {', to: 'return 0;', toNear: 241, title: 'io_mem_abort()（節錄：分岔）',
  focus: { k: 'vcpu->stat.mmio_exit_kernel++;', u: 'run->exit_reason	= KVM_EXIT_MMIO;' } })
.aside('<p>有些指令不提供 syndrome（例如帶位址回寫的 load/store pair）。那時 <code>kvm_vcpu_dabt_isvalid()</code> 為假，KVM 無法模擬，回 <code>-ENOSYS</code>，或在 user 事先要求時回 <code>KVM_EXIT_ARM_NISV</code>。這是寫 guest 驅動時要用 <code>writel()</code> 之類的存取函式、不能任意寫組語的原因之一。</p>', { kind: 'deep' })
.conclude('MMIO 先交給 kernel 的 I/O bus，沒人認領才回使用者空間。',
  { proof: '<code>run.sh irqfd</code> 的 guest 對 GIC distributor／redistributor 暫存器做 6 次存取，印出 <code>mmio kernel 6</code>；那些位址由 kernel 的 vGIC 認領。', cite: [MMIO, 'ret = kvm_io_bus_read(vcpu, KVM_MMIO_BUS, fault_ipa, len,'] })

.section('讓模擬過的指令只生效一次', {
  goal: '回到 guest 時，PC 停在正確的地方：模擬完的指令跳過，沒完成的指令重做。',
  problem: '被擋下的指令還沒執行完。如果原封不動回去，它會再 trap 一次，永遠出不來。如果一律跳到下一條，缺記憶體那種情況又錯了：那條 load 根本還沒做。' })
.p('規則由 handler 決定。模擬了指令的要跳過（MMIO、SMC）。只是補了資源的不跳過（stage-2 fault、FP trap），讓指令重做。<code>HVC</code> 是另一類：硬體給的返回位址本來就指向下一條。')
.p('跳過不是直接改暫存器，而是先記一個旗標：')
.code({ file: 'arch/arm64/include/asm/kvm_emulate.h', fn: 'static __always_inline void kvm_incr_pc(struct kvm_vcpu *vcpu)', focus: { w: 'WARN_ON(vcpu_get_flag(vcpu, PENDING_EXCEPTION));', f: 'vcpu_set_flag(vcpu, INCREMENT_PC);' } })
.p('下次進 guest 前，EL2 端的 <code>__kvm_adjust_pc()</code> 依旗標動手：')
.code({ file: 'arch/arm64/kvm/hyp/exception.c', fn: 'void __kvm_adjust_pc(struct kvm_vcpu *vcpu)', focus: { e: 'kvm_inject_exception(target);', s: 'kvm_skip_instr(target);' } })
.p('另一個旗標是 <code>PENDING_EXCEPTION</code>：KVM 要讓 guest 自己收到一個例外（例如它用了沒開放的功能，就注入 undefined instruction）。兩個旗標互斥，上面的 <code>WARN_ON</code> 在抓這個錯。')
.p('回 user 前還沒套用的話，<code>KVM_RUN</code> 尾端會先套用。這樣 user 讀到的 PC 一定是一致的。<b>寫新的 handler 時要先回答：這條指令算執行完了嗎？</b>漏掉 <code>kvm_incr_pc()</code> 的症狀是 guest 卡住、<code>exits</code> 一直增加、PC 不動。')
.fig({ type: 'table', id: 'pc', cols: ['trap 的原因', '回去時', '理由'], rows: [
    { cells: ['MMIO 模擬完', '跳過', '指令的效果已經做了'] },
    { cells: ['stage-2 fault', '重做', '記憶體接上後原指令才能完成'] },
    { cells: ['SMC', '跳過', 'trap 型例外，返回位址是指令本身'] },
    { cells: ['HVC', '不必調整', '返回位址已是下一條'] },
    { cells: ['未支援的功能', '注入例外', '讓 guest kernel 處理'] } ] })
.conclude('<b>手法：先記「要做什麼」的旗標，在唯一的出口套用</b>，多個處理路徑不各自改暫存器。',
  { proof: 'lab 的 mmio 情境 4 次 MMIO 各印一行、不重複，最後走到 <code>hvc</code>：PC 每次都前進了一條。', cite: [['arch/arm64/kvm/handle_exit.c', 'kvm_incr_pc(vcpu);', 76], [ARM, 'kvm_call_hyp(__kvm_adjust_pc, vcpu);']] })

.section('讓通知只敲一下門就回去', {
  goal: 'guest 寫 doorbell 時，裝置程式收得到通知，而 vCPU thread 不回 user。',
  problem: '裝置的 doorbell 只是「有事了」，不需要回傳值。回到 user 再進來，vCPU 這段時間什麼都不能做。' })
.p('<code>KVM_IOEVENTFD</code> 在 I/O bus 上掛一個只做一件事的假裝置：')
.code({ file: EV, fn: 'ioeventfd_write(struct kvm_vcpu *vcpu, struct kvm_io_device *this, gpa_t addr,', focus: { s: 'eventfd_signal(p->eventfd);', r: 'return 0;' } })
.p('位址、長度和（可選的）寫入值都符合就對 eventfd 加一，回 0 表示「認領了」。另一個 thread 或另一個 kernel thread <code>read()</code> 或 <code>poll()</code> 這個 eventfd，就在別的 CPU 上開始處理。<b>vCPU 立刻回 guest。</b>')
.p('下圖比較同一個 <code>str</code> 的兩條路，看 vCPU 離開 guest 多久：')
.fig({ type: 'timeline', id: 'ioe', title: '敲門有人在 kernel 裡收，vCPU 就不必等裝置',
  alt: '沒有 ioeventfd 時，vCPU 的 thread 要回 user 處理完裝置才能再進 guest。有 ioeventfd 時，它在 kernel 把 eventfd 加一就回 guest，裝置由另一個 thread 處理',
  width: 390, height: 262, legend: '不按比例，兩種都會退出 guest 一次。黃色是退出和進入的路，灰色是睡著，+1 是把 eventfd 加一。上半假設 VMM 用 vCPU 的 thread 處理裝置。',
  items: { v: V(120, 140, 232), n: T(120, 12, 'guest 敲門', { size: 13 }), t1: L(4, 44, '沒有 ioeventfd', { size: 13 }),
    l1: L(4, 76, 'vCPU'), a: bar(50, 118, 76, 'guest', 'ok'), a1: bar(122, 184, 76, '回 user', 'warn'), a2: bar(186, 262, 76, '處理裝置', 'accent'), a3: bar(264, 316, 76, '再進去', 'warn'), a4: bar(318, 384, 76, 'guest', 'ok'),
    t2: L(4, 128, '有 ioeventfd', { size: 13 }), l2: L(4, 160, 'vCPU'), b: bar(50, 118, 160, 'guest', 'ok'), b1: bar(122, 160, 160, '+1', 'warn'), b2: bar(162, 384, 160, 'guest 繼續跑', 'ok'),
    l3: L(4, 200, '另一個 thread', { size: 13 }), c: bar(50, 160, 230, '', 'mute'), cl: T(86, 230, '睡著'), c2: bar(164, 262, 230, '處理裝置', 'accent') },
  edges: {}, hot: ['b1', 'b2'] })
.p('分岔點是 <code>KVM_MMIO_BUS</code>：有 ioeventfd 認領就走下半，沒有人認領就是上半的 <code>KVM_EXIT_MMIO</code>。')
.aside('<p>bus 的讀者在 <code>KVM_RUN</code> 路徑上，拿 <code>kvm-&gt;srcu</code> 讀鎖。註冊新裝置時（<code>kvm_io_bus_register_dev()</code>）複製一份新的陣列再換指標。所以熱路徑不拿 mutex。</p>', { kind: 'deep' })
.conclude('<b>手法：把「只需要通知」的寫入轉成 eventfd</b>，生產者不等消費者。',
  { proof: 'lab：<code>noioevent</code> 印 <code>mmio_exit_user +1000, eventfd count 0</code>；<code>ioevent</code> 印 <code>mmio_exit_kernel +1000, mmio_exit_user +0, eventfd count 1000</code>。', cite: [EV, 'kvm_io_bus_register_dev(kvm, bus_idx, p->addr, p->length,'] })

.section('把等中斷的 vCPU 讓出 CPU', {
  goal: 'guest 沒事做時，host 的 CPU 可以跑別的東西；有事時 vCPU 馬上回來。',
  problem: 'guest 的 idle 迴圈執行 <code>WFI</code>。在實機上它讓 CPU 省電。虛擬機裡若讓它直接睡，這顆實體 CPU 上的其他 task 就卡住了。' })
.code({ file: HE, fn: 'int kvm_handle_wfx(struct kvm_vcpu *vcpu)', from: 'if (esr & ESR_ELx_WFx_ISS_WFE) {', to: 'kvm_vcpu_wfi(vcpu);', title: 'kvm_handle_wfx()（節錄）',
  focus: { wfe: 'kvm_vcpu_on_spin(vcpu, vcpu_mode_priv(vcpu));', wfi: 'kvm_vcpu_wfi(vcpu);' } })
.p('<code>WFE</code> 常是在等鎖，KVM 把時間讓給別的 vCPU。<code>WFI</code> 是真的沒事，走 <code>kvm_vcpu_wfi()</code>，最後讓 vCPU thread 睡著。睡之前 kernel 可能先忙等一小段（halt polling）：中斷很快就到時，省掉睡眠和喚醒的成本。忙等多久依最近的睡眠長短自動調整，也可能是 0。')
.code({ file: KM, fn: 'void kvm_vcpu_halt(struct kvm_vcpu *vcpu)', from: 'start = cur = poll_end = ktime_get();', to: 'waited = kvm_vcpu_block(vcpu);', title: 'kvm_vcpu_halt()（節錄）', focus: { p: 'if (kvm_vcpu_check_block(vcpu) < 0)', b: 'waited = kvm_vcpu_block(vcpu);' } })
.conclude('<b>手法：短等就忙等，長等才睡</b>；睡不睡由 guest 的 <code>WFI</code> 決定。',
  { proof: '<code>run.sh timer</code> 印 <code>wfi 1</code>：guest 的一次 <code>WFI</code> 被擋下，由 KVM 代為等待。', cite: [KM, 'vcpu->stat.generic.halt_wait_ns +='] })

.section('把正在 guest 裡的 vCPU 叫出來', {
  goal: '另一顆 CPU 上的事件，能讓 vCPU 很快回到 host 處理它。',
  problem: 'vCPU 正在 guest 裡執行。它不會自己看 host 的旗標。新中斷、暫停、關機的要求怎麼讓它知道？' })
.p('要求用兩步：設一個 request bit，再 <b>kick</b>。<code>__kvm_vcpu_kick()</code> 分三種情況：睡著就喚醒；是自己就改 mode；在別的 CPU 的 guest 裡就送 IPI。')
.code({ file: KM, fn: 'void __kvm_vcpu_kick(struct kvm_vcpu *vcpu, int req, bool force)', from: 'if (kvm_vcpu_wake_up(vcpu))', to: 'smp_send_reschedule(cpu);', title: '__kvm_vcpu_kick()（前半）', skip: [['/*', '*/', 3934, 3938], ['/*', '*/', 3947, 3958]],
  focus: { w: 'if (kvm_vcpu_wake_up(vcpu))', ipi: 'if (force || kvm_request_needs_ipi(vcpu, req)) {' } })
.p('IPI 是一個實體中斷，<code>IMO</code> 讓它一定把 CPU 從 guest 拉出來。難處在時序：要求可能剛好落在「檢查完、還沒進去」的縫裡。所以進入端的順序固定：先寫 <code>IN_GUEST_MODE</code>（帶 memory barrier），<b>再</b>最後檢查一次 request：')
.code({ file: ARM, fn: 'int kvm_arch_vcpu_ioctl_run(struct kvm_vcpu *vcpu)', from: 'smp_store_mb(vcpu->mode, IN_GUEST_MODE);', to: 'continue;', title: '進入前的最後檢查（節錄）', focus: { m: 'smp_store_mb(vcpu->mode, IN_GUEST_MODE);', c: 'if (ret <= 0 || kvm_vcpu_exit_request(vcpu, &ret)) {' } })
.p('寫者先設 request 再讀 mode；讀者先寫 mode 再讀 request。兩邊都有 barrier，所以至少一邊看得到對方。中斷此時已經關閉，IPI 會保持 pending，進 guest 的瞬間就把它拉出來。兩邊都沒有 barrier 時會怎麼漏掉，見 Ch9 第 2 回的 <code>sb</code> 圖。')
.p('下圖畫最危險的時機：檢查剛做完，要求才到。')
.fig({ type: 'timeline', id: 'kick', title: '檢查過了才來的要求，靠 IPI 把它拉出來',
  alt: 'vCPU 的 CPU 關中斷、寫旗標、檢查沒有要求，接著準備進 guest。要求在檢查之後才到，另一顆 CPU 看到旗標就送 IPI。中斷關著，IPI 先等著，一進 guest 就生效，把 vCPU 拉出來。迴圈再檢查就看到要求',
  width: 390, height: 284, legend: '不按比例，只畫要求落在縫裡的情形；灰色是中斷還關著，IPI 只能等。「旗標」是 mode = IN_GUEST_MODE；看的時候會順手改成「正在離開」，所以連續幾次要求只送一個 IPI。最後一刻若發現 IPI 在等，也可能沒進 guest 就返回。',
  items: { v1: V(127, 134, 216), n: T(127, 14, '要求這時才到', { size: 13 }), t1: L(4, 44, '另一顆 CPU'), a: bar(130, 178, 72, '設要求', 'accent'), a1: bar(180, 228, 72, '看旗標', 'accent'), a2: bar(230, 260, 72, 'IPI', 'accent'),
    t2: L(4, 114, 'vCPU 的 CPU'), b: bar(4, 56, 142, '寫旗標', 'accent'), b1: bar(58, 124, 142, '檢查：無'), b2: bar(130, 260, 142, '準備進 guest'), bg: bar(262, 318, 142, 'guest', 'ok'), b3: bar(320, 352, 142, '拉出', 'warn'), b4: bar(354, 388, 142, '看到', 'accent'),
    l3: L(4, 184, '它的中斷'), c: bar(4, 226, 212, '', 'mute'), cl: T(72, 212, '關著'), c1: bar(228, 260, 212, '等著', 'mute'), c2: bar(262, 318, 212, '生效', 'warn'),
    r: L(4, 260, '旗標先寫，對方才知道要送 IPI', { tone: 'ok' }) },
  edges: {}, hot: ['a2', 'b3'] })
.p('如果要求早一點到，最後那次檢查就會看到它，vCPU 不進 guest，直接回迴圈開頭。')
.conclude('<b>手法：兩邊各自「先寫自己的旗標，再讀對方的」，中間放 full barrier</b>（Dekker 模式）。',
  { proof: '未確認：用兩顆 vCPU 加 ftrace 看 <code>kvm_exit</code> 與 IPI 的先後可以驗證；本章只核對原始碼和文件。', cite: [['Documentation/virt/kvm/vcpu-requests.rst', 'the check.  This is done by way of the Dekker memory barrier pattern'], [ARM, 'won\'t be taken into account until the next exit.']] })

.verify('<p><code>verify/run.sh ch24-exit-b3</code> 與 lab：</p>' +
  '<pre>ch24 trap EC=0x20 handle_exit=1\nch24 trap EC=0x24 handle_exit=0 exit_reason=6\nch24 trap EC=0x24 handle_exit=0 exit_reason=6\nch24 trap EC=0x24 handle_exit=0 exit_reason=6\nch24 trap EC=0x24 handle_exit=0 exit_reason=6\nch24 trap EC=0x16 handle_exit=0 exit_reason=24\nch24   1000 doorbells: mmio_exit_kernel +1000, mmio_exit_user +0, eventfd count 1000</pre>' +
  '<p>對照目標：第一個 trap 在 kernel 收掉（回 1）。沒有認領者的 MMIO 和關機要求回 user（回 0）。有 ioeventfd 時，1000 次寫入一次都沒回 user。</p>')
.next('第一個 trap（EC=0x20）是 guest 抓第一條指令時記憶體還沒接上。下回看 KVM 怎麼接。')
.emit();
