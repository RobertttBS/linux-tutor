'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const PA = 'mm/page_alloc.c';
const LH = 'include/linux/lockdep.h';

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('<p>前五回各給了一種證據：訊息、oops、軌跡、探針、記憶體檢查。這回處理最後一類，程式沒壞記憶體也沒當掉，但某天兩條路徑互相等。<code>lockdep</code> 的原理在 Ch9 講過：它把鎖分成類別，記下「拿著 A 時拿 B」的邊，圖上出現環就回報。這回看它怎麼用在除錯，最後把整章串成流程。build 仍是 <code>B2</code>。</p>')

.section('抓出牽涉記憶體回收的隱形死結', {
  goal: '在記憶體充足的測試機上，就發現「低記憶體時才會發生」的死結。',
  problem: '配置記憶體時如果不夠，核心會當場回收，回收途中會呼叫檔案系統和各種 shrinker。如果它們要的鎖正是你配置時握著的那把，就自己等自己。測試機記憶體很多，回收幾乎不發生，跑一萬次都不會中。' })
.p('解法是把「可能回收」當成拿一把<b>假的鎖</b>。可以直接回收、而且帶 <code>__GFP_FS</code> 的配置，不管這次有沒有真的回收，都在 lockdep 上拿放一次：')
.code({ file: PA, fn: 'void fs_reclaim_acquire(gfp_t gfp_mask)', focus: { ctx: 'gfp_mask = current_gfp_context(gfp_mask);', need: 'if (__need_reclaim(gfp_mask)) {', fs: 'if (gfp_mask & __GFP_FS)', acq: '__fs_reclaim_acquire(_RET_IP_);' } })
.p('回收端也拿同一把假鎖。於是「拿著 <code>cache_lock</code> 配置」記下一條邊 <code>cache_lock → fs_reclaim</code>，「回收中拿 <code>cache_lock</code>」記下 <code>fs_reclaim → cache_lock</code>，兩條湊成環。')
.p('測試模組三步：先模擬 shrinker 拿一次鎖，再用 <code>GFP_NOFS</code> 持鎖配置，最後用 <code>GFP_KERNEL</code> 持鎖配置：')
.fig({ type: 'chain', id: 'seq', items: [
    { id: 's1', fn: 'demo_shrink()', depth: 0, note: '邊 fs_reclaim → cache_lock' },
    { id: 's2', fn: 'demo_insert(GFP_NOFS)', depth: 0, note: '沒有 __GFP_FS，不拿假鎖，lockdep 不報；不代表安全', cls: 'meta' },
    { id: 's3', fn: 'demo_insert(GFP_KERNEL)', depth: 0, note: '邊 cache_lock → fs_reclaim，成環', cls: 'hot' } ] })
.p('沒報不代表沒事。<code>GFP_NOFS</code> 只是清掉 <code>__GFP_FS</code>，直接回收照樣會呼叫 shrinker。只有<b>自己檢查這個旗標</b>的 shrinker 會退出，例如檔案系統的：')
.code({ file: 'fs/super.c', fn: 'static unsigned long super_cache_scan(struct shrinker *shrink,', from: 'if (!(sc->gfp_mask & __GFP_FS))', to: 'return SHRINK_STOP;', title: 'super_cache_scan()（節錄）', focus: { fs: 'if (!(sc->gfp_mask & __GFP_FS))' } })
.p('一般 driver 的 shrinker 多半不看它。本例的 <code>demo_shrink()</code> 就是這種：<code>GFP_NOFS</code> 持 <code>cache_lock</code> 配置，回收仍可能走進它而自己等自己。修法是<b>把配置移到鎖外面</b>，或在 shrinker 裡用 <code>mutex_trylock()</code>，拿不到就放棄這次回收。')
.aside('<p>要擋的對象確定是檢查 <code>__GFP_FS</code>／<code>__GFP_IO</code> 的程式時，用 <code>memalloc_nofs_save()</code>／<code>memalloc_noio_save()</code> 包住整段區間，比到處寫旗標清楚。</p>', { kind: 'deep' })
.conclude('<b>手法：替看不見的相依（回收、flush、等 worker）做 lockdep 標註</b>，讓少見路徑變成每次都被檢查。',
  { proof: '模組印出 <code>shrink path done</code>、<code>insert GFP_NOFS done</code> 之後，<code>GFP_KERNEL</code> 那次回報 <code>possible circular locking dependency detected</code>。全程沒有真的發生回收或卡住。', cite: [PA, 'static bool __need_reclaim(gfp_t gfp_mask)'] })

.section('把「呼叫者要拿鎖」變成可執行的檢查', {
  goal: '違反鎖的前提時在呼叫當下就警告，而不是等到資料壞掉。',
  problem: '很多函式註解寫著「呼叫者必須持有某鎖」。註解不會被執行。新的呼叫路徑忘了拿鎖，多數時候結果還是對的。' })
.p('在函式開頭寫 <code>lockdep_assert_held()</code>。有 lockdep 時它檢查目前 task 是否持有那把鎖：')
.code({ file: LH, fn: '#define lockdep_assert_held(l)		\\', end: 'do { lockdep_assert(lockdep_is_held(l) != LOCK_STATE_NOT_HELD); __assume_ctx_lock(l); } while (0)', focus: { c: 'do { lockdep_assert(lockdep_is_held(l) != LOCK_STATE_NOT_HELD); __assume_ctx_lock(l); } while (0)' } })
.p('沒開 lockdep 時，它不產生任何執行期檢查，只留給編譯器的靜態標註（<code>__assume_ctx_lock</code>）。所以可以放心寫在熱路徑上。')
.fig({ type: 'table', id: 'as', title: '可以寫進程式的前提', cols: ['前提', '寫法'], rows: [
    { cells: ['呼叫者持有鎖', '<code>lockdep_assert_held(&amp;lock)</code>'] },
    { cells: ['不可持有（函式自己會拿）', '<code>lockdep_assert_not_held()</code>'] },
    { cells: ['這裡可能睡眠', '<code>might_sleep()</code>'] },
    { cells: ['這裡可能配置', '<code>might_alloc(gfp)</code>'] } ] })
.conclude('<b>把前提寫成 assert，不只寫成註解</b>。reviewer 和除錯核心都能幫你檢查。',
  { proof: '模組先持鎖呼叫（沒訊息），再不持鎖呼叫：第二次出現 <code>WARNING: dbg.c:43 at add_locked+0x68/0xa0</code>。<code>debug_locks</code> 仍是 1，因為這只是 WARN。', cite: [LH, '__assume_ctx_lock(l)', 395] })

.section('從 splat 讀出要改哪一條路徑', {
  goal: '一份 lockdep 回報能對到兩段程式，並知道它在說什麼情境。',
  problem: 'splat 用了很多縮寫，而且它描述的是「可能發生」，不是「已經發生」。容易被當成誤報忽略。' })
.p('上一節回收範例的回報，依序是：')
.fig({ type: 'table', id: 'sp', title: 'lockdep splat 的段落', cols: ['段落', '本例', '回答什麼'], rows: [
    { cells: ['trying to acquire', '<code>fs_reclaim</code> at <code>__kmalloc_cache_noprof</code>', '現在要拿什麼'] },
    { cells: ['already holding', '<code>cache_lock</code> at <code>demo_insert</code>', '手上有什麼'] },
    { cells: ['dependency chain #1、#0', '<code>demo_shrink</code> 的 stack、<code>demo_insert</code> 的 stack', '兩條邊各是誰建的'] },
    { cells: ['Possible unsafe locking scenario', 'CPU0、CPU1 兩欄', '假想的交錯'] } ] })
.p('<code>{+.+.}</code> 是這個鎖類別<b>被用過的情境紀錄</b>（hardirq、softirq 內外），<code>-{4:4}</code> 是 wait type。多數時候要看的是兩個 stack：一個是現在這條，另一個是<b>以前</b>記下反向邊的那條。修掉任一條邊，環就斷了。')
.p('lockdep 回報一次就把自己關掉：<code>debug_locks</code> 變 0，之後的錯誤全部看不到。第一次 oops 或 KASAN 報告也會關掉它。')
.code({ file: 'lib/debug_locks.c', fn: 'int debug_locks_off(void)', focus: { c: 'if (debug_locks && __debug_locks_off()) {' } })
.fig({ type: 'table', id: 'quiet', title: 'lockdep 沒報，和「安全」的差別', cols: ['沒報的原因', '為什麼仍可能死結', '怎麼確認'], rows: [
    { cells: ['那條路徑沒跑過', '沒有記下那條邊', '讓測試走到，含錯誤路徑'] },
    { cells: ['<code>debug_locks</code> 已是 0', '之後完全不查', '看 <code>/proc/lockdep_stats</code>'] },
    { cells: ['<code>GFP_NOFS</code> 配置', '不掛 <code>fs_reclaim</code>，shrinker 照樣可能被呼叫', '讀 shrinker 有沒有檢查 <code>gfp_mask</code>'] },
    { cells: ['等的是沒標註的事件', '圖上沒有這種相依', 'blocked task 的 stack（下一節）'] } ] })
.conclude('<b>看兩個 stack，切斷其中一條邊</b>。修完要重開機，確認 <code>debug_locks</code> 仍是 1 才算驗過。',
  { proof: '回收範例跑完 <code>/proc/lockdep_stats</code> 是 <code>debug_locks: 0</code>；assert 範例是 <code>debug_locks: 1</code>。', cite: ['lib/debug_locks.c', 'int debug_locks_off(void)'] })

.section('找出 lockdep 看不到的卡住', {
  goal: '兩個 task 一直不動時，不靠事先的檢查也能看出誰在等什麼。',
  problem: 'lockdep 只認得有標註的相依。拿著鎖去等一個永遠不會來的事件，鎖的順序完全正確，它不會說話。這時要看現場：誰在睡、睡在哪。' })
.p('模組開兩個 thread：第一個拿著 <code>cache_lock</code> 等 completion，第二個搶同一把鎖。然後用 SysRq 的 <code>w</code> 傾印所有 blocked（<code>D</code> 狀態）task 的 stack：')
.fig({ type: 'flow', id: 'wait', title: '一條等待鏈', nodes: [
    { id: 'w', label: 'ch17_waiter', sub: '__mutex_lock', kind: 'code', col: 1, row: 1 },
    { id: 'h', label: 'ch17_holder', sub: '等 completion', kind: 'code', col: 3, row: 1 },
    { id: 'e', label: 'complete()', sub: '永遠沒人呼叫', kind: 'bad', col: 5, row: 1 } ],
  edges: [ { from: 'w', to: 'h', kind: 'pass', label: '等鎖' }, { from: 'h', to: 'e', kind: 'pass', label: '等事件' } ],
  caption: '讀 blocked task 清單的方法：從睡在 mutex 的往上找持有者，直到找到一個不是在等鎖的人。' })
.p('核心可以自動做這件事。<code>CONFIG_DETECT_HUNG_TASK</code> 定期掃描，判斷準則是「不可中斷睡眠，而且這段時間一次都沒被切換過」：')
.code({ file: 'kernel/hung_task.c', fn: 'static bool task_is_hung(struct task_struct *t, unsigned long timeout)', from: 'if (!(state & TASK_UNINTERRUPTIBLE) ||', to: 'return true;', skip: [['* When a freshly created task is scheduled once', 'return false;']], title: 'task_is_hung()（節錄）', focus: { st: 'if (!(state & TASK_UNINTERRUPTIBLE) ||', sw: 'if (switch_count != t->last_switch_count) {', tm: 'if (time_is_after_jiffies(t->last_switch_time + timeout * HZ))' } })
.p('arm64 defconfig 出來的 <code>B1</code>、<code>B2</code> <b>沒有開</b>這個選項，也沒開 soft lockup 偵測（CPU 一直不讓出的另一類卡住）。查卡死問題時自己加進 config。')
.aside('<p>卡到連 shell 都不能用時，從 serial console 送 SysRq（break 再按 <code>w</code>、<code>l</code>、<code>t</code>）。能不能用看 <code>kernel.sysrq</code> 的設定。</p>', { kind: 'deep' })
.conclude('<b>lockdep 證明順序，blocked task 清單顯示現場</b>。兩者互補。',
  { proof: 'SysRq <code>w</code> 列出 <code>ch17_holder</code>（停在 <code>wait_for_completion</code>）和 <code>ch17_waiter</code>（停在 <code>__mutex_lock</code>）；<code>debug_locks</code> 仍是 1，沒有任何 splat。', cite: ['kernel/hung_task.c', '* skip the TASK_KILLABLE tasks -- these can be killed'] })

.section('照固定順序把問題縮小', {
  goal: '拿到一個症狀時，知道先收什麼、開什麼工具。',
  problem: '工具很多。一次全開會改變時序和記憶體佈局，bug 可能消失；一個個亂試又很慢。' })
.p('流程是四步：<b>重現、縮小範圍、開對應的 config、驗證修正</b>。先把手上的東西存起來：完整的 log（從開機開始）、<code>.config</code>、帶除錯資訊的 <code>vmlinux</code>、重現步驟和發生頻率。再照症狀選：')
.fig({ type: 'table', id: 'tool', title: '症狀對工具', cols: ['症狀', '先用', '本章'], rows: [
    { cells: ['當掉，有 oops', 'decode stacktrace；看 taint 是不是第一個', '第 2 回'] },
    { cells: ['在奇怪的地方當掉、資料被改', 'KASAN 核心重現', '第 5 回'] },
    { cells: ['正式環境偶發', 'KFENCE', '第 5 回'] },
    { cells: ['偶爾卡死', 'lockdep；SysRq <code>w</code>；hung task 偵測', '本回、Ch9'] },
    { cells: ['行為不對但沒當', 'tracepoint、function_graph、fprobe', '第 3、4 回'] },
    { cells: ['以前是好的', '<code>git bisect</code>', 'Ch26'] } ] })
.p('<b>重現率</b>決定後面的做法。能每次重現，就二分 config、輸入和版本。偶發的，先想辦法提高頻率：增加負載、CPU 數、迴圈次數，或開 <code>CONFIG_DEBUG_*</code> 放大時間窗。改一次只改一個因素，並記下每次結果。')
.aside('<p>出問題的機器重開就沒有證據時：<code>panic_on_oops</code>、<code>panic=</code> 自動重開、<code>pstore</code> 把最後的 log 留在持久儲存，或 kdump 收整個記憶體。<code>ftrace_dump_on_oops</code> 把軌跡一起帶出來。</p>', { kind: 'deep' })
.conclude('<b>先保存證據，再改任何東西</b>。工具依症狀選，一次加一個。',
  { proof: '本章的測試模組各對應一種症狀，每個都在指定的 build 上得到上表工具的回報（<code>apps/ch17-*/output-*.txt</code>）。正式環境偶發與 bisect 只做了示意，見 Ch26。' })

.section('依問題開對的除錯選項', {
  goal: '知道哪些檢查要另外編核心，以及它們為什麼不能全開在一般核心上。',
  problem: '除錯檢查大多是編譯期開關。出事時才發現沒開，要重編、重新部署、重新重現。全部常開又太貴，而且會改變時序和記憶體佈局。' })
.p('本章用了兩份：<code>B1</code> 只加追蹤能力，<code>B2</code> 再加會改變行為的檢查。差別在 <code>kernel/b2.config</code>：')
.fig({ type: 'table', id: 'cfg', title: '選項、抓什麼、代價', cols: ['CONFIG_', '抓什麼', '代價在哪'], rows: [
    { cells: ['<code>KASAN</code>', '越界、釋放後使用', '每次存取檢查；shadow 記憶體'] },
    { cells: ['<code>PROVE_LOCKING</code>', '鎖順序、情境錯誤', '每次拿放鎖記錄相依'] },
    { cells: ['<code>DEBUG_ATOMIC_SLEEP</code>', '在不可睡的地方睡', '每個可能睡的點多一次檢查'] },
    { cells: ['<code>DEBUG_LIST</code>', '串列指標毀損', '每次增刪檢查鄰居'] },
    { cells: ['<code>SLUB_DEBUG</code>', 'redzone、poison（開機 <code>slub_debug=</code> 啟用）', '啟用後配置變慢、物件變大'] },
    { cells: ['<code>DEBUG_KMEMLEAK</code>', '沒人指到卻沒釋放的配置', '記錄每次配置；要掃描記憶體'] },
    { cells: ['<code>KFENCE</code>', '抽樣的記憶體錯誤', '固定大小的 pool，可常開'] } ] })
.p('送 patch 前，在開了這些選項的核心上把你改過的路徑跑一遍，包含錯誤處理路徑。<code>Documentation/process/submit-checklist.rst</code> 列了建議開啟的清單。')
.conclude('<b>手法：準備一份固定的除錯 config</b>，和一般 build 分開，隨時能編。',
  { proof: '本章同一個模組在 <code>B1</code> 上讀已釋放物件完全沒訊息，在 <code>B2</code> 上立刻回報。', cite: ['Documentation/process/submit-checklist.rst', 'All codepaths have been exercised with all lockdep features enabled.'] })

.section('用同一個實驗證明真的修好了', {
  goal: '能分辨「修好了」和「剛好沒發生」。',
  problem: '改完跑一次沒事，是最弱的證據。偶發 bug 本來就多半沒事，工具也可能早已關掉。' })
.p('除錯核心上，讓警告直接讓測試失敗比較不會漏看。<code>panic_on_warn</code> 就是做這個的：')
.code({ file: 'kernel/panic.c', fn: 'void check_panic_on_warn(const char *origin)', focus: { p: 'if (panic_on_warn)', l: 'if (atomic_inc_return(&warn_count) >= limit && limit)' } })
.p('<code>WARN</code>、KASAN、KFENCE 的回報走這裡。lockdep 的相依回報是用 <code>pr_warn()</code> 直接印的，<b>不走這裡</b>，開了 <code>panic_on_warn</code> 也照樣繼續跑。CI 除了開它，還要掃 log 裡的 lockdep 標頭（例如 <code>possible circular locking dependency detected</code>），並在測試結束時確認 <code>debug_locks</code> 仍是 1。實測：回收範例加開機參數 <code>panic_on_warn=1</code>，splat 印完模組照常跑完（<code>output-reclaim-pow-b2.txt</code>）。')
.fig({ type: 'table', id: 'ver', title: '驗收清單', cols: ['檢查', '為什麼'], rows: [
    { cells: ['修之前，重現步驟確實會失敗', '否則修後通過沒有意義'] },
    { cells: ['修之後，同樣步驟跑的次數遠多於原本的失敗間隔', '偶發問題要統計'] },
    { cells: ['除錯核心上 taint 乾淨、<code>debug_locks</code> 是 1', '確認工具沒提早關掉'] },
    { cells: ['錯誤路徑也走到', 'lockdep 和 KASAN 只檢查跑過的程式'] },
    { cells: ['一般核心（<code>B1</code> 這類）也通過', '除錯選項改變時序與佈局'] },
    { cells: ['能說出被破壞的條件和修法如何恢復它', '否則可能只是改了時序'] } ] })
.conclude('<b>修正的證據是：原本會失敗的實驗現在不失敗，而且你能解釋原因。</b>',
  { proof: 'Ch9 的 lockdep lab 就是這個形式：改順序前有 splat、<code>debug_locks: 0</code>；改後沒有 WARNING、<code>debug_locks: 1</code>。', cite: [['kernel/panic.c', 'panic("%s: panic_on_warn set ...\\n", origin);'], ['kernel/locking/lockdep.c', 'pr_warn("WARNING: possible circular locking dependency detected\\n");']] })

.verify('<p>跑 <code>apps/ch17-lockdep</code>（完整輸出 <code>output-reclaim-b2.txt</code>、<code>output-assert-b2.txt</code>、<code>output-stuck-b2.txt</code>）：</p><pre>tools/module.sh apps/ch17-lockdep b2\ntools/vm.sh env MODS=apps/ch17-lockdep/dbg.ko \\\n  TEST=apps/ch17-lockdep/run.sh \\\n  tools/qemu.sh b2 \\\n  -append "console=ttyAMA0 nokaslr panic=-1 ch17=reclaim"\n# ch17= 可換 assert、stuck</pre>' +
 '<pre>ch17 shrink path done\nch17 insert GFP_NOFS done\nWARNING: possible circular locking dependency detected\nch17 insert GFP_KERNEL done\n debug_locks:                             0</pre><pre>ch17 locked call done\nWARNING: dbg.c:43 at add_locked+0x68/0xa0 [dbg], CPU#0: insmod/72\nch17 unlocked call done\n debug_locks:                             1</pre>')
.emit();
