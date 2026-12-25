'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const PA = 'mm/page_alloc.c';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('上回說到，快速路徑走訪一輪 zonelist，沒有一個 zone 在 <code>low</code> 水位以上就放棄。接下來進 <code>__alloc_pages_slowpath()</code>。這裡每一步都比上一步貴。')

.section('先叫背景幫忙，自己再試一次', {
  goal: '最便宜的辦法是讓別人回收，呼叫端不用停下來。',
  problem: '快速路徑失敗不代表沒記憶體了，只代表跌到 <code>low</code> 以下。如果立刻自己回收，每個呼叫者都付出幾毫秒。何況很多呼叫者根本不能睡。' })
.p('慢路徑的第一步是喚醒每個 node 的回收執行緒 <b>kswapd</b>，然後把水位放寬到 <code>min</code> 再試一次：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: 'retry:\n'.trim(), to: 'goto got_pg;', title: '__alloc_pages_slowpath()（節錄：retry 開頭）',
  focus: { w: 'wake_all_kswapds(order, gfp_mask, ac);', t: 'page = get_page_from_freelist(gfp_mask, order, alloc_flags, ac);' } })
.p('這次的 <code>alloc_flags</code> 已經由 <code>alloc_flags_slowpath()</code> 重算（回 3）。能不能叫醒 kswapd，取決於旗標有沒有 <code>__GFP_KSWAPD_RECLAIM</code>。')
.fig({ type: 'flow', id: 'k', title: 'kswapd 和呼叫端是兩條時間線', nodes: [
    { id: 'c', label: '呼叫端', sub: '不停下來', kind: 'code', col: 1, row: 1 },
    { id: 'w', label: 'wakeup_kswapd()', kind: 'code', col: 2, row: 1 },
    { id: 'k', label: 'kswapd', sub: '非同步回收到 high', kind: 'code', col: 3, row: 1 },
    { id: 'r', label: '再試一次', sub: 'min 水位', kind: 'note', col: 1, row: 2 } ],
  edges: [ { from: 'c', to: 'w', kind: 'call' }, { from: 'w', to: 'k', kind: 'pass' }, { from: 'c', to: 'r', kind: 'call' } ] })
.aside('<p><code>low</code> 到 <code>high</code> 的差距是遲滯：kswapd 一醒就回收到 <code>high</code> 才睡，不會在 <code>low</code> 附近反覆醒睡。</p>', { kind: 'deep' })
.conclude('<b>手法：把回收丟給背景執行緒，用遲滯避免抖動</b>；同步回收是最後手段。',
  { proof: '驗收的記憶體耗盡實驗裡 <code>pageoutrun</code>（kswapd 進入一輪回收）加了 17。', cite: ['include/linux/gfp_types.h', '%__GFP_KSWAPD_RECLAIM indicates that the caller wants to wake kswapd when'] })

.section('依呼叫端能不能睡決定要不要繼續', {
  goal: '不能睡的呼叫者到這裡就回失敗，能睡的才往下走。',
  problem: '接下來的辦法（回收、搬頁、殺行程）都要拿 sleeping lock、等 I/O。在中斷或持有 spinlock 時做這些事會死鎖或 crash。配置器怎麼知道現在能不能睡？它不猜，它看旗標。' })
.p('判斷只看一個位元 <code>__GFP_DIRECT_RECLAIM</code>：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Caller is not willing to reclaim', to: '/* Avoid recursion of direct reclaim */', title: '__alloc_pages_slowpath()（節錄：不能回收就放棄）', near: 4793,
  focus: { a: 'if (!can_direct_reclaim) {', n: { has: 'goto nopage;', near: 4952 } } })
.p('另一個條件擋住遞迴：正在回收記憶體的行程（<code>PF_MEMALLOC</code>）不能再進回收。')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Avoid recursion of direct reclaim */', to: 'check_alloc_stall_warn(gfp_mask, ac->nodemask, order, alloc_start_time);', title: '__alloc_pages_slowpath()（節錄：遞迴防護）', near: 4793, focus: { r: 'if (current->flags & PF_MEMALLOC)', w: 'check_alloc_stall_warn(gfp_mask, ac->nodemask, order, alloc_start_time);' } })
.p('把四類呼叫端放在一起看。「水位底線」是指空閒頁低到哪裡就不再給：')
.fig({ type: 'table', id: 'who', cols: ['呼叫端', 'direct reclaim', '慢路徑的 alloc_flags', '水位底線', '回 NULL 前試過什麼（慢路徑重試後仍失敗）'], rows: [
    { cells: ['<code>GFP_KERNEL</code>', '能', '<code>WMARK_MIN</code>、<code>KSWAPD</code>', '<code>min</code>（RT 行程為 1/2）', '喚醒 kswapd、回收、compaction、重試；order ≤ 3 還可能叫 OOM killer'] },
    { cells: ['<code>GFP_ATOMIC</code>', '不能', '再加 <code>MIN_RESERVE</code>、<code>NON_BLOCK</code>；order &gt; 0 加 <code>HIGHATOMIC</code>', '3/8 <code>min</code>', '喚醒 kswapd，用放寬的水位再試'] },
    { cells: ['<code>GFP_NOWAIT</code>', '不能', '再加 <code>NON_BLOCK</code>', '<code>min</code>', '喚醒 kswapd，以 <code>min</code> 再試；不印警告'] },
    { cells: ['回收中的行程（<code>PF_MEMALLOC</code>）', '不能（遞迴）', '<code>NO_WATERMARKS</code>', '無', '不看水位再試一次'] },
    { cells: ['OOM 受害者（<code>GFP_KERNEL</code>）', '能', '<code>OOM</code>', '1/2 <code>min</code>', '先用保留量再試，再照一般流程回收'] } ] })
.p('<code>__GFP_MEMALLOC</code> 和回收中的行程同一列；<code>__GFP_NOMEMALLOC</code> 則禁止動用後兩列的保留量。')
.conclude('<b>手法：呼叫端的能力寫在旗標裡，配置器只看旗標</b>，不偵測環境。所以旗標寫錯就是 bug。',
  { proof: '回 6 的實驗：持有 spinlock 時用 <code>GFP_KERNEL</code>，B1 毫無反應，B2 才印出 <code>sleeping function called from invalid context</code>。', cite: ['include/linux/gfp_types.h', '%__GFP_DIRECT_RECLAIM indicates that the caller may enter direct reclaim.'] })

.section('自己動手回收和搬頁', {
  goal: '能睡的呼叫者自己把記憶體擠出來，order 大的先考慮搬頁。',
  problem: '分兩種缺法。總空閒量不夠：需要丟掉一些頁（回收）。總量夠但都是零碎的：丟再多也拿不到 64 KiB 連續塊，需要把頁搬到一起（compaction）。' })
.p('<b>direct reclaim</b> 是在呼叫端的行程裡直接做回收：')
.code({ file: PA, fn: '__perform_reclaim(gfp_t gfp_mask, unsigned int order,', from: 'fs_reclaim_acquire(gfp_mask);', to: 'fs_reclaim_release(gfp_mask);',
  focus: { l: 'fs_reclaim_acquire(gfp_mask);', s: 'noreclaim_flag = memalloc_noreclaim_save();', f: 'progress = try_to_free_pages(ac->zonelist, order, gfp_mask,' } })
.p('<code>fs_reclaim_acquire()</code> 對 lockdep 宣告「現在可能進入回收」，回 6 會用到。<code>memalloc_noreclaim_save()</code> 設 <code>PF_MEMALLOC</code>，防止回收中的配置又進回收。回收完如果還是拿不到，先把 pcp 倉庫和 highatomic 保留區倒出來再試一次：')
.code({ file: PA, fn: '__alloc_pages_direct_reclaim(gfp_t gfp_mask, unsigned int order,', from: 'retry:\n'.trim(), to: 'goto retry;', title: '__alloc_pages_direct_reclaim()（節錄）', near: 4474,
  focus: { d: 'drain_all_pages(NULL);', u: 'unreserve_highatomic_pageblock(ac, false);' } })
.p('<b>compaction</b> 用兩個掃描指標相向而行：一個從 zone 底部找「可以搬走的頁」，另一個從頂端找「空位」，把前者搬到後者。兩者相遇就掃完。')
.fig({ type: 'memory', id: 'cp', title: 'compaction 的兩支掃描', states: [
    { name: '之前', regions: [ { id: 'a', label: '使用中', w: 2, cls: 'data' }, { id: 'b', label: '空', w: 2, cls: 'dim' }, { id: 'c', label: '使用中', w: 2, cls: 'data' }, { id: 'd', label: '空', w: 2, cls: 'dim' }, { id: 'e', label: '使用中', w: 2, cls: 'data' } ], ptrs: [ { id: 'm', label: '搬移掃描', at: 'a' }, { id: 'f', label: '空位掃描', at: 'e:end' } ] },
    { name: '之後', regions: [ { id: 'x', label: '空', w: 4, cls: 'ok' }, { id: 'y', label: '使用中', w: 6, cls: 'data' } ], ptrs: [ { id: 'm', label: '兩支相遇', at: 'y' } ] } ],
  caption: '只有可搬移（MIGRATE_MOVABLE）的頁能搬。這就是回 2 要分區的回報。' })
.p('順序由 order 決定。高價的 order（大於 3），或非 movable 的高 order，先 compaction：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: 'if (can_compact && (costly_order || (order > 0 &&', to: 'compact_priority = INIT_COMPACT_PRIORITY;', title: '__alloc_pages_slowpath()（節錄：compact_first）', near: 4793, focus: { c: 'compact_first = true;' } })
.aside('<p>compaction 有 <code>capture_control</code>：搬頁期間如果剛好有一塊符合需求的頁被還回來，直接交給正在壓縮的行程。每次失敗會延後下次嘗試（<code>compaction_defer</code>），避免反覆做白工。</p>', { kind: 'deep' })
.conclude('<b>手法：回收解決「不夠」，compaction 解決「不連續」</b>，兩者按 order 決定先後。',
  { proof: '耗盡實驗只有 order 0，<code>compact_stall +0</code>。<code>allocstall_movable +6</code> 表示 direct reclaim 進了 6 次。', cite: [PA, 'For costly allocations, try direct compaction first'] })

.section('決定什麼時候放棄', {
  goal: '重試有理由才重試，不能為了一個請求讓整台機器卡住。',
  problem: '回收和 compaction 成果不穩定：這一輪沒拿到不代表下一輪拿不到。但無限重試會活鎖。大塊請求常常根本拿不到，小塊請求失敗卻會讓整個核心到處出錯。' })
.p('這裡出現一條重要的經驗規則：<b>order 大於 3 的請求不硬撐</b>。')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Do not loop if specifically requested */', to: 'goto restart;', title: '__alloc_pages_slowpath()（節錄）', near: 4793,
  focus: { nr: 'if (gfp_mask & __GFP_NORETRY)', c: 'if (costly_order && (!can_compact ||' } })
.p('還能重試時，<code>should_reclaim_retry()</code> 問一個很實際的問題：就算把能回收的全回收，水位過得了嗎？')
.code({ file: PA, fn: 'should_reclaim_retry(gfp_t gfp_mask, unsigned order,', from: 'if (did_some_progress && order <= PAGE_ALLOC_COSTLY_ORDER &&', to: '(*no_progress_loops)++;', title: 'should_reclaim_retry()（節錄：前半）', focus: { r: '*no_progress_loops = 0;', i: '(*no_progress_loops)++;' } })
.p('連續 <code>MAX_RECLAIM_RETRIES</code>（16）輪沒有進展就停。')
.fig({ type: 'flow', id: 'g', title: '慢路徑的升級順序', nodes: [
    { id: '1', label: '叫 kswapd、放寬水位', kind: 'code', col: 1, row: 1 },
    { id: '2', label: '能回收？', kind: 'note', col: 2, row: 1 },
    { id: '3', label: 'reclaim + compaction', kind: 'code', col: 2, row: 2 },
    { id: '4', label: '值得重試？', kind: 'note', col: 2, row: 3 },
    { id: '5', label: 'OOM killer', sub: '只限 order ≤ 3', kind: 'bad', col: 3, row: 3 },
    { id: 'f', label: '回 NULL', sub: '含 NORETRY、大 order', kind: 'bad', col: 3, row: 2 } ],
  edges: [ { from: '1', to: '2', kind: 'call' }, { from: '2', to: 'f', kind: 'drop', label: '不能' }, { from: '2', to: '3', kind: 'call' }, { from: '3', to: 'f', kind: 'drop' }, { from: '3', to: '4', kind: 'call' }, { from: '4', to: '3', kind: 'back', label: '是' }, { from: '4', to: '5', kind: 'drop', label: '否' } ] })
.p('圖上從回收那一格直接到「回 NULL」的箭頭：帶 <code>__GFP_NORETRY</code>，或 order 大於 3 又沒帶 <code>__GFP_RETRY_MAYFAIL</code>（或不能 compaction）的請求，試過一輪就回 NULL，不進重試，也不叫 OOM killer。')
.aside('<p><code>__GFP_NORETRY</code>：試一輪就放棄。<code>__GFP_RETRY_MAYFAIL</code>：盡力但不殺行程。<code>__GFP_NOFAIL</code>：永遠不回 NULL，必須能睡，order 大於 1 不建議。小 order 的 <code>GFP_KERNEL</code> 實務上幾乎不失敗，但這不是保證，仍然要檢查回傳值。</p>', { kind: 'deep' })
.conclude('<b>手法：重試要有可量化的理由（進展、理論上界、次數上限）</b>，否則活鎖。',
  { proof: '原始碼常數 <code>MAX_RECLAIM_RETRIES</code> 是 16。實測的重試次數未確認：可看 tracepoint <code>reclaim_retry_zone</code>。', cite: ['mm/internal.h', '#define MAX_RECLAIM_RETRIES 16'] })

.section('真的沒路了就挑一個行程殺掉', {
  goal: '系統不卡死，用犧牲一個行程換回記憶體。',
  problem: '所有匿名記憶體都有人在用，沒有 swap 可以換出，回收拿不回東西。核心自己也要記憶體才能繼續運作。' })
.p('進 OOM 前有好幾道門：')
.code({ file: PA, fn: '__alloc_pages_may_oom(gfp_t gfp_mask, unsigned int order,', from: 'if (!mutex_trylock(&oom_lock)) {', to: 'if (out_of_memory(&oc) ||', title: '__alloc_pages_may_oom()（節錄）', near: 4064, skip: [['*did_some_progress = 1;', 'return NULL;'], ['page = get_page_from_freelist((gfp_mask | __GFP_HARDWALL) &', 'if (current->flags & PF_DUMPCORE)']],
  focus: { l: 'if (!mutex_trylock(&oom_lock)) {', o: 'if (order > PAGE_ALLOC_COSTLY_ORDER)', r: 'if (gfp_mask & (__GFP_RETRY_MAYFAIL | __GFP_THISNODE))' } })
.p('挑誰？看誰佔的記憶體最多，加上使用者給的偏移：')
.code({ file: 'mm/oom_kill.c', fn: 'long oom_badness(struct task_struct *p, unsigned long totalpages)', from: 'points = get_mm_rss_sum(p->mm)', to: 'points += adj;', title: 'oom_badness()（節錄：計分）',
  focus: { p: 'points = get_mm_rss_sum(p->mm)', a: 'adj *= totalpages / OOM_SCORE_ADJ_MAX;', s: 'points += adj;' } })
.fig({ type: 'struct', id: 'ob', name: '分數（單位：頁）', fields: [
    { id: 'r', name: 'RSS', note: '常駐記憶體' }, { id: 's', name: 'swap entries', note: '換出去的' }, { id: 'p', name: 'page tables', note: '頁表本身' },
    { id: 'j', name: 'oom_score_adj', note: '使用者調整，-1000 代表不殺', cls: 'hot' } ] })
.aside('<p>被選中的行程拿到 <code>ALLOC_OOM</code> 保留量，讓它能順利走完退出路徑。cgroup 有自己的 OOM，不走這條全域路徑。看到 OOM 訊息時，第一個要看的是 <code>gfp_mask</code> 和 <code>order</code>：order 1 到 3 的 OOM 可能是碎片化，不一定是總量不夠。</p>', { kind: 'deep' })
.conclude('<b>手法：最後手段要可解釋、可調整</b>：固定的計分式、一把全域鎖避免同時殺好幾個。',
  { proof: '耗盡實驗：<code>oom_kill +1</code>，log 是 <code>Out of memory: Killed process 70 (test) ... anon-rss:174716kB</code>。', cite: [PA, 'The OOM killer will not help higher order allocs'] })

.section('讀懂配置失敗留下的訊息', {
  goal: '看到 log 就能分辨：是真的沒記憶體、是碎片化、還是旗標太嚴。',
  problem: '配置失敗常常遠在出事地點之外。driver 回了 <code>-ENOMEM</code>，使用者只看到功能不能用。需要配置器自己留下足夠的線索。' })
.p('失敗路徑最後呼叫 <code>warn_alloc()</code>：')
.code({ file: PA, fn: 'void warn_alloc(gfp_t gfp_mask, const nodemask_t *nodemask, const char *fmt, ...)', focus: { q: 'if ((gfp_mask & __GFP_NOWARN) ||', p: 'pr_warn("%s: %pV, mode:%#x(%pGg), nodemask=%*pbl",', d: 'dump_stack();', m: 'warn_alloc_show_mem(gfp_mask, nodemask);' } })
.p('三個過濾條件：呼叫端說了 <code>__GFP_NOWARN</code>、十秒內已經印過、要 DMA 但沒有 DMA zone。通過就印行程名、order、完整的旗標名稱、呼叫堆疊、各 zone 的狀態。')
.fig({ type: 'table', id: 'rd', cols: ['訊息裡看到', '通常代表', '下一步'], rows: [
    { cells: ['order 0，<code>GFP_ATOMIC</code>', '保留量用完，回收追不上', '降低尖峰需求，或預先配好'] },
    { cells: ['order ≥ 4，free 很多', '碎片化', '改 order 0、<code>kvmalloc</code>，或早點配'] },
    { cells: ['order 0，<code>GFP_KERNEL</code>，接著 OOM', '真的不夠', '查誰在吃（<code>/proc/meminfo</code>、slabinfo）'] } ] })
.aside('<p>不想讓預期中的失敗洗版，加 <code>__GFP_NOWARN</code>；<code>GFP_NOWAIT</code> 本身就帶了它。反過來，<code>__GFP_NOWARN</code> 不是修 bug 的方法：它只是讓你看不到。</p>', { kind: 'warn' })
.conclude('<b>手法：失敗訊息要帶上呼叫端的條件</b>（order、旗標、堆疊、各區狀態），並限制頻率。',
  { proof: '耗盡實驗的 OOM 訊息同樣帶旗標名稱：<code>gfp_mask=0x140dca(GFP_HIGHUSER_MOVABLE|__GFP_ZERO|__GFP_COMP), order=0</code>。', cite: ['mm/page_alloc.c', '"page allocation failure: order:%u", order);'] })

.verify('<p>在 <code>-m 256M</code> 的 VM 裡跑 <code>apps/ch11-lab/hog.c</code>：子行程不停 <code>malloc</code> 並寫入，父行程前後讀 <code>/proc/vmstat</code>。</p>' +
  '<pre>tools/vm.sh gcc -static -O1 -o apps/ch11-lab/hog apps/ch11-lab/hog.c\ntools/vm.sh env TEST=apps/ch11-lab/hog tools/qemu.sh b1 -m 256M</pre>' +
  '<pre>hog: touched 160 MiB\nhog: child killed by signal 9\nvmstat allocstall_movable +6\nvmstat pageoutrun         +17\nvmstat pgscan_kswapd      +0\nvmstat pgscan_direct      +0\nvmstat compact_stall      +0\nvmstat oom_kill           +1\ntest invoked oom-killer: gfp_mask=0x140dca(GFP_HIGHUSER_MOVABLE|__GFP_ZERO|__GFP_COMP), order=0\nOut of memory: Killed process 70 (test) total-vm:176496kB, anon-rss:174716kB</pre>' +
  '<p>對照目標：kswapd 醒過（17），呼叫端自己回收過（6 次），但掃到的頁是 0，因為匿名頁沒有 swap 就不能回收。最後 OOM killer 出手。數字每次略有不同。</p>')
.next('整頁的配置講完了。多數核心配置是幾百位元組的物件，一頁給一個太浪費。下回看 SLUB。')
.emit();
