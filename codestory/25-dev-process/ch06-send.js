'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const SP = DOC + 'submitting-patches.rst';
const ND = DOC + 'maintainer-netdev.rst';

P.chapter({ series, n: 6 })

.recall('上回有了通過的測試。手上是一個通過 checkpatch 的 patch 檔。剩下的是寄出去，以及寄出之後的事。<b>本回所有寄信指令都帶 <code>--dry-run</code>。練習時不要對公開的 list 寄任何東西。</b>')

.section('讓信裡的 patch 一個字元都不變', {
  goal: '用對工具寄，並能在寄之前自己收下來套一次。',
  problem: 'maintainer 要把你的信直接餵給 <code>git am</code>。郵件軟體很愛幫忙：把 tab 換成空格、自動換行、轉成 HTML。任何一項都讓 patch 套不上。' })
.code({ file: DOC + 'email-clients.rst', fn: "Don't send patches with ``format=flowed``.", end: 'Emailed patches should be in ASCII or UTF-8 encoding only.',
  focus: { f: 'format=flowed', w: 'automatic word wrapping' } })
.p('結論是用 <code>git send-email</code>：它直接讀 <code>format-patch</code> 的檔案寄出。patch 放在信的本文裡，不是附件。投稿指南明講「No MIME, no links, no compression, no attachments」，因為 reviewer 要能引用任一行回覆。',
  { cite: [[SP, 'No MIME, no links, no compression, no attachments.'], [DOC + 'email-clients.rst', 'These days most developers use ``git send-email``']] })
.p('文件建議第一次先寄給自己，把收到的原始信存檔，用 <code>git am</code> 套套看。不寄信也能先做一半：拿 patch 檔在乾淨的分支上套。')
.p(pre(`
$ git worktree add -b maint ../ch25-maint main
$ cd ../ch25-maint
$ git -c user.name="Max Maintainer" -c user.email=max@example.org \\
      am -s ../ch25-lab/v2out/v2-0001-*.patch
Applying: lib: ch25_ring: fix off-by-one in ch25_ring_space()`))
.p('這就是 maintainer 端做的事。<code>-s</code> 加上他的 <code>Signed-off-by:</code>。套完的 commit，<code>Author</code> 仍是你，<code>Commit</code> 是他；<code>---</code> 以下的版本紀錄和 range-diff 都不見了。')
.fig({ type: 'struct', id: 'am', name: 'git log -1 --format=fuller（套用後）', fields: [
    { id: 'am-a', name: 'Author', val: 'Stu Dent', note: '寫的人，不變' },
    { id: 'am-c', name: 'Commit', val: 'Max Maintainer', note: '收的人', cls: 'hot' },
    { id: 'am-s1', name: 'Signed-off-by', val: 'Stu Dent' },
    { id: 'am-s2', name: 'Signed-off-by', val: 'Max Maintainer', note: 'am -s 加的', cls: 'hot' } ] })
.aside('<p>範例裡的訊息和路徑是練習 repo 的。實際寄自己時還要設定 SMTP（<code>sendemail.smtpServer</code> 等），本章沒有做，<b>未確認</b>你的郵件服務是否會改寫內容。文件提到 Gmail <b>網頁版</b>會把 tab 換成空格，不能拿來寄 patch。</p>', { kind: 'note' })
.conclude('<b>手法：寄出前走一次接收端的流程</b>。',
  { proof: '<code>git am -s</code> 成功，<code>git log --format=fuller</code> 顯示 <code>Author: Stu Dent</code>、<code>Commit: Max Maintainer</code>。', cite: [DOC + 'email-clients.rst', 'It\'s a good idea to send a patch to yourself'] })

.section('讓練習不會寄給不該收的人', {
  goal: '寄之前看得到完整收件人，並能控制它。',
  problem: '你打算只寄給自己試試，<code>--to</code> 只填自己的位址。信裡有 <code>Reviewed-by:</code> 和 <code>Cc: stable@vger.kernel.org</code>。' })
.p('在 patch 裡加一行 <code>Cc: stable@vger.kernel.org</code>，用 <code>--dry-run</code> 看它打算寄給誰：')
.p(pre(`
$ git send-email --dry-run --to=student@example.org --confirm=never \\
      --smtp-server=/bin/false stable-demo.patch
(body) Adding cc: stable@vger.kernel.org from line 'Cc: stable@vger.kernel.org'
(body) Adding cc: Rita Reviewer <rita@example.org> from line 'Reviewed-by: Rita Reviewer <rita@example.org>'
...
Sendmail: /bin/false -i student@example.org stable@vger.kernel.org rita@example.org
Result: OK`))
.p('<code>git send-email</code> 預設把信裡各種 tag 的位址加進收件人。拿掉 <code>--dry-run</code>，這封練習信就會寄到 stable 的公開 list。加 <code>--suppress-cc=all</code>：')
.p(pre(`
$ git send-email --dry-run ... --suppress-cc=all stable-demo.patch
Sendmail: /bin/false -i student@example.org
To: student@example.org`))
.p('正式寄的時候，這個自動加人通常是你要的。但 <code>stable@</code> 那一行的本意是 commit 裡的標記；不公開的安全修正要寫 <code>stable@kernel.org</code>，理由就在這裡。<code>--smtp-server=/bin/false</code> 是練習時的第二道保險：就算忘了 <code>--dry-run</code>，「寄信程式」也只會失敗。',
  { cite: [[DOC + 'stable-kernel-rules.rst', 'it reduces the chance of accidentally exposing the fix to the public'], [DOC + 'security-bugs.rst', 'git send-email --suppress-cc=all', 360]] })
.aside('<p>保險二在本章只搭配 <code>--dry-run</code> 跑過。拿掉 <code>--dry-run</code> 的行為<b>未確認</b>，所以不要靠它，靠 <code>--dry-run</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：對外的動作一律先 dry-run，逐行看收件人</b>。',
  { proof: '沒有 <code>--suppress-cc=all</code>：3 個收件位址；加了之後：只有 <code>student@example.org</code>。' })

.section('讓一串 patch 被當成一組來看', {
  goal: '做出有 cover letter、串在一起的 series。',
  problem: '修正和測試是兩個 commit。兩封獨立的信在每天幾百封的 list 上會分開，reviewer 不知道它們有關。' })
.p('<code>git format-patch --cover-letter</code> 多做一封 <code>0/N</code> 的信，寫整組的目的。內容是空白樣板，要自己填：')
.p(pre(`
Subject: [PATCH 0/2] *** SUBJECT HERE ***

*** BLURB HERE ***

Stu Dent (2):
  lib: ch25_ring: fix off-by-one in ch25_ring_space()
  lib: ch25_ring: test a ring with one free slot
...
base-commit: 9d5e6d4dcb443708cf3f6e4fa7c7efd3c1b9256e`))
.p('忘了填就寄，<code>send-email</code> 會拒絕：<code>has the template subject \'*** SUBJECT HERE ***\'. Pass --force if you really want to send.</code> 填好後的 dry-run 顯示串接方式：')
.p(pre(`
Subject: [PATCH 0/2] lib: ch25_ring: fix ring space and test it
Message-ID: <...-1-student@example.org>
Subject: [PATCH 1/2] lib: ch25_ring: fix off-by-one in ch25_ring_space()
In-Reply-To: <...-1-student@example.org>
Subject: [PATCH 2/2] lib: ch25_ring: test a ring with one free slot
In-Reply-To: <...-1-student@example.org>`))
.fig({ type: 'flow', id: 'thread', title: '郵件串的形狀', nodes: [
    { id: 'm0', label: '0/2 cover letter', sub: '為什麼', kind: 'note', col: 1, row: 1 },
    { id: 'm1', label: '1/2 fix', sub: 'In-Reply-To 0/2', kind: 'mem', col: 2, row: 1 },
    { id: 'm2', label: '2/2 test', sub: 'In-Reply-To 0/2', kind: 'mem', col: 2, row: 2 } ],
  edges: [ { from: 'm0', to: 'm1', kind: 'data' }, { from: 'm0', to: 'm2', kind: 'data', route: 'vh' } ],
  caption: '兩封 patch 都直接回覆 cover letter，不是一封接一封。' })
.p('單一 patch 不需要 cover letter；補充說明寫在 <code>---</code> 下面。針對特定樹寄送時用 <code>--subject-prefix=\'PATCH net\'</code> 之類改標題前綴。', { cite: [ND, "git format-patch --subject-prefix='PATCH net-next' start..finish"] })
.conclude('<b>手法：一組相依的改動用同一個 thread 送</b>，cover letter 寫整體理由。',
  { proof: 'dry-run 裡 1/2 和 2/2 的 <code>In-Reply-To</code> 都是 0/2 的 <code>Message-ID</code>。', cite: [SP, 'Include PATCH in the subject'] })

.section('讓回覆看得懂，而且不催過頭', {
  goal: '知道怎麼回審查意見，以及等多久。',
  problem: 'reviewer 回信說某一行有問題。你在整封信最上面寫一大段回答，讀的人得自己對照你在回哪一句。過了兩天沒有下文，你想再寄一次。' })
.p('回覆用 <b>interleaved</b>（穿插）：只引用相關的幾行，在下面直接回。不要 top-posting（回答寫在引文上面）。')
.p(pre(`
> +       return (tail - head - 1) & (size - 1);

Could you also cover the case with exactly one free slot?

Good point. I will add ch25_ring_one_left() in v2.`))
.p('<code>&gt;</code> 是引用你的 patch，接著是 reviewer 的話，再接你的回答。每個意見都要回：不改就說明理由。Andrew Morton 的建議：沒有導致程式修改的意見，應該導致一段註解，讓下一個讀的人不用再問。',
  { cite: [[SP, 'Use trimmed interleaved replies in email discussions'], [DOC + '6.Followthrough.rst', 'Andrew Morton has suggested that every review comment which does not result']] })
.fig({ type: 'table', id: 'wait', title: '等多久（子系統可能另有規定）', cols: ['情況', '作法', '出處'], rows: [
    { cells: ['沒人回', '至少等一週再 resend 或詢問', 'submitting-patches.rst'] },
    { cells: ['原封不動重寄', '標題加 <code>RESEND</code>；有改過就不能加', 'submitting-patches.rst'] },
    { cells: ['netdev 寄新版', '兩次寄送至少隔 24 小時', 'maintainer-netdev.rst'] },
    { cells: ['想問進度', '不要只寄 ping；寫出你理解的現況請對方確認', 'maintainer-netdev.rst'] } ] })
.conclude('<b>手法：讓對方花最少力氣就能接著上次的討論</b>。',
  { proof: 'netdev tl;dr：「don\'t repost your patches within one 24h period」。', cite: [ND, "don't repost your patches within one 24h period"] })

.section('讓第二版一眼看出改了什麼', {
  goal: '做出帶 changelog、range-diff 和已收到 tag 的 v2。',
  problem: 'reviewer 一週前看過 v1，細節忘了。他只想知道：我提的事你做了沒，其他地方有沒有偷偷變動。' })
.p('amend 原本的 commit，把收到的 <code>Reviewed-by:</code> 加進去（改動很大時則要拿掉舊的），然後：')
.p(pre(`
$ git branch v1            # amend 前先留一份
$ git format-patch -v2 --range-diff=main..v1 --base=main -1 -o v2out`))
.p('手動在 <code>---</code> 下面寫 changelog：')
.p(pre(`
Reviewed-by: Rita Reviewer <rita@example.org>
Signed-off-by: Stu Dent <student@example.org>
---
v2:
 - add a test case for one free slot (Rita)
 - add Rita's Reviewed-by

v1: https://lore.kernel.org/r/<v1 的 Message-ID>

 lib/ch25_ring.c | 8 +++++++-
 ...
Range-diff against v1:
1:  780f0e97620d ! 1:  6553c83f1723 lib: ch25_ring: fix off-by-one in ch25_ring_space()
    @@ Commit message
    -    Restore it.
    +    Restore it, and add a test case for a ring with one free slot.`))
.p('range-diff 比的是「兩版 patch 之間的差」。<code>!</code> 表示同一個 commit 的內容有變。版本紀錄放在 <code>---</code> 下面，不進永久歷史；但 reviewer 問過的問題，答案應該寫<b>進</b> commit message。新版開一個新的 thread，不要回覆在舊的底下。series 要整組重寄，不要只寄改過的。',
  { cite: [[SP, 'Please put this information **after** the ``---``'], [ND, 'The new version of patches should be posted as a separate thread'], [ND, 'Please always resend the entire patch series']] })
.aside('<p><b>b4</b> 把這些步驟包起來：<code>b4 prep</code> 管 series 分支和 cover letter，<code>b4 send</code> 寄送，版本號和 changelog 有欄位可填。本章只試了離線部分（在沒有網路的 namespace 裡）：<code>b4 prep -n ringfix -f main</code> 建出 <code>b4/ringfix</code> 分支和一個放 cover letter 的 commit；<code>b4 send -o 目錄 --no-sign</code> 只把信寫成 <code>.eml</code> 檔。注意它從 trailer 自動填 <code>To:</code>，在這個練習 repo 裡沒有 maintainer。不加 <code>--no-sign</code> 會因為沒有簽章金鑰而停下。抓別人的 series、收集 tag 需要連 lore，<b>未確認</b>。</p>', { kind: 'deep' })
.conclude('<b>手法：每一版附上和前一版的差異說明</b>，審查者不必重看全部。',
  { proof: '實際輸出的標題是 <code>[PATCH v2]</code>，信尾有 <code>Range-diff against v1:</code>。', cite: [SP, 'add a ``patch changelog``'] })

.section('知道收下之後還沒結束', {
  goal: '能把一個 bug fix 從本機到 stable 的每一站講出來。',
  problem: '收到「Applied, thanks」。接下來它在哪裡？你還要做什麼？' })
.fig({ type: 'chain', id: 'life', title: '一個 bug fix 的全程', items: [
    { id: 'l1', fn: '本機 commit', depth: 0, note: 'Fixes: + 你的 Signed-off-by:' },
    { id: 'l2', fn: 'mailing list', depth: 1, note: '收到 Reviewed-by: / Tested-by:' },
    { id: 'l3', fn: 'maintainer 的樹', depth: 2, note: '他的 Signed-off-by:' },
    { id: 'l4', fn: 'linux-next', depth: 3, note: '整合測試' },
    { id: 'l5', fn: 'mainline', depth: 4, note: 'merge window 或 rc 期間' },
    { id: 'l6', fn: 'stable X.Y.Z', depth: 5, note: '有 Cc: stable 且符合規則；review 期 48 小時' } ],
  })
.p('進樹之後可能有新的人看到而提意見，仍要回。最嚴重的是 <b>regression</b>：kernel 的第一條規則是不造成 regression。修不掉的話，你的 patch 會在穩定期被移掉。netdev 的歷史不改寫：patch 一旦套用又被發現有問題，寄一個在上面的修正，不是換掉原本那個。',
  { cite: [['Documentation/process/handling-regressions.rst', "We don't cause regressions"], [DOC + '6.Followthrough.rst', 'will almost certainly be removed during the stabilization period'], [ND, 'Please send incremental versions on top of what has been merged']] })
.p('新手的下一步：不要從拼字和排版 patch 開始累積數量，社群越來越不歡迎。文件引 Andrew Morton 的建議：讓 kernel 在你手邊的每台機器上都跑得好，遇到問題就追。替別人的 patch 做審查和測試，也是正式的參與。',
  { cite: [DOC + '2.Process.rst', 'The #1 project for all kernel beginners'] })
.conclude('<b>手法：把「合併」當成維護的開始</b>。',
  { proof: 'stable 規則：review committee 有 48 小時 ACK 或 NAK。', cite: [DOC + 'stable-kernel-rules.rst', 'The review committee has 48 hours in which to ACK or NAK the patch.'] })

.verify('<p>本回用 dry-run 和本機 <code>git am</code> 走完寄與收。三個檢查點：</p>' + pre(`
收件人     --suppress-cc=all 之後只剩 To: student@example.org
串接       1/2、2/2 的 In-Reply-To 指向 0/2
接收端     git am -s 套用成功，Signed-off-by 有作者和 maintainer 兩行`) +
'<p><b>沒有寄出任何信。</b>第一次真的寄時，先只寄給自己，存下原始信用 <code>git am</code> 套過，再寄給 <code>get_maintainer.pl</code> 的名單。</p>')
.emit();
