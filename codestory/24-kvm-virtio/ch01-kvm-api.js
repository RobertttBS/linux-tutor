'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const MAIN = 'virt/kvm/kvm_main.c', API = 'Documentation/virt/kvm/api.rst';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('把一台機器拆成幾個檔案描述子', {
  goal: '手上有一個代表虛擬機的東西、一個代表它的 CPU 的東西，而且生命期由一般的檔案規則管理。',
  problem: '課本把 hypervisor 畫成一層獨立的軟體，虛擬機是它管的物件。Linux 已經有行程、記憶體管理、排程器。再寫一套很浪費。要怎麼讓「虛擬機」直接用上這些東西？' })
.p('KVM 是 kernel 裡的一個子系統，對外只有一個裝置檔 <code>/dev/kvm</code> 和一組 ioctl。開它拿到系統層的 fd。在它上面建 VM 拿到 <b>VM fd</b>。在 VM fd 上建 CPU 拿到 <b>vCPU fd</b>。看下圖最下面一排：是誰讓 vCPU 跑起來。')
.fig({ type: 'tree', id: 'fds', title: 'vCPU 只是一份狀態，要有 thread 推它才會跑',
  alt: '/dev/kvm 建出 VM fd，VM fd 建出兩個 vCPU fd，每個 vCPU fd 是一份暫存器。兩個 thread 各對自己的 vCPU fd 呼叫 KVM_RUN',
  width: 390, height: 330, legend: '細箭頭：用框裡的 ioctl 建出下一層。粗箭頭：thread 推著 vCPU 跑。畫兩顆 vCPU 舉例，lab 只有一顆。',
  items: {
    k: { shape: 'box', x: 195, y: 34, w: 200, h: 48, label: '/dev/kvm', sub: 'KVM_CREATE_VM' },
    vm: { shape: 'box', x: 195, y: 122, w: 200, h: 48, label: 'VM fd', sub: 'KVM_CREATE_VCPU', tone: 'accent' },
    c0: { shape: 'box', x: 100, y: 212, w: 160, h: 48, label: 'vCPU 0 的 fd', sub: '一份暫存器', tone: 'accent' },
    c1: { shape: 'box', x: 290, y: 212, w: 160, h: 48, label: 'vCPU 1 的 fd', sub: '一份暫存器', tone: 'accent' },
    t0: { shape: 'box', x: 100, y: 300, w: 160, h: 48, label: 'thread A', sub: '呼叫 KVM_RUN' },
    t1: { shape: 'box', x: 290, y: 300, w: 160, h: 48, label: 'thread B', sub: '呼叫 KVM_RUN' } },
  edges: { a: { from: 'k', to: 'vm' }, b: { from: 'vm', to: 'c0' }, c: { from: 'vm', to: 'c1' }, d: { from: 't0', to: 'c0' }, e: { from: 't1', to: 'c1' } },
  hot: ['d', 'e'] })
.p('guest 的記憶體和虛擬裝置也掛在 VM fd 上，所有 vCPU 共用。')
.p('vCPU 不是一個 kernel thread。它只是一份狀態。<b>是呼叫 <code>KVM_RUN</code> 的那個 user thread 在「扮演」這顆 CPU</b>。所以 guest 的 CPU 時間就是那個 thread 的 CPU 時間，排程器、cgroup、<code>taskset</code> 都直接適用。')
.p('vCPU 的 ioctl 進來時先過兩道檢查：')
.code({ file: MAIN, fn: 'static long kvm_vcpu_ioctl(struct file *filp,', to: 'switch (ioctl) {', title: 'kvm_vcpu_ioctl()（前半）', from: 'if (vcpu->kvm->mm != current->mm || vcpu->kvm->vm_dead)',
  focus: { mm: 'if (vcpu->kvm->mm != current->mm || vcpu->kvm->vm_dead)', mtx: 'if (mutex_lock_killable(&vcpu->mutex))' } })
.p('第一道：建 VM 的那個位址空間才能用它。guest 的記憶體是用這個位址空間的虛擬位址描述的，換一個行程就沒有意義。第二道：<code>vcpu-&gt;mutex</code> 讓一顆 vCPU 同時只被一個 thread 操作。<b>改 KVM 時要記得：大部分 vCPU ioctl 的 handler 都可以假設自己持有這把鎖</b>；例外走上面那段 <code>kvm_arch_vcpu_unlocked_ioctl()</code>。')
.aside(`<p>文件建議 vCPU ioctl 都由建立它的那個 thread 發出。換 thread 不是錯誤，但 kernel 要重做一些以 pid 為準的設定，所以第一次會比較慢。</p>`, { kind: 'deep' })
.conclude('虛擬機是一組 fd，vCPU 是由普通 thread 推著跑的一份狀態，所以排程和資源管理不用重寫。',
  { proof: '<code>apps/ch24-lab/run.sh mmio</code> 印出 <code>KVM_GET_API_VERSION = 12</code>，接著完成建立 VM、vCPU 和執行。', cite: [API, 'vcpu ioctls should be issued from the same thread'] })

.section('用自己的一段記憶體當 guest 的實體記憶體', {
  goal: 'guest 看到一段從 <code>0x40000000</code> 開始的實體記憶體，內容是我們寫好的機器碼。',
  problem: 'guest 認為自己有實體記憶體。host 的實體記憶體歸 host 的配置器管，不能整塊交出去。user 程式手上只有虛擬位址。要用什麼方式描述「guest 的這段實體位址在哪裡」？' })
.p('答案是一張表，每一列叫 <b>memory slot</b>：guest 實體位址（IPA）的起點、長度、對應的 user 虛擬位址。下圖是實驗程式登記的那一列，看箭頭把哪兩段接起來：')
.fig({ type: 'tree', id: 'slot', title: 'guest 的實體記憶體，就是行程裡的一段',
  alt: '左邊是 guest 的實體位址，0x40000000 起的 64 MiB 由 slot 0 接到右邊行程 mmap 出來的 mem。0x09000000 沒有 slot，碰到就退出',
  width: 390, height: 262, legend: '高度不按比例。位址和大小是 lab 的值。灰色：沒有 slot 涵蓋。',
  items: {
    h1: { shape: 'text', x: 100, y: 18, size: 14, label: 'guest 的實體位址' }, h2: { shape: 'text', x: 298, y: 18, size: 14, label: '行程的虛擬位址' },
    g0: { shape: 'box', x: 100, y: 62, w: 172, h: 48, label: '0x09000000', sub: '沒有 slot', tone: 'mute' },
    g1: { shape: 'box', x: 100, y: 162, w: 172, h: 100, label: 'slot 0：64 MiB', sub: '0x40000000 起', tone: 'accent' },
    u0: { shape: 'box', x: 298, y: 62, w: 148, h: 48, label: '程式、stack' },
    u1: { shape: 'box', x: 298, y: 162, w: 148, h: 100, label: 'mem：64 MiB', sub: '用 mmap 拿到的', tone: 'accent' },
    n: { shape: 'text', x: 14, y: 246, size: 14, anchor: 'start', label: '碰到 0x09000000 就退出，當成裝置處理' } },
  edges: { a: { from: 'g1', to: 'u1' } }, hot: ['a'] })
.p('guest 的 PC 從 <code>0x40000000</code> 開始，所以它執行的第一條指令就放在 <code>mem</code> 的開頭。<code>0x09000000</code> 沒有 slot，KVM 把這種存取當成 <b>MMIO</b>（讀寫裝置暫存器）處理。')
.p('<code>KVM_SET_USER_MEMORY_REGION</code> 只做登記和檢查：')
.code({ file: MAIN, fn: 'static int kvm_set_memory_region(struct kvm *kvm,', from: '/* General sanity checks */', to: '/* We can read the guest memory with __xxx_user() later on. */', focus: { sz: 'if ((mem->memory_size & (PAGE_SIZE - 1)) ||', gpa: 'if (mem->guest_phys_addr & (PAGE_SIZE - 1))' } })
.p('長度、guest 位址、user 位址都要對齊 host 的 page。這裡<b>不配置任何 page，也不建任何 page table</b>。page 到 guest 碰到時才找（第 4 回）。slot 之間在同一個位址空間裡不可以重疊。')
.aside('<p>slot 表的讀者（處理 guest fault 的路徑）很多、寫者很少。KVM 用兩份表輪替：改好沒在用的那一份，換指標，再用 <code>synchronize_srcu</code> 等讀者離開。讀者只需要 <code>srcu_read_lock(&amp;kvm-&gt;srcu)</code>。改這裡的程式時要守的規矩：拿著 <code>kvm-&gt;srcu</code> 讀鎖時不可以再拿 <code>kvm-&gt;slots_lock</code>，否則和寫者互等。</p>', { kind: 'deep' })
.conclude('guest 的實體記憶體就是 user 行程的一段虛擬記憶體，memory slot 只記對應關係。',
  { proof: 'lab 的 <code>mmap</code> 64 MiB 加上一個 slot 之後，guest 直接從 <code>0x40000000</code> 開始執行；<code>ch24-exit-b3</code> 量到第一次退出是指令抓取的 fault（EC=0x20），之後同一頁不再 fault。', cite: [[API, 'Slots may not overlap in guest physical address space.'], ['Documentation/virt/kvm/locking.rst', 'synchronize_srcu(&kvm->srcu)']] })

.section('用共享頁把退出原因交給 user', {
  goal: '<code>KVM_RUN</code> 回來時，user 知道為什麼回來，需要的資料也拿到了。',
  problem: 'ioctl 的回傳值只有一個整數。guest 可能因為很多原因停下來：存取裝置、要求關機、出錯。有些還要雙向傳資料，例如 guest 讀裝置時，user 要把值交回去。' })
.p('每個 vCPU fd 可以 <code>mmap</code> 出一個 <code>struct kvm_run</code>。kernel 和 user 讀寫同一塊記憶體。存取裝置而退出時，用到的是這幾個欄位：')
.code({ file: 'include/uapi/linux/kvm.h', fn: '/* KVM_EXIT_MMIO */', from: '/* KVM_EXIT_MMIO */', to: '} mmio;', end: '} mmio;', title: 'struct kvm_run 裡給 MMIO 用的欄位', focus: { a: '__u64 phys_addr;', w: '__u8  is_write;' } })
.p(`讀裝置時的協定分兩步。第一步 <code>KVM_RUN</code> 回來，${r('proto-who', 'user')} 看到 <code>is_write=0</code>，把值填進 <code>data</code>。第二步再呼叫一次 <code>KVM_RUN</code>，kernel 一進來先把值搬進 guest 的暫存器。看下圖的 w2 和 PC 各在哪一步才變：`)
.fig({ type: 'anim', id: 'proto', title: '一條讀取指令，要兩次 KVM_RUN 才做完',
  alt: 'guest 讀裝置暫存器而退出。KVM 把位址寫進共享頁，KVM_RUN 返回。user 填好資料，再呼叫 KVM_RUN，資料才進 guest 的 w2，PC 才往前',
  width: 390, height: 252, legend: '情境是 lab 的 mmio，程式碼節錄自 2 個函式，有縮短。程式碼的 data 是區域變數，值來自共享頁的 data。第 1、4、7、8 步在 guest、user 或別的函式裡，所以沒有重點行。',
  code: { cite: 'arch/arm64/kvm/mmio.c',
    lines: ['// io_mem_abort()：KVM 裡沒人認領', 'run->mmio.is_write	= is_write;', 'run->mmio.phys_addr	= fault_ipa;', 'run->mmio.len		= len;', 'run->exit_reason	= KVM_EXIT_MMIO;', 'return 0;',
      '// kvm_handle_mmio_return()：下一次', 'if (!kvm_vcpu_dabt_iswrite(vcpu)) {', '    data = kvm_mmio_read_buf(…, len);', '    vcpu_set_reg(vcpu, …, data);', '}', 'kvm_incr_pc(vcpu);'],
    src: [[], null, null, null, null, null, [], null, 'data = kvm_mmio_read_buf(run->mmio.data, len);', 'vcpu_set_reg(vcpu, kvm_vcpu_dabt_get_rd(vcpu), data);', null, null] },
  items: {
    g: { shape: 'box', x: 92, y: 83, w: 172, h: 158 }, gt: { shape: 'text', x: 92, y: 23, size: 14, label: 'guest 的 vCPU' },
    pc: { shape: 'box', x: 92, y: 70, w: 152, h: 48, label: 'PC：ldr w2', sub: '這條讀取' }, w2: { shape: 'box', x: 92, y: 130, w: 152, h: 44, label: 'w2 = 舊值' },
    f: { shape: 'box', x: 298, y: 83, w: 172, h: 158 }, ft: { shape: 'text', x: 298, y: 23, size: 14, label: '共享頁 kvm_run' },
    ad: { shape: 'box', x: 298, y: 70, w: 152, h: 48, label: '位址：空', tone: 'mute' }, da: { shape: 'box', x: 298, y: 130, w: 152, h: 44, label: 'data：空', tone: 'mute' },
    who: { shape: 'box', x: 195, y: 214, w: 330, h: 48, label: '正在執行：guest', sub: '第一次 KVM_RUN', tone: 'accent' } },
  edges: { a: { from: 'pc', to: 'ad' }, d: { from: 'da', to: 'w2' } }, hidden: ['a', 'd'],
  steps: [
    { say: 'guest 執行一條讀取指令。0x09000028 沒有 slot，硬體查不到，於是退出。', hot: ['pc'] },
    { say: 'KVM 把位址、長度、方向寫進共享頁。', line: 2, set: { who: { label: '正在執行：KVM' }, ad: { label: '0x09000028', sub: '讀 4 bytes', tone: 'warn' } }, show: ['a'], hot: ['a', 'ad'] },
    { say: 'KVM_RUN 回到 user。這條讀取還沒做完：w2 還是舊值，PC 也沒動。', line: 5, set: { who: { label: '正在執行：user', sub: 'KVM_RUN 已返回' } }, hide: ['a'], hot: ['who'] },
    { say: 'user 看到是讀取，把裝置的值填進 data。', set: { da: { label: "data：'!'", tone: 'ok' } }, hot: ['da'] },
    { say: 'user 再呼叫一次 KVM_RUN。KVM 先把 data 搬進 w2。', line: 9, set: { who: { label: '正在執行：KVM', sub: '第二次 KVM_RUN' }, w2: { label: "w2 = '!'", tone: 'ok' } }, show: ['d'], hot: ['d', 'w2'] },
    { say: 'KVM 記下「PC 要往前一條」。這時只設旗標，PC 還沒動。', line: 11, set: { pc: { sub: '已記下：要往前', tone: 'warn' } }, hide: ['d'], hot: ['pc'] },
    { say: '進 guest 之前，KVM 看到旗標，才把 PC 改成下一條。', set: { pc: { label: 'PC：下一條', sub: 'ldr 做完了', tone: 'ok' } }, hot: ['pc'] },
    { say: '進 guest，從下一條繼續。guest 不知道中間停過。', set: { who: { label: '正在執行：guest' } }, hot: ['who'] } ] })
.p('第一次 <code>KVM_RUN</code> 只帶出「要讀哪裡」，第二次才收下答案。收下答案的是 <code>kvm_handle_mmio_return()</code>，它在 <code>KVM_RUN</code> 的開頭就被呼叫：')
.code({ file: 'arch/arm64/kvm/arm.c', fn: 'int kvm_arch_vcpu_ioctl_run(struct kvm_vcpu *vcpu)', to: 'vcpu_load(vcpu);', title: 'kvm_arch_vcpu_ioctl_run()（前半）', focus: { m: 'ret = kvm_handle_mmio_return(vcpu);' } })
.p('注意順序的意義：<b>guest 的那條 load 指令在退出時還沒完成</b>。user 如果沒有再呼叫 <code>KVM_RUN</code> 就去讀暫存器，看到的是舊值。migration 之類的程式要先讓未完成的 MMIO 收尾。文件要求再跑一次 <code>KVM_RUN</code>（可以設 <code>immediate_exit</code> 讓它不進 guest）。')
.aside('<p>寫入不需要回傳值，但仍要等下一次 <code>KVM_RUN</code> 才把 guest 的 PC 往後移：<code>kvm_handle_mmio_return()</code> 尾端的 <code>kvm_incr_pc()</code> 讀寫都會走到。</p>', { kind: 'deep' })
.conclude('<b>手法：高頻、雙向的介面用一塊 mmap 的共享頁傳參數，ioctl 只負責「開始」。</b>',
  { proof: '<code>run.sh mmio</code> 印出 <code>read  0x9000028 len 4</code> 後由 user 回填 <code>!</code>，下一行 guest 就把 <code>!</code> 寫出來：<code>write 0x9000000 len 4  \'!\'</code>。', cite: [API, 'with an unmasked signal pending or with the immediate_exit field set'] })

.section('讓 CPU 從一個確定的狀態起步', {
  goal: 'vCPU 的暫存器是我們指定的值，guest 從第一條指令開始跑。',
  problem: '剛建出來的 vCPU 還沒有型號，也沒有暫存器值。實機的 CPU 上電後有固定的復位狀態。虛擬的 CPU 誰來給？而且 user 要能指定 PC，不然 guest 不知道從哪裡開始。' })
.p('arm64 要先呼叫 <code>KVM_ARM_VCPU_INIT</code> 選型號和功能（例如 PSCI 0.2）。它做的是一次「復位」。之後才用 <code>KVM_SET_ONE_REG</code> 一個一個寫暫存器。實驗程式寫兩個：<code>pc = 0x40000000</code>，<code>x0 = 情境編號</code>。')
.code({ file: 'arch/arm64/kvm/reset.c', fn: 'void kvm_reset_vcpu(struct kvm_vcpu *vcpu)', from: '/* Reset core registers */', to: 'kvm_timer_vcpu_reset(vcpu);', title: 'kvm_reset_vcpu()（節錄：復位的四個部分）',
  focus: { core: 'kvm_reset_vcpu_core(vcpu);', sys: 'kvm_reset_sys_regs(vcpu);', psci: 'kvm_reset_vcpu_psci(vcpu, &reset_state);', tm: 'kvm_timer_vcpu_reset(vcpu);' } })
.p('順序有意義：先一般暫存器和系統暫存器回到預設值，<b>再</b>套上 PSCI 要求的起始狀態，最後復位 timer。復位值在 guest 裡看起來就是「剛上電」：MMU 關著、中斷遮住、EL1。所以 lab 的 guest 一開始不需要任何設定就能用實體位址執行。')
.p('<code>KVM_SET_ONE_REG</code> 用一個 64 位元的 ID 指名一個暫存器。ID 編進了架構、大小、類別和編號。<b>新增可存取的暫存器等於新增使用者 ABI</b>：migration 的來源端和目的端靠它搬狀態，加了就不能隨便拿掉。')
.fig({ type: 'struct', id: 'ids', name: 'KVM_SET_ONE_REG 的 ID（lab 寫 PC 時）', fields: [
    { id: 'i-arch', name: 'KVM_REG_ARM64', type: '架構' },
    { id: 'i-size', name: 'KVM_REG_SIZE_U64', type: '大小' },
    { id: 'i-core', name: 'KVM_REG_ARM_CORE', type: '類別', note: '一般暫存器、SP、PC、PSTATE' },
    { id: 'i-num', name: 'KVM_REG_ARM_CORE_REG(regs.pc)', type: '編號', note: 'struct kvm_regs 裡的位移' } ] })
.conclude('vCPU 的狀態是 user 經由 <code>KVM_ARM_VCPU_INIT</code> 和 one-reg 介面建立的，復位值讓 guest 像剛上電。',
  { proof: 'lab 只寫了 PC 和 x0，guest 就在 MMU 關閉下執行到 <code>hvc</code>；<code>run.sh mmio</code> 最後印出 <code>hvc 1</code>。', cite: ['arch/arm64/kvm/arm.c', 'vcpu_reset_hcr(vcpu);'] })

.section('讓自己看得到 KVM 走了哪條路', {
  goal: '不下斷點，也能數出退出了幾次、原因是什麼。',
  problem: 'KVM 的行為大多藏在 <code>KVM_RUN</code> 裡面。guest 退出了 1000 次但 user 只看到 3 次，是正常的。除錯和調效能時，先要有數字。' })
.p('兩個現成的工具。第一個是每個 vCPU 的統計 fd：<code>KVM_GET_STATS_FD</code>。arm64 的 vCPU 計數器定義在這裡：')
.code({ file: 'arch/arm64/kvm/guest.c', fn: 'const struct kvm_stats_desc kvm_vcpu_stats_desc[] = {', focus: { u: 'STATS_DESC_COUNTER(VCPU, mmio_exit_user),', k: 'STATS_DESC_COUNTER(VCPU, mmio_exit_kernel),', all: 'STATS_DESC_COUNTER(VCPU, exits)' } })
.p('<code>exits</code> 是「離開 guest」的總次數。<code>mmio_exit_user</code> 和 <code>mmio_exit_kernel</code> 分開算，第 3 回和第 6 回的重點就在讓前者變少。第二個工具是 tracepoint：<code>events/kvm/</code> 底下的 <code>kvm_entry</code>、<code>kvm_exit</code>、<code>kvm_guest_fault</code>。lab 的 <code>fault</code> 情境就是數 <code>kvm_guest_fault</code> 的行數。')
.fig({ type: 'table', id: 'tools', cols: ['想知道', '看哪裡'], rows: [
    { cells: ['退出總數、MMIO 在哪裡收掉', 'vCPU 的 stats fd'] },
    { cells: ['每次退出的原因與 PC', 'tracepoint <code>kvm_exit</code>'] },
    { cells: ['guest fault 的 IPA', 'tracepoint <code>kvm_guest_fault</code>'] },
    { cells: ['回到 user 的原因', 'tracepoint <code>kvm_userspace_exit</code>'] } ] })
.aside('<p><code>exits</code> 裡包含 host 自己的中斷造成的退出，例如 timer tick。它的值每次跑都不一樣。要做可重複的比較，看 <code>mmio_exit_*</code>、<code>hvc_exit_stat</code> 或 tracepoint 的特定事件。</p>', { kind: 'warn' })
.conclude('<b>手法：先用計數器定位，再用 tracepoint 看細節</b>；兩者都不必改 kernel。',
  { proof: '<code>run.sh mmio</code> 印 <code>mmio user 4, mmio kernel 0</code>，跟它印出的 4 次 MMIO 一致。', cite: ['Documentation/virt/kvm/api.rst', '4.133 KVM_GET_STATS_FD'] })

.verify('<p><code>apps/ch24-lab/build.sh &amp;&amp; apps/ch24-lab/run.sh mmio</code>（QEMU 用 <code>-M virt,virtualization=on</code>）：</p>' +
  '<pre>ch24 KVM_GET_API_VERSION = 12\nch24 [mmio]\nch24   user: read  0x9000028 len 4 -> \'!\'\nch24   user: write 0x9000000 len 4  \'h\'\nch24   user: write 0x9000000 len 4  \'i\'\nch24   user: write 0x9000000 len 4  \'!\'\nch24   end: KVM_RUN returned 5 times, hvc 1, mmio user 4, mmio kernel 0</pre>' +
  '<p>對照目標：一台只有 64 MiB 記憶體和一顆 CPU 的機器跑起來了。<code>KVM_RUN</code> 回來 5 次：4 次 MMIO，1 次是 guest 用 <code>hvc</code> 要求關機（PSCI <code>SYSTEM_OFF</code>）。</p>')
.next('API 那一側看起來很簡單。<code>KVM_RUN</code> 裡面要把整顆 CPU 換成另一個人。下回看 EL2 和 world switch。')
.emit();
