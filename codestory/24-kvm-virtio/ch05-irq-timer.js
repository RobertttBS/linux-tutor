'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const VG = 'arch/arm64/kvm/vgic/vgic.c', V3 = 'arch/arm64/kvm/vgic/vgic-v3.c', EF = 'virt/kvm/eventfd.c',
  VF = 'arch/arm64/kvm/vgic/vgic-irqfd.c', AT = 'arch/arm64/kvm/arch_timer.c', ARM = 'arch/arm64/kvm/arm.c', KM = 'virt/kvm/kvm_main.c';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('<p>前兩回：guest 的存取會退出，KVM 在 kernel 裡能收掉的就收掉；記憶體用 stage-2 接上。</p><p>方向反過來的事還沒處理：裝置和時間要怎麼<b>打斷</b> guest？</p>')

.section('讓硬體替 guest 收中斷', {
  goal: 'guest 收下並結束一個中斷，不必退出。',
  problem: '純軟體模擬 interrupt controller 時，guest 讀「哪個中斷」、寫「處理完了」都要 trap。一個中斷至少退出兩次。網路卡一秒幾十萬個中斷，全花在進出上。' })
.p('GICv3 的虛擬化支援提供一組 <b>list register</b>（LR，<code>ICH_LR&lt;n&gt;_EL2</code>）。hypervisor 在 LR 裡寫好「虛擬中斷號、狀態、優先權」。guest 的 CPU interface 暫存器由硬體直接回應 LR 的內容。guest 做 acknowledge 和 EOI，硬體改 LR 的狀態，不退出。')
.p('KVM 維護的 <b>vGIC</b> 分兩半：CPU interface 靠硬體 LR；distributor 和 redistributor（設定哪個中斷開著、送給誰）是 MMIO，由 kernel 模擬，走上回的 <code>KVM_MMIO_BUS</code>。')
.fig({ type: 'table', id: 'split', cols: ['guest 做的事', '誰處理', '退出嗎'], rows: [
    { cells: ['設定 distributor／redistributor', 'kernel 的 vgic MMIO 模擬', '退出到 kernel'] },
    { cells: ['讀 IAR、寫 EOI', '硬體依 LR 回應', '不退出'], cls: 'ok' } ] })
.conclude('<b>手法：把高頻路徑交給硬體，低頻設定用 trap 模擬</b>。',
  { proof: 'lab 的 <code>irqfd</code> 情境 kernel 內 MMIO 6 次（GIC 設定等），guest 收下中斷後沒有為 acknowledge 回 user。', cite: [VG, 'static void vgic_flush_lr_state(struct kvm_vcpu *vcpu)'] })

.section('先記下中斷發生了', {
  goal: '任何 context 都能說「這個虛擬中斷起來了」。',
  problem: '送中斷的人可能是別的 thread、eventfd、timer 中斷。目標 vCPU 這時可能在另一個 CPU 上跑，LR 是它那顆 CPU 的暫存器，不能從外面寫。' })
.p('所以分兩步：先改軟體狀態，再叫 vCPU 自己搬進 LR。第一步是 <code>kvm_vgic_inject_irq()</code>：')
.code({ file: VG, fn: 'int kvm_vgic_inject_irq(struct kvm *kvm, struct kvm_vcpu *vcpu,', from: 'raw_spin_lock_irqsave(&irq->irq_lock, flags);', to: 'vgic_queue_irq_unlock(kvm, irq, flags);', title: 'kvm_vgic_inject_irq()（節錄）', skip: [['if (!vgic_validate_injection(irq, level, owner)) {', 'return 0;']],
  focus: { l: 'irq->line_level = level;', e: 'irq->pending_latch = true;', q: 'vgic_queue_irq_unlock(kvm, irq, flags);' } })
.p('<b>level</b> 中斷記線的電位：電位降下，pending 就消失。<b>edge</b> 中斷記一個 latch：脈衝過了還得記得。裝置模型送錯型別的症狀是中斷風暴或漏中斷。')
.conclude('注入只改 <code>struct vgic_irq</code>，不碰硬體。',
  { proof: '<code>ch24-irq-b3</code>：<code>kvm_vgic_inject_irq intid=32 level=1</code>，之後才出現 <code>vgic_v3_populate_lr</code>。', cite: [VG, 'irq->pending_latch = true;'] })

.section('把中斷排進目標的待辦串列', {
  goal: '中斷掛到目標 vCPU 的 <code>ap_list</code> 上，而且不和別人的移動打架。',
  problem: '要同時保護「這個中斷的狀態」和「某個 vCPU 的串列」，有兩把鎖。鎖的順序規定先拿串列鎖再拿中斷鎖，可是要先看中斷才知道目標是誰。' })
.code({ file: VG, fn: 'bool vgic_queue_irq_unlock(struct kvm *kvm, struct vgic_irq *irq,', from: 'raw_spin_lock_irqsave(&vcpu->arch.vgic_cpu.ap_list_lock, flags);', to: 'irq->vcpu = vcpu;', near: 481, toNear: 512, title: 'vgic_queue_irq_unlock()（節錄：換鎖後重查）',
  focus: { u: 'raw_spin_lock_irqsave(&vcpu->arch.vgic_cpu.ap_list_lock, flags);', r: 'if (unlikely(irq->vcpu || vcpu != vgic_target_oracle(irq))) {', a: 'list_add_tail(&irq->ap_list, &vcpu->arch.vgic_cpu.ap_list_head);' } })
.p('做法：放掉中斷鎖，照順序重拿兩把，<b>重新檢查</b>目標有沒有變。變了就全放掉重來。這是 kernel 裡解「鎖順序和查找順序相反」的常見招式。')
.p('掛上之後 <code>kvm_make_request(KVM_REQ_IRQ_PENDING)</code> 加 <code>kvm_vcpu_kick()</code>：在睡就叫醒，在 guest 裡就送 IPI 逼它退出。中斷已經在串列上時也照樣 kick。')
.aside('<p><code>vgic.c</code> 開頭的註解列出整套鎖順序：<code>kvm-&gt;lock</code>、<code>vcpu-&gt;mutex</code>、<code>config_lock</code>、ITS 的鎖，最後是 <code>ap_list_lock</code>、<code>irq_lock</code>。改 vGIC 前先讀它，開 <code>CONFIG_PROVE_LOCKING</code> 跑。</p>', { kind: 'deep' })
.conclude('<b>手法：放鎖、按順序重拿、重查條件</b>。',
  { proof: '<code>ch24-irq-b3</code> 依序打到 <code>vgic_queue_irq_unlock</code>、<code>vgic_v3_populate_lr</code>。', cite: [[VG, 'if (unlikely(irq->vcpu || vcpu != vgic_target_oracle(irq))) {'], [VG, 'kvm_vcpu_kick(vcpu);', 468]] })

.section('進 guest 前裝填，出來後對帳', {
  goal: 'LR 的內容和軟體狀態保持一致。',
  problem: 'LR 只有少數幾個，待辦的中斷可能更多。guest 在裡面改了 LR 的狀態（收下、結束），軟體不知道。' })
.p('進入前 <code>kvm_vgic_flush_hwstate()</code> 依優先權把 <code>ap_list</code> 填進 LR；退出後 <code>kvm_vgic_sync_hwstate()</code> 讀回 LR，更新軟體狀態，已處理完的移出串列。')
.code({ file: VG, fn: 'static void vgic_flush_lr_state(struct kvm_vcpu *vcpu)', from: 'list_for_each_entry(irq, &vgic_cpu->ap_list_head, ap_list) {', to: 'vgic_clear_lr(vcpu, i);', title: 'vgic_flush_lr_state()（節錄）', focus: { p: 'vgic_populate_lr(vcpu, irq, count++);', n: 'if (count == kvm_vgic_global_state.nr_lr) {', c: 'vgic_clear_lr(vcpu, i);' } })
.p('LR 不夠時，裝不下的留在串列上。KVM 開啟 maintenance interrupt，讓 guest 清出空位時退出一次，再裝下一批。')
.p('flush 前後的順序很重要。vCPU 主迴圈先關中斷，再 flush，再進 guest。退出後在開中斷前 sync。')
.code({ file: ARM, fn: 'int kvm_arch_vcpu_ioctl_run(struct kvm_vcpu *vcpu)', from: 'kvm_vgic_flush_hwstate(vcpu);', to: 'kvm_vgic_sync_hwstate(vcpu);', near: 1487, toNear: 1519, title: 'kvm_arch_vcpu_ioctl_run() 裡的裝填和對帳', skip: [['/**************************************************************', '*/', 1493, 1495], ['/*', '*/', 1506, 1510], ['/*', '*/', 1514, 1518]], focus: { f: 'kvm_vgic_flush_hwstate(vcpu);', e: 'ret = kvm_arm_vcpu_enter_exit(vcpu);', s: 'kvm_vgic_sync_hwstate(vcpu);' } })
.conclude('軟體的 <code>vgic_irq</code> 是正本；LR 是進 guest 期間的快取。',
  { proof: '<code>ch24-irq-b3</code> 量到 <code>LR0: vINTID=32 pending=1 group1=1</code>。', cite: [[VG, 'void kvm_vgic_sync_hwstate(struct kvm_vcpu *vcpu)'], [V3, 'irq->on_lr = true;']] })

.section('寫一個檔案就拉一條中斷線', {
  goal: '裝置模型（另一個 thread 或 kernel 裡的 vhost）不經過 vCPU thread 就送出中斷。',
  problem: '每次送中斷都 <code>ioctl(KVM_IRQ_LINE)</code>，是一次系統呼叫加上一次 user／kernel 切換。vhost 本來就在 kernel 裡，沒有 VM fd 可以下 ioctl。' })
.p('<code>KVM_IRQFD</code> 把一個 eventfd 綁到 guest 的一個中斷號。之後 <code>eventfd_signal</code> 就等於注入。KVM 把自己掛在 eventfd 的 wait queue 上，被喚醒時在喚醒者的 context 執行：')
.code({ file: EF, fn: 'irqfd_wakeup(wait_queue_entry_t *wait, unsigned mode, int sync, void *key)', from: 'idx = srcu_read_lock(&kvm->irq_srcu);', to: 'srcu_read_unlock(&kvm->irq_srcu, idx);', toNear: 243, title: 'irqfd_wakeup()（節錄）', skip: [['/*', '*/', 228, 233]],
  focus: { seq: 'seq = read_seqcount_begin(&irqfd->irq_entry_sc);', a: 'kvm_arch_set_irq_inatomic(&irq, kvm,', w: 'schedule_work(&irqfd->inject);' } })
.p('routing 資訊用 seqcount 讀，不拿鎖。能在 atomic context 完成就直接做，不能就丟給 workqueue。arm64 的 SPI 走得了直接路徑：')
.code({ file: VF, fn: 'int kvm_arch_set_irq_inatomic(struct kvm_kernel_irq_routing_entry *e,', from: 'case KVM_IRQ_ROUTING_IRQCHIP:', to: 'return vgic_irqfd_set_irq(e, kvm, irq_source_id, 1, line_status);', focus: { r: 'return vgic_irqfd_set_irq(e, kvm, irq_source_id, 1, line_status);' } })
.p('直接路徑只送 <code>level=1</code>，不會再送 0。沒有設 resample 時，它只適合 edge 中斷：level 中斷的線會一直停在高電位。workqueue 那條路才會送 1 再送 0。所以 lab 的 guest 先把 SPI 32 設成 edge（寫 <code>GICD_ICFGR</code>）。')
.p('<code>gsi</code> 是從 SPI 起點算起的編號，guest 看到的 INTID 是 <code>gsi + 32</code>。lab 設 <code>gsi = 0</code>，guest 收到 32。')
.conclude('irqfd 讓「送中斷」變成寫一個 fd，誰拿到 fd 誰就能送。',
  { proof: '<code>run.sh irqfd</code> 印 <code>user: write(irqfd)</code>、<code>guest took INTID 32</code>。gdb 依序打到 <code>irqfd_wakeup</code>、<code>vgic_irqfd_set_irq</code>。', cite: ['Documentation/virt/kvm/api.rst', '4.75 KVM_IRQFD'] })

.section('讓 guest 直接用硬體時鐘', {
  goal: 'guest 讀時間、設鬧鐘都不退出。',
  problem: 'guest kernel 隨時在讀 counter、設 timer。每次 trap 會拖垮整個系統。但硬體 timer 到期時送出的是<b>實體</b>中斷，不會自己變成 guest 的中斷。' })
.p('KVM 讓 guest 直接存取一部分硬體 timer，其餘用 host 的 hrtimer 模擬。哪個是哪個，看模式（不含 nested virt）：')
.code({ file: AT, fn: 'void get_timer_map(struct kvm_vcpu *vcpu, struct timer_map *map)', from: '} else if (has_vhe()) {', to: 'map->emul_ptimer = vcpu_ptimer(vcpu);', near: 179, toNear: 188, title: 'get_timer_map()（節錄）', focus: { v: '} else if (has_vhe()) {', n: 'map->direct_ptimer = NULL;' } })
.fig({ type: 'table', id: 'timers', cols: ['模式', 'virtual timer', 'physical timer'], rows: [
    { cells: ['VHE', '直接用硬體', '直接用硬體'] },
    { cells: ['nVHE', '直接用硬體', 'trap 後模擬'] } ] })
.p('直接用的那顆到期時，實體中斷先打到 host（<code>IMO=1</code> 造成退出）。host 的 handler 再把它轉成虛擬中斷：')
.code({ file: AT, fn: 'static irqreturn_t kvm_arch_timer_handler(int irq, void *dev_id)', from: 'get_timer_map(vcpu, &map);', to: 'kvm_timer_update_irq(vcpu, true, ctx);', title: 'kvm_arch_timer_handler()（節錄）', focus: { u: 'kvm_timer_update_irq(vcpu, true, ctx);' } })
.p('<code>kvm_timer_update_irq()</code> 最後呼叫的就是 <code>kvm_vgic_inject_irq()</code>。LR 帶 HW 位元連到實體中斷，guest 做 EOI 時硬體一併解除實體的 active。')
.p('換 CPU 或睡覺時，<code>timer_save_state()</code> 存下 CTL、CVAL 並關掉硬體 timer，<code>vcpu_load</code> 再裝回。')
.conclude('<b>手法：硬體能直接給就直接給，只有到期那一刻經過 host</b>。',
  { proof: '<code>run.sh timer</code>：<code>timer armed</code> 之後 <code>guest took INTID 27</code>。INTID 27 是 virtual timer 的 PPI。', cite: [[AT, 'kvm_vgic_inject_irq(vcpu->kvm, vcpu,'], [V3, 'val |= ICH_LR_HW;']] })

.section('讓睡著的虛擬 CPU 醒得過來', {
  goal: 'guest 執行 <code>WFI</code> 時 host thread 讓出 CPU，有事再回來。',
  problem: 'vCPU thread 睡著後，它的硬體 timer 狀態已經存回記憶體，不會到期。誰叫醒它？' })
.p('被 trap 到的 <code>WFI</code> 走 <code>kvm_vcpu_wfi()</code>：先把 vGIC 狀態收回來（才知道有沒有待辦中斷），再 halt。')
.code({ file: ARM, fn: 'void kvm_vcpu_wfi(struct kvm_vcpu *vcpu)', from: 'preempt_disable();', to: 'kvm_vcpu_halt(vcpu);', toNear: 812, title: 'kvm_vcpu_wfi()（節錄）', focus: { p: 'kvm_vgic_put(vcpu);', h: 'kvm_vcpu_halt(vcpu);' } })
.p('<code>kvm_vcpu_halt()</code> 可能先忙等一小段（halt polling，長度自動調整，可能是 0），中斷很快到就省掉一次睡醒。否則 <code>schedule()</code>。睡之前 <code>kvm_timer_blocking()</code> 開一顆 host hrtimer 代班：')
.code({ file: AT, fn: 'static void kvm_timer_blocking(struct kvm_vcpu *vcpu)', from: 'if (!kvm_timer_enabled(map.direct_vtimer) &&', to: 'soft_timer_start(&timer->bg_timer, kvm_timer_earliest_exp(vcpu));', title: 'kvm_timer_blocking()（節錄）', focus: { s: 'soft_timer_start(&timer->bg_timer, kvm_timer_earliest_exp(vcpu));' } })
.p('睡眠迴圈用 <code>kvm_vcpu_check_block()</code> 判斷要不要醒。任一成立就醒：<code>kvm_arch_vcpu_runnable()</code>（有待辦的虛擬中斷或例外線）、有待處理的 timer、行程收到 signal、有 <code>KVM_REQ_UNBLOCK</code>。寫新的中斷來源時要確認兩件事：注入後有 kick；目標在睡時這個條件會成立。')
.aside('<p><code>WFI</code> 不一定 trap。<code>kvm-arm.wfi_trap_policy</code> 預設在兩個條件都成立時不 trap：這顆 CPU 上只有這個工作；而且 GIC 能把中斷直接送進 guest（GICv4 的 vLPI 或 vSGI）。GICv5 只看第一個條件。判斷在 <code>kvm_vcpu_should_clear_twi()</code>。</p>', { kind: 'warn' })
.conclude('睡著的 vCPU 靠中斷注入的 kick 和代班 hrtimer 叫醒。',
  { proof: 'lab 的 timer 情境 <code>wfi_exit_stat</code> 印 1（這個數字和排程有關，只當參考）。guest 端用遮住中斷的 <code>WFI</code> 迴圈，避免中斷早到後睡死。', cite: [[ARM, 'kvm_vcpu_should_clear_twi(struct kvm_vcpu *vcpu)'], [KM, 'waited = kvm_vcpu_block(vcpu);']] })

.verify('<p><code>apps/ch24-lab/run.sh irqfd timer</code> 與 <code>verify/run.sh ch24-irq-b3</code>：</p>' +
  '<pre>ch24 [irqfd]\nch24   user: write(irqfd)\nch24   user: guest took INTID 32\nch24   end: KVM_RUN returned 3 times, hvc 1, mmio user 2, mmio kernel 6\nch24 [timer]\nch24   user: timer armed\nch24   user: guest took INTID 27\nch24   end: KVM_RUN returned 3 times, hvc 1, mmio user 2, mmio kernel 3\n\nch24 irq irqfd_wakeup\nch24 irq vgic_irqfd_set_irq\nch24 irq kvm_vgic_inject_irq intid=32 level=1\nch24 irq vgic_queue_irq_unlock\nch24 irq vgic_v3_populate_lr intid=32 LR0: vINTID=32 pending=1 group1=1</pre>' +
  '<p>對照目標：兩條來源（eventfd、timer）最後都走 vGIC 進 LR，guest 在裡面收下。</p>')
.next('退出、記憶體、中斷都齊了。下回把它們組起來做 I/O：virtio。')
.emit();
