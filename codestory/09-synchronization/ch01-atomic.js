'use strict';
const C = require('./common.js');
const P = C.b1(); const r = C.r;
const LLSC = 'arch/arm64/include/asm/atomic_ll_sc.h';
const LSE = 'arch/arm64/include/asm/lse.h';
const ALSE = 'arch/arm64/include/asm/atomic_lse.h';
const AH = 'arch/arm64/include/asm/atomic.h';
const ALT = 'arch/arm64/include/asm/alternative-macros.h';
const DOC = 'Documentation/atomic_t.txt';

P.chapter({ series: C.series, n: 1 })

.section('先看到更新真的掉了', {
  goal: '親眼看到兩顆以上的 CPU 用 <code>x++</code> 改同一個變數會少算。',
  problem: '課本說 <code>x++</code> 是「讀、加、寫」三步，會交錯。這句話要看到數字才知道有多嚴重。我們讓 4 顆 CPU 各加一百萬次，用三種寫法各做一遍。' })
.p('實驗 module 是 <code>apps/ch09-sync</code>。三種寫法的核心各是一行：')
.p('<pre>WRITE_ONCE(plain, READ_ONCE(plain) + 1);            // 普通的讀、加、寫\natomic_inc(&amp;atom);                                 // atomic\nspin_lock(&amp;cnt_lock); locked_cnt++; spin_unlock(&amp;cnt_lock);   // 鎖</pre>')
.p('<code>READ_ONCE</code>/<code>WRITE_ONCE</code> 只保證編譯器真的各做一次載入和儲存。它們<b>不</b>讓三步變成一步。執行指令與輸出：')
.p('<pre>tools/module.sh apps/ch09-sync b1\ntools/vm.sh env MODS=apps/ch09-sync/sync.ko TEST=apps/ch09-sync/run.sh SMP=4 tools/qemu.sh b1\n\nch09 count plain=1960930 expect=4000000\nch09 count atomic=4000000 expect=4000000\nch09 count spinlock=400000 expect=400000</pre>')
.fig({ type: 'table', id: 'lost', cols: ['時間', 'CPU0', 'CPU1', '記憶體裡的 x'], rows: [
    { cells: ['1', '讀到 7', '', '7'] }, { cells: ['2', '', '讀到 7', '7'] },
    { cells: ['3', '寫入 8', '', '8'] }, { cells: ['4', '', '寫入 8', '8'], cls: 'bad' } ],
  caption: '兩次加一，結果只加了一。中間那一次被蓋掉。' })
.aside('<p><code>plain</code> 的數字每次執行都不同，重點是它遠小於 4000000。這裡跑在 QEMU TCG 上，掉的比例不能代表實機。spinlock 版只跑十分之一的次數，只是為了省時間。</p>', { kind: 'note' })
.conclude('需要「讀、改、寫」不可分割時，只有 atomic 操作或鎖做得到。<code>READ_ONCE</code>/<code>WRITE_ONCE</code> 做不到。',
  { proof: '4 顆 CPU 各加 1000000 次：普通寫法得到 1960930，<code>atomic_inc</code> 得到 4000000。' })

.section('用獨佔讀寫做出不可分割', {
  goal: '只靠 ARMv8.0 就有的指令，讓「讀、加、寫」中間一旦被別人碰過就重做。',
  problem: 'CPU 沒有「把整個匯流排鎖住」這種便宜的操作。我們需要硬體幫忙偵測：從我讀出這個位址到我寫回去之間，有沒有別人寫過。' })
.p('arm64 的作法是一對指令：<code>ldxr</code>（exclusive load，讀並登記「我在盯這個位址」）和 <code>stxr</code>（exclusive store，只有登記還有效才寫入，並用一個暫存器回報成敗）。這種組合叫 LL/SC。')
.code({ file: LLSC, fn: '#define ATOMIC_OP(op, asm_op, constraint)', title: 'ATOMIC_OP 巨集（節錄）', end: ': __stringify(constraint) "r" (i));',
  focus: { l: { has: 'ldxr', refs: ['s-ld'] }, op: { has: '" #asm_op "', refs: ['s-op'] }, s: { has: 'stxr', refs: ['s-st'] }, loop: { has: 'cbnz', refs: ['s-br'] } } })
.p(`${r('s-ld', '<code>ldxr</code>')} 讀出舊值。${r('s-op', '中間那行')}在暫存器裡運算。${r('s-st', '<code>stxr</code>')} 嘗試寫回，<code>%w1</code> 拿到 0 代表成功。${r('s-br', '<code>cbnz</code>')} 表示失敗就跳回去重讀。`)
.fig({ type: 'flow', id: 'llsc', nodes: [
    { id: 's-ld', label: 'ldxr', sub: '讀 counter，登記獨佔', col: 1, row: 1, kind: 'code' },
    { id: 's-op', label: 'add', sub: '只動暫存器', col: 1, row: 2, kind: 'code' },
    { id: 's-st', label: 'stxr', sub: '登記還在才寫', col: 1, row: 3, kind: 'code' },
    { id: 's-br', label: '成功？', col: 1, row: 4, kind: 'note' },
    { id: 's-ok', label: '完成', col: 2, row: 4, kind: 'ok' } ],
  edges: [ { from: 's-ld', to: 's-op', kind: 'pass' }, { from: 's-op', to: 's-st', kind: 'pass' }, { from: 's-st', to: 's-br', kind: 'pass' }, { from: 's-br', to: 's-ok', kind: 'pass', label: '是' } ],
  caption: '失敗時回到 ldxr 重做整段。' })
.p('這段只是一個巨集模板。<code>add</code>、<code>sub</code>、<code>and</code>、<code>or</code> 各展開一次，所以看起來像 <code>" #asm_op "</code>。')
.aside('<p><code>prfm pstl1strm</code> 是預取提示：「這條 cache line 我馬上要寫」。它只影響效能。</p><p>LL/SC 迴圈的前進保證是個麻煩：很多顆 CPU 同時做時，可能一直有人被打斷。<code>Documentation/atomic_t.txt</code> 的 FORWARD PROGRESS 一節討論了這件事，特別是用 LL/SC 拼出來的 <code>cmpxchg()</code> 迴圈。</p>', { kind: 'deep' })
.conclude('<b>手法：樂觀地做，提交時檢查有沒有衝突，有就重做。</b>同一個想法會在 <code>try_cmpxchg</code> 迴圈、seqlock 再出現。',
  { proof: '開機映像裡 <code>ihold()</code> 的舊版路徑就是這個迴圈，四條指令：<code>ldxr</code>、<code>add</code>、<code>stlxr</code>、<code>cbnz</code> 回跳（<code>gdb vmlinux</code> 反組譯 <code>ihold</code>）。', cite: [DOC, 'FORWARD PROGRESS'] })

.section('讓同一份核心在新舊 CPU 上各用最好的指令', {
  goal: '一個核心映像，開機後在有 LSE 的 CPU 上自動改用單指令版本，而且執行時不多做判斷。',
  problem: 'ARMv8.1 加了 LSE 指令，例如 <code>ldadd</code> 一條指令完成讀加寫。舊 CPU 沒有它，執行到就是非法指令。發行版只想出一個映像。每次 atomic 都查一個全域變數又太貴。' })
.p('兩個版本都編進去。上層函式長這樣：')
.code({ file: LSE, fn: '#define __lse_ll_sc_body(op, ...)', end: '})',
  focus: { q: 'alternative_has_cap_likely(ARM64_HAS_LSE_ATOMICS) ?', a: '__lse_##op(__VA_ARGS__) :', b: '__ll_sc_##op(__VA_ARGS__);' } })
.p('看起來是一個執行期判斷。關鍵在 <code>alternative_has_cap_likely()</code>：它不讀任何變數。')
.code({ file: ALT, fn: 'alternative_has_cap_likely(const unsigned long cpucap)', end: 'l_no:', title: 'alternative_has_cap_likely()（前半）', focus: {
    br: { has: 'ALTERNATIVE_CB("b	%l[l_no]", %[cpucap], alt_cb_patch_nops)', refs: ['pm-b'] }, y: 'return true;', no: 'l_no:' },
  note: '<code>asm goto</code> 讓組合語言可以直接跳到 C 的 label。' })
.p('它編出來只有一條 branch：預設<b>跳到 <code>l_no</code></b>，也就是舊版。<code>ALTERNATIVE_CB</code> 同時在另一個 section 記下「這個位置，若 CPU 有 LSE，就改成 <code>nop</code>」。開機偵測完 CPU 能力後，kernel 照這份清單改寫自己的機器碼。改成 <code>nop</code> 之後，執行流就直接落到新版。')
.p('我們可以直接讀記憶體驗證。<code>ihold()</code> 裡有一個 <code>atomic_inc_return</code> 類的操作。在 <code>start_kernel</code>（改寫之前）和開機尾端各讀一次同一個位址，分別用兩種 CPU：')
.fig({ type: 'memory', id: 'patch', title: 'ihold+8 這一格（用 -cpu max，有 LSE）', states: [
    { name: '開機前', note: '映像原本的內容：跳到 LL/SC 版本。', regions: [ { id: 'pm-b', label: 'b ihold+40', sub: '0x14000008', w: 3, cls: 'hot' }, { id: 'pm-l', label: 'LSE 版', sub: 'ldaddal …', w: 4, cls: 'dim' }, { id: 'pm-s', label: 'LL/SC 版', sub: 'ldxr … stlxr', w: 4, cls: 'data' } ] },
    { name: '開機後', note: 'branch 被改成 nop，直接往下執行 LSE 版。', regions: [ { id: 'pm-b', label: 'nop', sub: '0xd503201f', w: 3, cls: 'ok' }, { id: 'pm-l', label: 'LSE 版', sub: 'ldaddal …', w: 4, cls: 'data' }, { id: 'pm-s', label: 'LL/SC 版', sub: '不再走到', w: 4, cls: 'dim' } ] } ] })
.p('量測（<code>verify/run.sh ch09-lse-a57-b1 ch09-lse-max-b1</code>）：')
.p('<pre>cortex-a57（ARMv8.0）  改寫前 0x14000008   開機後 0x14000008   b &lt;ihold+40&gt;\n-cpu max（有 LSE）      改寫前 0x14000008   開機後 0xd503201f   nop</pre>')
.p('LSE 版本本身很短：')
.code({ file: ALSE, fn: '#define ATOMIC_FETCH_OP(name, mb, op, asm_op, cl...)', title: 'LSE 的 fetch 系列（節錄）', end: 'return old;', focus: { one: '" #asm_op #mb "	%w[i], %w[old], %[v]"' } })
.p('一條指令，沒有迴圈。回傳值版本用 <code>ldadd</code>；不需要回傳值時用 <code>stadd</code>。')
.aside('<p>另一個類似機制是 static key（jump label），用在執行中會切換的開關。alternatives 用在「開機決定一次、之後不變」的 CPU 特性。</p><p>LSE 指令為什麼在多核下常常比較快，和快取、互連的實作有關，本章沒有量，也沒有讀到 kernel 文件的說法：未確認。</p>', { kind: 'deep' })
.conclude('<b>手法：把開機後就固定的判斷，直接改寫進機器碼。</b>熱路徑上沒有載入、沒有比較。',
  { proof: '同一位址在有 LSE 的 CPU 上從 <code>0x14000008</code>（<code>b</code>）變成 <code>0xd503201f</code>（<code>nop</code>）；在 cortex-a57 上維持不變。' })

.section('讓函式名稱告訴你順序保證', {
  goal: '看到一個 atomic 呼叫，不查實作就知道它會不會擋住前後的記憶體存取。',
  problem: '「不可分割」只管這一個變數。它跟<b>其他變數</b>的讀寫先後是另一回事。如果每個 atomic 都附完整屏障，很多計數器會白白變慢；都不附，寫無鎖程式的人會踩雷。' })
.p('<code>Documentation/atomic_t.txt</code> 用四條規則回答：')
.fig({ type: 'table', id: 'ord', cols: ['你呼叫的', '順序保證', 'LL/SC 展開', '例子'], rows: [
    { id: 'o-none', cells: ['沒有回傳值的 RMW', '無', '<code>ldxr</code> / <code>stxr</code>', '<code>atomic_inc()</code>'] },
    { id: 'o-full', cells: ['有回傳值的 RMW', '完整（前後都擋）', '<code>ldxr</code> / <code>stlxr</code> + <code>dmb ish</code>', '<code>atomic_add_return()</code>'], cls: 'hot' },
    { id: 'o-acq', cells: ['<code>_acquire</code> / <code>_release</code>', '單向', '<code>ldaxr</code> 或 <code>stlxr</code>', '<code>atomic_cmpxchg_acquire()</code>'] },
    { id: 'o-rel', cells: ['<code>_relaxed</code>', '無', '<code>ldxr</code> / <code>stxr</code>', '<code>atomic_fetch_add_relaxed()</code>'] } ],
  caption: '條件式操作（例如 cmpxchg）失敗時沒有任何順序保證。' })
.p('LL/SC 版怎麼產生這四種，看這幾行展開就清楚了：')
.code({ file: LLSC, fn: '#define ATOMIC_OPS(...)', near: 85, end: 'ATOMIC_FETCH_OP (_release,        ,  , l, "memory", __VA_ARGS__)',
  focus: { full: { has: 'ATOMIC_OP_RETURN(        , dmb ish,  , l, "memory", __VA_ARGS__)\\', refs: ['o-full'] }, rlx: { has: 'ATOMIC_OP_RETURN(_relaxed,        ,  ,  ,         , __VA_ARGS__)\\', refs: ['o-rel'] }, acq: { has: 'ATOMIC_OP_RETURN(_acquire,        , a,  , "memory", __VA_ARGS__)\\', refs: ['o-acq'] } } })
.p('參數依序是：名稱後綴、尾端的屏障指令、load 的 acquire 字母、store 的 release 字母、clobber。沒後綴的版本是「<code>l</code>（release store）加一條 <code>dmb ish</code>」。<code>_relaxed</code> 全部留空。LSE 版對應的是指令尾巴的 <code>al</code>、<code>a</code>、<code>l</code> 或沒有。')
.p('<code>ihold()</code> 就用到一個有回傳值的 atomic，所以你剛剛看到的是 <code>ldaddal</code>（完整順序）：')
.code({ file: 'fs/inode.c', fn: 'void ihold(struct inode *inode)', focus: { a: 'WARN_ON(atomic_inc_return(&inode->i_count) < 2);' } })
.aside('<p><code>atomic_read()</code> 和 <code>atomic_set()</code> 只是普通的 <code>READ_ONCE</code>/<code>WRITE_ONCE</code>，不是 RMW。文件直接說：如果你只用這兩個，你根本不需要 <code>atomic_t</code>。</p><p>做引用計數請用 <code>refcount_t</code>，它在溢位或歸零後再加時會警告並飽和。</p><p>需要把沒有保證的操作升級時，用 <code>smp_mb__before_atomic()</code> / <code>smp_mb__after_atomic()</code>，並緊貼著那個 atomic。</p>', { kind: 'deep' })
.conclude('預設規則：<b>有回傳值就完整排序，沒回傳值就完全不排序</b>。<code>atomic_inc()</code> 之後的寫入，別顆 CPU 可能先看到。',
  { proof: '反組譯 <code>ihold</code> 的兩個版本：LSE 是 <code>ldaddal</code>（acquire 加 release），LL/SC 是 <code>ldxr</code>、<code>stlxr</code> 後接 <code>dmb ish</code>。', cite: [DOC, 'RMW operations that have a return value are fully ordered;'] })

.section('讓任何更新規則都能不可分割', {
  goal: '遇到沒有現成 atomic 操作的更新（例如「只有不等於某值時才加」），也能安全地做。',
  problem: '現成的指令只有加、減、位元運算和交換。真實需求常是「看舊值決定新值」。為這種需求加一把鎖太重。' })
.p('答案是 <code>cmpxchg</code>（compare-and-exchange）迴圈：讀舊值，算新值，「舊值沒變才寫入」，失敗就用新的舊值再算一次。kernel 的 <code>atomic_fetch_add_unless()</code> 通用版就是這樣寫的：')
.code({ file: 'include/linux/atomic/atomic-arch-fallback.h', fn: 'raw_atomic_fetch_add_unless(atomic_t *v, int a, int u)', focus: {
    rd: { has: 'int c = raw_atomic_read(v);', refs: ['c-rd'] }, chk: { has: 'if (unlikely(c == u))', refs: ['c-chk'] }, cx: { has: '} while (!raw_atomic_try_cmpxchg(v, &c, c + a));', refs: ['c-cx'] } } })
.fig({ type: 'flow', id: 'cas', nodes: [
    { id: 'c-rd', label: '讀一次舊值 c', col: 1, row: 1, kind: 'code' },
    { id: 'c-chk', label: 'c 不該改？', sub: '條件由你寫', col: 1, row: 2, kind: 'note' },
    { id: 'c-cx', label: 'try_cmpxchg', sub: '仍是 c 才寫入 c+a', col: 1, row: 3, kind: 'code' },
    { id: 'c-ok', label: '回傳舊值', col: 2, row: 3, kind: 'ok' } ],
  edges: [ { from: 'c-rd', to: 'c-chk', kind: 'pass' }, { from: 'c-chk', to: 'c-cx', kind: 'pass', label: '否' }, { from: 'c-cx', to: 'c-ok', kind: 'pass', label: '成功' } ],
  caption: '失敗時 try_cmpxchg 把目前的值寫進 c，回到條件判斷。' })
.p('注意兩個細節。第一，讀只在迴圈外做一次：<code>try_cmpxchg</code> 失敗時<b>自己把目前值寫回 <code>c</code></b>。第二，條件判斷在迴圈<b>裡面</b>，每次都用最新的值判斷。寫成「先檢查、再 <code>atomic_add</code>」就錯了，檢查和加之間別人可以插進來。')
.p('順序保證照上一節：<code>cmpxchg</code> 成功時完整排序，<b>失敗時沒有任何保證</b>。所以不能靠一次失敗的 <code>cmpxchg</code> 去「看到別人先前寫的資料」。')
.aside('<p>真正編進核心的版本可能是架構自己的實作；這裡挑通用版，因為它最容易讀。這個「讀、算、try_cmpxchg」的形狀在 mutex（下面第 4 回的 <code>__mutex_trylock_common</code>）和 <code>__mutex_handoff</code> 都會再看到。</p>', { kind: 'deep' })
.conclude('<b>手法：讀舊值、算新值、用 <code>try_cmpxchg</code> 提交，條件放在迴圈裡。</b>整個狀態要塞得進一個字。',
  { proof: '通用版 <code>raw_atomic_fetch_add_unless()</code> 的迴圈本體只有條件判斷和一個 <code>raw_atomic_try_cmpxchg</code>。', cite: ['Documentation/atomic_t.txt', 'bool atomic_try_cmpxchg(atomic_t *ptr, int *oldp, int new)', 180] })

.verify('<p>跑 <code>verify/run.sh ch09-lse-a57-b1 ch09-lse-max-b1</code> 和 <code>apps/ch09-sync</code> 的 count 測試。總目標是「不掉更新」和「知道指令怎麼換、順序怎麼保證」：</p><pre>ch09 count plain=1960930 expect=4000000\nch09 count atomic=4000000 expect=4000000\nch09 a57 after:  ihold+8 = 0x14000008\nch09 max after:  ihold+8 = 0xd503201f</pre>')
.next('atomic 只管一個變數。兩個變數之間的先後，連 atomic_inc 都不管。下回看別的 CPU 到底會看到什麼順序。')
.emit();
