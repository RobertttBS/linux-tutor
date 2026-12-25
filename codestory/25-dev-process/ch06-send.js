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
.p('文件建議第一次先寄給自己，把收到的原始信存檔，用 <code>git am</code> 套套看。不寄信也能先做一半：拿 patch 檔在乾淨的分支上套。這裡用上一回在 <code>~/ch25-lab</code> 產生的第一版 <code>out/0001-*.patch</code>（還沒有的話，照 6.4 時間軸的第 1 步做）。')
.p(pre(`
$ git worktree add -b maint ../ch25-maint main
$ cd ../ch25-maint
$ git -c user.name="Max Maintainer" -c user.email=max@example.org \\
      am -s ../ch25-lab/out/0001-*.patch
Applying: lib: ch25_ring: fix off-by-one in ch25_ring_space()`))
.p('這就是 maintainer 端做的事。<code>-s</code> 加上他的 <code>Signed-off-by:</code>。套完的 commit，<code>Author</code> 仍是你，<code>Commit</code> 是他；信裡 <code>---</code> 以下的內容不進 commit。套完用 <code>git worktree remove ../ch25-maint &amp;&amp; git branch -D maint</code> 收掉（在 <code>~/ch25-lab</code> 執行）。')
.aside('<p>實際寄自己時還要設定 SMTP（<code>sendemail.smtpServer</code> 等），本章沒有做，<b>未確認</b>你的郵件服務是否會改寫內容。文件提到 Gmail <b>網頁版</b>會把 tab 換成空格，不能拿來寄 patch。</p>', { kind: 'note' })
.conclude('<b>手法：寄出前走一次接收端的流程</b>。',
  { proof: '<code>git am -s</code> 成功，<code>git log --format=fuller</code> 顯示 <code>Author: Stu Dent</code>、<code>Commit: Max Maintainer</code>。', cite: [DOC + 'email-clients.rst', 'It\'s a good idea to send a patch to yourself'] })

.section('讓練習不會寄給不該收的人', {
  goal: '寄之前看得到完整收件人，並能控制它。',
  problem: '你打算只寄給自己試試，<code>--to</code> 只填自己的位址。信裡有 <code>Reviewed-by:</code> 和 <code>Cc: stable@vger.kernel.org</code>。' })
.p('複製一份 patch 叫 <code>stable-demo.patch</code>，在簽名區加上 <code>Reviewed-by:</code> 和 <code>Cc: stable@vger.kernel.org</code> 兩行，用 <code>--dry-run</code> 看它打算寄給誰：')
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
.p('正式的收件人從 <code>get_maintainer.pl</code> 來。在原始碼樹根目錄跑，<code>--norolestats</code> 讓輸出只有位址：')
.p(pre(`
$ (cd $K && ./scripts/get_maintainer.pl --nogit --nogit-fallback --norolestats ~/ch25-lab/out/0001-*.patch)
fatal: ambiguous argument 'fa845bf9e880': unknown revision or path not in the working tree.
...
Andrew Morton <akpm@linux-foundation.org>
linux-kernel@vger.kernel.org`))
.p('<code>fatal:</code> 是因為原始碼樹裡沒有練習 repo 的 commit，名單照樣印出。把人填 <code>--to</code>，list 填 <code>--cc</code>。仍然只 dry-run：這個練習 patch 改的檔案不在 kernel 裡，<b>不能真的寄</b>。')
.p(pre(`
$ git send-email --dry-run --confirm=never --suppress-cc=all --smtp-server=/bin/false \\
      --to='Andrew Morton <akpm@linux-foundation.org>' \\
      --cc=linux-kernel@vger.kernel.org out/0001-*.patch`))
.conclude('<b>手法：對外的動作一律先 dry-run，逐行看收件人</b>。',
  { proof: '沒有 <code>--suppress-cc=all</code>：3 個收件位址；加了之後：只有 <code>student@example.org</code>。' })

.section('讓回覆看得懂，而且不催過頭', {
  goal: '知道怎麼回審查意見，以及等多久。',
  problem: 'reviewer 回信說某一行有問題。你在整封信最上面寫一大段回答，讀的人得自己對照你在回哪一句。過了兩天沒有下文，你想再寄一次。' })
.p('回覆用 <b>interleaved</b>（穿插）：只引用相關的幾行，在下面直接回。不要 top-posting（回答寫在引文上面）。')
.p(pre(`
> +       return (tail - head - 1) & (size - 1);

Could you also cover the case with exactly one free slot?

Good point. I will add a test for it in v2.`))
.p('回信用<b>純文字</b>，不要用 HTML。文件對 patch 和其他信都這樣建議。寄新版時，把提過意見的人加進 Cc，他才知道有新版。',
  { cite: [[DOC + 'email-clients.rst', "It's also strongly recommended that you use plain text in your email body,"], [SP, 'Notify people that commented on your patch about new versions by adding them to']] })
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
  goal: '照順序做出 v2：帶 changelog、range-diff 和已收到的 tag。',
  problem: 'Rita 回信：patch 1 可以收（<code>Reviewed-by:</code>），但請補一個「只剩一格」的 test。reviewer 一週後再看，只想知道：我提的事你做了沒，其他地方有沒有偷偷變動。' })
.p('整條時間軸是 <b>commit、amend、再 commit、format-patch、整組寄</b>。以下在 <code>tools/vm.sh bash</code> 裡從教材根目錄照順序跑。練習 repo 已存在就先刪掉。')
.p('<b>1. v1：commit 並產生 patch。</b>')
.p(pre(`
R=$PWD; K=/Volumes/LinuxSrc/linux
sh apps/ch25-lab/setup-repo.sh
cd ~/ch25-lab
git checkout -b ringfix main
sed -i 's/(tail - head) & (size - 1)/(tail - head - 1) \\& (size - 1)/' lib/ch25_ring.c
git commit -a -s                  # 貼上第三回那份訊息，先不含 Signed-off-by
git format-patch --base=main -1 -o out`))
.p('<b>2. 收到審查後：amend 第一個 commit，把 tag 加進去。</b>先用分支 <code>v1</code> 記住舊版。改動很大時則不要沿用舊的 tag。')
.p(pre(`
git branch v1
git commit --amend --no-edit --trailer 'Reviewed-by: Rita Reviewer <rita@example.org>'`))
.p('<b>3. 新增測試，做成第二個 commit。</b>')
.p(pre(`
sed -i '/^static struct kunit_case ch25_ring_cases/i\\
static void ch25_ring_one_left(struct kunit *test)\\
{\\
	KUNIT_EXPECT_EQ(test, ch25_ring_space(6, 0, 8), 1u);\\
}\\

/KUNIT_CASE(ch25_ring_wrapped),/a\\
	KUNIT_CASE(ch25_ring_one_left),' lib/ch25_ring.c
git commit -a -s -m 'lib: ch25_ring: test a ring with one free slot' \\
    -m 'The existing cases cover an empty, a full and a wrapped ring, but not
the last free slot, where an off-by-one shows up first. Add it.'`))
.p('在 <code>B3</code> 上把改完的檔案編成 module 載入，4 個 case 都過：<code>pass:4 fail:0 skip:0 total:4</code>。')
.p('<b>4. 產生 v2。</b>兩個 patch，所以用 <code>main..HEAD</code> 加 cover letter。range-diff 和整組的 changelog 放在 cover letter。')
.p(pre(`
git format-patch -v2 --cover-letter --range-diff=main..v1 --base=main -o v2out main..HEAD
vi v2out/v2-0000-cover-letter.patch    # 填標題、說明、Changes in v2`))
.p('填好的 cover letter（節錄）：')
.p(pre(`
Subject: [PATCH v2 0/2] lib: ch25_ring: fix ring space and test it

Patch 1 fixes an off-by-one in ch25_ring_space(). Patch 2 adds a test
for the last free slot.

Changes in v2:
 - new patch 2: test a ring with one free slot (Rita)
 - patch 1: add Rita's Reviewed-by

v1: https://lore.kernel.org/r/<v1 的 Message-ID>
...
Range-diff against v1:
1:  0d3b7c0a8a14 ! 1:  28e0b1f3d229 lib: ch25_ring: fix off-by-one in ch25_ring_space()
    @@ Commit message
         Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")
         Signed-off-by: Stu Dent <student@example.org>
    +    Reviewed-by: Rita Reviewer <rita@example.org>
...
-:  ------------ > 2:  575fd9acd4c6 lib: ch25_ring: test a ring with one free slot`))
.p('<code>!</code> 表示同一個 commit 的內容有變，<code>&gt;</code> 表示新增的 commit。你的 commit ID 會不同。版本紀錄不進永久歷史；reviewer 問過的問題，答案應該寫<b>進</b> commit message。只有一個 patch 時不用 cover letter，changelog 寫在那封 patch 的 <code>---</code> 下面。checkpatch 只跑 <code>v2-000[12]-*.patch</code>（兩個都 0 warning）；cover letter 不是 patch，拿它跑會得到一串誤報。',
  { cite: [[SP, 'add a ``patch changelog``'], [SP, 'Please put this information **after** the ``---``']] })
.aside('<p><b>b4</b> 把管 series 分支、cover letter、版本號和寄送包成 <code>b4 prep</code> 和 <code>b4 send</code>。本章只試了離線部分（<code>b4 send -o 目錄 --no-sign</code> 只寫 <code>.eml</code>）。需要連 lore 的功能<b>未確認</b>。</p>', { kind: 'deep' })
.conclude('<b>手法：每一版附上和前一版的差異說明</b>，審查者不必重看全部。',
  { proof: '實際輸出是 <code>[PATCH v2 0/2]</code>，cover letter 尾端有 <code>Range-diff against v1:</code>。', cite: [SP, 'add a ``patch changelog``'] })

.section('讓一串 patch 被當成一組來看', {
  goal: '把整組 v2 送出（dry-run），看懂串接關係。',
  problem: '修正和測試是兩封信。兩封獨立的信在每天幾百封的 list 上會分開，reviewer 不知道它們有關。也不能只寄改過的那一封。' })
.p('<b>5. 整組寄。</b>cover letter 是 <code>0/2</code>，兩個 patch 跟著它。Rita 提過意見，加進 Cc。')
.p(pre(`
git send-email --dry-run --confirm=never --suppress-cc=all --smtp-server=/bin/false \\
    --to='Andrew Morton <akpm@linux-foundation.org>' \\
    --cc=linux-kernel@vger.kernel.org \\
    --cc='Rita Reviewer <rita@example.org>' v2out/*.patch`))
.p('實際輸出（節錄，Message-ID 簡寫）：')
.p(pre(`
Sendmail: /bin/false -i akpm@linux-foundation.org linux-kernel@vger.kernel.org rita@example.org
Subject: [PATCH v2 0/2] lib: ch25_ring: fix ring space and test it
Message-ID: <...-1-student@example.org>
Subject: [PATCH v2 1/2] lib: ch25_ring: fix off-by-one in ch25_ring_space()
In-Reply-To: <...-1-student@example.org>
Subject: [PATCH v2 2/2] lib: ch25_ring: test a ring with one free slot
In-Reply-To: <...-1-student@example.org>`))
.fig({ type: 'chain', id: 'thread', title: '郵件串的形狀', items: [
    { id: 'm0', fn: '0/2 cover letter', depth: 0, note: '為什麼' },
    { id: 'm1', fn: '1/2 fix', depth: 1, note: '回覆 0/2' },
    { id: 'm2', fn: '2/2 test', depth: 1, note: '回覆 0/2' } ] })
.p('兩封 patch 都直接回覆 cover letter，不是一封接一封。新版開一個新的 thread，不要回覆在舊的底下。忘了填 cover letter 樣板就寄，<code>send-email</code> 會拒絕：<code>has the template subject \'*** SUBJECT HERE ***\'. Pass --force if you really want to send.</code> 針對特定樹寄送時用 <code>--subject-prefix=\'PATCH net\'</code> 之類改標題前綴。',
  { cite: [[ND, 'The new version of patches should be posted as a separate thread'], [ND, 'Please always resend the entire patch series'], [ND, "git format-patch --subject-prefix='PATCH net-next' start..finish"]] })
.conclude('<b>手法：一組相依的改動用同一個 thread 送</b>，cover letter 寫整體理由。',
  { proof: 'dry-run 裡 1/2 和 2/2 的 <code>In-Reply-To</code> 都是 0/2 的 <code>Message-ID</code>。', cite: [SP, 'Include PATCH in the subject'] })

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
'<p><b>沒有寄出任何信。</b>第一次真的寄時，先只寄給自己（<code>--to</code> 填自己，並加 <code>--suppress-cc=all</code>，否則信裡 tag 的人也會收到），存下原始信用 <code>git am</code> 套過，再寄給 <code>get_maintainer.pl</code> 的名單。</p>')
.emit();
