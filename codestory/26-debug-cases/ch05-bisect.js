'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const T = 'apps/ch26-bisect/test.sh';
const G = 'apps/ch26-bisect/guest-test.sh';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('<p>前四回都從現在的程式往下查。這回換一個起點：「上一版是好的」。案例是一個有 16 個 commit 的小 module <code>ringlog</code>，它保留最近幾則訊息，寫 <code>push</code>、讀 <code>dump</code>。repo 由 <code>apps/ch26-bisect/make-repo.sh</code> 建在 VM 的 <code>~/ch26-bisect/ringlog</code>，跟 kernel 樹和本教材都分開。作者與日期固定，你建出來的 hash 會一樣。</p>')

.section('把「壞掉了」寫成會回答是或否的程式', {
  goal: '一個指令就能判定目前這個版本是好是壞，不需要人看。',
  problem: 'bisect 要問的問題是同一個，問十次左右。靠人開機、打指令、看輸出，只要看錯一次，結果就指向無辜的 commit，而且你不會知道。' })
.p('先決定檢查什麼。要檢查<b>對外的約定</b>，不是實作細節：推 10 則訊息後，<code>dump</code> 印出最新的幾則、由舊到新、不跳號、至少 6 則。歷史上有一個 commit 故意把容量從 8 改成 6，如果測試寫死「8 行」，bisect 會指向那個合理的改動。')
.code({ file: G, fn: 'for i in 1 2 3 4 5 6 7 8 9 10; do echo "m$i" > $D/push; done', end: 'echo "ringlog-test: FAIL"', title: 'guest-test.sh（節錄）', focus: { w: 'want=$(seq $((11 - n)) 10 | sed \'s/^/m/\')', c: 'if [ "$n" -ge 6 ] && [ "$got" = "$want" ]; then' } })
.p('在 <code>v1.0</code> 跑它印 <code>m3 … m10</code>，PASS。在最新版印 <code>m7 m8 m7 m8 m9 m10</code>，FAIL。兩端都確認過，才開始 bisect：<b>端點錯了，整個過程都在找不存在的東西</b>。')
.code({ file: G, fn: 'insmod /ringlog.ko ||', end: 'insmod /ringlog.ko ||', title: 'guest-test.sh（節錄：載入失敗也要印完成標記）' })
.p('不論成敗，腳本結尾和這條失敗路徑都會印 <code>ringlog-test: done</code>。這個標記不是裝飾。開機失敗、卡住、逾時的紀錄裡不會有它，外層腳本靠它分辨「測試失敗」和「測試沒跑」。')
.conclude('<b>測約定，不測實作；每次都印一個「我跑完了」的標記</b>。',
  { proof: '<code>v1.0</code> 上 <code>exit=0</code>，<code>main</code> 上 <code>exit=1</code>。' })

.section('用結束碼告訴 git 四種不同的答案', {
  goal: '編不起來、環境壞了、測試失敗，各有各的回答。',
  problem: '<code>git bisect run</code> 只看腳本的結束碼。kernel 或 module 的歷史裡常有編不過的版本，測試機也會自己出問題。全部回傳 1 的腳本會把這些都當成 bug。' })
.code({ file: T, fn: 'kb=$HOME/build/b2', end: 'git archive HEAD | tar -x -C "$w" || exit 255', title: 'test.sh（節錄：準備）', focus: { c: '[ -f "$kb/vmlinux" ] && [ -f "$guest" ]', w: 'w=$(mktemp -d', a: 'git archive HEAD | tar -x -C "$w" || exit 255' } })
.p('<code>git archive HEAD</code> 只取 commit 裡的檔案到全新目錄。上一個版本留下的 <code>.o</code> 不會混進來，工作目錄的未提交修改也不會。')
.code({ file: T, fn: 'if ! make -C "$kb" M="$w"', end: 'grep -q \'ringlog-test: PASS\' "$w/boot.log"', title: 'test.sh（節錄：判定）', focus: { s: 'exit 125', b: 'grep -qE \'BUG:|WARNING:|Internal error\' "$w/boot.log" && exit 1', n: 'grep -q \'ringlog-test: done\' "$w/boot.log" || exit 255' } })
.fig({ type: 'table', id: 'rc', title: '結束碼的意思', cols: ['結束碼', 'git 的反應', '本例什麼時候'], rows: [
  { cells: ['0', 'good', '看到 PASS'] },
  { cells: ['1–127（125 除外）', 'bad', '看到 FAIL，或 kernel 自己報錯'] },
  { cells: ['125', '跳過這個版本', 'module 編不起來'], cls: 'hot' },
  { cells: ['128 以上', '整個 bisect 中止', 'kernel build 不在、測試沒跑完'], cls: 'bad' } ] })
.p('126 和 127 也算 bad（見 <code>man git-bisect</code> 的 <code>Bisect run</code> 一節）。shell 用它們表示「找到了檔案但不能執行」和「找不到指令」，所以腳本裡打錯一個指令名，就可能把好版本判成壞的。')
.p('卡死要另外想。本例的版本若開機後卡住，<code>timeout 120</code> 殺掉 QEMU，紀錄沒有 <code>done</code> 也沒有 <code>BUG:</code>，腳本回 255，bisect 中止。這是刻意的：腳本分不出是 kernel 卡死還是環境出事，寧可停下來讓人看紀錄。如果你追的症狀<b>就是</b>卡死，要改腳本：確認開機成功（例如先印一行開始標記），之後逾時回 1。')
.p('順序也有講究。先看有沒有 <code>BUG:</code>：kernel panic 的紀錄沒有 <code>done</code>，但它是明確的 bad。之後才用 <code>done</code> 判斷環境。用 <code>B2</code> 跑，是讓「沒改變輸出、但踩壞記憶體」的版本也能被判成 bad。')
.p('<code>test.sh</code> 要放在 repo <b>外面</b>。bisect 一直 checkout 舊版本，放在裡面的腳本會跟著變回舊版，或根本不存在。')
.conclude('<b>0 好、1 壞、125 跳過、128 以上中止</b>。腳本要能分辨「產品壞了」和「我壞了」。',
  { proof: '讓腳本直接 <code>exit 255</code>，git 印 <code>error: bisect run failed: exit code 255 … is &lt; 0 or &gt;= 128</code> 後停止。', cite: ['Documentation/admin-guide/bug-bisect.rst', 'bisection a later change resolves. In such cases run ``git bisect skip`` and'] })

.section('比較少了跳過和有跳過的結果', {
  goal: '親眼看到一個少寫 125 的腳本，怎樣指向無辜的 commit。',
  problem: '歷史裡有一個 commit 把欄位改名卻漏改一處，下一個 commit 才修好。兩個腳本只差一件事：<code>test-naive.sh</code> 把編譯失敗也當成 bad。' })
.p('<code>git bisect start main v1.0</code> 之後 <code>git bisect run test-naive.sh</code>：')
.p('<pre>[8f6a344] rename entry::msg to entry::text  error: ‘struct entry’ has no member named ‘msg’  -&gt; bad\n[fd07d30] shrink the ring to 6 entries      m5 m6 m7 m8 m9 m10  PASS\n[0aa9278] reject empty messages             PASS\n[61dce19] factor out ring_slot()            PASS\n8f6a344 is the first bad commit</pre>')
.p('答案很肯定，而且錯了。改名那個 commit 只是編不起來，和 <code>dump</code> 的順序無關。換正確的腳本：')
.p('<pre>[8f6a344] 編不起來        -&gt; skip\n[1bdc6d4] fix build       PASS\n[03ad73e] verbose         m7 m8 m7 m8 m9 m10  FAIL\n[7f3303c] use a mask      FAIL\n[7def265] record time     PASS\n7f3303c is the first bad commit</pre>')
.fig({ type: 'chain', id: 'hist', items: [
  { id: 'h1', fn: 'c4f6f5e  v1.0：容量 8', depth: 0, cls: 'ok' },
  { id: 'h4', fn: 'fd07d30  容量改 6', depth: 0, note: '單獨沒問題' },
  { id: 'h8', fn: '8f6a344  改名，編不起來', depth: 0, note: 'naive 指到這裡', cls: 'bad' },
  { id: 'h9', fn: '1bdc6d4  修好編譯', depth: 0 },
  { id: 'h11', fn: '7f3303c  % 改成 &', depth: 0, note: '正確答案', cls: 'hot' },
  { id: 'h16', fn: '0330fec  release 1.1', depth: 0, cls: 'bad' } ] })
.p('跳過不是沒有代價。如果跳過的版本剛好貼著出錯的 commit，git 只能給範圍。手動跳過 <code>7f3303c</code> 的前一個版本：')
.p('<pre>$ git bisect start 7f3303c 1bdc6d4; git bisect skip\nThere are only \'skip\'ped commits left to test.\nThe first bad commit could be any of:\n7def265…\n7f3303c…\nWe cannot bisect more!</pre>')
.p('這也是「每個 commit 都要能單獨編譯」的理由：壞掉的中間版本會直接讓別人查不下去。')
.conclude('<b>編不起來要回 125</b>，否則 bisect 會很有自信地指錯人。',
  { proof: '同一份歷史：<code>test-naive.sh</code> 得到 <code>8f6a344</code>，<code>test.sh</code> 得到 <code>7f3303c</code>。' })

.section('讀懂 bisect 給的那個 commit', {
  goal: '把「行為在這裡改變」翻譯成「哪個假設被打破」。',
  problem: 'bisect 指到 <code>ringlog: use a mask instead of modulo in ring_slot()</code>，commit message 說「除法在 push 路徑上很慢」。改動只有一行。為什麼一行會讓訊息亂掉？之前幾版為什麼沒事？' })
.p('改動是 <code>seq % RING_SIZE</code> 換成 <code>seq &amp; (RING_SIZE - 1)</code>。兩者相等的前提是 <code>RING_SIZE</code> 是 2 的次方。')
.fig({ type: 'table', id: 'mask', title: 'RING_SIZE 為 6 時的格子號碼', cols: ['seq', '0', '1', '2', '3', '4', '5', '6', '7'], rows: [
  { cells: ['<code>seq % 6</code>', '0', '1', '2', '3', '4', '5', '0', '1'], cls: 'ok' },
  { cells: ['<code>seq &amp; 5</code>', '0', '1', '0', '1', '4', '5', '4', '5'], cls: 'bad' } ] })
.p('<code>5</code> 的二進位是 <code>101</code>，中間那一位永遠被遮掉，格子 2、3 從來沒被寫。前面 <code>fd07d30</code> 把容量從 8 改成 6，單獨看完全正確。<b>兩個各自合理的改動合起來才壞</b>。bisect 指的是後者，因為行為在那裡改變。')
.p('所以拿到答案後不要直接 <code>git revert</code>。要先說出被打破的假設。這裡有兩個方向：把 <code>ring_slot()</code> 改回取餘數；或把容量改回 2 的次方，那會推翻一個刻意的省記憶體決定。如果堅持用遮罩，應該加 <code>BUILD_BUG_ON(!is_power_of_2(RING_SIZE))</code>，讓下一次改容量的人在編譯時就知道。')
.aside('<p>在 kernel 樹上做 bisect 方法相同，一步貴很多：每個版本要編 kernel、開機。先用 <code>make localmodconfig</code> 之類的方式縮小 config，並用 <code>git bisect log</code> 留下紀錄，走錯時可以 <code>git bisect replay</code> 回到錯之前。問題不是每次都重現時，一個版本要跑多次才能判 good。</p>', { kind: 'deep' })
.conclude('<b>bisect 回答「哪裡開始不同」，不回答「誰寫錯」</b>。原因要自己讀。',
  { proof: '<code>v1.0</code> 到 <code>7def265</code> 之間的測試版本全部 PASS，從 <code>7f3303c</code> 起 FAIL。', cite: ['Documentation/admin-guide/bug-bisect.rst', 'consider to be working and broken, which Git calls \'good\' and \'bad\'::'] })

.section('讓偶發的問題也能回答是或否', {
  goal: '重現率不高的問題，也能給 bisect 一個夠可信的答案。',
  problem: '本例每次都重現，所以一次就能判定。偶發問題不同：壞版本跑一次常常通過。只要有一次把壞版本判成 good，git 就往錯的那半邊找，之後每一步都白做。' })
.p('兩個方向，先試第一個。<b>第一，把偶發變成必然。</b>換一個不靠運氣的判準。第三回的鎖順序 bug 就是例子：靠「有沒有卡住」判定要碰運氣；靠 lockdep 的回報，兩條路徑各跑一次就有答案。所以 <code>test.sh</code> 用 <code>B2</code> 跑，並把 <code>BUG:</code>、<code>WARNING:</code> 當成 bad。也可以加大時間窗（<code>delay_ms</code>），或用迴圈加壓。')
.p('<b>第二，多跑幾次。</b>壞版本單次重現機率是 <code>p</code> 時，連跑 <code>k</code> 次全過的機率是 <code>(1 − p)^k</code>。這是誤判成 good 的機率。一輪 bisect 要判好幾次，每次都得對。')
.fig({ type: 'table', id: 'kp', title: '要跑幾次，誤判率才低於 5%（假設每次獨立）', cols: ['單次重現率 p', '需要的次數 k', '誤判率'], rows: [
  { cells: ['90%', '2', '1%'] },
  { cells: ['50%', '5', '3.1%'] },
  { cells: ['30%', '9', '4.0%'] },
  { cells: ['10%', '29', '4.7%'], cls: 'bad' } ] })
.p('bad 只要出現一次就能確定，good 要跑滿 <code>k</code> 次。腳本寫成「任一次失敗就 <code>exit 1</code>」即可。<code>p</code> 不知道時，先在已知壞版本跑幾十次量出來。機器忙碌程度會改變 <code>p</code>，所以這個估計只是下限的參考。')
.conclude('<b>先找確定性的判準，找不到才用次數換信心</b>。',
  { proof: '同一個鎖順序 bug：<code>B1</code> 依序執行沒有任何訊息，<code>B2</code> 依序執行一次就回報循環依賴。' })

.section('判錯一步時不必從頭來', {
  goal: '能回到錯誤發生之前，只重做後面的步驟。',
  problem: '十幾步的 bisect，每步要編 kernel 和開機。做到第八步才發現第六步判錯了。' })
.p('<code>git bisect log</code> 把每一步的判定寫成指令。存成檔案、刪掉錯的那幾行、再 <code>replay</code>：')
.p('<pre>$ git bisect log | grep -v \'^#\' &gt; log\ngit bisect start \'main\' \'v1.0\'\ngit bisect skip 8f6a344…\ngit bisect good 1bdc6d4…\ngit bisect bad  03ad73e…\ngit bisect bad  7f3303c…      &lt;- 假設從這裡開始不信\ngit bisect good 7def265…\n$ head -n -2 log &gt; log2; git bisect replay log2\n…\nBisecting: 1 revision left to test after this (roughly 1 step)\n[7f3303c…] ringlog: use a mask instead of modulo in ring_slot()</pre>')
.p('replay 之後停在還沒判定的版本，重測這一個就好。這份 log 也該附在 bug 回報裡，別人能檢查你的每一步。16 個 commit 大約 4 步；步數隨 commit 數的對數成長，幾千個 commit 也只要十幾步。')
.conclude('<b>保留 <code>git bisect log</code></b>，它是可以編輯、可以重放的紀錄。',
  { proof: '刪掉最後兩行後 <code>replay</code>，git 停在 <code>7f3303c</code>，剩 1 步。', cite: ['Documentation/admin-guide/bug-bisect.rst', 'git bisect log > ~/bisection-log'] })

.verify('<p>整組指令與輸出存在 <code>apps/ch26-bisect/output-bisect.txt</code>。在 VM 裡重跑：</p><pre>sh apps/ch26-bisect/make-repo.sh\ncd ~/ch26-bisect/ringlog\ngit bisect start main v1.0\ngit bisect run /Users/&lt;你&gt;/…/apps/ch26-bisect/test.sh\ngit bisect reset</pre><p>結尾是 <code>7f3303c4734b… is the first bad commit</code>。本機一輪不到一分鐘。對照目標：腳本分得清四種情況，答案是那一個改變行為的 commit。</p>')
.next('找到 commit、也知道原因了。最後一步是交出修正，讓沒參與調查的人能相信它。')
.emit();
