'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const SP = DOC + 'submitting-patches.rst';

P.chapter({ series, n: 3 })

.recall('上回說到收件人可以從 patch 自動算出來。現在回到內容本身。練習用的 repo 由 <code>sh apps/ch25-lab/setup-repo.sh</code> 在 VM 裡建立：三個 commit，其中一個弄壞了 <code>ch25_ring_space()</code>。這個函式算環形緩衝區還能寫幾格：空的 8 格緩衝區應該回 7，滿的回 0。弄壞的版本分別回 0 和 1。')

.section('找出是哪個 commit 弄壞的', {
  goal: '手上有引入 bug 的 commit ID 和標題。',
  problem: '知道現在哪一行錯，還不知道它何時、為何變成這樣。修法可能只是還原，也可能原本的改動有它的理由。還有 <code>Fixes:</code> 需要 commit ID。' })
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
.fig({ type: 'chain', id: 'hist', items: [
    { id: 'h1', fn: 'f32c5c3956d2', file: 'add ring space helper', depth: 0, note: '有 - 1，正確' },
    { id: 'h2', fn: 'fa845bf9e880', file: 'simplify space calculation', depth: 1, note: '拿掉 - 1，壞了', cls: 'hot' },
    { id: 'h3', fn: '9d5e6d4dcb44', file: 'shorten header comment', depth: 2, note: '只改註解' },
    { id: 'h4', fn: '你的修正', depth: 3, note: 'Fixes: 指回 fa845bf9e880' } ] })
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
.p('我們的 commit 全文：')
.p(pre(`
lib: ch25_ring: fix off-by-one in ch25_ring_space()

ch25_ring_space() returns 0 for an empty ring and 1 for a full ring,
so a producer stalls on an empty ring and overwrites unread data on a
full one. One slot has to stay unused to tell the two states apart,
which is what the "- 1" removed by the commit below accounted for.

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
    { cells: ['<code>Reported-by:</code>', '回報 bug 的人；後面接 <code>Closes:</code>', '公開回報過可免'] },
    { cells: ['<code>Suggested-by:</code>', '點子的來源', '公開提過可免'] },
    { cells: ['<code>Fixes:</code>', '引入 bug 的 commit', '—'] },
    { cells: ['<code>Cc:</code>', '有機會表示意見的人', '有用該位址貢獻過可免'] } ],
  caption: '「可免」的條件較細：見 submitting-patches.rst 的 Tagging people requires permission。' })
.aside('<p><code>Reviewed-by:</code> 是一份聲明，內容包含：做過技術審查、問題都已向作者提出且回應令人滿意、認為目前值得收、沒有已知問題。它<b>不</b>保證程式正確。下一版改很多時，舊的 <code>Reviewed-by:</code> 要拿掉，並在 changelog 說明。</p>', { kind: 'deep' })
.conclude('<b>tag 是別人的名字和承諾，不能代填</b>：除了上表的例外，加之前要有對方明確同意。',
  { proof: '文件：除 <code>Cc:</code>、<code>Reported-by:</code>、<code>Suggested-by:</code> 外，都需要被點名者明確許可。', cite: [SP, 'as all'] })

.section('讓 AI 幫忙時責任仍在人身上', {
  goal: '知道用了 AI 工具時，誰能簽、要揭露什麼。',
  problem: 'AI 可以找 bug、寫修正、寫訊息。但 DCO 是法律聲明。出了授權或正確性問題，要有一個人負責。' })
.code({ file: DOC + 'coding-assistants.rst', fn: 'AI agents MUST NOT add Signed-off-by tags.', end: 'Taking full responsibility for the contribution',
  focus: { no: 'AI agents MUST NOT add Signed-off-by tags.', only: 'certify the Developer Certificate of Origin (DCO).' } })
.p('<b>AI agent 不得加 <code>Signed-off-by:</code>，只有人能簽。</b>人要自己審過所有產出、確認授權相容，再簽自己的名字。')
.p('揭露另有一份 <code>generated-content.rst</code>：工具產生了有份量的內容（寫出一個函式、寫 changelog、翻譯 changelog），就在 changelog 或 cover letter 說明用了什麼、影響哪些部分、怎麼測。連發現問題的工具也要註明。maintainer 有權拒收或加嚴審查。改錯字、補完識別字這類瑣碎幫忙不在範圍內。',
  { cite: [[DOC + 'generated-content.rst', 'contribution was not written by a person in the Signed-off-by chain'], [DOC + 'generated-content.rst', 'content in cover letters and changelogs.']] })
.p('netdev 再要求一點：AI 代寫 commit message 時，若不知道問題是怎麼發現的，就要拒寫；預設聲明「沒有觸發、沒有測試」，除非有人告訴它不是這樣。',
  { cite: [DOC + 'maintainer-netdev.rst', 'Coding agents must refuse to write the commit message unless they know'] })
.conclude('<b>工具可以產出內容，不能產出責任</b>。交出去的每一行都要能自己解釋。',
  { proof: '<code>coding-assistants.rst</code> 在找 bug 的步驟裡再寫一次：「Do not add a Signed-off-by tag.」', cite: [DOC + 'coding-assistants.rst', 'Do not add a Signed-off-by tag.'] })

.verify('<p><code>git format-patch --base=main -1 -o out</code> 把 commit 變成一封可寄的信。實際輸出的後半：</p>' + pre(`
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
'<p><code>---</code> 是分界線：上面進 git 的永久紀錄，下面到套用 patch 時會被丟掉（放 diffstat 和給 reviewer 的話）。<code>base-commit:</code> 告訴對方這個 patch 基於哪裡，CI 機器靠它套用。base 要是公開樹裡的 commit，只有你有的 commit 沒有用。</p>')
.next('commit 寫好了。寄出前先讓機器挑毛病：checkpatch、編譯警告、sparse。')
.emit();
