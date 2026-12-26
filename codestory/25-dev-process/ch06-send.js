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
.p('文件建議第一次先寄給自己，把收到的原始信存檔，用 <code>git am</code> 套套看。不寄信也能先做一半：拿 patch 檔在乾淨的分支上套。這裡用第 2 回建好的第一版 <code>out/0001-*.patch</code>。本回的指令除非另外說明，都在 VM 的 <code>~/ch25-lab</code> 裡跑。')
.p(pre(`
$ git worktree add -b maint ../ch25-maint main
$ cd ../ch25-maint
$ git -c user.name="Max Maintainer" -c user.email=max@example.org \\
      am -s ../ch25-lab/out/0001-*.patch
Applying: lib: ch25_ring: fix off-by-one in ch25_ring_space()`))
.p('這就是 maintainer 端做的事。<code>-s</code> 加上他的 <code>Signed-off-by:</code>。套完的 commit，<code>Author</code> 仍是你，<code>Commit</code> 是他；信裡 <code>---</code> 以下的內容不進 commit。套完用 <code>git worktree remove ../ch25-maint &amp;&amp; git branch -D maint</code> 收掉（在 <code>~/ch25-lab</code> 執行）。')
.p('信裡的三段，下場不同。先看中間那段附註。')
.fig({ type: 'tree', id: 'cut', title: '--- 以下的附註不會進 commit',
  alt: '信由上到下是標題和說明、三條短線以下的附註、diff。標題和說明進 commit 訊息，diff 變成檔案的改動，附註被 git am 丟掉。maintainer 的 Signed-off-by 加在 commit 訊息最後',
  width: 390, height: 292, legend: '右邊相連的兩格合起來是 commit 訊息。附註包含 diffstat 和版本差異說明。高度不按比例。',
  items: {
    h: { shape: 'text', x: 12, y: 18, label: '你寄的信', size: 14, anchor: 'start' },
    h2: { shape: 'text', x: 216, y: 18, label: 'maintainer 的 commit', size: 14, anchor: 'start' },
    m: { shape: 'box', x: 94, y: 70, w: 168, h: 64, label: '標題、說明', sub: '你的 Signed-off-by:', tone: 'accent' },
    n: { shape: 'box', x: 94, y: 158, w: 168, h: 64, label: '--- 以下的附註', sub: 'git am 丟掉', tone: 'mute' },
    d: { shape: 'box', x: 94, y: 246, w: 168, h: 64, label: 'diff', tone: 'accent' },
    c1: { shape: 'box', x: 298, y: 70, w: 168, h: 64, label: '標題、說明', sub: '你的 Signed-off-by:', tone: 'ok' },
    c2: { shape: 'box', x: 298, y: 134, w: 168, h: 64, label: '他的簽名', sub: 'git am -s 加的', tone: 'ok' },
    c3: { shape: 'box', x: 298, y: 246, w: 168, h: 64, label: '檔案的改動', tone: 'ok' } },
  edges: { a: { from: 'm', to: 'c1' }, b: { from: 'd', to: 'c3' } }, hot: ['n'] })
.p('所以只給 reviewer 看的話寫在 <code>---</code> 下面，以後的人也要知道的理由寫在上面的說明裡。')
.aside('<p>實際寄自己時還要設定 SMTP（<code>sendemail.smtpServer</code> 等），本章沒有做，<b>未確認</b>你的郵件服務是否會改寫內容。文件提到 Gmail <b>網頁版</b>會把 tab 換成空格，不能拿來寄 patch。</p>', { kind: 'note' })
.conclude('<b>手法：寄出前走一次接收端的流程</b>。',
  { proof: '<code>git am -s</code> 成功，<code>git log --format=fuller</code> 顯示 <code>Author: Stu Dent</code>、<code>Commit: Max Maintainer</code>。', cite: [DOC + 'email-clients.rst', 'It\'s a good idea to send a patch to yourself'] })

.section('讓練習不會寄給不該收的人', {
  goal: '寄之前看得到完整收件人，並能控制它。',
  problem: '你打算只寄給自己試試，<code>--to</code> 只填自己的位址。信裡有 <code>Reviewed-by:</code> 和 <code>Cc: stable@vger.kernel.org</code>。' })
.p('<code>git send-email</code> 在 <code>git-email</code> 套件裡，<code>tools/vm-create.sh</code> 已經裝好。複製一份 patch 叫 <code>stable-demo.patch</code>，用 <code>git interpret-trailers</code> 在簽名區加上這兩行，再用 <code>--dry-run</code> 看它打算寄給誰：')
.p(pre(`
$ git interpret-trailers --trailer 'Reviewed-by: Rita Reviewer <rita@example.org>' \\
      --trailer 'Cc: stable@vger.kernel.org' out/0001-*.patch > stable-demo.patch
$ git send-email --dry-run --to=student@example.org --confirm=never \\
      --smtp-server=/bin/false stable-demo.patch
(body) Adding cc: Rita Reviewer <rita@example.org> from line 'Reviewed-by: Rita Reviewer <rita@example.org>'
(body) Adding cc: stable@vger.kernel.org from line 'Cc: stable@vger.kernel.org'
...
Sendmail: /bin/false -i student@example.org rita@example.org stable@vger.kernel.org
Result: OK`))
.p('<code>git send-email</code> 預設把信裡各種 tag 的位址加進收件人。拿掉 <code>--dry-run</code>，這封練習信就會寄到 stable 的公開 list。加 <code>--suppress-cc=all</code>：')
.p(pre(`
$ git send-email --dry-run ... --suppress-cc=all stable-demo.patch
Sendmail: /bin/false -i student@example.org
To: student@example.org`))
.p('正式寄的時候，這個自動加人通常是你要的。但 <code>stable@</code> 那一行的本意是 commit 裡的標記；不公開的安全修正要寫 <code>stable@kernel.org</code>，理由就在這裡。<code>--smtp-server=/bin/false</code> 是練習時的第二道保險：就算忘了 <code>--dry-run</code>，「寄信程式」也只會失敗。',
  { cite: [[DOC + 'stable-kernel-rules.rst', 'it reduces the chance of accidentally exposing the fix to the public'], [DOC + 'security-bugs.rst', 'git send-email --suppress-cc=all', 360]] })
.aside('<p>保險二在本章只搭配 <code>--dry-run</code> 跑過。拿掉 <code>--dry-run</code> 的行為<b>未確認</b>，所以不要靠它，靠 <code>--dry-run</code>。</p>', { kind: 'deep' })
.p('正式的收件人從 <code>get_maintainer.pl</code> 來。要在原始碼樹根目錄跑，所以先 <code>cd</code>（<code>K=/Volumes/LinuxSrc/linux</code>）。<code>--norolestats</code> 讓輸出只有位址：')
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
> > +       return (tail - head - 1) & (size - 1);
>
> Could you also cover the case with exactly one free slot?

Good point. I will add a test for it in v2.`))
.p('回信用<b>純文字</b>，不要用 HTML。文件對 patch 和其他信都這樣建議。寄新版時，把提過意見的人加進 Cc，他才知道有新版。',
  { cite: [[DOC + 'email-clients.rst', "It's also strongly recommended that you use plain text in your email body,"], [SP, 'Notify people that commented on your patch about new versions by adding them to']] })
.p('<code>&gt; &gt;</code> 是你的 patch，<code>&gt;</code> 是 reviewer 的話，沒有 <code>&gt;</code> 的是你的回答。每個意見都要回：不改就說明理由。Andrew Morton 的建議：沒有導致程式修改的意見，應該導致一段註解，讓下一個讀的人不用再問。',
  { cite: [[SP, 'Use trimmed interleaved replies in email discussions'], [DOC + '6.Followthrough.rst', 'Andrew Morton has suggested that every review comment which does not result']] })
.fig({ type: 'table', id: 'wait', title: '等多久（子系統可能另有規定）', cols: ['情況', '作法', '出處'], rows: [
    { cells: ['沒人回', '至少等一週再重送或詢問；merge window 期間可能更久', 'submitting-patches.rst'] },
    { cells: ['原封不動重寄', '過了兩週左右，標題加 <code>RESEND</code>；有改過就不能加', 'submitting-patches.rst'] },
    { cells: ['netdev 寄新版', '兩次寄送至少隔 24 小時', 'maintainer-netdev.rst'] },
    { cells: ['想問進度', '不要只寄 ping；寫出你理解的現況請對方確認', 'maintainer-netdev.rst'] } ] })
.conclude('<b>手法：讓對方花最少力氣就能接著上次的討論</b>。',
  { proof: 'netdev tl;dr：「don\'t repost your patches within one 24h period」。', cite: [ND, "don't repost your patches within one 24h period"] })

.section('讓第二版一眼看出改了什麼', {
  goal: '照順序做出 v2：帶 changelog、range-diff 和已收到的 tag。',
  problem: 'Rita 回信：patch 1 可以收（<code>Reviewed-by:</code>），但請補一個「只剩一格」的 test。reviewer 一週後再看，只想知道：我提的事你做了沒，其他地方有沒有偷偷變動。' })
.p('整條時間軸是 <b>commit、amend、再 commit、format-patch、整組寄</b>。以下在 <code>~/ch25-lab</code> 裡照順序跑。做到一半想重來，就刪掉 <code>~/ch25-lab</code>，再跑一次第 2 回的 <code>setup-repo.sh</code>。')
.p('<b>1. v1：commit 並產生 patch。</b>第 2 回的腳本已經做完這一步，結果是分支 <code>fix-ring-space</code> 和 <code>out/</code>。它等於替你跑了下面這些，<b>不用再跑</b>：')
.p(pre(`
git checkout -b fix-ring-space main
sed -i 's/(tail - head) & (size - 1)/(tail - head - 1) \\& (size - 1)/' lib/ch25_ring.c
git commit -a -s                  # 訊息是第 3 回那份
git format-patch --base=main -1 -o out`))
.p('<b>2. 收到審查後：amend 第一個 commit，把 tag 加進去。</b>從這裡開始自己跑。先切到修正的分支，用分支 <code>v1</code> 記住舊版。改動很大時則不要沿用舊的 tag。')
.p(pre(`
git checkout fix-ring-space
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
1:  44038cbcdb42 ! 1:  6f5adccbb450 lib: ch25_ring: fix off-by-one in ch25_ring_space()
    @@ Commit message
         Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")
         Signed-off-by: Stu Dent <student@example.org>
    +    Reviewed-by: Rita Reviewer <rita@example.org>
...
-:  ------------ > 2:  2dc8f87e0023 lib: ch25_ring: test a ring with one free slot`))
.p('range-diff 拿左邊的舊版和右邊的新版逐個比。看左邊：amend 之後，第一版的 commit 還在。分支 <code>v1</code> 指著它，<code>main..v1</code> 才寫得出來。')
.fig({ type: 'tree', id: 'v2', title: 'amend 是另做一份，舊的還在才有得比',
  alt: 'main 後面接著兩條路。左邊是第一版的修正，由分支 v1 記住。右邊是 amend 後的修正，再接一個新增的測試。range-diff 比兩邊：修正那個標驚嘆號，內容有變；測試在左邊沒有對應，標大於符號，是新增的',
  width: 390, height: 280, legend: '左右上方的字是分支名稱。往下的箭頭是 commit 的先後，橫的箭頭是 range-diff 的比對：! 是內容有變，> 是新增。commit ID 是本節實測。',
  items: {
    b: { shape: 'box', x: 195, y: 30, w: 120, h: 40, label: 'main' },
    h1: { shape: 'text', x: 10, y: 80, label: 'v1', size: 14, anchor: 'start' },
    h2: { shape: 'text', x: 380, y: 80, label: 'fix-ring-space', size: 14, anchor: 'end' },
    o: { shape: 'box', x: 84, y: 136, w: 152, h: 56, label: '44038cbcdb42', sub: '修正' },
    n: { shape: 'box', x: 306, y: 136, w: 152, h: 56, label: '6f5adccbb450', sub: '修正，加 Rita 的 tag', tone: 'accent' },
    g: { shape: 'box', x: 84, y: 240, w: 152, h: 56, label: '沒有對應的', tone: 'mute' },
    t: { shape: 'box', x: 306, y: 240, w: 152, h: 56, label: '2dc8f87e0023', sub: '新增的測試', tone: 'ok' } },
  edges: { a: { from: 'b', to: 'o' }, c: { from: 'b', to: 'n' }, d: { from: 'n', to: 't' },
    r1: { from: 'o', to: 'n', label: '!', dashed: true }, r2: { from: 'g', to: 't', label: '>', dashed: true } }, hot: ['o', 'n'] })
.p('<code>!</code> 表示同一個 commit 的內容有變，<code>&gt;</code> 表示新增的 commit。舊版的 ID 你會得到同一個；amend 之後的兩個 ID 含有你執行的時間，所以會不同。版本紀錄不進永久歷史；reviewer 問過的問題，答案應該寫<b>進</b> commit message。只有一個 patch 時不用 cover letter，changelog 寫在那封 patch 的 <code>---</code> 下面。checkpatch 只跑 <code>v2-000[12]-*.patch</code>（兩個都 0 warning）；cover letter 不是 patch，拿它跑會得到一串誤報。',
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
.p('把第一版也畫進來，看哪些信是用 <code>In-Reply-To</code> 串在一起的。')
.fig({ type: 'tree', id: 'thread', title: '新版另開一串，兩個 patch 都掛在 0/2 下面',
  alt: '左邊是第一版的郵件串，Rita 的回信掛在 patch 下面。右邊是第二版的新郵件串，1/2 和 2/2 都直接回覆 0/2。0/2 的內文放第一版的網址，但不是回覆它',
  width: 390, height: 250, legend: '往上的箭頭是 In-Reply-To，指向被回覆的信。橫的箭頭只是內文裡的網址，不算回覆。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, label: '第一版的串', size: 14, anchor: 'start' },
    h2: { shape: 'text', x: 200, y: 18, label: '第二版的串', size: 14, anchor: 'start' },
    o: { shape: 'box', x: 70, y: 70, w: 124, h: 56, label: '[PATCH]', sub: '修正' },
    q: { shape: 'box', x: 70, y: 200, w: 124, h: 56, label: 'Re: [PATCH]', sub: 'Rita 的意見' },
    c: { shape: 'box', x: 290, y: 70, w: 180, h: 56, label: '[PATCH v2 0/2]', sub: '為什麼要這組改動', tone: 'accent' },
    p1: { shape: 'box', x: 242, y: 200, w: 88, h: 56, label: 'v2 1/2', sub: '修正', tone: 'ok' },
    p2: { shape: 'box', x: 338, y: 200, w: 88, h: 56, label: 'v2 2/2', sub: '測試', tone: 'ok' } },
  edges: { a: { from: 'q', to: 'o' }, b: { from: 'p1', to: 'c' }, d: { from: 'p2', to: 'c' }, l: { from: 'c', to: 'o', dashed: true } }, hot: ['b', 'd'] })
.p('兩封 patch 都直接回覆 cover letter，不是一封接一封。新版開一個新的 thread，不要回覆在舊的底下。忘了填 cover letter 樣板就寄，<code>send-email</code> 會拒絕：<code>has the template subject \'*** SUBJECT HERE ***\'. Pass --force if you really want to send.</code> 針對特定樹寄送時用 <code>--subject-prefix=\'PATCH net\'</code> 之類改標題前綴。',
  { cite: [[ND, 'The new version of patches should be posted as a separate thread'], [ND, 'Please always resend the entire patch series'], [ND, "git format-patch --subject-prefix='PATCH net-next' start..finish"]] })
.conclude('<b>手法：一組相依的改動用同一個 thread 送</b>，cover letter 寫整體理由。',
  { proof: 'dry-run 裡 1/2 和 2/2 的 <code>In-Reply-To</code> 都是 0/2 的 <code>Message-ID</code>。', cite: [SP, 'Include PATCH in the subject'] })

.section('知道收下之後還沒結束', {
  goal: '能把一個 bug fix 從本機到 stable 的每一站講出來。',
  problem: '收到「Applied, thanks」。接下來它在哪裡？你還要做什麼？' })
.p('從上往下是一個 bug fix 的全程，小字是每一站發生的事。注意 <code>linux-next</code> 在旁邊。')
.fig({ type: 'tree', id: 'life', title: '修正從 maintainer 的樹直接進 mainline',
  alt: '本機 commit 寄到 mailing list，被 maintainer 的樹收下，再被 pull 進 mainline，最後抄回 stable。linux-next 從 maintainer 的樹拿去試合，不在往 mainline 的路上',
  width: 390, height: 430, legend: '有的修正會先經過上一層 maintainer 的樹。只有符合 stable 規則的修正會到最後一站。',
  items: {
    a: { shape: 'box', x: 108, y: 34, w: 200, h: 50, label: '本機 commit', sub: 'Fixes: 和你的簽名', tone: 'accent' },
    b: { shape: 'box', x: 108, y: 124, w: 200, h: 50, label: 'mailing list', sub: '收到 Reviewed-by:' },
    c: { shape: 'box', x: 108, y: 214, w: 200, h: 50, label: 'maintainer 的樹', sub: '加上他的簽名' },
    x: { shape: 'box', x: 322, y: 214, w: 120, h: 50, label: 'linux-next', sub: '只試合', tone: 'mute' },
    d: { shape: 'box', x: 108, y: 304, w: 200, h: 50, label: 'mainline', sub: 'merge window 或 rc 期間', tone: 'ok' },
    e: { shape: 'box', x: 108, y: 394, w: 200, h: 50, label: 'stable X.Y.Z', sub: 'review 期 48 小時', tone: 'ok' } },
  edges: { s1: { from: 'a', to: 'b', label: '寄信' }, s2: { from: 'b', to: 'c', label: 'git am' }, s3: { from: 'c', to: 'd', label: 'pull' },
    s4: { from: 'd', to: 'e', label: '抄回' }, n: { from: 'c', to: 'x', dashed: true } }, hot: ['s3'] })
.p('<code>linux-next</code> 只拿大家的樹去試合，修正不是從那裡進 mainline（第 1 回）。要到最後一站，得先進 mainline 並符合 stable 規則；最省事的作法是寄的時候就加上 <code>Cc: stable@vger.kernel.org</code>。審查時收到的 <code>Tested-by:</code> 也和 <code>Reviewed-by:</code> 一樣加進 patch。',
  { cite: [[DOC + '2.Process.rst', 'the patches they have selected for merging from their repositories.'], [DOC + 'stable-kernel-rules.rst', 'Once the patch is mainlined it will be applied to the stable tree without']] })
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
'<p><b>沒有寄出任何信，這個練習 patch 也永遠不要寄出</b>：它改的檔案不在 kernel 裡。以後有真正的 kernel 修正時，先只寄給自己（<code>--to</code> 填自己，並加 <code>--suppress-cc=all</code>，否則信裡 tag 的人也會收到），存下原始信用 <code>git am</code> 套過，再寄給 <code>get_maintainer.pl</code> 的名單。</p>')
.emit();
