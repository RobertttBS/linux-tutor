'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const MMU = 'arch/arm64/kvm/mmu.c', KM = 'virt/kvm/kvm_main.c', KH = 'include/linux/kvm_host.h';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('<p>上回：退出的原因在 <code>ESR_EL2</code>，查表派給 handler。guest 的第一次退出是指令抓取的 abort（EC=0x20）。</p><p>memory slot 只記了「這段 IPA 對應那段 user 位址」，一頁都沒接。這回接上它。</p>')

.section('讓 guest 以為自己擁有實體記憶體', {
  goal: 'guest 照常管理它的 page table，host 仍然完全控制每一頁實體記憶體落在哪裡。',
  problem: 'guest kernel 自己會建 page table，把虛擬位址翻成它以為的實體位址。課本的做法是 <b>shadow page table</b>：hypervisor 偷偷維護一份合併過的表，guest 每改一次 page table 就要攔下來同步。很複雜，退出也多。' })
.p('arm64 硬體提供兩階段轉換。<b>stage-1</b> 由 guest 控制：guest 虛擬位址到 IPA（guest 以為的實體位址）。<b>stage-2</b> 由 host 控制：IPA 到真正的實體位址。硬體查 TLB miss 時兩層都走。guest 改自己的 stage-1 不必退出。')
.fig({ type: 'flow', id: 'two', title: '一次記憶體存取的兩段翻譯', nodes: [
    { id: 'va', label: 'guest VA', kind: 'note', col: 1, row: 1 },
    { id: 'ipa', label: 'IPA', sub: 'guest 以為的實體位址', kind: 'mem', col: 2, row: 1 },
    { id: 'pa', label: 'host PA', kind: 'mem', col: 3, row: 1 },
    { id: 's1', label: 'stage-1', sub: 'guest 的 TTBR', kind: 'note', col: 1, row: 2 },
    { id: 's2', label: 'stage-2', sub: 'VTTBR_EL2', kind: 'note', col: 2, row: 2 } ],
  edges: [ { from: 'va', to: 'ipa', kind: 'data', label: 'stage-1' }, { from: 'ipa', to: 'pa', kind: 'data', label: 'stage-2' } ] })
.p('lab 的 guest 根本沒開 MMU，所以它的位址就是 IPA。stage-2 還是照樣作用。')
.conclude('<b>stage-2 把「guest 的實體記憶體」變成另一層虛擬記憶體</b>，guest 的 page table 操作不必攔。',
  { proof: '<code>ch24-world-b3</code>：進 guest 時 <code>HCR_EL2.VM=1</code>、<code>VTTBR_EL2</code> 非 0。', cite: ['arch/arm64/kvm/hyp/vhe/switch.c', '__load_stage2(vcpu->arch.hw_mmu);'] })

.section('從故障位址找到它屬於誰', {
  goal: '知道這個 IPA 是缺頁的記憶體、是裝置，還是 guest 犯的錯。',
  problem: 'stage-2 沒有映射就會 abort。原因可能是記憶體還沒接、唯讀頁被寫、或那根本是裝置位址。三種要走三條路。' })
.code({ file: MMU, fn: 'int kvm_handle_guest_abort(struct kvm_vcpu *vcpu)', from: 'gfn = ipa >> PAGE_SHIFT;', to: 'if (kvm_is_error_hva(hva) || (write_fault && !writable)) {', title: 'kvm_handle_guest_abort()（節錄）', focus: { g: 'gfn = ipa >> PAGE_SHIFT;', m: 'memslot = gfn_to_memslot(kvm, gfn);', h: 'hva = gfn_to_hva_memslot_prot(memslot, gfn, &writable);' } })
.p('IPA 換成頁號（gfn），查 slot，得到 user 位址（hva）。查不到（或寫到唯讀 slot）就走上回的 MMIO 路徑。查得到才是「補記憶體」：')
.code({ file: MMU, fn: 'int kvm_handle_guest_abort(struct kvm_vcpu *vcpu)', from: 'if (esr_fsc_is_access_flag_fault(esr)) {', to: 'ret = kvm->arch.vm_s2_ops->vm_mem_abort(&s2fd);', title: 'kvm_handle_guest_abort()（節錄：後半）', focus: { af: 'handle_access_fault(vcpu, fault_ipa);', v: 'ret = kvm->arch.vm_s2_ops->vm_mem_abort(&s2fd);' } })
.p('access flag fault 只要把頁標回「最近用過」。其他走 <code>vm_mem_abort</code>，一般 VM 是 <code>user_mem_abort()</code>（用 guest_memfd 的 slot 走另一條）。')
.aside('<p>為什麼 MMIO 判斷要在 <code>srcu_read_lock</code> 之下？因為 slot 表可能同時被另一個 thread 換掉。整個 fault 處理都在 <code>kvm-&gt;srcu</code> 讀臨界區裡。</p>', { kind: 'deep' })
.conclude('用 memslot 查 IPA：查得到是記憶體，查不到的一般 load／store 是 MMIO。',
  { proof: '<code>ch24-s2-b3</code>：<code>0x40000000</code>、<code>0x42000000</code> 走到 stage-2 map；<code>0x09000000</code> 的存取在 <code>ch24-exit-b3</code> 走 MMIO（<code>exit_reason=6</code>）。', cite: [MMU, 'if (kvm_slot_has_gmem(s2fd->memslot))'] })

.section('讓 guest 的錯誤回到 guest 身上', {
  goal: 'guest 亂存取時，壞掉的是 guest，host 和 VMM 不受影響。',
  problem: '查不到 slot 不一定是裝置。guest 可能跳到不存在的位址執行，或把 page table 指到 slot 外面。這些沒有辦法「模擬」。丟回 user 也沒用。' })
.p('<code>kvm_handle_guest_abort()</code> 在走 MMIO 之前先濾掉這幾種：')
.code({ file: MMU, fn: 'int kvm_handle_guest_abort(struct kvm_vcpu *vcpu)', near: 2513, from: 'if (is_iabt) {', to: 'ipa |= FAR_TO_FIPA_OFFSET(kvm_vcpu_get_hfar(vcpu));', toNear: 2545, title: 'kvm_handle_guest_abort()（節錄：slot 外的存取）',
  focus: { i: 'ret = -ENOEXEC;', p: 'ret = kvm_inject_sea_dabt(vcpu, kvm_vcpu_get_hfar(vcpu));', c: 'kvm_incr_pc(vcpu);' } })
.p('指令抓取落在 slot 外：注入一個 external abort 給 guest。guest 的 stage-1 page table 走訪落在 slot 外（<code>S1PTW</code>）：同樣注入。對 slot 外做 cache 維護指令：直接跳過。剩下的才當成 MMIO。')
.p('<b>手法的重點是「誰的錯就回給誰」</b>。寫 VMM 時的推論：guest 出現 external abort，先檢查 memory slot 有沒有涵蓋 guest 以為有的記憶體。')
.fig({ type: 'table', id: 'outside', title: 'slot 外的存取', cols: ['情況', 'KVM 的處理'], rows: [
    { cells: ['指令抓取', '注入 abort 給 guest'], cls: 'bad' },
    { cells: ['stage-1 page table 走訪', '注入 abort 給 guest'], cls: 'bad' },
    { cells: ['cache 維護指令', '跳過'] },
    { cells: ['一般 load／store', '當 MMIO'], cls: 'ok' } ] })
.conclude('slot 外的存取只有一般 load／store 算 MMIO，其他注入錯誤或忽略。',
  { proof: '未確認：可改 guest 組語跳到 <code>0x50000000</code>，觀察它的 sync handler 回報的 <code>ESR</code>。lab 的 <code>REG_BAD</code> 會印出來。', cite: [MMU, 'if (kvm_is_error_hva(hva) && esr_dabt_is_cm(esr)) {'] })

.section('用 host 的記憶體管理拿到實體頁', {
  goal: '得到一個實體頁框，swap、COW、huge page 全部照 host 的規則運作。',
  problem: 'guest 記憶體是 user 的匿名頁。它可能還沒配置、被換出、或是 fork 後的 COW 頁。KVM 不該自己處理這些。' })
.p('<code>user_mem_abort()</code> 只有三步：拿頁、算權限、建映射。')
.code({ file: MMU, fn: 'static int user_mem_abort(const struct kvm_s2_fault_desc *s2fd,', from: 'ret = kvm_s2_fault_pin_pfn(s2fd, &s2vi);', to: 'return kvm_s2_fault_map(s2fd, &s2vi, prot, memcache, result);', title: 'user_mem_abort()（後半）', skip: [['if (ret == -EHWPOISON) {', 'if (ret != 1)']],
  focus: { p: 'ret = kvm_s2_fault_pin_pfn(s2fd, &s2vi);', c: 'ret = kvm_s2_fault_compute_prot(s2fd, &s2vi, &prot);', m: 'return kvm_s2_fault_map(s2fd, &s2vi, prot, memcache, result);' } })
.p('拿頁的那一步呼叫 <code>__kvm_faultin_pfn()</code>，等於替 guest 在 host 上做一次缺頁。<b>KVM 不自己配置 guest 記憶體</b>。stage-2 page table 本身要用的頁，先在不持鎖時從 memcache 預先裝滿（<code>topup_mmu_memcache()</code>），之後持鎖時不必再配置。')
.conclude('<b>手法：借用行程既有的缺頁機制</b>；拿鎖前先把會用到的記憶體備好。',
  { proof: '<code>run.sh fault</code> 的第一遍 512 次 stage-2 fault，第二遍 0 次。', cite: [MMU, 's2vi->pfn = __kvm_faultin_pfn(s2fd->memslot, get_canonical_gfn(s2fd, s2vi),'] })

.section('不讓舊的實體頁被接回去', {
  goal: 'host 收走一頁的同時 guest 正在缺頁，guest 不會拿到已經釋放的頁。',
  problem: '拿頁時不能持著 <code>mmu_lock</code>（拿頁可能睡眠，例如 swap in）。拿到頁、到寫進 stage-2 之間有一段空窗。這時 host 把該頁 swap 出去或遷移，手上的 pfn 就是舊的。' })
.p('KVM 向 mm 註冊 <b>mmu notifier</b>：host 要改動這段位址前先通知，改完再通知。通知之中：')
.code({ file: KM, fn: 'void kvm_mmu_invalidate_start(struct kvm *kvm)', from: 'lockdep_assert_held_write(&kvm->mmu_lock);', to: 'kvm->mmu_invalidate_in_progress++;', title: 'invalidate 開始', focus: { p: 'kvm->mmu_invalidate_in_progress++;' } })
.code({ file: KM, fn: 'void kvm_mmu_invalidate_end(struct kvm *kvm)', from: 'kvm->mmu_invalidate_seq++;', to: 'kvm->mmu_invalidate_in_progress--;', title: 'invalidate 結束', focus: { s: 'kvm->mmu_invalidate_seq++;', w: 'smp_wmb();', p: 'kvm->mmu_invalidate_in_progress--;' } })
.p('缺頁端在拿頁之前記下序號 <code>mmu_seq</code>（查完 VMA、還沒放 <code>mmap_read_lock</code> 時），持鎖準備寫入前檢查：')
.code({ file: KH, fn: 'static inline int mmu_invalidate_retry(struct kvm *kvm, unsigned long mmu_seq)', from: 'if (unlikely(kvm->mmu_invalidate_in_progress))', to: 'return 0;', title: 'mmu_invalidate_retry()（節錄）', focus: { a: 'if (unlikely(kvm->mmu_invalidate_in_progress))', b: 'smp_rmb();', c: 'if (kvm->mmu_invalidate_seq != mmu_seq)' } })
.fig({ type: 'table', id: 'race', title: '兩邊的步驟', cols: ['缺頁端', 'host 收回端'], rows: [
    { cells: ['查 VMA，記下 <code>mmu_seq</code>', ''] },
    { cells: ['拿實體頁（可能睡眠）', 'invalidate_start：計數 +1，拆 stage-2'] },
    { cells: ['', '改動 host page table、釋放舊頁'] },
    { cells: ['', 'invalidate_end：序號 +1，計數 -1'] },
    { cells: ['持 mmu_lock，檢查到序號變了', ''], cls: 'bad' },
    { cells: ['放掉頁，回 guest 再 fault 一次', ''], cls: 'ok' } ] })
.p('檢查失敗回 <code>-EAGAIN</code>，<code>kvm_s2_fault_map()</code> 轉成 0，guest 重做那條指令、重新 fault。<b>改這段程式的不變量</b>：寫進 stage-2 的每項 host 資訊，從讀到它到寫完，中間的失效都要擋得住。現在的程式分三類：')
.fig({ type: 'table', id: 'inv', title: '三類 host 資訊各靠什麼保護', cols: ['資訊', '何時讀', '靠什麼'], rows: [
    { cells: ['VMA、由它算的頁大小、<code>vm_flags</code>', '記 <code>mmu_seq</code> 之前', '讀的當下持 <code>mmap_read_lock</code>；放鎖後靠序號檢查'] },
    { cells: ['pfn（<code>__kvm_faultin_pfn()</code>）', '記序號之後、不持鎖', '持 <code>mmu_lock</code> 後的序號檢查'] },
    { cells: ['host page table 的映射大小（<code>transparent_hugepage_adjust()</code>）', '檢查通過之後', '一直持著 <code>mmu_lock</code>'] } ] })
.aside('<p><code>kvm_fault_lock()</code> 在一般模式拿讀鎖，多個 vCPU 的缺頁可以並行。所以 stage-2 的更新要能處理別人同時改同一格（walker 回 <code>-EAGAIN</code>）。收回端拿寫鎖。pKVM 模式缺頁端也拿寫鎖。</p>', { kind: 'deep' })
.conclude('<b>手法：序號加進行中計數的樂觀重試</b>，不在拿頁時持鎖。',
  { proof: '未確認：可在 lab 裡對 guest 記憶體呼叫 <code>madvise(MADV_DONTNEED)</code> 再看 <code>kvm_guest_fault</code> 是否再次出現。本章未實測這個競態。', cite: [[MMU, 'if (mmu_invalidate_retry(kvm, s2vi->mmu_seq))'], [MMU, 's2vi->mmu_seq = kvm->mmu_invalidate_seq;']] })

.section('用權限位元記住誰被寫過', {
  goal: 'host 能知道 guest 寫了哪些頁，或讓某些頁唯讀，不需要 guest 配合。',
  problem: 'live migration 要一邊跑 guest 一邊複製記憶體，之後只重傳改過的頁。host 看不到 guest 的 stage-1。哪裡可以看到寫入？' })
.p('stage-2 的每一格有自己的讀、寫、執行權限。建映射時由 <code>kvm_s2_fault_compute_prot()</code> 決定：')
.code({ file: MMU, fn: 'static int kvm_s2_fault_compute_prot(const struct kvm_s2_fault_desc *s2fd,', from: '*prot = KVM_PGTABLE_PROT_R;', to: '*prot |= KVM_PGTABLE_PROT_X;', toNear: 2114, title: 'kvm_s2_fault_compute_prot()（節錄）',
  focus: { r: '*prot = KVM_PGTABLE_PROT_R;', w: '*prot |= KVM_PGTABLE_PROT_W;', x: 'if (kvm_s2_fault_is_exec(s2fd))' } })
.p('寫權限有條件：host 那一頁可寫，<b>而且</b>（沒有開 dirty logging，或這次本來就是寫入）。開了 logging 時，讀觸發的缺頁只給讀權限。之後第一次寫會再 fault 一次（permission fault），那時記一筆 dirty，再放寬權限。')
.p('打開 logging 時，既有的映射要先全部改成唯讀。例外：user 開了 <code>KVM_DIRTY_LOG_INITIALLY_SET</code> 時不在這一步做，改由之後的 <code>KVM_CLEAR_DIRTY_LOG</code> 分批寫保護。一般情況：')
.code({ file: MMU, fn: 'static void kvm_mmu_wp_memory_region(struct kvm *kvm, int slot)', from: 'write_lock(&kvm->mmu_lock);', to: 'kvm_flush_remote_tlbs_memslot(kvm, memslot);', focus: { wp: 'kvm_stage2_wp_range(&kvm->arch.mmu, start, end);', tlb: 'kvm_flush_remote_tlbs_memslot(kvm, memslot);' } })
.p('順序不能反：<b>先改 page table，再刷 TLB</b>。其他 CPU 的 TLB 裡可能還有可寫的舊項目，沒刷掉，之後的寫入就不會被記到。')
.p('<code>user_mem_abort()</code> 尾端把成功寫入映射的頁記成 dirty：')
.code({ file: MMU, fn: 'static int kvm_s2_fault_map(const struct kvm_s2_fault_desc *s2fd,', from: '/* Mark the page dirty only if the fault is handled successfully. */', to: 'gpa_to_gfn(canonical_ipa));', focus: { d: 'mark_page_dirty_in_slot(kvm, s2fd->memslot,' } })
.conclude('<b>手法：用 page table 權限當寫入偵測器</b>，需要時寫保護、fault 時記錄、再放行。',
  { proof: '未確認：可在 lab 加 <code>KVM_MEM_LOG_DIRTY_PAGES</code> 和 <code>KVM_GET_DIRTY_LOG</code> 驗證；本章未實測。', cite: [[MMU, 'if (new->flags & KVM_MEM_LOG_DIRTY_PAGES) {'], ['Documentation/virt/kvm/api.rst', '4.8 KVM_GET_DIRTY_LOG']] })

.section('讓一次故障蓋住很多頁', {
  goal: 'host 用大頁時，guest 一次缺頁就接上整塊。',
  problem: '4K 映射一次只蓋 4 KiB。guest 用 1 GiB 記憶體要缺頁 26 萬次，stage-2 page table 也很大。' })
.p('KVM 看 host VMA 的頁大小，決定 stage-2 能用多大：')
.code({ file: MMU, fn: 'static short kvm_s2_resolve_vma_size(const struct kvm_s2_fault_desc *s2fd,', from: 'if (memslot_is_logging(s2fd->memslot)) {', to: 'case PUD_SHIFT:', title: 'kvm_s2_resolve_vma_size()（節錄）', focus: { log: 's2vi->max_map_size = PAGE_SIZE;', shift: 'vma_shift = get_vma_page_shift(vma);' } })
.p('開了 dirty logging（migration 用）就一律 4K，才能逐頁追蹤哪些被寫。另外，一般 VMA 背後若是 THP，<code>transparent_hugepage_adjust()</code> 會放大到 PMD。兩者都要求 IPA 和 host 位址在大頁內的偏移一致，否則退回 4K。')
.fig({ type: 'table', id: 'sz', title: '同一段 guest 程式，兩種 host 記憶體', cols: ['host 端', '一次 map 的大小', '512 個 4K page 的 fault 數'], rows: [
    { cells: ['<code>MADV_NOHUGEPAGE</code>', '0x1000', '512'] },
    { cells: ['<code>MADV_HUGEPAGE</code>', '0x200000', '1'], cls: 'ok' } ] })
.aside('<p>2 MiB 的前提是配得到 huge page。記憶體碎片化時 THP 會退回 4K，fault 數就變多。slot 的 <code>userspace_addr</code> 與 <code>guest_phys_addr</code> 在 2 MiB 內不對齊時也只能用 4K，lab 特地把 <code>mmap</code> 的結果對齊 2 MiB。</p>', { kind: 'warn' })
.conclude('stage-2 的映射大小跟著 host 的 backing 走；VMM 的記憶體配置決定 guest 的缺頁成本。',
  { proof: '<code>ch24-s2-b3</code> 量到 <code>size=0x1000</code>；<code>ch24-huge-b3</code> 量到 <code>ipa=0x42000000 size=0x200000</code>。lab 印 512 對 1。', cite: [MMU, 'if (mapping_size == PAGE_SIZE && s2vi->max_map_size != PAGE_SIZE) {'] })

.verify('<p><code>verify/run.sh ch24-s2-b3 ch24-huge-b3</code> 與 <code>apps/ch24-lab/run.sh fault huge</code>：</p>' +
  '<pre>ch24 s2 map ipa=0x40000000 size=0x1000 R=1 W=1 X=1\nch24 s2 map ipa=0x42000000 size=0x1000 R=1 W=1 X=1\nch24 s2 map ipa=0x42001000 size=0x1000 R=1 W=1 X=1\nch24 s2 map ipa=0x40000000 size=0x200000 R=1 W=1 X=1\nch24 s2 map ipa=0x42000000 size=0x200000 R=1 W=1 X=1\nch24   pass 1: stage-2 faults on 512 pages = 512\nch24   pass 2: stage-2 faults on 512 pages = 0\nch24   pass 1: stage-2 faults on 512 pages = 1</pre>' +
  '<p>對照目標：頁在第一次碰到時才接上，第二遍不再退出；大頁讓一次 fault 蓋住 512 頁。</p>')
.next('記憶體接好了。guest 還需要一樣東西：被打斷。下回看中斷和時間。')
.emit();
