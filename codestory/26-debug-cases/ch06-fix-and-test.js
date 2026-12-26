'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const R = 'apps/ch26-bisect/regress.sh';
const SP = 'Documentation/process/submitting-patches.rst';

const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
// 五個案例：[案例, 看到問題的地方, 那裡的樣子, 源頭, 那裡做了什麼]
const SRC = [
  ['oops', 'show_show()', 'stats 是 NULL', 'tally_reset()', '把 stats 設成 NULL'],
  ['KASAN', 'last_show()', '讀到已釋放的記憶體', 'note_del()', '釋放前沒清 last'],
  ['lockdep', 'mm.h:322', '印出睡眠回報', 'do_flush()', '拿著 spinlock 配置'],
  ['ftrace', 'outstanding=2', '有兩塊沒還', 'batch_handle()', '長度 0 就提早 return'],
  ['bisect', 'dump 的內容', 'm7、m8 印了兩次', '兩個 commit', '容量改 6，再改用遮罩'] ];

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('<p>bisect 指出 <code>7f3303c</code>，原因是容量 6 配上位元遮罩。前面四個 module 案例也都找到了根因。這回把最後一段路走完：測試、修正、commit message。最後回頭整理五個案例共用的步驟。</p>')

.section('寫一個修之前會失敗的測試', {
  goal: '有一個測試，在壞版本上失敗、修好後通過。',
  problem: 'bisect 用的測試只推 10 則。它能分辨這次的 bug，但下一個在邊界上差一的 bug 可能剛好通過。而且「跑了通過」本身什麼都不證明：一個永遠通過的腳本也長這樣。' })
.p('環狀緩衝區的 bug 多在邊界，所以挑四類長度：還沒繞圈（1、5）、剛好滿（6）、剛繞一格（7）、繞很多圈（13、20）。檢查的仍是約定：至少 6 則、由舊到新、不跳號。預期值由長度算出來：')
.code({ file: R, fn: 'for n in 1 5 6 7 13 20; do', end: '[ $cases -eq 6 ] && [ $bad -eq 0 ]', title: 'regress.sh（節錄）', focus: { n: 'for n in 1 5 6 7 13 20; do', m: 'min=$n; [ $n -le 6 ] || min=6', w: 'want=$(seq $((n - c + 1)) $n | sed \'s/^/m/\')', l: 'if ! grep -q \'debug_locks: *1\' /proc/lockdep_stats; then', p: '[ $cases -eq 6 ] && [ $bad -eq 0 ]' } })
.p('另外兩行保護測試本身。<code>cases -eq 6</code>：迴圈沒跑到就不算通過。<code>debug_locks</code>：檢查工具已經關掉的話，「沒有回報」沒有意義。先在<b>修之前</b>跑：')
.p('<pre>ringlog-test: n=5 got: m3 m4 m3 m4 m5\nringlog-test: n=6 got: m3 m4 m3 m4 m5 m6\nringlog-test: n=7 got: m4 m3 m4 m7 m6 m7\nringlog-test: n=13 got: m8 m11 m12 m11 m12 m13\nringlog-test: n=20 got: m15 m16 m19 m20 m19 m20\nringlog-test: cases=6 bad=5 tainted=4096\nringlog-test: FAIL</pre>')
.p('<code>n=5</code> 就壞了：還沒繞圈就有格子互相覆蓋。症狀回報說「訊息多了會亂」，測試告訴你門檻其實更低。改回 <code>seq % RING_SIZE</code> 之後：<code>cases=6 bad=0</code>，PASS。')
.p('修之前的這次 FAIL 不能省。下圖把 <code>regress.sh</code> 和兩個假設的壞測試放在一起，先只看右欄，再看左欄：')
.fig({ type: 'tree', id: 'red', title: '只看修好之後，三個測試長得一樣',
  alt: '三個測試在修好之後都是 PASS。修之前，regress.sh 是 FAIL，另外兩個假設的壞測試仍然是 PASS，所以分不出 bug 在不在',
  width: 390, height: 286, legend: '第一列是實測，後兩列是假設的壞測試。第二列少了 cases 檢查。第三列不看 dump，而這個 bug 和鎖無關，lockdep 開著也不會報。',
  items: { h1: T(222, 18, '修之前'), h2: T(330, 18, '修之後'),
    a: L(6, 62, 'regress.sh'), a1: B(222, 62, 96, 48, 'FAIL', { sub: 'bad=5', tone: 'red' }), a2: B(330, 62, 96, 48, 'PASS', { sub: 'bad=0', tone: 'ok' }),
    b: L(6, 124, '假設：迴圈沒跑到，'), bb: L(6, 146, '也不檢查 cases'), b1: B(222, 134, 96, 48, 'PASS', { sub: 'cases=0', tone: 'ok' }), b2: B(330, 134, 96, 48, 'PASS', { sub: 'cases=0', tone: 'ok' }),
    c: L(6, 196, '假設：只看 lockdep'), cc: L(6, 218, '回報，不看 dump'), c1: B(222, 206, 96, 48, 'PASS', { sub: '沒有回報', tone: 'ok' }), c2: B(330, 206, 96, 48, 'PASS', { sub: '沒有回報', tone: 'ok' }),
    n: T(195, 264, '只有第一列前後不同，它才量得到 bug') },
  edges: {}, hot: ['a1'] })
.p('後兩列修之前就是綠的，所以修好後的綠燈不能當證據。')
.conclude('<b>測試要先紅再綠</b>，而且要能證明自己有跑、檢查工具有開。',
  { proof: '修之前 <code>bad=5</code>、結束碼 1；修之後 <code>bad=0</code>、結束碼 0。' })

.section('在幾個能通過測試的改法裡選一個', {
  goal: '分得出「測試通過」和「修法合適」。',
  problem: '讓測試變綠的改法常常不只一個。有的只是把症狀移到看不見的地方，有的順手推翻了別人的決定。' })
.p('拿三個候選改法跑同一支測試：')
.fig({ type: 'table', id: 'cand', title: '同一支 regress.sh，三個候選', cols: ['候選', '改什麼', '結果', '要不要'], rows: [
  { cells: ['A', '<code>ring_slot()</code> 改回取餘數', 'PASS', '要：恢復任何容量都成立'], cls: 'ok' },
  { cells: ['B', '容量改回 8，保留遮罩', 'PASS', '不要：推翻省記憶體的決定，下次改容量又壞'] },
  { cells: ['C', '容量改成 4，保留遮罩', 'FAIL（<code>bad=5</code>）', '不要：只留 4 則，違反約定'], cls: 'bad' } ] })
.p('B 通過了測試，仍然是差的選擇。測試檢查的是「對外行為」，它不知道容量為什麼是 6。<b>測試只能淘汰錯的，選哪一個要看原因</b>。前面四個案例也有對應的誘人改法：')
.fig({ type: 'table', id: 'tempt', title: '看起來能讓回報消失的改法', cols: ['案例', '誘人的改法', '問題'], rows: [
  { cells: ['oops', '<code>show</code> 裡補 NULL 檢查', '「在串列上就有 stats」仍然不成立'] },
  { cells: ['KASAN', '只把 <code>memcpy</code> 的長度改成 <code>len</code>', '字串少了結尾 <code>\\0</code>，之後用 <code>%s</code> 印它會讀過頭'] },
  { cells: ['lockdep 睡眠', '改用 <code>GFP_ATOMIC</code>', '鎖持有時間沒變，配置失敗要處理'] },
  { cells: ['lockdep 睡眠', '只把迴圈搬到鎖外', '<code>last_line</code> 失去保護，併發時 double free（第 3 回實跑過）'], cls: 'bad' },
  { cells: ['ftrace', '讀 stats 時把 flush 次數除以 2', '多做的 flush 還在'] } ] })
.p('上表只有「只把迴圈搬到鎖外」實際跑過，其他是設計上的判斷。共同的檢查是一句話：<b>我能不能說出哪個前提被打破，以及這個改動怎麼讓它重新成立？</b>')
.conclude('<b>手法：先寫一句「被打破的不變量」，再選讓它重新成立、而且不依賴巧合的改法</b>。',
  { proof: '<code>apps/ch26-bisect/candidates.sh</code>：A、B 結束碼 0，C 結束碼 1。' })

.section('讓 commit message 自己講完整個故事', {
  goal: '沒看過你調查過程的人，讀完就能判斷這個修正對不對。',
  problem: '「fix ring bug」在半年後什麼都沒說。審查的人需要知道：使用者看到什麼、為什麼會這樣、這個改法為什麼夠、是哪個版本引入的。' })
.p('kernel 的要求寫在 <code>submitting-patches.rst</code>：先描述問題和使用者看得到的影響，用祈使句描述改動，修 bug 時用 <code>Fixes:</code> 指出引入它的 commit，至少 12 個字元的 hash 加標題。這次的訊息：')
.p('<pre>ringlog: fix slot lookup when RING_SIZE is not a power of two\n\nReading dump after ten pushes returns duplicated and out-of-order\nmessages:\n\n    m7 m8 m7 m8 m9 m10\n\nring_slot() uses "seq &amp; (RING_SIZE - 1)", which equals\n"seq % RING_SIZE" only when RING_SIZE is a power of two. RING_SIZE has\nbeen 6 since the ring was shrunk, so sequence numbers map to slots\n0, 1, 0, 1, 4, 5 and two of the six slots are never used.\n\nGo back to the modulo. Add a test that checks dump below, at and\nbeyond the wrap point.\n\nFixes: 7f3303c4734b ("ringlog: use a mask instead of modulo in ring_slot()")\nSigned-off-by: Ring Dev &lt;dev@example.com&gt;</pre>')
.fig({ type: 'table', id: 'msg', title: '每一段在回答什麼', cols: ['段落', '回答'], rows: [
  { cells: ['標題：子系統前綴加一句話', '改了哪裡、解決什麼'] },
  { cells: ['症狀與實際輸出', '我遇到的是不是同一個問題'] },
  { cells: ['機制', '為什麼會這樣，為什麼以前沒事'] },
  { cells: ['改法', '做了什麼'] },
  { cells: ['<code>Fixes:</code>', '哪些版本需要 backport'] } ] })
.p('<code>Fixes:</code> 那一行不要手打：<code>git -c core.abbrev=12 log -1 --pretty="Fixes: %h (\\"%s\\")" 7f3303c</code>。送出前跑 <code>checkpatch.pl</code>。本例修正 patch 的結果：')
.p('<pre>WARNING: added, moved or deleted file(s), does MAINTAINERS need updating?\ntotal: 0 errors, 1 warnings, 35 lines checked</pre>')
.p('在 kernel 裡，修正若也要進穩定版分支，在 sign-off 區加 <code>Cc: stable@vger.kernel.org</code>。穩定版規則要求修正已在 mainline、明顯正確且測過、含 context 不超過 100 行。')
.p('警告要讀懂再決定。這個 repo 沒有 <code>MAINTAINERS</code>，所以不處理。第一次跑時還有一行超過 100 欄的警告，那個就照改。修正和測試放在同一個 commit，之後任何人 checkout 到這一版都能驗。')
.p('<b>一個 patch 只修一件事。</b>第 2 回的 <code>notes</code> 有兩個 bug，要送兩個 commit：各自有症狀、機制和 <code>Fixes:</code>，可以各自 backport，各自 revert。use-after-free 那一個的訊息可以這樣寫：')
.p('<pre>notes: clear "last" before freeing the note it points to\n\nKASAN reports a slab-use-after-free in last_show() after deleting the\nnote that was opened last:\n\n  BUG: KASAN: slab-use-after-free in last_show+0x110/0x120 [notes]\n  Freed by task 71: note_del\n\nnote_del() removes the note from the list and frees it, but leaves the\n"last" pointer referring to it. A later read of "last" dereferences\nfreed memory, or shows the contents of whichever note reused it.\n\nClear "last" in note_del(). Both are protected by notes_lock.</pre>')
.p('回報只摘最有辨識力的幾行：類型、出事函式、釋放者。時間戳記、暫存器和整串位址不用貼。鎖的前提要寫出來，審查的人才不用自己查有沒有競爭。這一段是範例文字，<code>notes</code> 沒有 git 歷史，所以沒有 <code>Fixes:</code> 行。')
.conclude('<b>症狀、機制、改法、引入者</b>，四樣都寫在訊息裡。',
  { proof: '<code>git format-patch</code> 產出的 <code>apps/ch26-bisect/fix.patch</code> 通過 <code>checkpatch.pl</code> 的 error 檢查（0 errors）。', cite: [['Documentation/process/stable-kernel-rules.rst', 'appropriate versions from Fixes: tags.'], ['Documentation/process/stable-kernel-rules.rst', 'It cannot be bigger than 100 lines, with context.'], [SP, "If your patch fixes a bug in a specific commit, e.g. you found an issue using"], [SP, 'Describe your changes in imperative mood, e.g. "make xyzzy do frotz"']] })

.section('用同一組條件驗證所有修正', {
  goal: '每個案例的修正都有「修之前的證據」和「修之後的對照」。',
  problem: '最容易偷懶的地方是只看「沒有再當」。沒再當可能是這次沒撞上、工具已經關掉、或跑到的是舊的 <code>.ko</code>。' })
.p('每個案例用<b>同一支腳本、同一個工作量、同一個 build</b>，只換 <code>.ko</code>，而且每次重開機。結果：')
.fig({ type: 'table', id: 'all', title: '五個案例的前後對照（B2）', cols: ['案例', '修之前', '修之後'], rows: [
  { cells: ['oops', '<code>cat</code> 被殺，下一個指令卡住', '印 <code>rx 0</code>、<code>tx 1</code>，<code>debug_locks: 1</code>'] },
  { cells: ['KASAN', '1 份回報（<code>multi_shot</code> 下 16 份）', '0 份，<code>cat last</code> 印 <code>(none)</code>'] },
  { cells: ['lockdep', '循環依賴與睡眠回報', '0 份，<code>debug_locks: 1</code> 到結束'] },
  { cells: ['lockdep（併發）', '只搬迴圈的改法：KASAN <code>double-free</code> 1 份', '4 個迴圈各 500 次 <code>queue</code>、<code>flush</code>：0 份'] },
  { cells: ['ftrace', '<code>flushes=6 outstanding=2</code>', '<code>flushes=3 outstanding=0</code>'] },
  { cells: ['ftrace（<code>s 0</code> 兩次）', '<code>sync=2 flushes=0 outstanding=2</code>', '<code>sync=2 flushes=2 outstanding=0</code>'] },
  { cells: ['bisect', '<code>bad=5</code>', '<code>bad=0</code>'] } ] })
.p('修正本身也會帶進新 bug，所以測試要跑到修正<b>改變的條件</b>。拆了鎖就加併發負載；改了 <code>len == 0</code> 的路徑就加 <code>s 0</code>。單一行程的腳本抓不到前者。')
.p('注意「修之後」那欄的每一格都不是「沒事發生」，而是一個正面的值。')
.conclude('<b>修正的證據是一組前後對照</b>，不是一次沒出事。',
  { proof: '各目錄的 <code>output-*.txt</code> 是兩邊的原始輸出。', cite: ['lib/debug_locks.c', 'int debug_locks_off(void)'] })

.section('整理出下一次可以照著走的順序', {
  goal: '拿到沒看過的問題時，知道第一步做什麼。',
  problem: '五個案例用了五種工具。下次的問題不會先告訴你它屬於哪一類。需要一個從症狀出發的入口。' })
.fig({ type: 'table', id: 'entry', title: '從症狀選第一步', cols: ['看到什麼', '第一步', '最常見的陷阱'], rows: [
  { cells: ['oops、panic', '保存完整紀錄，讀第一個 <code>[#1]</code>', '追後遺症；用錯版本的 vmlinux'] },
  { cells: ['資料錯、偶發當機', '開 KASAN 重現', '只看到第一份回報'] },
  { cells: ['卡住', '<code>/proc/&lt;pid&gt;/stack</code>，再開 lockdep 重跑', '<code>debug_locks</code> 早就是 0'] },
  { cells: ['數字不對、變慢', '寫下不變量，再用 ftrace／tracepoint 量', 'inline 函式看不到'] },
  { cells: ['以前是好的', '寫自動測試，bisect', '編不起來被當成 bad'] } ] })
.p('共同的骨架是四步。<b>一，固定重現</b>：把「偶爾」換成指令。<b>二，拿第一手證據</b>：第一份回報、第一個不成立的不變量。<b>三，往回找到被打破的前提</b>：當掉的行很少是寫錯的行。本章五個案例裡，<code>show</code> 當掉但錯在 <code>reset</code>；<code>add</code> 回報的和要找的是兩個 bug；兩個合理的 commit 合起來才壞。<b>四，證明修好</b>：同一個實驗先紅後綠。')
.p('第三步最常被跳過。下圖把五個案例排在一起，每列從看到問題的地方往回找到源頭：')
.fig({ type: 'tree', id: 'src', title: '這五個 bug，看到問題的地方都不是源頭',
  alt: '左邊是看到問題的地方，右邊是問題的源頭。五列分別是 oops、KASAN、lockdep、ftrace 和 bisect，左右都不同',
  width: 390, height: 350, legend: '箭頭是往回找的方向。KASAN、lockdep、ftrace 都有不只一個 bug，這裡各列一個：釋放後使用、拿著 spinlock 睡眠、漏還 buffer。',
  items: { h1: T(134, 18, '看到問題的地方'), h2: T(312, 18, '源頭'),
    ...Object.fromEntries(SRC.flatMap(([n, a, as, b, bs], i) => { const y = 60 + 64 * i; return [['n' + i, L(4, y, n, { size: 13 })], ['a' + i, B(134, y, 144, 50, a, { sub: as })], ['b' + i, B(312, y, 152, 50, b, { sub: bs, tone: 'accent' })]]; })) },
  edges: Object.fromEntries(SRC.map((_, i) => ['e' + i, { from: 'a' + i, to: 'b' + i }])), hot: [] })
.p('左欄只告訴你從哪裡開始查，要改的地方得沿著箭頭找。例外也有：第 2 回越界寫入的那個 bug，回報的函式和要改的函式都是 <code>note_add()</code>。')
.p('查不下去時，寫下三件事：已經確認的、已經排除的、下一個能分辨兩種解釋的實驗。這比多加十行 <code>printk</code> 有用。回報給 maintainer 時，附完整紀錄、taint、版本與 config、重現步驟。')
.aside('<p>回歸測試的下一步是放進 kernel 自己的框架：能在使用者空間驅動的用 kselftest，純邏輯用 KUnit。本例的索引計算就很適合寫成 KUnit 測試。寫法見 Ch25。</p>', { kind: 'deep' })
.conclude('<b>重現、第一手證據、被打破的前提、先紅後綠</b>。工具會換，這四步不換。',
  { proof: '本章五個案例的輸出都能用 <code>apps/ch26-lab</code> 和 <code>apps/ch26-bisect</code> 重跑得到。', cite: ['Documentation/admin-guide/bug-hunting.rst', 'Bug hunting'] })

.verify('<p>在 VM 的 <code>ringlog</code> repo 裡：</p><pre>GUEST=…/apps/ch26-bisect/regress.sh …/test.sh   # 修之前\nringlog-test: cases=6 bad=5 tainted=4096\nexit=1\ngit switch main\ngit am …/apps/ch26-bisect/fix.patch\nGUEST=$PWD/tests/regress.sh …/test.sh           # fix.patch 進了 commit 之後\nringlog-test: cases=6 bad=0 tainted=4096\nexit=0</pre><p><code>fix.patch</code> 一定要先進 commit，所以用 <code>git am</code>。<code>test.sh</code> 用 <code>git archive HEAD</code> 取檔，只測 commit 裡的內容。只用 <code>git apply</code> 的話，編的仍是舊程式，結果還是 FAIL。上面的輸出來自 <code>candidates.sh</code>，它直接改檔再 commit；<code>git am</code> 可以套用（已實跑）；套用後再跑 <code>test.sh</code> 這一段還沒實跑。</p><p>全書到這裡結束。下一個 bug 在你自己的樹裡。</p>')
.emit();
