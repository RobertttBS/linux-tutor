'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const GE = 'mm/kasan/generic.c';
const CM = 'mm/kasan/common.c';
const QU = 'mm/kasan/quarantine.c';
const KF = 'mm/kfence/core.c';
const DOC = 'Documentation/dev-tools/kasan.rst';
// 靜態圖的物件：文字（置中、靠左）、方塊、時間條（起點到終點）
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('<p>ftrace 和 kprobe 回答「程式走了哪裡」。這回的問題是記憶體寫壞：越界寫入或釋放後使用當下不會出事，很久以後才在無關的地方當掉，那時的 oops 指不到兇手。這回用 build <code>B2</code>（<code>CONFIG_KASAN</code>、<code>CONFIG_KFENCE</code>）。</p>')

.section('替每一小塊記憶體記下能碰多少', {
  goal: '任何一次記憶體存取前，都能知道這幾個位元組是否合法。',
  problem: 'kmalloc(100) 給的是 128 位元組的格子，MMU 的保護單位又是一整頁。寫第 101 個位元組，硬體完全不會抗議。需要比頁細得多的記錄。' })
.p('<code>KASAN</code>（generic 模式）把記憶體切成 <b>8 位元組一格</b>，每格用 1 位元組的 <b>shadow</b> 記錄。位址換算只是移位加偏移：')
.code({ file: 'include/linux/kasan.h', fn: 'static inline void *kasan_mem_to_shadow(const void *addr)', focus: { m: 'return (void *)((unsigned long)addr >> KASAN_SHADOW_SCALE_SHIFT)', o: '+ KASAN_SHADOW_OFFSET;' } })
.fig({ type: 'table', id: 'sh', title: 'shadow 值的意思', cols: ['值', '意思'], rows: [
    { id: 'v0', cells: ['<code>00</code>', '8 個位元組都能碰'] },
    { id: 'v4', cells: ['<code>01</code>～<code>07</code>', '只有前 N 個能碰'] },
    { id: 'vfc', cells: ['<code>fc</code>', 'slab redzone'], cls: 'bad' },
    { id: 'vfb', cells: ['<code>fb</code>／<code>fa</code>', '已釋放（fa 表示還存著釋放紀錄）'], cls: 'bad' },
    { id: 'vff', cells: ['<code>ff</code>／<code>fe</code>', '已釋放的 page／大配置的 redzone'], cls: 'bad' } ] })
.aside('<p>KASAN 另有兩種標籤模式，只支援 arm64。SW_TAGS 用在測試，記憶體負擔比 generic 小。HW_TAGS 用 CPU 的 MTE 檢查，負擔低，可以用在正式環境，但 CPU 要支援 MTE。本回的 shadow 值（<code>fc</code>、<code>fb</code>、<code>01</code>～<code>07</code>）只適用 generic 模式。見 <code>Documentation/dev-tools/kasan.rst</code>。</p>', { kind: 'deep' })
.p('編譯器在每次讀寫前插入檢查。邏輯是這樣（1 位元組版本）：')
.code({ file: GE, fn: 'static __always_inline bool memory_is_poisoned_1(const void *addr)', focus: { r: 's8 shadow_value = *(s8 *)kasan_mem_to_shadow(addr);', z: 'if (unlikely(shadow_value)) {', last: 'return unlikely(last_accessible_byte >= shadow_value);' } })
.p('<code>s8</code> 是<b>有號</b>的：<code>0xfc</code> 這類毒值是負數，「位元組序號 ≥ 負數」永遠成立，所以同一個比較同時處理了「部分可用」和「完全不可用」。')
.p('用 module 直接讀 shadow，看 <code>kmalloc(100)</code> 前後。下圖取尾端三格，看影子怎麼決定放行或報錯：')
.fig({ type: 'tree', id: 'obj', title: '一格 8 個位元組，影子記著前幾個能碰',
  alt: 'kmalloc(100) 的尾端三格。88 到 95 的影子是 00，96 到 103 是 04，104 到 111 是 fc。寫 p[99] 放行，寫 p[100] 和 p[104] 報錯',
  width: 390, height: 318, legend: '只畫尾端三格：前面 0～87 的影子都是 00，後面到 127 都是 fc。灰色是整格都不能碰的 redzone。序號從 0 算起，fc 當成有號數是 −4。',
  items: { h1: L(8, 18, 'p 的第幾個位元組'), m0: B(70, 56, 116, 44, '88～95', { tone: 'ok' }), m1: B(195, 56, 116, 44, '96～103', { tone: 'warn' }), m2: B(320, 56, 116, 44, '104～111', { tone: 'mute' }),
    h2: L(8, 108, '影子'), s0: B(70, 142, 60, 40, '00', { tone: 'ok' }), s1: B(195, 142, 60, 40, '04', { tone: 'warn' }), s2: B(320, 142, 60, 40, 'fc', { tone: 'mute' }),
    h3: L(8, 196, '寫 1 個位元組時，拿格內的序號和影子比'),
    r1: L(8, 228, 'p[99]'), q1: L(72, 228, '格內序號 3，3 ≥ 4 不成立'), z1: L(290, 228, '放行', { tone: 'ok' }),
    r2: L(8, 260, 'p[100]'), q2: L(72, 260, '格內序號 4，4 ≥ 4 成立'), z2: L(290, 260, '報錯', { tone: 'red' }),
    r3: L(8, 292, 'p[104]'), q3: L(72, 292, '格內序號 0，0 ≥ −4 成立'), z3: L(290, 292, '報錯', { tone: 'red' }) },
  edges: { a: { from: 'm0', to: 's0' }, b: { from: 'm1', to: 's1' }, c: { from: 'm2', to: 's2' } }, hot: ['s1'] })
.p('影子是 <code>00</code> 時直接放行，不必比序號。')
.conclude('<b>手法：另開一份縮小的影子資料描述本體</b>。1/8 的記憶體換到位元組等級的精確度。',
  { proof: 'module 讀到 <code>fc 00 00 … 00 04 fc fc fc fc</code>（從 <code>p-8</code> 起每 8 位元組一個值）。寫 <code>p[99]</code> 沒事，寫 <code>p[100]</code> 立刻回報 <code>slab-out-of-bounds</code>。', cite: [DOC, 'Generic KASAN dedicates 1/8th of kernel memory to its shadow memory (16TB'] })

.section('讓釋放後的記憶體暫時不被重用', {
  goal: '釋放後的使用抓得到，而且報告說得出是誰釋放的。',
  problem: 'SLUB 剛釋放的物件通常馬上配給下一個人。之後舊指標讀到的是合法的新物件，shadow 是 00，什麼都檢查不出來。' })
.p('<code>kfree()</code> 時 KASAN 先把物件塗成 <code>fb</code> 並記下釋放者，接著<b>扣住物件</b>不還給 SLUB：')
.code({ file: CM, fn: 'bool __kasan_slab_free(struct kmem_cache *cache, void *object, bool init,', from: 'poison_slab_object(cache, object, init);', to: 'return true;', title: '__kasan_slab_free()（節錄）', focus: { p: 'poison_slab_object(cache, object, init);', q: 'if (kasan_quarantine_put(cache, object))' } })
.p('扣住的地方叫 <code>quarantine</code>：先放 per-CPU 清單，滿了再整批搬到全域清單。全域清單超過上限後，下一次可以睡眠的配置會把最舊的真正釋放：')
.code({ file: QU, fn: 'bool kasan_quarantine_put(struct kmem_cache *cache, void *object)', from: 'q = this_cpu_ptr(&cpu_quarantine);', to: 'qlist_move_all(q, &temp);', title: 'kasan_quarantine_put()（節錄）', focus: { pc: 'qlist_put(q, &meta->quarantine_link, cache->size);', lim: 'if (unlikely(q->bytes > QUARANTINE_PERCPU_SIZE)) {' } })
.p('同一塊記憶體，比較不扣住和扣住時，舊指標會讀到什麼：')
.fig({ type: 'timeline', id: 'qr', title: '扣住期間用舊指標，就會被抓到',
  alt: '假設不扣住：釋放後馬上配給別人，舊指標讀到合法物件，沒有報告。KASAN 扣住期間影子是 fb，讀了就報錯。離開扣留區又配給別人之後，就抓不到',
  width: 390, height: 312, legend: '同一塊記憶體由左到右的狀態，不按比例。灰色是已釋放、不能碰，開頭那格的影子可能是 fa。省略一段：離開扣留區後、配給別人之前，影子還沒清掉，讀了仍會報錯。',
  items: { h1: L(8, 16, '假設：有影子，但釋放後不扣住'), a1: bar(8, 108, 48, '第一個主人'), a2: bar(112, 384, 48, '第二個主人，影子 00', 'accent'),
    u1: B(196, 106, 112, 36, '用舊指標讀'), t1: L(262, 106, '沒報，漏掉', { tone: 'warn' }),
    h2: L(8, 168, '實際：KASAN 先扣住'), b1: bar(8, 108, 200, '第一個主人'), b2: bar(112, 280, 200, '扣住，影子 fb', 'mute'), b3: bar(284, 384, 200, '第二個主人', 'accent'),
    u2: B(196, 258, 112, 36, '用舊指標讀'), t2: T(196, 292, '報錯', { tone: 'red' }), u3: B(328, 258, 112, 36, '這時才讀'), t3: T(328, 292, '沒報，漏掉', { tone: 'warn' }) },
  edges: { e1: { from: 'u1', to: 'a2' }, e2: { from: 'u2', to: 'b2' }, e3: { from: 'u3', to: 'b3' } }, hot: ['b2'] })
.p('扣住越久，抓到的機會越大；實際追一個 use-after-free 的過程在 Ch26 第 2 回。')
.p('配置紀錄放在 KASAN 把格子放大後多出來的 <b>metadata</b> 裡，釋放紀錄通常就寫在已釋放的物件本身（call stack 內容存在另一個共用的 stack depot）。所以 <code>B2</code> 上每個 slab 物件都比 <code>B1</code> 佔更多記憶體，佈局也不同。這是「加了除錯選項 bug 就消失」的原因之一。')
.conclude('<b>手法：延後重用，讓錯誤有時間被看見</b>。quarantine 有上限，間隔太久的 use-after-free 仍可能漏掉。',
  { proof: '同一個 module free 後立刻再 <code>kmalloc</code>：<code>B1</code> 拿到<b>同一個位址</b>（<code>same address after free+alloc: 1</code>），<code>B2</code> 是 <code>0</code>；<code>B2</code> 再讀舊指標回報 <code>slab-use-after-free</code>。', cite: [DOC, 'Generic KASAN is the only mode that delays the reuse of freed objects via'] })

.section('從報告的四個區塊讀出兇手', {
  goal: '一份報告看一遍，就知道哪行犯錯、物件是誰配的、誰放的。',
  problem: '報告很長。不知道結構的話，很容易只看到第一個 call trace，漏掉真正要改的地方。' })
.p('以 use-after-free 的輸出為例，固定是這幾塊：')
.fig({ type: 'table', id: 'rep', title: 'KASAN 報告', cols: ['區塊', '本例內容', '回答什麼'], rows: [
    { cells: ['標頭', '<code>slab-use-after-free in peek…</code><br><code>Read of size 1 at addr …</code>', '哪一類、讀或寫、多大'] },
    { cells: ['第一個 Call trace', '<code>kasan_report</code> 之下是 <code>peek</code> → <code>uaf_demo</code>', '犯錯的位置'] },
    { cells: ['Allocated by／Freed by', '<code>uaf_demo</code> 裡的 <code>kmalloc</code> 與 <code>kfree</code>', '物件生命週期'] },
    { cells: ['物件描述與 Memory state', '<code>kmalloc-128</code>、<code>0 bytes inside of freed 128-byte region</code>', '偏移，可對回欄位'] } ] })
.p('<b>修哪裡</b>通常看 Freed by：問「這個釋放是否太早，或那個指標是否該清掉」，而不是在犯錯的那行加 NULL 檢查。')
.p('預設<b>只報第一次</b>。回報完還會 taint，並關掉 lockdep：')
.code({ file: 'mm/kasan/report.c', fn: 'static void end_report(unsigned long *flags, const void *addr, bool is_write)', from: 'if (!test_bit(KASAN_BIT_MULTI_SHOT, &kasan_flags))', to: 'add_taint(TAINT_BAD_PAGE, LOCKDEP_NOW_UNRELIABLE);', title: 'end_report()（節錄）', focus: { w: 'check_panic_on_warn("KASAN");', t: 'add_taint(TAINT_BAD_PAGE, LOCKDEP_NOW_UNRELIABLE);' } })
.aside('<p>要每次都報，開機加 <code>kasan_multi_shot</code>。要第一次就停機收 crash dump，用 <code>kasan.fault=panic</code>。同時要驗 lockdep 的路徑，先修掉 KASAN 報的問題再重開機。</p>', { kind: 'deep' })
.conclude('讀報告的順序：<b>類型 → 犯錯點 → Freed by → Allocated by → 偏移</b>。只修第一份，重開機再跑。',
  { proof: 'module 對已釋放物件讀兩次，<code>dmesg</code> 只有一份 <code>BUG: KASAN</code>；<code>tainted=4128</code> = <code>B</code>（32）+ <code>O</code>（4096），並出現 <code>Disabling lock debugging due to kernel taint</code>。', cite: ['mm/kasan/report.c', '* Used to avoid reporting more than one KASAN bug unless kasan_multi_shot'] })

.section('知道哪些存取根本沒有被檢查', {
  goal: '沒有報告時，先想清楚犯錯的那次存取有沒有經過檢查。',
  problem: 'generic KASAN 靠編譯器插入檢查。編譯器碰不到的存取，例如組語寫的複製迴圈，shadow 塗得再紅也沒有人看。' })
.p('<code>memcpy()</code>、<code>memset()</code> 在 arm64 是組語。<code>B2</code> 的編譯器支援 <code>CONFIG_CC_HAS_KASAN_MEMINTRINSIC_PREFIX</code>：有插檢查的檔案裡，這些呼叫會改成 <code>__asan_memcpy()</code>，先查整個範圍再呼叫原版。沒插檢查的檔案仍呼叫原版，不受檢查：')
.code({ file: 'mm/kasan/shadow.c', fn: 'void *__asan_memcpy(void *dest, const void *src, ssize_t len)', focus: { s: 'if (!kasan_check_range(src, len, false, _RET_IP_) ||', d: '!kasan_check_range(dest, len, true, _RET_IP_))', real: 'return __memcpy(dest, src, len);' } })
.p('其他自己寫的組語要靠呼叫端用 <code>kasan_check_read()</code>／<code>kasan_check_write()</code> 補檢查。另外有些檔案<b>刻意不插</b>檢查，例如配置器本身，因為它們本來就要碰已釋放的物件：')
.code({ file: 'mm/Makefile', fn: 'KASAN_SANITIZE_slab_common.o := n', end: 'KASAN_SANITIZE_slub.o := n', focus: { a: 'KASAN_SANITIZE_slub.o := n' } })
.fig({ type: 'table', id: 'miss', title: 'KASAN 抓不到的情況', cols: ['情況', '原因', '改用'], rows: [
    { cells: ['沒插檢查的檔案或函式', '<code>KASAN_SANITIZE := n</code>、<code>__no_sanitize_address</code>、<code>noinstr</code>', '讀原始碼確認'] },
    { cells: ['DMA 等裝置直接寫記憶體', '不是 CPU 指令', 'IOMMU 攔截；<code>CONFIG_DMA_API_DEBUG</code> 查 API 用法'] },
    { cells: ['越界剛好落在另一個合法物件', '超過 redzone，shadow 是 00', '較難；看資料損毀型態'] },
    { cells: ['結構內欄位互相覆寫', '整個物件都是合法的', 'code review、<code>CONFIG_UBSAN_BOUNDS</code>'] },
    { cells: ['釋放很久後才使用', '已離開 quarantine 並重新配出', 'KFENCE 抽樣、重現時縮短距離'] } ] })
.aside('<p>插入檢查有兩種形式。<code>CONFIG_KASAN_OUTLINE</code> 呼叫 <code>__asan_load*()</code>；<code>CONFIG_KASAN_INLINE</code> 把 shadow 比較直接展開在呼叫處，kernel 較大但較快。<code>B2</code> 是 inline，所以報告的 stack 裡看到的是 <code>__asan_report_store1_noabort</code>（只在比較失敗時呼叫）。</p>', { kind: 'deep' })
.conclude('<b>工具的覆蓋範圍是它的一部分規格</b>。下結論「沒有記憶體錯誤」之前，確認那段程式碼有被插入檢查。',
  { proof: 'module 的 <code>poke()</code> 是一般 C 函式，寫入被抓到。作為對照，讀 shadow 的函式標了 <code>__no_sanitize_address</code>，它讀 shadow 記憶體不會被檢查。組語路徑的漏報本章沒有做實驗，未確認：可寫一段 inline assembly 做越界寫入比較。', cite: [DOC, 'generic ``noinstr`` one.'] })

.section('改成抽樣，讓檢查能常開', {
  goal: '在出貨的機器上也能偶爾抓到記憶體錯誤，幾乎不影響效能。',
  problem: 'generic KASAN 在每次存取都檢查，記憶體和速度的代價大，不適合放在正式環境。可是很多記憶體錯誤只在正式環境的長時間、大流量下出現。' })
.p('<code>KFENCE</code> 反過來：<b>不檢查存取</b>，只挑少數配置放進特製的 pool，用頁保護抓錯。配置路徑上的入口非常薄：')
.code({ file: 'include/linux/kfence.h', fn: 'static __always_inline void *kfence_alloc(struct kmem_cache *s, size_t size, gfp_t flags)', focus: { k: 'if (!static_branch_likely(&kfence_allocation_key))', g: 'if (likely(atomic_read(&kfence_allocation_gate) > 0))', a: 'return __kfence_alloc(s, size, flags);' } })
.p('<code>gate</code> 由計時器週期性打開（<code>CONFIG_KFENCE_SAMPLE_INTERVAL=100</code> 毫秒），一個週期只放行一次配置。被選中的物件獨佔一頁，兩側各有一個沒有映射的 guard page；<b>隨機靠左或靠右放</b>：')
.code({ file: KF, fn: 'static void *kfence_guarded_alloc(struct kmem_cache *cache, size_t size, gfp_t gfp,', from: 'if (random_right_allocate) {', to: 'meta->addr = ALIGN_DOWN(meta->addr, cache->align);', title: 'kfence_guarded_alloc()（節錄：擺放位置）', focus: { r: 'meta->addr += PAGE_SIZE - size;', al: 'meta->addr = ALIGN_DOWN(meta->addr, cache->align);' } })
.p('兩種放法都寫 <code>p[128]</code>，比較落在哪裡：')
.fig({ type: 'tree', id: 'kf', title: '同樣寫 p[128]，靠哪邊放決定何時發現',
  alt: '靠右放時 p[128] 落在下一頁的 guard，當場報錯。靠左放時落在同一頁的 canary，kfree 檢查時才報錯',
  width: 390, height: 312, legend: '寬度不按比例，數字是位元組。guard 是沒有映射的頁，一碰就出錯。canary 是預先填好的固定內容，平常到 kfree 時才檢查有沒有被改。',
  items: { h1: L(8, 18, '靠右放：物件從頁內 3968 開始'), a0: B(36, 56, 60, 44, 'guard', { tone: 'mute' }), a1: B(120, 56, 100, 44, 'canary', { sub: '3968' }), a2: B(212, 56, 76, 44, '物件', { sub: '100', tone: 'accent' }), a3: B(288, 56, 68, 44, 'canary', { sub: '28' }), a4: B(356, 56, 60, 44, 'guard', { tone: 'red' }),
    w1: B(318, 126, 136, 36, '寫 p[128]'), r1: L(8, 126, '碰到 guard，當場報錯', { tone: 'red' }),
    h2: L(8, 180, '靠左放：物件從頁內 0 開始'), b0: B(36, 218, 60, 44, 'guard', { tone: 'mute' }), b1: B(108, 218, 76, 44, '物件', { sub: '100', tone: 'accent' }), b2: B(236, 218, 172, 44, 'canary', { sub: '3996', tone: 'warn' }), b3: B(356, 218, 60, 44, 'guard', { tone: 'mute' }),
    w2: B(236, 288, 116, 36, '寫 p[128]'), r2: L(8, 288, '當場沒事，kfree 才報', { tone: 'warn' }) },
  edges: { e1: { from: 'w1', to: 'a4' }, e2: { from: 'w2', to: 'b2' } }, hot: ['a4', 'b2'] })
.p('靠右放時要往下對齊 128，物件占 3968～4067，所以 <code>p[100]</code>～<code>p[127]</code> 落在右側 canary，也要到 <code>kfree</code> 才報。')
.p('頁中沒被用到的位元組先填上固定的 <b>canary</b> 樣式。物件兩側都有：靠右放時，右邊仍可能因對齊剩下一段。所以同一類越界有兩種報告：<code>out-of-bounds write</code>（當場）或 <code>memory corruption</code>（<code>kfree</code> 時）。fault 的處理接在第 2 回的 <code>__do_kernel_fault()</code> 裡，報完解除保護、讓程式繼續跑。')
.conclude('<b>手法：用抽樣換取常開</b>。單機抓到的機率低，靠長時間和大量機器累積。',
  { proof: 'module 連續 <code>kmalloc(100)</code> 並寫 <code>p[128]</code>：第 3 個抽中的物件 offset 是 3968，回報 <code>out-of-bounds write … 128B right of kfence-#235</code>；其餘 offset 0 的回報 <code>memory corruption</code>。', cite: ['Documentation/dev-tools/kfence.rst', 'performance overhead. Compared to KASAN, KFENCE trades performance for'] })

.section('看出抽樣工具什麼時候其實沒在抽', {
  goal: '沒有報告時，能分辨是沒有 bug，還是 KFENCE 根本沒有格子可用。',
  problem: 'pool 只有固定數量的物件（預設 255）。長壽命的配置佔住格子後不會歸還。' })
.p('為了更快抓到問題，直覺是把抽樣間隔調到 1 毫秒（開機參數 <code>kfence.sample_interval=1</code>）。結果相反：開機期間的長壽配置把 pool 佔滿。用 <code>/sys/kernel/debug/kfence/stats</code> 看得到：')
.fig({ type: 'table', id: 'st', title: '同一個測試，兩種間隔', cols: ['', 'interval=1', 'interval=100'], rows: [
    { cells: ['載入前 currently allocated', '255（滿）', '47～125'] },
    { cells: ['skipped allocations (capacity)', '206～611 → 1398～1874', '0'] },
    { cells: ['module 抽中的次數', '0（有存檔的四次開機）', '4（有存檔的四次開機）'] } ] })
.code({ file: KF, fn: 'static void *kfence_guarded_alloc(struct kmem_cache *cache, size_t size, gfp_t gfp,', from: 'if (!meta) {', to: 'return NULL;', title: 'kfence_guarded_alloc()（節錄：沒有空格子）', focus: { c: 'atomic_long_inc(&counters[KFENCE_COUNTER_SKIP_CAPACITY]);' } })
.fig({ type: 'table', id: 'pick', title: '怎麼選', cols: ['情境', '用'], rows: [
    { cells: ['開發、CI、能重現的 bug', 'KASAN（另外的除錯 kernel）'], cls: 'ok' },
    { cells: ['正式環境、偶發、重現不出來', 'KFENCE 常開，收集報告'] },
    { cells: ['未初始化的讀取', 'KMSAN（KASAN、KFENCE 都不抓）。arm64 不支援 KMSAN，要在 x86_64 或 s390 上重現'] },
    { cells: ['資料競爭', 'KCSAN'] } ] })
.conclude('<b>沒有報告不代表沒有問題</b>。用 KFENCE 時把 stats 一起收回來。',
  { proof: '上表數字來自 <code>apps/ch17-kasan/output-kfence-full-b2.txt</code>（滿）和 <code>output-kfence-b2.txt</code>；後來兩種間隔又各開機三次，結果在 <code>output-kfence-interval-b2.txt</code>。每次開機的數量不同，趨勢一樣。另有一次沒存檔的 interval=1 開機抽中過，所以不保證每次都是 0。', cite: [KF, 'atomic_long_inc(&counters[KFENCE_COUNTER_SKIP_CAPACITY]);'] })

.verify('<p>跑 <code>apps/ch17-kasan</code>：</p><pre>tools/module.sh apps/ch17-kasan b2\ntools/vm.sh env MODS=apps/ch17-kasan/ks.ko \\\n  TEST=apps/ch17-kasan/run.sh \\\n  tools/qemu.sh b2 \\\n  -append "console=ttyAMA0 nokaslr panic=-1 ch17=uaf"\n# ch17= 可換 shadow、twice、kfence\n# 第 6 節表格左欄：用 ch17=kfence，-append 再加 kfence.sample_interval=1</pre>' +
 '<pre>ch17 shadow alloc  [-8..135]: fc 00 00 00 00 00 00 00 00 00 00 00 00 04 fc fc fc fc\nBUG: KASAN: slab-out-of-bounds in poke+0x48/0x68 [ks]\nch17 shadow freed  [-8..135]: fc fa fb fb fb fb fb fb fb fb fb fb fb fb fb fb fb fc\nBUG: KASAN: slab-use-after-free in peek.isra.0+0x40/0x60 [ks]\nBUG: KFENCE: out-of-bounds write in poke+0x4c/0x68 [ks]</pre>' +
 '<p>KFENCE 的抽樣與靠左靠右是隨機的，你的次數和順序會不同。</p>')
.next('工具會報錯了。剩下一類錯誤沒有壞記憶體、也不當掉：兩條路徑互相等。下一回看 lockdep，並把整章的工具串成一套除錯流程。')
.emit();
