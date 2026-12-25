'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const SP = DOC + 'submitting-patches.rst';

P.chapter({ series, n: 3 })

.recall('上回說到收件人可以從 patch 自動算出來。現在回到內容本身。本回的 git 指令都在第 2 回建好的 <code>~/ch25-lab</code> 裡跑（停在 <code>main</code>）。<code>main</code> 有三個 commit，其中一個弄壞了 <code>ch25_ring_space()</code>。這個函式算環形緩衝區還能寫幾格：空的 8 格緩衝區應該回 7，滿的回 0。弄壞的版本分別回 0 和 1。')

.section('找出是哪個 commit 弄壞的', {
  goal: '手上有引入 bug 的 commit ID 和標題。',
  problem: '知道現在哪一行錯，還不知道它何時、為何變成這樣。修法可能只是還原，也可能原本的改動有它的理由。還有 <code>Fixes:</code> 需要 commit ID。' })
.p('先看這個函式原本要算什麼。<code>head</code> 是下一個要寫的格子，<code>tail</code> 是下一個要讀的格子：')
.fig({ type: 'tree', id: 'ring', title: '留一格不用，才分得出空和滿',
  alt: '8 格的環形緩衝區。空的時候 head 和 tail 都在第 0 格，算式得 7，少了 -1 會得 0。放 7 筆就算滿，head 在第 7 格、tail 在第 0 格，算式得 0，少了 -1 會得 1。假設第 7 格也放，head 繞回第 0 格，和空的時候一模一樣',
  width: 390, height: 408, legend: '藍色是還沒讀走的資料，灰色是空格。算式是 (tail − head − 1) & (size − 1)，size 是 8。第 5 回會測前兩排。',
  items: {
    t1: { shape: 'text', x: 12, y: 18, label: '空：一筆都沒放', size: 14, anchor: 'start' },
    a0: { shape: 'box', x: 33, y: 50, w: 40, h: 34, label: '0', tone: 'mute' }, a1: { shape: 'box', x: 79, y: 50, w: 40, h: 34, label: '1', tone: 'mute' }, a2: { shape: 'box', x: 125, y: 50, w: 40, h: 34, label: '2', tone: 'mute' }, a3: { shape: 'box', x: 171, y: 50, w: 40, h: 34, label: '3', tone: 'mute' },
    a4: { shape: 'box', x: 217, y: 50, w: 40, h: 34, label: '4', tone: 'mute' }, a5: { shape: 'box', x: 263, y: 50, w: 40, h: 34, label: '5', tone: 'mute' }, a6: { shape: 'box', x: 309, y: 50, w: 40, h: 34, label: '6', tone: 'mute' }, a7: { shape: 'box', x: 355, y: 50, w: 40, h: 34, label: '7', tone: 'mute' },
    p1: { shape: 'text', x: 26, y: 84, label: '↑ head、tail', size: 14, anchor: 'start' }, r1: { shape: 'text', x: 12, y: 110, label: '(0 − 0 − 1) & 7 = 7，還能寫 7 格', size: 14, anchor: 'start', tone: 'ok' }, w1: { shape: 'text', x: 12, y: 132, label: '少了 − 1：(0 − 0) & 7 = 0，誤當成滿', size: 14, anchor: 'start', tone: 'red' },
    t2: { shape: 'text', x: 12, y: 172, label: '滿：放了 7 筆，第 7 格留空', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 33, y: 204, w: 40, h: 34, label: '0', tone: 'accent' }, b1: { shape: 'box', x: 79, y: 204, w: 40, h: 34, label: '1', tone: 'accent' }, b2: { shape: 'box', x: 125, y: 204, w: 40, h: 34, label: '2', tone: 'accent' }, b3: { shape: 'box', x: 171, y: 204, w: 40, h: 34, label: '3', tone: 'accent' },
    b4: { shape: 'box', x: 217, y: 204, w: 40, h: 34, label: '4', tone: 'accent' }, b5: { shape: 'box', x: 263, y: 204, w: 40, h: 34, label: '5', tone: 'accent' }, b6: { shape: 'box', x: 309, y: 204, w: 40, h: 34, label: '6', tone: 'accent' }, b7: { shape: 'box', x: 355, y: 204, w: 40, h: 34, label: '7', tone: 'mute' },
    p2: { shape: 'text', x: 26, y: 238, label: '↑ tail', size: 14, anchor: 'start' }, q2: { shape: 'text', x: 362, y: 238, label: 'head ↑', size: 14, anchor: 'end' }, r2: { shape: 'text', x: 12, y: 264, label: '(0 − 7 − 1) & 7 = 0，不能再寫', size: 14, anchor: 'start', tone: 'ok' }, w2: { shape: 'text', x: 12, y: 286, label: '少了 − 1：(0 − 7) & 7 = 1，會多寫一格', size: 14, anchor: 'start', tone: 'red' },
    t3: { shape: 'text', x: 12, y: 326, label: '假設第 7 格也放：head 繞回第 0 格', size: 14, anchor: 'start' },
    c0: { shape: 'box', x: 33, y: 358, w: 40, h: 34, label: '0', tone: 'accent' }, c1: { shape: 'box', x: 79, y: 358, w: 40, h: 34, label: '1', tone: 'accent' }, c2: { shape: 'box', x: 125, y: 358, w: 40, h: 34, label: '2', tone: 'accent' }, c3: { shape: 'box', x: 171, y: 358, w: 40, h: 34, label: '3', tone: 'accent' },
    c4: { shape: 'box', x: 217, y: 358, w: 40, h: 34, label: '4', tone: 'accent' }, c5: { shape: 'box', x: 263, y: 358, w: 40, h: 34, label: '5', tone: 'accent' }, c6: { shape: 'box', x: 309, y: 358, w: 40, h: 34, label: '6', tone: 'accent' }, c7: { shape: 'box', x: 355, y: 358, w: 40, h: 34, label: '7', tone: 'accent' },
    p3: { shape: 'text', x: 26, y: 392, label: '↑ head、tail 同一格：算出 7，誤當成空', size: 14, anchor: 'start', tone: 'red' } },
  edges: {}, hot: ['b7'] })
.p('所以 <code>- 1</code> 是在扣掉那個留空的格子。io_uring 用另一種做法：index 一直往上加，不繞回 0，8 格都能用，見 Ch22 第 1 回。那邊的名稱剛好相反：寫的一方動 <code>tail</code>，讀的一方動 <code>head</code>。')
.p('兩個工具。<code>git blame</code> 回答「這一行最後是誰改的」。<code>git log -S&lt;字串&gt;</code> 回答「哪些 commit 讓這個字串的<b>出現次數改變</b>」，也就是加進來或拿掉它。')
.p(pre(`
$ git log -S"tail - head - 1" --oneline -- lib/ch25_ring.c
fa845bf9e880 lib: ch25_ring: simplify space calculation
f32c5c3956d2 lib: ch25_ring: add ring space helper

$ git blame -L "/ch25_ring_space(unsigned/,+4" lib/ch25_ring.c
^f32c5c3956d2 (Ada Author   2026-01-05 10:00:00 +0000 10) static unsigned int ch25_ring_space(unsigned int head, unsigned int tail,
^f32c5c3956d2 (Ada Author   2026-01-05 10:00:00 +0000 11)                                     unsigned int size)
^f32c5c3956d2 (Ada Author   2026-01-05 10:00:00 +0000 12) {
fa845bf9e8808 (Bob Refactor 2026-03-02 10:00:00 +0000 13)       return (tail - head) & (size - 1);`))
.p('<code>log -S</code> 由新到舊：<code>fa845bf9e880</code> 拿掉了 <code>- 1</code>，<code>f32c5c3956d2</code> 加進它。<code>blame</code> 指向同一個 <code>fa845bf9e880</code>。接著用 <code>git show fa845bf9e880</code> 讀它的說明：它只寫「拿掉多餘的常數」，沒有理由。所以這是單純的錯誤。')
.p('把這段歷史畫出來，看你的修正要指向哪一個：')
.fig({ type: 'tree', id: 'hist', title: 'Fixes: 指回弄壞它的那一次',
  alt: '由舊到新三個 commit：加入函式的是對的，第二個拿掉 -1 弄壞了，第三個只改註解。你的修正接在第三個後面，但 Fixes 指回第二個',
  width: 390, height: 292, legend: '實線箭頭由舊到新。標著 Fixes: 的箭頭是 commit 訊息裡寫的 ID。ID 是練習 repo 的實際值。',
  items: {
    h1: { shape: 'box', x: 90, y: 34, w: 164, h: 48, label: 'f32c5c3956d2', sub: '加入函式，是對的', tone: 'ok' }, h2: { shape: 'box', x: 90, y: 116, w: 164, h: 48, label: 'fa845bf9e880', sub: '拿掉 − 1，壞了', tone: 'red' },
    h3: { shape: 'box', x: 90, y: 198, w: 164, h: 48, label: '9d5e6d4dcb44', sub: '只改註解，還是壞的' }, h4: { shape: 'box', x: 302, y: 254, w: 160, h: 48, label: '你的修正', sub: '把 − 1 加回來', tone: 'accent' } },
  edges: { a: { from: 'h1', to: 'h2' }, b: { from: 'h2', to: 'h3' }, c: { from: 'h3', to: 'h4' }, f: { from: 'h4', to: 'h2', label: 'Fixes:', dashed: true } }, hot: ['f', 'h2'] })
.p('修正接在最新的 commit 後面，<code>Fixes:</code> 卻要跳過它，指向真正弄壞的 <code>fa845bf9e880</code>。')
.aside('<p><code>blame</code> 只看最後一次改動。如果中間有人調整縮排或搬檔案，blame 會停在那個無關的 commit。這時用 <code>git blame -w</code> 忽略空白，或改用 <code>log -S</code> 追字串。</p><p><code>-S</code> 看的是出現次數有沒有變。同一個 commit 只把字串在檔案裡搬位置，次數不變，<code>-S</code> 不會列出它。要找「diff 行有比到樣式」用 <code>-G</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：先查歷史再動手</b>，你改掉的東西可能是別人刻意加的。',
  { proof: '<code>git log -1 --pretty=\'Fixes: %h ("%s")\' fa845bf9e880</code> 在 <code>core.abbrev=12</code> 下印出 <code>Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")</code>。', cite: [SP, 'fixes = Fixes: %h'] })

.section('讓一個 patch 只做一件事', {
  goal: '知道什麼要分開、什麼要合在一起。',
  problem: '修 bug 時順手改了旁邊的排版，又重構了呼叫端。一個大 diff 裡，reviewer 找不到真正的修正。stable 想挑走修正時，也會一起挑走重構。' })
.code({ file: SP, fn: 'Separate each **logical change** into a separate patch.', end: 'is contained within a single patch.',
  focus: { l: '**logical change**', one: 'is contained within a single patch.' } })
.p('單位是<b>邏輯上的一個改動</b>，不是檔案數。改十個檔做同一件事，是一個 patch。一個檔裡做兩件事，是兩個。另一條硬規則：series 裡<b>每一個 patch 套完都要能編、能跑</b>，因為追 bug 的人用 <code>git bisect</code> 時會停在任何一個中間點。',
  { cite: [SP, 'introduce bugs in the middle'] })
.p('下圖是三個 patch 的 series，看 <code>git bisect</code> 停在第 2 個時會怎樣：')
.fig({ type: 'tree', id: 'mid', title: '中間那個編不過，追 bug 的人就卡住',
  alt: '假設三個 patch 的第 2 個套完編不過，第 3 個才補好。bisect 停在第 2 個時，測不出 bug 在不在。實際的要求是每一個套完都能編、能跑，停在哪裡都能測',
  width: 390, height: 300, legend: '每格是套完那個 patch 之後的狀態。bisect 用二分法找第一個壞掉的 commit，停在哪裡不由你決定。',
  items: {
    t1: { shape: 'text', x: 10, y: 18, label: '假設：第 2 個要靠第 3 個才編得過', size: 14, anchor: 'start' },
    a1: { shape: 'box', x: 68, y: 58, w: 100, h: 40, label: '1 編得過', tone: 'ok' }, a2: { shape: 'box', x: 195, y: 58, w: 100, h: 40, label: '2 編不過', tone: 'red' }, a3: { shape: 'box', x: 322, y: 58, w: 100, h: 40, label: '3 編得過', tone: 'ok' },
    q1: { shape: 'box', x: 195, y: 126, w: 270, h: 40, label: 'bisect 停在 2：測不出好壞', tone: 'red' },
    t2: { shape: 'text', x: 10, y: 176, label: '要求：每一個套完都能編、能跑', size: 14, anchor: 'start' },
    b1: { shape: 'box', x: 68, y: 212, w: 100, h: 40, label: '1 編得過', tone: 'ok' }, b2: { shape: 'box', x: 195, y: 212, w: 100, h: 40, label: '2 編得過', tone: 'ok' }, b3: { shape: 'box', x: 322, y: 212, w: 100, h: 40, label: '3 編得過', tone: 'ok' },
    q2: { shape: 'box', x: 195, y: 276, w: 270, h: 40, label: 'bisect 停在 2：測得出好壞', tone: 'ok' } },
  edges: { x1: { from: 'a1', to: 'a2' }, x2: { from: 'a2', to: 'a3' }, x3: { from: 'q1', to: 'a2' }, y1: { from: 'b1', to: 'b2' }, y2: { from: 'b2', to: 'b3' }, y3: { from: 'q2', to: 'b2' } }, hot: ['a2', 'q1'] })
.p('所以一組 patch 不只最後的結果要對，中間每一步都要對。常見的情況怎麼切：')
.fig({ type: 'table', id: 'split', title: '怎麼切', cols: ['情況', '作法'], rows: [
    { cells: ['修 bug，順便清排版', '兩個 patch；修正排前面'] },
    { cells: ['搬程式到另一個檔，同時改內容', '先原樣搬，下一個 patch 再改'] },
    { cells: ['改 API，再加一個用新 API 的 driver', '分成兩個'] },
    { cells: ['修 bug，加上測它的 test case', '同一個 series；netdev 建議 code 與 selftest 分成不同 commit'] } ],
  caption: '搬移規則出自投稿指南的 style 一節；selftest 建議出自 maintainer-netdev.rst。子系統偏好可能不同。' })
.p('太大的 series 沒人看。投稿指南建議壓不下去就一次寄 15 個左右，等審完再寄下一批。')
.conclude('<b>手法：讓每個 commit 都能獨立說明、獨立驗證、獨立撤回</b>。',
  { proof: '投稿指南原文：「each patch should make an easily understood change that can be verified by reviewers」。', cite: [SP, 'The point to remember is that each patch should make an easily understood'] })

.section('讓幾年後的人只讀訊息就看得懂', {
  goal: '寫出標題和說明。',
  problem: 'diff 只告訴你改了哪一行。它沒說：這個錯會造成什麼、你怎麼發現、怎麼確認修好了。這些只有寫的人知道。' })
.p('修正已經放在分支 <code>fix-ring-space</code>，用 <code>git show fix-ring-space</code> 看得到。它的訊息全文：')
.p(pre(`
lib: ch25_ring: fix off-by-one in ch25_ring_space()

ch25_ring_space() returns 0 for an empty ring and 1 for a full ring,
so a producer stalls on an empty ring and makes a full one look empty.
One slot has to stay unused to tell the two states apart, which is
what the "- 1" removed by the commit below accounted for.

Restore it.

Found while reading the code. Reproduced with the KUnit suite
ch25_ring on arm64 QEMU: 3 of 3 cases fail before this change and all
pass after it.

Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")
Signed-off-by: Stu Dent <student@example.org>`))
.fig({ type: 'table', id: 'msg', title: '每一段回答一個問題', cols: ['段落', '回答', '依據'], rows: [
    { cells: ['標題 <code>子系統: 做什麼</code>', '是哪一塊、做了什麼', '70 到 75 字元內；會進 <code>git log --oneline</code>'] },
    { cells: ['第一段', '錯在哪、使用者看到什麼', '「Describe your problem」'] },
    { cells: ['第二段', '怎麼改', '祈使句：「Restore it」，不寫「This patch restores」'] },
    { cells: ['第三段', '怎麼發現、怎麼測', 'netdev 要求 bug fix 寫明；沒重現要照實寫'] },
    { cells: ['tag 區', '機器和人追溯用', '下一節'] } ] })
.p('說明每行在 75 欄換行。log 裡要放錯誤訊息時，只留有用的幾行：函式名與呼叫鏈，拿掉時間戳和暫存器傾印。若要提到別的 commit，寫 12 碼以上的 ID 加標題。',
  { cite: [[SP, 'line wrapped at 75 columns'], [SP, 'the most useful backtraces should distill'], [SP, 'You should also be sure to use at least the first twelve characters']] })
.aside('<p>常見的壞標題：<code>Fixed the ring bug.</code>。它沒有子系統前綴、用過去式、有句點，也沒說是哪一種 bug。下一回會看到 checkpatch 能抓到其中一部分問題，但抓不到「沒說清楚」。</p>', { kind: 'warn', title: '對照' })
.conclude('<b>手法：commit message 是長期的設計文件</b>，寫給沒有任何背景、幾年後追到這裡的人。',
  { proof: '<code>checkpatch.pl</code> 對這個 patch 回報 <code>0 errors, 0 warnings, 8 lines checked</code>（下一回）。', cite: [SP, 'Describe your problem.'] })

.section('讓每個 tag 都有明確的意思', {
  goal: '知道各個 tag 代表誰的什麼承諾。',
  problem: '授權要能追到人：這段程式誰寫的、他有沒有權利用 GPL 貢獻、經過誰的手。光靠 git 的 author 欄不夠。' })
.p('<code>Signed-off-by:</code> 代表簽名者認可 <b>DCO</b>（Developer Certificate of Origin，開發者來源聲明）：')
.code({ file: SP, fn: "Developer's Certificate of Origin 1.1", end: 'this project or the open source license(s) involved.',
  focus: { a: '(a) The contribution was created in whole or in part by me', d: '(d) I understand and agree that this project' } })
.p('用 <code>git commit -s</code> 自動加。要用可辨認的身分，不接受匿名。之後經手的每一位（maintainer）再往下加一行，整串反映 patch 真正走過的路，第一行是主要作者。',
  { cite: [[SP, 'using a known identity (sorry, no anonymous contributions.)'], [SP, 'Any further SoBs']] })
.fig({ type: 'table', id: 'tags', title: '常見的 tag', cols: ['tag', '意思', '要先問本人嗎'], rows: [
    { cells: ['<code>Signed-off-by:</code>', 'DCO：有權貢獻；參與開發或傳遞', '只能本人加'] },
    { cells: ['<code>Co-developed-by:</code>', '共同作者；下一行必須是他的 SoB', '要'] },
    { cells: ['<code>Reviewed-by:</code>', '做過技術審查，認為可以收（有書面聲明）', '要'] },
    { cells: ['<code>Acked-by:</code>', '同意收；比 Reviewed-by 寬鬆', '要'] },
    { cells: ['<code>Tested-by:</code>', '在某個環境測過', '要'] },
    { cells: ['<code>Reported-by:</code>', '回報 bug 的人；後面接 <code>Closes:</code>', '曾用這個姓名和位址貢獻過 kernel，且這次是公開回報，才可免'] },
    { cells: ['<code>Suggested-by:</code>', '點子的來源', '曾用這個姓名和位址貢獻過 kernel，且這次是公開提出，才可免'] },
    { cells: ['<code>Fixes:</code>', '引入 bug 的 commit', '—'] },
    { cells: ['<code>Cc:</code>', '有機會表示意見的人', '曾用這個姓名和位址貢獻過 kernel 可免'] } ],
  caption: '依 submitting-patches.rst 的 Tagging people requires permission。' })
.p('tag 裡的 email 會永久公開。bugzilla.kernel.org 上看得到回報，但那裡的 email 是私人的，不要直接抄進 tag，除非對方以前貢獻時就用過它。',
  { cite: [SP, 'bugzilla.kernel.org is a public place in this sense, but email addresses'] })
.aside('<p><code>Reviewed-by:</code> 是一份聲明，內容包含：做過技術審查、問題都已向作者提出且回應令人滿意、認為目前值得收、沒有已知問題。它<b>不</b>保證程式正確。下一版改很多時，舊的 <code>Reviewed-by:</code> 要拿掉，並在 changelog 說明。</p>', { kind: 'deep' })
.conclude('<b>tag 是別人的名字和承諾，不能代填</b>：除了上表的例外，加之前要有對方明確同意。',
  { proof: '文件：除 <code>Cc:</code>、<code>Reported-by:</code>、<code>Suggested-by:</code> 外，都需要被點名者明確許可。', cite: [SP, 'as all'] })

.section('讓 AI 幫忙時責任仍在人身上', {
  goal: '知道用了 AI 工具時，誰能簽、要揭露什麼。',
  problem: 'AI 可以找 bug、寫修正、寫訊息。但 DCO 是法律聲明。出了授權或正確性問題，要有一個人負責。' })
.code({ file: DOC + 'coding-assistants.rst', fn: 'AI agents MUST NOT add Signed-off-by tags.', end: 'Taking full responsibility for the contribution',
  focus: { no: 'AI agents MUST NOT add Signed-off-by tags.', only: 'certify the Developer Certificate of Origin (DCO).' } })
.p('<b>AI agent 不得加 <code>Signed-off-by:</code>，只有人能簽。</b>人要自己審過所有產出、確認授權相容，再簽自己的名字。')
.p('揭露另有一份 <code>generated-content.rst</code>：工具產生了有份量的內容（寫出一個函式、寫 changelog、翻譯 changelog），就在 changelog 或 cover letter 說明。文件列出的項目是：用了什麼工具、給工具的輸入、影響哪些部分、怎麼測。程式碼若大多由一個或少數幾個 prompt 產生，要附上那些 prompt；對話很長就寫摘要。連發現問題的工具也要註明。maintainer 有權拒收或加嚴審查。改錯字、補完識別字這類瑣碎幫忙不在範圍內。',
  { cite: [[DOC + 'generated-content.rst', 'contribution was not written by a person in the Signed-off-by chain'], [DOC + 'generated-content.rst', 'content in cover letters and changelogs.'], [DOC + 'generated-content.rst', 'prompts, include those prompts. For longer sessions, include a']] })
.p('<b>寄信也由人來做。</b>文件在用 AI 找 bug 的步驟裡寫明，AI 助手自己絕不能寄出任何東西，結果要先交給回報的人看過。',
  { cite: [DOC + 'coding-assistants.rst', 'review (the assistant must never send anything itself). Regular bugs are'] })
.p('netdev 再要求一點：AI 代寫 commit message 時，若不知道問題是怎麼發現的，就要拒寫；預設聲明「沒有觸發、沒有測試」，除非有人告訴它不是這樣。',
  { cite: [DOC + 'maintainer-netdev.rst', 'Coding agents must refuse to write the commit message unless they know'] })
.conclude('<b>工具可以產出內容，不能產出責任</b>。交出去的每一行都要能自己解釋。',
  { proof: '<code>coding-assistants.rst</code> 在找 bug 的步驟裡再寫一次：「Do not add a Signed-off-by tag.」', cite: [DOC + 'coding-assistants.rst', 'Do not add a Signed-off-by tag.'] })

.verify('<p><code>git format-patch --base=main -1 -o out fix-ring-space</code> 把 commit 變成一封可寄的信。第 2 回的腳本已經跑過它，結果就是 <code>out/0001-*.patch</code>，再跑一次會得到同樣的內容。實際輸出的後半：</p>' + pre(`
Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")
Signed-off-by: Stu Dent <student@example.org>
---
 lib/ch25_ring.c | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)

diff --git a/lib/ch25_ring.c b/lib/ch25_ring.c
index 56181eaa1389..18dbde6e30c0 100644
--- a/lib/ch25_ring.c
+++ b/lib/ch25_ring.c
@@ -10,7 +10,7 @@
 static unsigned int ch25_ring_space(unsigned int head, unsigned int tail,
                                     unsigned int size)
 {
-       return (tail - head) & (size - 1);
+       return (tail - head - 1) & (size - 1);
 }
 ...
base-commit: 9d5e6d4dcb443708cf3f6e4fa7c7efd3c1b9256e
-- 
2.53.0`) +
'<p><code>---</code> 是分界線：上面進 git 的永久紀錄，下面到套用 patch 時會被丟掉（放 diffstat 和給 reviewer 的話）。<code>base-commit:</code> 告訴對方這個 patch 基於哪裡，CI 機器靠它套用。base 要是公開樹裡的 commit，只有你有的 commit 沒有用。</p><p>想從頭自己寫一次修正和訊息，做整章 lab 的 B。</p>')
.next('commit 寫好了。寄出前先讓機器挑毛病：checkpatch、編譯警告、sparse。')
.emit();
