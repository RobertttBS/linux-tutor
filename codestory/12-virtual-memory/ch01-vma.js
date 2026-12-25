'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const MT = 'include/linux/mm_types.h';
const VMA = 'mm/vma.c';
const MMAP = 'mm/mmap.c';
const LK = 'include/linux/mmap_lock.h';
const DOC = 'Documentation/mm/process_addrs.rst';

P.chapter({ series: C.series, n: 1 })

.section('讓 kernel 記得哪些位址是合法的', {
  goal: '對任一個使用者位址，kernel 能回答：它屬於哪一段、可以怎麼用、內容從哪裡來。',
  problem: '課本的行程有 code、data、heap、stack 幾段，再加一張 page table。可是 page table 只能記「已經有實體頁」的翻譯。一段剛 <code>mmap</code> 的 1 GiB 記憶體一個頁都沒有，page table 是空的。合法性一定得記在別的地方。' })
.p('每個位址空間有一個 <code>struct mm_struct</code>。同一行程的所有 thread 共用它。這一章會一直回到下面幾個欄位：')
.code({ file: MT, fn: 'struct mm_struct {', from: 'struct maple_tree mm_mt;', to: 'struct rw_semaphore mmap_lock;', title: 'struct mm_struct（節錄）',
  skip: [['unsigned long mmap_base;', '#endif', 1232, 1239], ...C.comments(MT, 'struct maple_tree mm_mt;', 'struct rw_semaphore mmap_lock;', 1231), ['#ifdef CONFIG_MEMBARRIER', '#endif', 1242, 1251], ['/* MM CID related storage */', 'atomic_long_t pgtables_bytes;', 1264, 1270]],
  focus: { mt: { has: 'struct maple_tree mm_mt;', refs: ['mm-vma'] }, pgd: { has: 'pgd_t * pgd;', refs: ['mm-p0'] }, cnt: { has: 'int map_count;', refs: ['mm-vma'] }, lk: 'struct rw_semaphore mmap_lock;' } })
.p(`${r('mm-vma', '<code>mm_mt</code>')} 是一棵 maple tree，裝著所有 VMA（virtual memory area，一段屬性相同的虛擬位址）。${r('mm-p0', '<code>pgd</code>')} 是 page table 的根，硬體查的是它。兩者記的東西不同：<b>VMA 記「應該是什麼」，page table 記「現在是什麼」。</b>`)
.p('看後面四頁：PTE 同樣是空的，結果卻不一樣。')
.fig({ type: 'tree', id: 'mm', title: '同樣是空的 PTE，要看 VMA 才知道合不合法', alt: '五個頁的位址，前四頁在 VMA 裡。第一頁已有 PTE，直接用；二到四頁 PTE 是空的但在 VMA 裡，碰到就補一頁；第五頁不在 VMA 裡，收到 SIGSEGV', width: 390, height: 312, legend: '只畫 5 頁。假設存取種類符合 VMA 的權限，而且第 5 頁不在 stack 下方（stack 可以往下長）。', hot: ['a1', 'a2', 'a3', 'a4'], caption: 'page table 沒有翻譯，就會缺頁。這時才去查 VMA，決定補一頁還是送 SIGSEGV。',
  items: {
    l1: { shape: 'text', x: 12, y: 16, label: 'VMA：這段位址應該是什麼', size: 14, anchor: 'start' },
    vma: { shape: 'bar', x: 12, y: 44, w: 288, h: 32, label: '可讀可寫，內容是全零', tone: 'accent' },
    hole: { shape: 'bar', x: 308, y: 44, w: 70, h: 32, label: '沒有', tone: 'mute' },
    l2: { shape: 'text', x: 12, y: 88, label: 'page table：現在有什麼', size: 14, anchor: 'start' },
    p0: { shape: 'box', x: 45, y: 122, w: 66, h: 42, label: '有', tone: 'ok' },
    p1: { shape: 'box', x: 119, y: 122, w: 66, h: 42, label: '空', tone: 'mute' },
    p2: { shape: 'box', x: 193, y: 122, w: 66, h: 42, label: '空', tone: 'mute' },
    p3: { shape: 'box', x: 267, y: 122, w: 66, h: 42, label: '空', tone: 'mute' },
    p4: { shape: 'box', x: 343, y: 122, w: 66, h: 42, label: '空', tone: 'mute' },
    l3: { shape: 'text', x: 12, y: 292, label: '最下面一排：程式這時存取的結果', size: 14, anchor: 'start' },
    r0: { shape: 'box', x: 45, y: 242, w: 66, h: 60, label: '直接用', tone: 'ok' },
    r1: { shape: 'box', x: 193, y: 242, w: 214, h: 60, label: '缺頁', tone: 'accent', sub: '碰到哪一頁，補哪一頁' },
    r4: { shape: 'box', x: 343, y: 242, w: 66, h: 60, label: '收到', sub: 'SIGSEGV', tone: 'red' } },
  edges: { a0: { from: 'p0', to: 'r0' }, a1: { from: 'p1', to: 'r1' }, a2: { from: 'p2', to: 'r1' }, a3: { from: 'p3', to: 'r1' }, a4: { from: 'p4', to: 'r4' } } })
.aside('<p>課本和舊書會說 VMA 用「串列加紅黑樹」管理。這棵樹在 7.4 是 maple tree，串列已經拿掉。maple tree 本身在 Ch2 第 5 回講過。</p><p><code>mm_struct</code> 有兩個引用計數。<code>mm_users</code> 是「有幾個人在用這個位址空間」。<code>mm_count</code> 是「這個結構還能不能釋放」。kernel thread 借用別人的 page table 時只加後者。</p>', { kind: 'deep' })
.conclude('合法性記在 VMA 樹裡，不在 page table 裡。', { proof: '下面第三節量到：有 64 頁大小的合法區間，RSS 是 0 kB。' })

.section('讓一段區間帶著自己的規則', {
  goal: '查到 VMA 之後，不必再問任何人，就知道缺頁時該做什麼。',
  problem: '課本的段只有起點、長度、權限。缺頁處理還需要知道：內容是全零，還是某個檔案的某個位置？誰提供那一頁？哪些欄位能在沒有大鎖時讀？' })
.code({ file: MT, fn: 'struct vm_area_struct {', from: 'unsigned long vm_start;', to: 'struct file * vm_file;', title: 'struct vm_area_struct（節錄）',
  skip: [['};', '};', 969, 973], ...C.comments(MT, 'unsigned long vm_start;', 'struct file * vm_file;', 968), ['union {', 'vma_flags_t flags;', 985, 988], ['unsigned int __vm_anon_pgoff_lo;', 'struct list_head anon_vma_chain;', 1010, 1022]],
  focus: { se: { has: 'unsigned long vm_end;', refs: ['v-range'] }, mm: { has: 'struct mm_struct *vm_mm;', refs: ['v-range'] }, prot: { has: 'pgprot_t vm_page_prot;', refs: ['v-prot'] }, seq: { has: 'unsigned int vm_lock_seq;', refs: ['v-lock'] }, av: { has: 'struct anon_vma *anon_vma;', refs: ['v-anon'] }, ops: { has: 'const struct vm_operations_struct *vm_ops;', refs: ['v-src'] }, file: { has: 'struct file * vm_file;', refs: ['v-src'] } } })
.p(`分成四類看。${r('v-range', '範圍')}是 <code>[vm_start, vm_end)</code>，左閉右開。${r('v-prot', '權限')}有兩份：<code>vm_flags</code> 是意圖（<code>VM_READ</code>、<code>VM_WRITE</code>、<code>VM_SHARED</code>），<code>vm_page_prot</code> 是寫 PTE 時用的硬體位元。${r('v-src', '來源')}是 <code>vm_ops</code> 加 <code>vm_file</code>。${r('v-anon', '反查')}用的 <code>anon_vma</code> 到第 5 回再講。`)
.p('來源決定缺頁走哪條路。判斷「是不是匿名記憶體」的方法很直接：')
.code({ file: 'include/linux/mm.h', fn: 'static inline bool vma_is_anonymous(', focus: { a: 'return !vma->vm_ops;' } })
.p('沒有 <code>vm_ops</code> 就是匿名記憶體，缺頁時 kernel 自己給零頁。有 <code>vm_ops</code> 就呼叫它的 callback 拿頁。driver 做 <code>mmap</code> 支援時，填的就是這個表。')
.fig({ type: 'table', id: 'vf', cols: ['類別', '欄位', '缺頁時回答什麼'], rows: [
    { id: 'v-range', cells: ['範圍', 'vm_start、vm_end、vm_mm', '這個位址歸不歸我'] },
    { id: 'v-prot', cells: ['權限', 'vm_flags、vm_page_prot', '這種存取合不合法，PTE 要設哪些位元'] },
    { id: 'v-src', cells: ['來源', 'vm_ops、vm_file、vm_pgoff', '零頁、檔案的第幾頁、還是 driver 給'] },
    { id: 'v-anon', cells: ['反查', 'anon_vma、shared.rb', '回收時從實體頁找回來'] },
    { id: 'v-lock', cells: ['並行', 'vm_lock_seq、vm_refcnt', '有沒有人正在改我（第 2 回）'] } ] })
.conclude('<b>手法：把「缺頁時要做的決定」所需的資訊，全部掛在查到的那個物件上</b>，查一次就夠。', { proof: 'B1 上 <code>sizeof(struct vm_area_struct)</code> = 192 位元組（<code>ch12-tlbi-b1</code>）。', cite: ['include/linux/mm.h', 'return !vma->vm_ops;'] })

.section('讓 mmap 幾乎不花記憶體', {
  goal: '建立映射的成本只跟「多一筆區間」有關，跟區間多大無關。',
  problem: '如果 <code>mmap</code> 1 GiB 就配置 26 萬個頁並清零，多數程式付了成本卻只碰一小部分。需要先答應、後兌現。' })
.p('<code>mmap</code> 走到 <code>mm/vma.c</code>。沒辦法併進鄰居時，配置一個新 VMA 並插進樹裡：')
.code({ file: VMA, fn: 'static int __mmap_new_vma(struct mmap_state *map, struct vm_area_struct **vmap,', from: 'vma = vm_area_alloc(map->mm);', to: 'vma_link_file(vma, action->hide_from_rmap_until_complete);',
  skip: [...C.comments(VMA, 'vma = vm_area_alloc(map->mm);', 'vma_link_file(vma, action->hide_from_rmap_until_complete);', 2770), ['goto free_vma;', 'goto free_vma;', 2787, 2788]],
  title: '__mmap_new_vma()（節錄）', focus: {
    al: { has: 'vma = vm_area_alloc(map->mm);', refs: ['m-1'] }, anon: { has: 'vma_set_anonymous(vma);', refs: ['m-1'] }, rg: { has: 'vma_set_range(vma, map->addr', refs: ['m-1'] }, file: { has: 'error = __mmap_new_file_vma(map, vma);', refs: ['m-2'] }, wl: { has: 'vma_start_write(vma);', refs: ['m-3'] }, st: { has: 'vma_iter_store_new(vmi, vma);', refs: ['m-3'] } } })
.p('整段沒有配置任何使用者頁，也沒有碰 page table。檔案映射多一個 hook，讓檔案系統或 driver 填 <code>vm_ops</code>。它有兩種。ramfs、ext4、xfs、shmem 用 <code>-&gt;mmap_prepare</code>：<code>__mmap_region()</code> 在嘗試合併、配置 VMA <b>之前</b>呼叫它，它拿到的是描述（<code>struct vm_area_desc</code>），不是 VMA。舊式的 <code>-&gt;mmap</code>（不少 driver 還在用）才是在 <code>__mmap_new_vma()</code> 裡、VMA 配好之後呼叫。一個 <code>file_operations</code> 只能提供其中一個。')
.fig({ type: 'flow', id: 'mm3', nodes: [
    { id: 'm-1', label: '配置 VMA', sub: '填範圍、flags', col: 1, row: 1, kind: 'code' },
    { id: 'm-2', label: '舊式 ->mmap', sub: '沒有 mmap_prepare 時', col: 2, row: 1, kind: 'hook' },
    { id: 'm-0', label: '->mmap_prepare', sub: '檔案映射，配置 VMA 前', col: 1, row: 2, kind: 'hook' },
    { id: 'm-3', label: '上寫鎖，插進 mm_mt', col: 3, row: 1, kind: 'mem' },
    { id: 'm-4', label: '返回位址', sub: '還沒有任何實體頁', col: 3, row: 2, kind: 'ok' } ],
  edges: [ { from: 'm-0', to: 'm-1', kind: 'pass' }, { from: 'm-1', to: 'm-2', kind: 'call' }, { from: 'm-2', to: 'm-3', kind: 'pass' }, { from: 'm-3', to: 'm-4', kind: 'pass' } ] })
.p('量一下。程式 <code>mmap</code> 64 頁（256 KiB），然後讀 <code>/proc/self/smaps</code>，一次都不碰那塊記憶體：')
.p('<pre>ch12 vma after mmap: [0..256 rw-p] count=1\nch12 vma rss after mmap = 0 kB, size = 256 kB</pre>')
.p('<code>Size</code> 是 VMA 的大小。<code>Rss</code> 是 page table 裡實際映射的量。兩個數字的差，就是還沒兌現的承諾。')
.aside('<p>要「現在就兌現」有 <code>MAP_POPULATE</code>。<code>mm/mmap.c</code> 在建好 VMA 之後呼叫 <code>mm_populate()</code>，對整段逐頁觸發缺頁邏輯。本章的 lab 會量它。</p>', { kind: 'deep' })
.conclude('<b>手法：先記下意圖，等真的用到才付成本（lazy allocation）。</b>', { proof: '<code>size = 256 kB</code>、<code>rss = 0 kB</code>（<code>apps/ch12-lab</code> 的 <code>vma</code> 測試）。' })

.section('讓區間跟著權限切開又併回', {
  goal: '樹裡的每個 VMA 內部屬性一致，相鄰又一致的區間只占一個 VMA。',
  problem: '<code>mprotect</code> 可能只改區間中間的 16 頁。一個 VMA 只有一份 <code>vm_flags</code>。反過來，程式反覆 <code>mmap</code> 相鄰小塊時，若每次都開新 VMA，樹會長得很快。' })
.p('解法是「改之前切開，改完嘗試併回」。能不能併，先看兩邊是不是同一種東西：')
.code({ file: VMA, fn: 'static inline bool is_mergeable_vma(struct vma_merge_struct *vmg, bool merge_next)', focus: {
    pol: 'if (!mpol_equal(vmg->policy, vma_policy(vma)))', fl: { has: 'if (!vma_flags_empty(&diff))', refs: ['split-b2'] }, file: 'if (vma->vm_file != vmg->file)', uf: 'if (!is_mergeable_vm_userfaultfd_ctx(vma, vmg->uffd_ctx))' } })
.p('flags、檔案、NUMA policy、名字都要一樣。呼叫端另外檢查位址相鄰、檔案位移連續，以及 <code>anon_vma</code> 能否共用。實測同一塊區域的四個時刻：')
.p('<pre>ch12 vma after mmap: [0..256 rw-p] count=1\nch12 vma after mprotect: [0..64 rw-p] [64..128 r--p] [128..256 rw-p] count=3\nch12 vma mprotect back: [0..256 rw-p] count=1\nch12 vma after munmap: [0..64 rw-p] [128..256 rw-p] count=2</pre>')
.p('由上往下看，VMA 在哪裡切開，又在什麼時候併回：')
.fig({ type: 'timeline', id: 'split', title: '權限不同就切開，又相同就併回', alt: '同一段 256 KiB 的四個時刻：一個 VMA、切成三個、併回一個、挖洞後剩兩個', width: 390, height: 284, legend: '寬度照大小，單位 KiB。四列由上往下是先後順序。', hot: ['b2', 'd2'],
  items: {
    l1: { shape: 'text', x: 12, y: 16, label: 'mmap：1 個 VMA', size: 14, anchor: 'start' },
    a: { shape: 'bar', x: 16, y: 46, w: 358, h: 28, label: 'rw-p 0–256', tone: 'accent' },
    l2: { shape: 'text', x: 12, y: 86, label: 'mprotect 中段：3 個', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 16, y: 116, w: 87.5, h: 28, label: 'rw-p', tone: 'accent' },
    b2: { shape: 'bar', x: 105.5, y: 116, w: 87.5, h: 28, label: 'r--p', tone: 'warn' },
    b3: { shape: 'bar', x: 195, y: 116, w: 179, h: 28, label: 'rw-p', tone: 'accent' },
    l3: { shape: 'text', x: 12, y: 156, label: '改回 rw-p：1 個', size: 14, anchor: 'start' },
    c: { shape: 'bar', x: 16, y: 186, w: 358, h: 28, label: 'rw-p 0–256', tone: 'accent' },
    l4: { shape: 'text', x: 12, y: 226, label: 'munmap 中段：2 個', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 16, y: 256, w: 87.5, h: 28, label: 'rw-p', tone: 'accent' },
    d2: { shape: 'bar', x: 105.5, y: 256, w: 87.5, h: 28, label: '洞', tone: 'mute' },
    d3: { shape: 'bar', x: 195, y: 256, w: 179, h: 28, label: 'rw-p', tone: 'accent' } },
  edges: {} })
.p('最後一列的兩邊權限相同，但中間隔著洞，位址不相鄰，所以不能併。')
.p('對寫 kernel code 的人，這裡的後果是：<b>VMA 指標不能跨過放鎖保存</b>。放掉鎖之後，別的 thread 可以把它切開、併掉、釋放。重新拿鎖就要重新查。')
.aside('<p>VMA 數量有上限。<code>mm/util.c</code> 的 <code>sysctl_max_map_count</code> 預設是 <code>DEFAULT_MAX_MAP_COUNT</code>（<code>USHRT_MAX</code> 減一個保留量）。大量交錯的 <code>mprotect</code> 會撞到它，得到 <code>ENOMEM</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：維持「一個物件內部屬性一致」的不變量，靠切割和合併，不靠在物件裡記例外清單。</b>', { proof: 'VMA 數依序是 1、3、1、2。', cite: ['mm/util.c', 'int sysctl_max_map_count __read_mostly = DEFAULT_MAX_MAP_COUNT;'] })

.section('讓改帳的人和查帳的人不打架', {
  goal: '有 thread 在改 VMA 時，其他 thread 不會看到改一半的區間。',
  problem: '查 VMA 的人很多（每次缺頁），改 VMA 的人少（<code>mmap</code>、<code>munmap</code>、<code>mprotect</code>）。全部用一把鎖很簡單，但一個慢的 <code>mmap</code> 會擋住所有缺頁。' })
.p('寫的一方要拿兩層鎖。第一層是整個位址空間的 <code>mmap_lock</code> 寫鎖，拿到時順便把一個序號加一（下圖叫它「總號」）：')
.code({ file: LK, fn: 'static inline void mmap_write_lock(struct mm_struct *mm)', focus: { d: { has: 'down_write(&mm->mmap_lock);', refs: ['wl-mm'] }, s: { has: 'mm_lock_seqcount_begin(mm);', refs: ['wl-mm'] } } })
.p('第二層是「這一個 VMA」。改哪個 VMA，就先對它呼叫 <code>vma_start_write()</code>：它等手上的讀者離開，再把目前的序號抄進 <code>vma-&gt;vm_lock_seq</code>。上一節的 <code>__mmap_new_vma()</code> 在插進樹之前就做了這件事。')
.p('解鎖時不用一個一個還。序號再加一次，所有 VMA 的 <code>vm_lock_seq</code> 就全部對不上，寫鎖同時失效：')
.code({ file: LK, fn: 'static inline void vma_end_write_all(struct mm_struct *mm)', skip: C.comments(LK, 'static inline void vma_end_write_all(', '__mm_reset_vma_seqcounts(mm);', 582), focus: { e: { has: 'mm_lock_seqcount_end(mm);', refs: ['wl-mm'] } } })
.p('下圖看號碼怎麼變。「總號」是 <code>mm_lock_seq</code>，「記著」的是每個 VMA 的 <code>vm_lock_seq</code>：')
.fig({ type: 'anim', id: 'wl', title: '解鎖時總號加一，所有 VMA 的寫鎖一起失效', alt: '寫者把總號變成奇數，把總號抄進要改的 VMA 表示鎖住；解鎖時總號再加一，抄過的號碼全部對不上', width: 390, height: 262, legend: '號碼是舉例。鎖住的條件是兩個號碼相等，而且是奇數。程式碼節錄自 3 個函式，省略等讀者離開。', code: { cite: 'include/linux/mmap_lock.h', lines: ['mm_lock_seqcount_begin(mm);', '__vma_start_write(vma, TASK_UNINTERRUPTIBLE);', 'mm_lock_seqcount_end(mm);'] }, hidden: ['cx', 'cy'],
  items: {
    mm: { shape: 'box', x: 195, y: 52, w: 210, h: 56, label: '總號 6', sub: '整個位址空間一個' },
    X: { shape: 'box', x: 70, y: 176, w: 108, h: 56, label: 'VMA X', sub: '記著 5' },
    Y: { shape: 'box', x: 195, y: 176, w: 108, h: 56, label: 'VMA Y', sub: '記著 3' },
    Z: { shape: 'box', x: 320, y: 176, w: 108, h: 56, label: 'VMA Z', sub: '記著 5' },
    sx: { shape: 'text', x: 70, y: 226, label: '可用', size: 14, tone: 'ok' },
    sy: { shape: 'text', x: 195, y: 226, label: '可用', size: 14, tone: 'ok' },
    sz: { shape: 'text', x: 320, y: 226, label: '可用', size: 14, tone: 'ok' } },
  edges: { cx: { from: 'mm', to: 'X', label: '抄' }, cy: { from: 'mm', to: 'Y', label: '抄' } },
  steps: [
    { say: '平常總號是偶數。每個 VMA 記著自己上次被鎖時的號碼，都是舊的。' },
    { say: '寫者拿到 mmap 寫鎖，總號加一變成 7。還沒有任何 VMA 記著 7，所以都沒鎖住。', line: 0, set: { mm: { label: '總號 7', tone: 'warn' } }, hot: ['mm'] },
    { say: '寫者要改 X，把總號抄進 X。兩個號碼相等，X 鎖住了。', line: 1, show: ['cx'], set: { X: { sub: '記著 7', tone: 'warn' }, sx: { label: '鎖住', tone: 'red' } }, hot: ['X', 'cx'] },
    { say: '也要改 Y，再抄一次。沒有要改的 Z 不用動，別人照樣可以用它。', line: 1, hide: ['cx'], show: ['cy'], set: { Y: { sub: '記著 7', tone: 'warn' }, sy: { label: '鎖住', tone: 'red' } }, hot: ['Y', 'cy'] },
    { say: '解鎖這些 VMA 只做一件事：總號加一變成 8。X 和 Y 記著的 7 同時對不上，兩個都解鎖了。', line: 2, hide: ['cy'], set: { mm: { label: '總號 8', tone: 'plain' }, X: { tone: 'plain' }, Y: { tone: 'plain' }, sx: { label: '可用', tone: 'ok' }, sy: { label: '可用', tone: 'ok' } }, hot: ['mm', 'sx', 'sy'] },
    { say: '下一個寫者拿鎖，總號變成 9。留在 X、Y 的 7 仍然對不上，不用清掉。', line: 0, set: { mm: { label: '總號 9', tone: 'warn' } }, hot: ['mm'] } ] })
.p('規則是：<b>兩個號碼相等而且是奇數，代表寫鎖中</b>。第 2 回的缺頁路徑就靠這個比較，不碰 <code>mmap_lock</code> 就知道能不能用這個 VMA。')
.p('改 VMA 相關程式時要守的規則，<code>Documentation/mm/process_addrs.rst</code> 列得很清楚：')
.fig({ type: 'table', id: 'rule', cols: ['你想做什麼', '至少要拿'], rows: [
    { cells: ['讀 VMA 欄位', 'mmap 讀鎖，或 VMA 讀鎖，或 rmap 鎖'] },
    { cells: ['改 VMA（多數欄位）', 'mmap 寫鎖，再加 VMA 寫鎖'] },
    { cells: ['改會影響反查的欄位（範圍、pgoff）', '再加 rmap 寫鎖（第 5 回）'] } ] })
.aside('<p>序號是 32 bit，會繞回來。繞到 0 時 <code>vma_end_write_all()</code> 呼叫 <code>__mm_reset_vma_seqcounts()</code>，把每個 VMA 的值清成 0，避免舊值撞上新序號。</p>', { kind: 'deep' })
.conclude('<b>手法：用一個世代序號批次解鎖。</b>上鎖逐一，解鎖一次，沒有「忘了解哪一個」的問題。', { proof: '<code>vma_end_write_all()</code> 只做 <code>mm_lock_seqcount_end()</code>，沒有走訪 VMA（序號繞回時除外）。', cite: [DOC, 'automatically when the mmap write lock is released'] })

.verify('<p>跑 <code>tools/vm.sh apps/ch12-lab/run.sh vma</code>：</p><pre>ch12 vma after mmap: [0..256 rw-p] count=1\nch12 vma rss after mmap = 0 kB, size = 256 kB\nch12 vma after mprotect: [0..64 rw-p] [64..128 r--p] [128..256 rw-p] count=3\nch12 vma mprotect back: [0..256 rw-p] count=1\nch12 vma after munmap: [0..64 rw-p] [128..256 rw-p] count=2</pre><p>第 2 行對應「mmap 只記帳」。第 3 到 5 行對應切割、合併、挖洞。</p>')
.next('帳記好了，實體頁一個都沒給。下回看第一次存取時發生什麼：CPU 丟出例外，kernel 要在很多 thread 同時 fault 的情況下找到正確的 VMA。')
.emit();
