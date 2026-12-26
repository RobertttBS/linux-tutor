'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PA = 'mm/page_alloc.c';
const OK = 'mm/oom_kill.c';

const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const K = 280 / 26700;   // 每頁幾個座標單位
const pages = (from, n, y, tone) => ({ shape: 'bar', x: 60 + from * K, y, w: n * K, h: 24, tone });
// adj 加分 = 100 × (totalpages / 1000)，整數除法：100 × 245 = 24500，100 × 16 = 1600
const SCORE = { type: 'tree', id: 'score', title: '同樣 adj 100，分母小，加分就小', alt: '用全機當分母時，small 的 2200 頁加上 24500 頁，超過 big 的 7900 頁；用 cgroup 當分母時只加 1600 頁，big 比較高', width: 390, height: 296,
  legend: 'big 的 adj 是 0，small 是 100。長度按頁數比例，兩組用同一把尺，頁數是近似值。oom_score 印出前還會縮放到 0–2000，不影響誰高誰低。',
  items: {
    t1: L(18, 'oom_score：分母是全機約 245000 頁'), a: L(54, 'big'), b: L(90, 'small'),
    a1: pages(0, 7900, 54, 'accent'), a2: T(68 + 7900 * K, 54, '7900', { anchor: 'start' }),
    b1: pages(0, 2200, 90, 'accent'), b2: pages(2200, 24500, 90, 'warn'), b3: T(60, 120, '2200 + 加分 24500，small 比較高', { anchor: 'start', tone: 'red' }),
    t2: L(166, '真正的 cgroup OOM：分母是 16384 頁'), c: L(202, 'big'), d: L(238, 'small'),
    c1: pages(0, 7900, 202, 'accent'), c2: T(68 + 7900 * K, 202, '7900，被殺的是它', { anchor: 'start', tone: 'red' }),
    d1: pages(0, 2200, 238, 'accent'), d2: pages(2200, 1600, 238, 'warn'), d3: T(68 + 3800 * K, 238, '2200 + 加分 1600', { anchor: 'start' }),
    k: T(60, 278, '藍：自己佔的　黃：adj 加分', { anchor: 'start', size: 13 }) },
  edges: {}, hot: ['b2', 'd2'] };
const REAP = { type: 'timeline', id: 'reap', title: '受害者 2 秒內沒退完，就由 reaper 來拆', alt: '受害者自己退完時 reaper 不出手；卡住時 2 秒後 reaper 拆掉它的記憶體。拆完之前，同範圍的下一次 OOM 不會再殺人，拆完之後才可以選別人', width: 390, height: 330,
  legend: '不按比例。「再 OOM」是同一個範圍又發生 OOM 時的決定。reaper 出手的情形是照程式碼畫的，實驗沒有觀察到。',
  items: {
    v0: V(76, 180, 270), v2: V(240, 180, 270), z0: T(76, 322, '被殺', { size: 13 }), z2: T(240, 322, '2 秒', { size: 13 }),
    t1: L(18, '平常'), l1: L(54, '受害者'), l2: L(94, '再 OOM'),
    a: bar(76, 176, 54, '自己拆記憶體', 'ok'), b: bar(76, 176, 94, '先不殺'), c: bar(180, 384, 94, '可選別人', 'warn'),
    t2: L(150, '卡住'), l3: L(186, '受害者'), l4: L(226, 'reaper'), l5: L(266, '再 OOM'),
    d: bar(76, 384, 186, '卡在一把鎖上', 'red'), e: bar(76, 236, 226, '等', 'mute'), f: bar(244, 304, 226, '替它拆', 'accent'),
    g: bar(76, 304, 266, '先不殺'), h: bar(308, 384, 266, '可選別人', 'warn') },
  edges: {}, hot: ['a', 'f'] };

P.chapter({ series: __dirname + '/series.json', n: 6 })

.recall('前五回：快取能丟就丟、髒的寫出、anon 換出。最後一種情況是全部做完，仍然拿不到要的那一頁。')

.section('先確認真的沒希望了', {
  goal: '不因為一時收不到就殺行程，也不無限重試下去。',
  problem: '「這一輪回收沒收到」可能只是頁正在寫回、或被別的 CPU 搶走。太早放棄會誤殺；一直重試，系統看起來就是當機。' })
.p('這一節和下一節講全機記憶體不夠時的入口。配置的慢路徑（Ch11 第 4 回）每輪回收、compaction 之後問 <code>should_reclaim_retry()</code>。它有兩個停止條件：')
.code({ file: PA, fn: 'should_reclaim_retry(gfp_t gfp_mask, unsigned order,', title: 'should_reclaim_retry()（節錄）', from: 'if (did_some_progress && order <= PAGE_ALLOC_COSTLY_ORDER &&', to: 'if (wmark) {', skip: [['if (cpusets_enabled() &&', 'continue;']], focus: {
    reset: '*no_progress_loops = 0;', max: 'if (*no_progress_loops > MAX_RECLAIM_RETRIES)', hope: 'wmark = __zone_watermark_ok(zone, order, min_wmark,' } })
.p('第一：<b>連續</b>太多輪（超過 16 次）沒有進展。小配置只要有收到東西，計數就歸零。第二：就算把所有可回收的頁都收掉，也過不了 min 水位。')
.aside('<p>注意第一個條件的弱點：每輪收到一點點，計數就歸零。系統可能長時間在「收一點、用掉、再收」之間打轉，卡到不能用但沒有 OOM。MGLRU 的 <code>min_ttl_ms</code>、使用者空間的 oomd（看 PSI）是針對這種情況的手段。</p>', { kind: 'note' })
.conclude('<b>手法：放棄的條件要同時看「最近有沒有進展」和「理論上夠不夠」。</b>',
  { proof: '原始碼。實驗沒有逐輪記錄 <code>no_progress_loops</code>；要看的話開 <code>events/oom/reclaim_retry_zone</code>，未確認。', cite: [PA, 'if (*no_progress_loops > MAX_RECLAIM_RETRIES)'] })

.section('只讓一個人開槍', {
  goal: '很多 CPU 同時配置失敗時，只殺需要殺的，並且不為不該殺的配置殺人。',
  problem: '記憶體耗盡時，往往幾十個行程同時走到這裡。各殺各的會一次殺掉一大片。而且有些配置本來就可以失敗：大的連續頁、呼叫者有備案的。' })
.code({ file: PA, fn: '__alloc_pages_may_oom(gfp_t gfp_mask, unsigned int order,', title: '__alloc_pages_may_oom()（節錄：進場條件）', from: 'if (!mutex_trylock(&oom_lock)) {', to: 'if (gfp_mask & (__GFP_RETRY_MAYFAIL | __GFP_THISNODE))', focus: {
    lock: 'if (!mutex_trylock(&oom_lock)) {', again: 'page = get_page_from_freelist((gfp_mask | __GFP_HARDWALL) &', order: 'if (order > PAGE_ALLOC_COSTLY_ORDER)', may: 'if (gfp_mask & (__GFP_RETRY_MAYFAIL | __GFP_THISNODE))' } })
.p('搶不到 <code>oom_lock</code> 就睡一下再重試，當作別人在替你製造進展。搶到的人還要<b>再配一次</b>（用 high 水位）：也許剛死掉一個行程。order 大於 3、帶 <code>__GFP_RETRY_MAYFAIL</code> 之類的配置不會走到殺人那一步，多半以 NULL 收場。')
.p('cgroup 超限走另一個入口：<code>mem_cgroup_out_of_memory()</code> 排隊等同一把 <code>oom_lock</code>，拿到後先重查 cgroup 有沒有空間，還是不夠才進 <code>out_of_memory()</code>。重試次數也由 cgroup 記帳那邊自己數。', { cite: ['mm/memcontrol.c', 'if (mutex_lock_killable(&oom_lock))'] })
.aside('<p>給寫 driver 的人：大塊配置失敗是正常路徑，回傳值一定要檢查。小塊 <code>GFP_KERNEL</code> 配置很少回 NULL，是因為背後有 OOM killer，但「很少」不是「不會」：例如目前行程已被選為受害者且保留也用完時。</p>', { kind: 'warn' })
.conclude('<b>手法：trylock 加上鎖後重查。</b>全機入口沒搶到的人不排隊殺人，搶到的人先確認問題還在。',
  { proof: '原始碼。', cite: [PA, 'if (!mutex_trylock(&oom_lock)) {'] })

.section('挑殺了最划算的那個', {
  goal: '殺一個，盡量一次拿回最多記憶體，同時讓管理者能指定優先順序。',
  problem: '要在任何行程都可能是兇手的情況下選一個。看「誰最後配置」等於碰運氣。需要一個便宜、可解釋、可調整的分數。' })
.p('<code>out_of_memory()</code> 先走幾條捷徑（目前行程本來就要死了就直接給它保留記憶體），再走訪所有行程，每個算一次 <code>oom_badness()</code>：')
.code({ file: OK, fn: 'long oom_badness(struct task_struct *p, unsigned long totalpages)', title: 'oom_badness()（節錄：分數）', from: 'points = get_mm_rss_sum(p->mm) + get_mm_counter_sum(p->mm, MM_SWAPENTS) +', to: 'return points;', focus: {
    base: { has: 'points = get_mm_rss_sum(p->mm) + get_mm_counter_sum(p->mm, MM_SWAPENTS) +', refs: ['sc-rss'] },
    pt: 'mm_pgtables_bytes(p->mm) / PAGE_SIZE;',
    adj: { has: 'adj *= totalpages / OOM_SCORE_ADJ_MAX;', refs: ['sc-adj'] } } })
.p('分數單位是頁：常駐頁 + swap 出去的頁 + page table 頁，加上 <code>oom_score_adj</code> × <code>totalpages</code> / 1000。<code>totalpages</code> 是<b>這次 OOM 的範圍</b>：cgroup OOM 是 <code>memory.max</code> 加上 <code>min(memory.swap.max, 全機 swap)</code>（swappiness 為 0 時不加；本實驗 <code>swap.max=0</code>）。<code>oom_score_adj = -1000</code> 的行程、kernel thread、init 不參與。')
.fig({ type: 'table', id: 'sc', title: '64 MiB cgroup（totalpages = 16384），adj 那次的近似值', cols: ['行程', '自己佔的', 'adj 加分', '結果'], rows: [
    { id: 'sc-rss', cells: ['big（30 MiB）', '約 7900 頁', '0', '第二個被殺'] },
    { id: 'sc-adj', cells: ['small（8 MiB，adj 900）', '約 2200 頁', '900 × 16 = 14400 頁', '第一個被殺'], cls: 'hot' } ],
  caption: '「自己佔的」由 OOM log 的 anon-rss、shmem-rss、pgtables 換算。' })
.aside('<p><code>/proc/&lt;pid&gt;/oom_score</code> 印的不是這個分數。它固定用全機的 RAM + swap 當分母，再平移縮放到 0–2000（<code>fs/proc/base.c</code>）。在這個刻度上，adj 換來的頁數以全機大小計算；cgroup OOM 實際只用 cgroup 大小計算。所以在小 cgroup 裡，<b>adj 的實際份量比 oom_score 看起來的小</b>。</p>', { kind: 'warn' })
.p('同一組行程，把 small 的 adj 改成 100，兩個分母各算一次。加分是 100 ×（分母 / 1000）：全機是 100 × 245，cgroup 是 100 × 16。看黃色那段差多少：')
.fig(SCORE)
.p('實驗 <code>oomadj100</code> 就是這組：<code>oom_score</code> 是 small 738、big 688，被殺的卻是 big。')
.conclude('<b>手法：分數以「能拿回多少」為主，政策用一個可加的偏移量表達。</b>',
  { proof: '實驗 <code>oom</code>：<code>big oom_score=688</code>、<code>small oom_score=672</code>，第三個行程觸發後被殺的是 <code>big</code>。<code>oomadj</code>：small 設 900 後先被殺。<code>oomadj100</code>：small 分數 738 高於 big 的 688，被殺的是 big。', cite: ['fs/proc/base.c', 'points = (OOM_SCORE_ADJ_MAX +'] })

.section('殺掉之後確保記憶體真的回來', {
  goal: '受害者能走完退出；就算它卡住，它的記憶體也拿得回來。',
  problem: 'SIGKILL 只是請求。退出過程本身可能需要配置記憶體；受害者也可能正卡在一把鎖上，而拿著鎖的人正在等記憶體。' })
.code({ file: OK, fn: 'static void __oom_kill_process(struct task_struct *victim, const char *message)', title: '__oom_kill_process()（節錄：先送訊號、再給特權）', from: 'do_send_sig_info(SIGKILL, SEND_SIG_PRIV, victim, PIDTYPE_TGID);', to: 'mark_oom_victim(victim);', focus: {
    kill: 'do_send_sig_info(SIGKILL, SEND_SIG_PRIV, victim, PIDTYPE_TGID);', mark: 'mark_oom_victim(victim);' } })
.p('<code>mark_oom_victim()</code> 讓受害者配置時可以動用保留記憶體，好讓它走完退出。順序是註解要求的：先送 SIGKILL，再給特權。接著 <code>__oom_kill_process()</code> 呼叫 <code>queue_oom_reaper()</code>，排一個 2 秒後的計時器給 <b>oom_reaper</b> thread。')
.p('如果 2 秒後受害者還沒放掉記憶體，reaper 不等它，直接拆掉它的 anon 和 private 映射。拿不到 <code>mmap_lock</code> 就重試幾次後放棄。無論成敗都設 <code>MMF_OOM_SKIP</code>，下次 OOM 不再考慮它，可以選別人。')
.p('在那之前，<code>oom_evaluate_task()</code> 看到一個還沒設 <code>MMF_OOM_SKIP</code> 的受害者，就中止挑選：上一個還沒死完，不再殺。')
.code({ file: OK, fn: 'static int oom_evaluate_task(struct task_struct *task, void *arg)', title: 'oom_evaluate_task()（節錄）', from: 'if (!is_sysrq_oom(oc) && tsk_is_oom_victim(task)) {', to: 'goto abort;', focus: {
    skip: { has: 'if (mm_flags_test(MMF_OOM_SKIP, task->signal->oom_mm))', refs: ['reap-c', 'reap-h'] }, abort: { has: 'goto abort;', refs: ['reap-b', 'reap-g'] } } })
.p('把時間排開來看。注意「先不殺」什麼時候變成「可選別人」：')
.fig(REAP)
.p('變色的那一刻，就是設 <code>MMF_OOM_SKIP</code> 的時候：平常由受害者自己的 <code>exit_mmap()</code> 設，卡住時由 reaper 的 <code>oom_reap_task()</code> 設。如果受害者卡住的情況正好讓 reaper 也拿不到 <code>mmap_lock</code>，reaper 每 0.1 秒試一次，最多 10 次，然後放棄，一樣設 <code>MMF_OOM_SKIP</code>。')
.conclude('<b>手法：特權只給正在幫忙解決問題的人；合作的路徑加一條不需要對方合作的後路，並設時限。</b>',
  { proof: '每次實驗都是 <code>mark_victim</code> 有事件、<code>wake_reaper=0</code>：受害者 2 秒內自己退完。reaper 實際收記憶體的路徑沒有觀察到，未確認；查法是做一個退出超過 2 秒的受害者，開 <code>events/oom/start_task_reaping</code>。', cite: [OK, '#define OOM_REAPER_DELAY (2*HZ)'] })

.section('知道為什麼 malloc 成功了還會被殺', {
  goal: '理解 OOM 為什麼發生在「寫入的時候」，以及能在哪一步事先擋下。',
  problem: '程式檢查了 <code>malloc</code> 的回傳值，仍然在寫那塊記憶體時被 SIGKILL。錯誤沒有任何地方可以接。' })
.p('<code>mmap</code>、<code>brk</code> 只建立 VMA（Ch12）。實體頁在第一次碰到時才配。kernel 在建立映射時做的只是<b>記帳式的檢查</b>：')
.code({ file: 'mm/util.c', fn: 'int __vm_enough_memory(const struct mm_struct *mm, long pages, int cap_sys_admin)', title: '__vm_enough_memory()（節錄：三種政策）', from: 'vm_acct_memory(pages);', to: 'allowed = vm_commit_limit();', focus: {
    always: 'if (sysctl_overcommit_memory == OVERCOMMIT_ALWAYS)', guess: 'if (sysctl_overcommit_memory == OVERCOMMIT_GUESS) {', one: 'if (pages > totalram_pages() + total_swap_pages)' } })
.fig({ type: 'table', id: 'oc', title: 'vm.overcommit_memory', cols: ['值', '行為'], rows: [
    { cells: ['0（預設，猜測）', '只擋掉單次就超過 RAM + swap 的要求'] },
    { cells: ['1（一律允許）', '不擋'] },
    { cells: ['2（嚴格）', '累計承諾量超過上限就回 <code>ENOMEM</code>'] } ] })
.p('預設值下，很多個各自合理的要求加起來可以遠超過實體記憶體。這是刻意的：很多程式要了大塊空間只用一小部分。代價是失敗延後到缺頁時，那時已經沒有回傳值可用。實驗的 <code>goom</code> 在 256 MiB 的機器上要 400 MiB，一次就超過上限，所以用 <code>MAP_NORESERVE</code> 跳過記帳，才走得到 OOM。')
.p('想改變結果，有幾個旋鈕：<code>oom_score_adj</code> 調優先順序；cgroup 的 <code>memory.max</code> 把範圍圈住；<code>memory.oom.group</code> 讓整組一起殺，避免留下半套服務；<code>vm.panic_on_oom</code> 讓叢集節點直接重開。')
.conclude('<b>手法：延後兌現承諾可以省很多資源，但要先想好兌現失敗時誰來承擔。</b>',
  { proof: '原始碼。三種模式的行為差異沒有做實驗，未確認：查法是改 <code>/proc/sys/vm/overcommit_memory</code> 後重跑 <code>goom</code>（拿掉 <code>MAP_NORESERVE</code>）。', cite: ['mm/util.c', 'if (sysctl_overcommit_memory == OVERCOMMIT_GUESS) {'] })

.section('從 log 讀出發生了什麼', {
  goal: '拿到一段 OOM log，能回答誰觸發、限制在哪、誰被殺。',
  problem: '現場通常只剩 dmesg。第一行的行程名常被誤認成兇手。' })
.p('cgroup 版本（實驗 <code>oom</code>）：')
.p('<code>third invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0</code><br><code>oom-kill:constraint=CONSTRAINT_MEMCG,...,oom_memcg=/g,task=big,pid=81</code><br><code>Memory cgroup out of memory: Killed process 81 (big) ... anon-rss:30772kB ... oom_score_adj:0</code>')
.p('全機版本（實驗 <code>goom</code>，256 MiB 開機）：')
.p('<code>eater invoked oom-killer: gfp_mask=0x140dca(GFP_HIGHUSER_MOVABLE|__GFP_ZERO|__GFP_COMP)</code><br><code>Node 0 DMA free:48kB boost:4044kB min:5844kB ...</code><br><code>oom-kill:constraint=CONSTRAINT_NONE,...,global_oom,task=eater</code><br><code>Out of memory: Killed process 80 (eater) ... anon-rss:177056kB</code>')
.fig({ type: 'table', id: 'log', title: '看哪個欄位', cols: ['欄位', '回答什麼'], rows: [
    { cells: ['第一行的行程名', '誰的配置失敗。不一定是吃最多的'] },
    { cells: ['<code>gfp_mask</code>、<code>order</code>', '要的是什麼記憶體'] },
    { cells: ['<code>constraint</code>', 'CONSTRAINT_MEMCG 是 cgroup 上限；CONSTRAINT_NONE 是全機'] },
    { cells: ['zone 那行的 <code>free</code> 對 <code>min</code>', '全機 OOM 時空頁離水位多遠'] },
    { cells: ['<code>task=</code>、<code>anon-rss</code>', '誰被殺、拿回多少'] } ] })
.p('全機那一次 <code>active_file</code>、<code>inactive_file</code> 只剩一百多 KiB，<code>anon</code> 約 180 MiB 且沒有 swap。可丟的丟光了，可換的沒地方換。這就是 OOM 的典型長相。')
.conclude('<b>先看 constraint 分清是哪一種限制，再看誰佔得多。</b>',
  { proof: '兩段 log 是實驗原文（省略號處有刪節）。' })

.verify('<pre>ch13 big    oom_score=688 oom_score_adj=0\nch13 small  oom_score=672 oom_score_adj=0\nch13 big    killed by signal 9\nch13 small  alive\nch13 third  alive\nch13 trace: mark_victim=1 wake_reaper=0\n---- oomadj\nch13 small  oom_score=1271 oom_score_adj=900\nch13 memory.events: oom=6 oom_kill=2</pre><p>對照總目標：記憶體丟不出來時，殺一個行程讓其他的繼續。<code>oomadj</code> 那次殺了 small 之後空間仍不夠 40 MiB，1 毫秒後又殺了 big。第二次誰死取決於當下誰最大，不同次執行可能是 third。</p><p><code>oom</code>（adj 都是 0）也可能連殺兩個。上面列的是只殺一個的輸出；另一批 4 次執行有 3 次殺了兩個，本頁作者的 5 次都只殺一個。可能和「第一個受害者的記憶體還沒退帳、下一次 OOM 已經開始」的空窗有關，但沒有驗證：<b>成因未確認</b>。查法是開 <code>events/oom</code> 並在兩次 kill 之間記 <code>memory.current</code>。<code>memory.events</code> 的 <code>oom</code> 次數每次不同。</p>')
.next('這一章從「記憶體都拿去當快取」走到「丟不出來」。下一步可以看的方向：I/O 從檔案系統往下走（Ch14），以及 cgroup 怎麼做記帳與限制（Ch23）。')
.emit();
