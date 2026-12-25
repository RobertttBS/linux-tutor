'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const PA = 'mm/page_alloc.c';
// 圖的座標小工具：T 置中文字、L 靠左文字、B 方塊、bar 時間區間
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x, y, w, label, tone) => ({ shape: 'bar', x, y, w, h: 28, label, tone });

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('上回說到，快速路徑走訪一輪 zonelist，沒有一個 zone 給得出頁就放棄。接下來進 <code>__alloc_pages_slowpath()</code>。這裡每一步都比上一步貴。')

.section('先叫背景幫忙，自己再試一次', {
  goal: '最便宜的辦法是讓別人回收，呼叫端不用停下來。',
  problem: '快速路徑失敗不代表沒記憶體了。可能是空閒量跌到 <code>low</code> 以下，也可能是總量夠、但沒有夠大的連續塊。如果立刻自己回收，每個呼叫者都付出幾毫秒。何況很多呼叫者根本不能睡。' })
.p('第二種情況只發生在 order 大於 0 時：總量過了水位，還要真的有一塊夠大的空塊，水位檢查才算通過。', { cite: [PA, 'For a high-order request, check at least one suitable page is free'] })
.p('慢路徑的第一步是喚醒每個 node 的回收 thread <b>kswapd</b>，然後把水位放寬到 <code>min</code> 再試一次：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: 'retry:\n'.trim(), to: 'goto got_pg;', title: '__alloc_pages_slowpath()（節錄：retry 開頭）',
  focus: { w: 'wake_all_kswapds(order, gfp_mask, ac);', t: 'page = get_page_from_freelist(gfp_mask, order, alloc_flags, ac);' } })
.p('這次的 <code>alloc_flags</code> 已經由 <code>alloc_flags_slowpath()</code> 重算（第 3 回）。能不能叫醒 kswapd，取決於旗標有沒有 <code>__GFP_KSWAPD_RECLAIM</code>。')
.p('看上下兩列的時間：叫醒 kswapd 之後，呼叫端有沒有停下來等它？')
.fig({ type: 'timeline', id: 'k', title: '叫醒別人以後，自己不停下來', alt: '呼叫端叫醒 kswapd 後立刻用 min 再試並拿到頁，kswapd 同時在背景回收，收到 high 才睡',
  width: 390, height: 190, legend: '不按比例。假設放寬到 min 就拿得到。',
  items: { l1: L(8, 18, '呼叫端'), a1: bar(8, 46, 92, '快速路徑失敗', 'warn'), a2: bar(108, 46, 86, '用 min 再試', 'ok'), a3: bar(198, 46, 184, '拿到，繼續做事', 'plain'),
    l2: L(8, 90, 'kswapd'), k1: bar(8, 118, 92, '睡', 'mute'), k2: bar(108, 118, 200, '在背景回收', 'accent'), k3: bar(312, 118, 70, '睡', 'mute'),
    v: { shape: 'vline', x: 104, y: 90, h: 130 }, t1: T(104, 172, '叫醒'), t2: T(310, 152, '回到 high') }, edges: {}, hot: ['a3', 'k2'] })
.p('沒有等。回收和呼叫端的下一次嘗試同時進行，呼叫端不用等回收做完。')
.aside('<p><code>low</code> 到 <code>high</code> 的差距是遲滯：kswapd 一醒就回收到 <code>high</code> 才睡，不會在 <code>low</code> 附近反覆醒睡。</p>', { kind: 'deep' })
.conclude('<b>手法：把回收丟給背景 thread，用遲滯避免抖動</b>；同步回收是最後手段。',
  { proof: '驗收的記憶體耗盡實驗裡 <code>pageoutrun</code>（kswapd 進入一輪回收）加了 17。', cite: ['include/linux/gfp_types.h', '%__GFP_KSWAPD_RECLAIM indicates that the caller wants to wake kswapd when'] })

.section('依呼叫端能不能睡決定要不要繼續', {
  goal: '不能睡的呼叫者到這裡就回失敗，能睡的才往下走。',
  problem: '接下來的辦法（回收、搬頁、殺行程）都要拿 sleeping lock、等 I/O。在中斷或持有 spinlock 時做這些事會死結或 crash。配置器怎麼知道現在能不能睡？它不猜，它看旗標。' })
.p('判斷只看一個位元 <code>__GFP_DIRECT_RECLAIM</code>：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Caller is not willing to reclaim', to: '/* Avoid recursion of direct reclaim */', title: '__alloc_pages_slowpath()（節錄：不能回收就放棄）', near: 4793,
  focus: { a: 'if (!can_direct_reclaim) {', n: { has: 'goto nopage;', near: 4952 } } })
.p('另一個條件擋住遞迴：正在回收記憶體的行程（<code>PF_MEMALLOC</code>）不能再進回收。')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Avoid recursion of direct reclaim */', to: 'check_alloc_stall_warn(gfp_mask, ac->nodemask, order, alloc_start_time);', title: '__alloc_pages_slowpath()（節錄：遞迴防護）', near: 4793, focus: { r: 'if (current->flags & PF_MEMALLOC)', w: 'check_alloc_stall_warn(gfp_mask, ac->nodemask, order, alloc_start_time);' } })
.p('把五類呼叫端放在一起看。「水位底線」是指空閒頁低到哪裡就不再給：')
.fig({ type: 'table', id: 'who', cols: ['呼叫端', 'direct reclaim', '慢路徑的 alloc_flags', '水位底線', '回 NULL 前試過什麼（慢路徑重試後仍失敗）'], rows: [
    { cells: ['<code>GFP_KERNEL</code>', '能', '<code>WMARK_MIN</code>、<code>KSWAPD</code>', '<code>min</code>（RT 行程為 1/2）', '喚醒 kswapd、回收、compaction、重試；order ≤ 3 還可能叫 OOM killer'] },
    { cells: ['<code>GFP_ATOMIC</code>', '不能', '再加 <code>MIN_RESERVE</code>、<code>NON_BLOCK</code>；order &gt; 0 加 <code>HIGHATOMIC</code>', '3/8 <code>min</code>', '喚醒 kswapd，用放寬的水位再試'] },
    { cells: ['<code>GFP_NOWAIT</code>', '不能', '再加 <code>NON_BLOCK</code>', '<code>min</code>', '喚醒 kswapd，以 <code>min</code> 再試；不印警告'] },
    { cells: ['回收中的行程（<code>PF_MEMALLOC</code>）', '不能（遞迴）', '<code>NO_WATERMARKS</code>', '無', '不看水位再試一次'] },
    { cells: ['OOM 受害者（<code>GFP_KERNEL</code>）', '能', '<code>OOM</code>', '1/2 <code>min</code>', '先用保留量再試，再照一般流程回收'] } ] })
.p('<code>__GFP_MEMALLOC</code> 和回收中的行程同一列；<code>__GFP_NOMEMALLOC</code> 則禁止動用後兩列的保留量。')
.conclude('<b>手法：呼叫端的能力寫在旗標裡，配置器只看旗標</b>，不偵測環境。所以旗標寫錯就是 bug。',
  { proof: '第 6 回的實驗：持有 spinlock 時用 <code>GFP_KERNEL</code>，B1 毫無反應，B2 才印出 <code>sleeping function called from invalid context</code>。', cite: ['include/linux/gfp_types.h', '%__GFP_DIRECT_RECLAIM indicates that the caller may enter direct reclaim.'] })

.section('自己動手回收和搬頁', {
  goal: '能睡的呼叫者自己把記憶體擠出來，order 大的先考慮搬頁。',
  problem: '分兩種缺法。總空閒量不夠：需要丟掉一些頁（回收）。總量夠但都是零碎的：丟再多也拿不到 64 KiB 連續塊，需要把頁搬到一起（compaction）。' })
.p('<b>direct reclaim</b> 是在呼叫端的行程裡直接做回收：')
.code({ file: PA, fn: '__perform_reclaim(gfp_t gfp_mask, unsigned int order,', from: 'fs_reclaim_acquire(gfp_mask);', to: 'fs_reclaim_release(gfp_mask);',
  focus: { l: 'fs_reclaim_acquire(gfp_mask);', s: 'noreclaim_flag = memalloc_noreclaim_save();', f: 'progress = try_to_free_pages(ac->zonelist, order, gfp_mask,' } })
.p('<code>fs_reclaim_acquire()</code> 對 lockdep 宣告「現在可能進入回收」，第 6 回會用到。<code>memalloc_noreclaim_save()</code> 設 <code>PF_MEMALLOC</code>，防止回收中的配置又進回收。回收完如果還是拿不到，先把 pcp 倉庫和 highatomic 保留區倒出來再試一次：')
.code({ file: PA, fn: '__alloc_pages_direct_reclaim(gfp_t gfp_mask, unsigned int order,', from: 'retry:\n'.trim(), to: 'goto retry;', title: '__alloc_pages_direct_reclaim()（節錄）', near: 4474,
  focus: { d: 'drain_all_pages(NULL);', u: 'unreserve_highatomic_pageblock(ac, false);' } })
.p('<b>compaction</b> 用兩個掃描指標相向而行：一個從 zone 底部找「可以搬走的頁」，另一個從頂端找「空位」，把前者搬到後者。下圖要湊出連續 4 頁，看空頁的總數有沒有變：')
.fig({ type: 'anim', id: 'cp', title: '總量夠但是零碎，搬一搬就連起來', alt: '兩支掃描從兩端往中間走，把左邊的頁搬到右邊的空位，左邊四格連成一塊',
  width: 390, height: 230, legend: '一格一頁，空白格是空頁。實際上一次處理一批，起點也不一定在兩端。程式碼節錄自 2 個函式，最後一行是 migrate_pages() 要空位時才執行。',
  code: { cite: 'mm/compaction.c', lines: ['while ((ret = compact_finished(cc)) == …', 'switch (isolate_migratepages(cc)) {', 'err = migrate_pages(&cc->migratepages, …', 'isolate_freepages(cc);'],
    src: ['while ((ret = compact_finished(cc)) == COMPACT_CONTINUE) {', null, 'err = migrate_pages(&cc->migratepages, compaction_alloc,', null] },
  items: { ...Object.fromEntries([34, 80, 126, 172, 218, 264, 310, 356].map((x, i) => ['c' + i, B(x, 130, 44, 54)])),
    A: B(34, 130, 34, 40, 'A', { tone: 'accent' }), Bb: B(126, 130, 34, 40, 'B', { tone: 'accent' }), U: B(218, 130, 34, 40, 'U', { tone: 'red' }), C: B(310, 130, 34, 40, 'C', { tone: 'accent' }),
    m: B(50, 44, 90, 38, '找要搬的'), f: B(340, 44, 90, 38, '找空位'), n: T(195, 192, '空頁 4 格，最長連續 1 格'), u: T(195, 216, 'U 搬不走，其他可搬') },
  edges: { m0: { from: 'm', to: 'c0' }, m2: { from: 'm', to: 'c2' }, f7: { from: 'f', to: 'c7' }, f5: { from: 'f', to: 'c5' } }, hidden: ['m0', 'm2', 'f7', 'f5'],
  steps: [
    { say: '要連續 4 頁。空頁剛好有 4 頁，可是分散在四處，給不出來。' },
    { say: '第一支掃描從左邊開始，找可以搬的頁，找到 A。', line: 1, show: ['m0'], hot: ['A', 'm0'] },
    { say: '第二支掃描從右邊開始，找空位。', line: 3, show: ['f7'], hot: ['c7', 'f7'] },
    { say: '把 A 的內容複製到右邊的空位，page table 改指新位置。原來那格空出來。', line: 2, set: { A: { x: 356 }, n: { label: '空頁 4 格，最長連續 2 格' } }, hot: ['A'] },
    { say: '第一支往右走，找到 B。', line: 1, set: { m: { x: 126 } }, hide: ['m0'], show: ['m2'], hot: ['Bb', 'm2'] },
    { say: '第二支往左走，跳過使用中的 C，找到下一個空位。', line: 3, set: { f: { x: 264 } }, hide: ['f7'], show: ['f5'], hot: ['c5', 'f5'] },
    { say: 'B 也搬過去。左邊四格連成一塊。', line: 2, set: { Bb: { x: 264 }, n: { label: '空頁 4 格，最長連續 4 格', tone: 'ok' } }, hot: ['Bb'] },
    { say: '夠大的塊出現了，不用等兩支相遇就可以停。空頁還是 4 格，一格都沒多。', line: 0, hot: ['c0', 'c1', 'c2', 'c3'] } ] })
.p('搬頁不會多出空頁，只是把空頁集中到一邊。搬不走的 U 只能留在原地，這就是第 2 回要分區的理由。一直湊不出夠大的塊，才會掃到兩支相遇。實際上會先把目前這個 pageblock 掃完，才檢查能不能停。')
.p('順序由 order 決定。高價的 order（大於 3），或非 movable 的高 order，先 compaction：')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: 'if (can_compact && (costly_order || (order > 0 &&', to: 'compact_priority = INIT_COMPACT_PRIORITY;', title: '__alloc_pages_slowpath()（節錄：compact_first）', near: 4793, focus: { c: 'compact_first = true;' } })
.aside('<p>compaction 有 <code>capture_control</code>：搬頁期間如果剛好有一塊符合需求的頁被還回來，直接交給正在壓縮的行程。每次失敗會延後下次嘗試（<code>compaction_defer</code>），避免反覆做白工。</p>', { kind: 'deep' })
.conclude('<b>手法：回收解決「不夠」，compaction 解決「不連續」</b>，兩者按 order 決定先後。',
  { proof: '耗盡實驗只有 order 0，<code>compact_stall +0</code>。<code>allocstall_movable +6</code> 表示 direct reclaim 進了 6 次。', cite: [PA, 'For costly allocations, try direct compaction first'] })

.section('決定什麼時候放棄', {
  goal: '重試有理由才重試，不能為了一個請求讓整台機器卡住。',
  problem: '回收和 compaction 成果不穩定：這一輪沒拿到不代表下一輪拿不到。但無限重試會活鎖。大塊請求常常根本拿不到，小塊請求失敗卻會讓整個 kernel 到處出錯。' })
.p('這裡出現一條重要的經驗規則：<b>order 大於 3 的請求不硬撐</b>。')
.code({ file: PA, fn: '__alloc_pages_slowpath(gfp_t gfp_mask, unsigned int order,', from: '/* Do not loop if specifically requested */', to: 'goto restart;', title: '__alloc_pages_slowpath()（節錄）', near: 4793,
  focus: { nr: 'if (gfp_mask & __GFP_NORETRY)', c: 'if (costly_order && (!can_compact ||' } })
.p('還能重試時，<code>should_reclaim_retry()</code> 問一個很實際的問題：就算把能回收的全回收，水位過得了嗎？')
.code({ file: PA, fn: 'should_reclaim_retry(gfp_t gfp_mask, unsigned order,', from: 'if (did_some_progress && order <= PAGE_ALLOC_COSTLY_ORDER &&', to: '(*no_progress_loops)++;', title: 'should_reclaim_retry()（節錄：前半）', focus: { r: '*no_progress_loops = 0;', i: '(*no_progress_loops)++;' } })
.p('連續沒有進展超過 <code>MAX_RECLAIM_RETRIES</code>（16）輪，就不再為了回收而重試。order 大於 3 時，有進展也算進這個次數。')
.p('把整條慢路徑放在一起，看每一種請求走到哪裡退出：')
.fig({ type: 'tree', id: 'g', title: '越往下越貴，有人提早退出', alt: '先叫醒 kswapd 再試，不能睡的回 NULL；能睡的自己回收、搬頁，大 order 和 NORETRY 回 NULL；其他的判斷要不要重試，不重試才到 OOM killer',
  width: 390, height: 350, legend: '任何一步拿到頁就結束。OOM killer 有進展就回到最上面重試，沒有進展或不准殺就回 NULL。大 order 又帶 NORETRY 的，在第一層就退出。',
  items: { a: B(105, 40, 190, 54, '叫醒 kswapd', { sub: '水位放寬到 min，再試' }), n1: B(320, 40, 124, 54, '回 NULL', { sub: '不能睡', tone: 'red' }),
    b: B(300, 140, 164, 54, '回收、搬頁', { sub: '能睡的人才做，再試', tone: 'warn' }), n2: B(300, 240, 164, 54, '回 NULL', { sub: '大 order 或 NORETRY', tone: 'red' }),
    c: B(105, 200, 150, 54, '值得重試？', { sub: '還有得收、沒超過次數' }), d: B(105, 310, 150, 54, 'OOM killer', { sub: '挑一個行程殺掉', tone: 'red' }) },
  edges: { an: { from: 'a', to: 'n1' }, ab: { from: 'a', to: 'b' }, bn: { from: 'b', to: 'n2' }, bc: { from: 'b', to: 'c' }, ca: { from: 'c', to: 'a', label: '是' }, cd: { from: 'c', to: 'd', label: '否' } }, hot: ['an', 'bn'] })
.p('圖上從「回收、搬頁」直接到「回 NULL」的箭頭：帶 <code>__GFP_NORETRY</code>，或 order 大於 3 又沒帶 <code>__GFP_RETRY_MAYFAIL</code>（或不能 compaction）的請求，試過一輪就回 NULL，不進重試，也不叫 OOM killer。例外是 order 大於 3 又帶 <code>__GFP_NORETRY</code>（沒帶 <code>__GFP_THISNODE</code>）的請求：慢路徑一開頭就拿掉它的 <code>__GFP_DIRECT_RECLAIM</code>，所以連一輪回收都不做，和不能睡的請求一樣，在第一層就回 NULL。')
.aside('<p><code>__GFP_NORETRY</code>：試一輪就放棄；order 大於 3 時（沒帶 <code>__GFP_THISNODE</code>）連一輪回收都不做，直接回 NULL。<code>__GFP_RETRY_MAYFAIL</code>：盡力但不殺行程。<code>__GFP_NOFAIL</code>：永遠不回 NULL，必須能睡，order 大於 1 不建議。小 order 的 <code>GFP_KERNEL</code> 實務上幾乎不失敗，但這不是保證，仍然要檢查回傳值。</p>', { kind: 'deep' })
.conclude('<b>手法：重試要有可量化的理由（進展、理論上界、次數上限）</b>，否則活鎖。',
  { proof: '原始碼常數 <code>MAX_RECLAIM_RETRIES</code> 是 16。實測的重試次數未確認：可看 tracepoint <code>reclaim_retry_zone</code>。', cite: ['mm/internal.h', '#define MAX_RECLAIM_RETRIES 16'] })

.section('真的沒路了就挑一個行程殺掉', {
  goal: '系統不卡死，用犧牲一個行程換回記憶體。',
  problem: '所有匿名記憶體都有人在用，沒有 swap 可以換出，回收拿不回東西。kernel 自己也要記憶體才能繼續運作。' })
.p('進 OOM 前有好幾道門：')
.code({ file: PA, fn: '__alloc_pages_may_oom(gfp_t gfp_mask, unsigned int order,', from: 'if (!mutex_trylock(&oom_lock)) {', to: 'if (out_of_memory(&oc) ||', title: '__alloc_pages_may_oom()（節錄）', near: 4064, skip: [['*did_some_progress = 1;', 'return NULL;'], ['page = get_page_from_freelist((gfp_mask | __GFP_HARDWALL) &', 'if (current->flags & PF_DUMPCORE)']],
  focus: { l: 'if (!mutex_trylock(&oom_lock)) {', o: 'if (order > PAGE_ALLOC_COSTLY_ORDER)', r: 'if (gfp_mask & (__GFP_RETRY_MAYFAIL | __GFP_THISNODE))' } })
.p('挑誰？看誰佔的記憶體最多，加上使用者給的偏移：')
.code({ file: 'mm/oom_kill.c', fn: 'long oom_badness(struct task_struct *p, unsigned long totalpages)', from: 'points = get_mm_rss_sum(p->mm)', to: 'points += adj;', title: 'oom_badness()（節錄：計分）',
  focus: { p: 'points = get_mm_rss_sum(p->mm)', a: 'adj *= totalpages / OOM_SCORE_ADJ_MAX;', s: 'points += adj;' } })
.fig({ type: 'struct', id: 'ob', name: '分數（單位：頁）', fields: [
    { id: 'r', name: 'RSS', note: '常駐記憶體' }, { id: 's', name: 'swap entries', note: '換出去的' }, { id: 'p', name: 'page tables', note: 'page table 本身' },
    { id: 'j', name: 'oom_score_adj', note: '使用者調整，-1000 代表不殺', cls: 'hot' } ] })
.aside('<p>被選中的行程拿到 <code>ALLOC_OOM</code> 保留量，讓它能順利走完退出路徑。cgroup 有自己的 OOM，不走這條全域路徑。看到 OOM 訊息時，第一個要看的是 <code>gfp_mask</code> 和 <code>order</code>：order 1 到 3 的 OOM 可能是碎片化，不一定是總量不夠。</p>', { kind: 'deep' })
.conclude('<b>手法：最後手段要可解釋、可調整</b>：固定的計分式、一把全域鎖避免同時殺好幾個。',
  { proof: '耗盡實驗：<code>oom_kill +1</code>，log 是 <code>Out of memory: Killed process 70 (test) ... anon-rss:174716kB</code>。', cite: [PA, 'The OOM killer will not help higher order allocs'] })

.section('讀懂配置失敗留下的訊息', {
  goal: '看到 log 就能分辨：是真的沒記憶體、是碎片化、還是旗標太嚴。',
  problem: '配置失敗常常遠在出事地點之外。driver 回了 <code>-ENOMEM</code>，使用者只看到功能不能用。需要配置器自己留下足夠的線索。' })
.p('失敗路徑最後呼叫 <code>warn_alloc()</code>：')
.code({ file: PA, fn: 'void warn_alloc(gfp_t gfp_mask, const nodemask_t *nodemask, const char *fmt, ...)', focus: { q: 'if ((gfp_mask & __GFP_NOWARN) ||', p: 'pr_warn("%s: %pV, mode:%#x(%pGg), nodemask=%*pbl",', d: 'dump_stack();', m: 'warn_alloc_show_mem(gfp_mask, nodemask);' } })
.p('三個過濾條件：呼叫端說了 <code>__GFP_NOWARN</code>、十秒內已經印過、要 DMA 但沒有 DMA zone。通過就印行程名、order、完整的旗標名稱、呼叫 stack、各 zone 的狀態。')
.fig({ type: 'table', id: 'rd', cols: ['訊息裡看到', '通常代表', '下一步'], rows: [
    { cells: ['order 0，<code>GFP_ATOMIC</code>', '保留量用完，回收追不上', '降低尖峰需求，或預先配好'] },
    { cells: ['order ≥ 4，free 很多', '碎片化', '改 order 0、<code>kvmalloc</code>，或早點配'] },
    { cells: ['order 0，<code>GFP_KERNEL</code>，接著 OOM', '真的不夠', '查誰在吃（<code>/proc/meminfo</code>、slabinfo）'] } ] })
.aside('<p>不想讓預期中的失敗洗版，加 <code>__GFP_NOWARN</code>；<code>GFP_NOWAIT</code> 本身就帶了它。反過來，<code>__GFP_NOWARN</code> 不是修 bug 的方法：它只是讓你看不到。</p>', { kind: 'warn' })
.conclude('<b>手法：失敗訊息要帶上呼叫端的條件</b>（order、旗標、stack、各區狀態），並限制頻率。',
  { proof: '耗盡實驗的 OOM 訊息同樣帶旗標名稱：<code>gfp_mask=0x140dca(GFP_HIGHUSER_MOVABLE|__GFP_ZERO|__GFP_COMP), order=0</code>。', cite: ['mm/page_alloc.c', '"page allocation failure: order:%u", order);'] })

.verify('<p>在 <code>-m 256M</code> 的 VM 裡跑 <code>apps/ch11-lab/hog.c</code>：子行程不停 <code>malloc</code> 並寫入，父行程前後讀 <code>/proc/vmstat</code>。</p>' +
  '<pre>tools/vm.sh gcc -static -O1 -o apps/ch11-lab/hog apps/ch11-lab/hog.c\ntools/vm.sh env TEST=apps/ch11-lab/hog tools/qemu.sh b1 -m 256M</pre>' +
  '<pre>hog: touched 160 MiB\nhog: child killed by signal 9\nvmstat allocstall_movable +6\nvmstat pageoutrun         +17\nvmstat pgscan_kswapd      +0\nvmstat pgscan_direct      +0\nvmstat compact_stall      +0\nvmstat oom_kill           +1\ntest invoked oom-killer: gfp_mask=0x140dca(GFP_HIGHUSER_MOVABLE|__GFP_ZERO|__GFP_COMP), order=0\nOut of memory: Killed process 70 (test) total-vm:176496kB, anon-rss:174716kB</pre>' +
  '<p>對照目標：kswapd 醒過（17），呼叫端自己回收過（6 次），但掃到的頁是 0，因為匿名頁沒有 swap 就不能回收。最後 OOM killer 出手。數字每次略有不同。</p>')
.next('整頁的配置講完了。多數 kernel 配置是幾百位元組的物件，一頁給一個太浪費。下回看 SLUB。')
.emit();
