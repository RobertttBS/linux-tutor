'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const CP = 'scripts/checkpatch.pl';

P.chapter({ series, n: 4 })

.recall('上回看懂了修正的 commit 和 patch 檔。寄出前，先讓工具挑出能機械找到的問題。reviewer 的時間是整個流程裡最缺的東西。</p><p>本回的指令都在 VM 的 <code>~/ch25-lab</code> 裡跑（第 2 回建好的）。先設 <code>K=/Volumes/LinuxSrc/linux</code>。')

.section('讓機器先抓出格式和寫法問題', {
  goal: '會跑 <code>checkpatch.pl</code>，讀得懂它的三種等級和結束碼。',
  problem: '縮排用了空格、commit ID 寫法不對、忘了簽名。這些不需要理解程式就能發現，讓人來指出是浪費一輪來回。' })
.p('<code>scripts/checkpatch.pl</code> 是一支 Perl 腳本，吃 patch 檔、git commit（<code>-g</code>）或整個原始碼檔（<code>-f</code>）。<code>bad/</code> 裡放了一個故意寫得很爛的 patch（標題 <code>Fixed the ring bug.</code>，沒有簽名）。拿給它看：')
.p(pre(`
$ \$K/scripts/checkpatch.pl --root=\$K --show-types bad/0001-*.patch
WARNING:COMMIT_LOG_LONG_LINE: Prefer a maximum 75 chars per line (possible unwrapped commit description?)
ERROR:GIT_COMMIT_ID: Please use git commit description style 'commit <12+ chars of sha1> ("<title line>")' - ie: 'commit fa845bf9e880 ("lib: ch25_ring: simplify space calculation")'
WARNING:LONG_LINE_COMMENT: line length of 106 exceeds 100 columns
WARNING:LEADING_SPACE: please, no spaces at the start of a line
ERROR:MISSING_SIGN_OFF: Missing Signed-off-by: line(s)

total: 2 errors, 3 warnings, 9 lines checked`))
.p('上面省略了每則訊息下面引用的原始行。三個等級：<code>ERROR</code> 很可能錯；<code>WARNING</code> 要仔細看；<code>CHECK</code> 值得想一下（加 <code>--strict</code> 才出現）。<code>--show-types</code> 印出類別名，之後可以用 <code>--ignore</code> 針對某一類。')
.p('注意它做了什麼：看到你寫 <code>commit fa845bf</code>，它去 git 查出完整標題，直接告訴你該怎麼寫。這要在有那個 commit 的 repo 裡跑。結束碼：任何一種回報都讓它回 1。')
.code({ file: CP, fn: 'sub CHK {', focus: { c: 'if ($check && report("CHECK", $type, $msg)) {', z: 'our $clean = 0;' } })
.p('三個回報函式都會把 <code>$clean</code> 設成 0。<code>CHK</code> 多一個條件 <code>$check</code>，所以沒加 <code>--strict</code> 時它什麼都不做。')
.fig({ type: 'table', id: 'lv', title: 'patch 模式會檢查的幾類', cols: ['類別', '例子'], rows: [
    { cells: ['commit message', '行太長、commit ID 格式、<code>Fixes:</code> 格式'] },
    { cells: ['簽名', '缺 <code>Signed-off-by:</code>、From 和簽名對不上、<code>Co-developed-by:</code> 後面沒接簽名'] },
    { cells: ['新增的程式行', '空白與縮排、行長、危險寫法'] } ],
  caption: '它只看 patch 裡新增或附近的行，不是整個檔案。' })
.aside('<p><code>Fixes:</code> 不是每次都強制。checkpatch 只有在說明裡看到 <code>Call Trace:</code>、<code>BUG: KASAN</code>、<code>syzkaller</code>、<code>stable@</code> 這類字樣、又沒有 <code>Fixes:</code> 時，才印 <code>MISSING_FIXES_TAG</code>。上面的爛 commit 沒有它。</p>', { kind: 'deep' })
.conclude('<b>手法：能寫成規則的檢查就交給程式</b>，人的注意力留給需要理解的部分。',
  { proof: '爛 commit：<code>2 errors, 3 warnings</code>、exit 1。修正版的 patch：<code>0 errors, 0 warnings, 8 lines checked</code>、exit 0。' })

.section('讓行長的兩個數字不再混淆', {
  goal: '知道 80 和 100 各是什麼。',
  problem: '很多人記得「kernel 每行最多 80 字元」。上面的輸出卻寫 <code>exceeds 100 columns</code>。' })
.code({ file: DOC + 'coding-style.rst', fn: 'The preferred limit on the length of a single line is 80 columns.', end: 'not hide information.',
  focus: { p: 'preferred limit', u: 'unless exceeding 80 columns significantly increases readability' } })
.code({ file: CP, fn: 'my $max_line_length = 100;', end: 'my $max_line_length = 100;', focus: { m: 'my $max_line_length = 100;' } })
.p('coding style 說 80 是<b>偏好值</b>：超過 80 的敘述應該斷行，除非斷了更難讀。checkpatch 的預設上限是 100。所以 81 到 100 的行它不吭聲，reviewer 可能照樣要你改。想照偏好值檢查：')
.p(pre(`
$ \$K/scripts/checkpatch.pl --root=\$K --max-line-length=80 bad/0001-*.patch
WARNING: line length of 106 exceeds 80 columns
WARNING: line length of 91 exceeds 80 columns`))
.p('這裡只列出和行長有關的兩行。另一個細節：以字串結尾的 log 訊息行不算超長。為了讓人能 <code>grep</code> 到訊息，不要把字串拆開。',
  { cite: [CP, '# There are a few types of lines that may extend beyond $max_line_length:'] })
.conclude('<b>工具的門檻是底線，不是風格本身</b>。',
  { proof: '同一個 patch：預設報 1 個超長（106），<code>--max-line-length=80</code> 報 2 個（106、91）。', cite: [CP, 'my $max_line_length = 100;'] })

.section('讓誤報不會牽著你走', {
  goal: '能分辨 checkpatch 的真問題、誤報和它看不到的東西。',
  problem: '新手常把 checkpatch 的輸出當成必須清零的清單。它是一堆 regex，不懂程式。' })
.p('實際遇到的例子，看輸出就好，不用跟著做（完整的第二版在第 6 回做）。這是只有一個 patch 的第二版：amend 時手改訊息（多寫一句、加 <code>Reviewed-by:</code>），再用 <code>git format-patch -v2 --range-diff=main..v1 -1</code> 產生（<code>v1</code> 是 amend 前留的分支）。range-diff 是新舊兩版 patch 的逐行比較，會附在信尾。checkpatch 報四個 warning：')
.p(pre(`
WARNING: Prefer a maximum 75 chars per line (possible unwrapped commit description?)
#14:
ch25_ring on arm64 QEMU: the 3 original cases fail before this change and all 4

WARNING: Please use correct Fixes: style 'Fixes: <12+ chars of sha1> ("<title line>")' - ie: 'Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")'
#51:
         Fixes: fa845bf9e880 ("lib: ch25_ring: simplify space calculation")

WARNING: Do not use whitespace before Signed-off-by:
#53:
         Signed-off-by: Stu Dent <student@example.org>

WARNING: Duplicate signature
#53:
         Signed-off-by: Stu Dent <student@example.org>`))
.p('第一個是真的：amend 時手改訊息，那一行超過 75 欄。後三個是誤報：第 51、53 行在信尾的 range-diff 區段裡，是舊版訊息的引用，前面本來就有縮排，同一個簽名也因此被算成重複。<b>看行號指到信的哪一段</b>。')
.p('把行號對回信裡的位置，就分得出真假：')
.fig({ type: 'tree', id: 'where', title: '先看行號落在信的哪一段',
  alt: '第二版的信由上到下是說明和 tag、diff、range-diff。第 14 行在說明裡，是這次寫的字，警告是真的。第 51 和 53 行在信尾的 range-diff 裡，是引用舊版的訊息，三個警告都是誤報',
  width: 390, height: 266, legend: '箭頭從警告指向它說的那一段。行號是本節實測。高度不按比例，diffstat 沒畫。',
  items: {
    h: { shape: 'text', x: 16, y: 16, label: '第二版這封信', size: 14, anchor: 'start' },
    h2: { shape: 'text', x: 236, y: 16, label: 'checkpatch 的警告', size: 14, anchor: 'start' },
    m: { shape: 'box', x: 106, y: 64, w: 180, h: 64, label: '說明和 tag', sub: '這次寫的', tone: 'accent' },
    d: { shape: 'box', x: 106, y: 140, w: 180, h: 64, label: 'diff', sub: '這次改的程式', tone: 'accent' },
    r: { shape: 'box', x: 106, y: 216, w: 180, h: 64, label: 'range-diff', sub: '引用舊版的訊息', tone: 'mute' },
    w1: { shape: 'box', x: 306, y: 64, w: 144, h: 52, label: '第 14 行太長', sub: '真的，要改', tone: 'warn' },
    w2: { shape: 'box', x: 306, y: 216, w: 144, h: 52, label: '第 51、53 行', sub: '共 3 個，都是誤報', tone: 'mute' } },
  edges: { a: { from: 'w1', to: 'm' }, b: { from: 'w2', to: 'r' } }, hot: ['r', 'w2'] })
.p('同樣是 WARNING，落在這次寫的那一段才需要改；落在 range-diff 的，改了也沒有意義。')
.p('反過來，它看不到的更多：邏輯錯誤、鎖用錯、訊息沒講清楚。對既有檔案用 <code>-f --strict</code> 也會列出很多條（<code>kernel/fork.c</code> 就有「Alignment should match open parenthesis」19 次）。不要為此送清理 patch：netdev 明講不歡迎單獨修 checkpatch 警告的 patch。',
  { cite: [[DOC + 'maintainer-netdev.rst', 'Addressing ``checkpatch.pl``, and other trivial coding style warnings'], ['Documentation/dev-tools/checkpatch.rst', 'Checkpatch is not always right.']] })
.conclude('<b>留下的每個警告要能說出理由</b>；說不出就改。',
  { proof: '投稿指南原文：「You should be able to justify all violations that remain in your patch.」', cite: [DOC + 'submitting-patches.rst', 'You should be able to justify all violations that remain in your'] })

.section('讓編譯器多說一點', {
  goal: '知道預設會警告什麼，<code>W=1</code> 多開什麼。',
  problem: '編得過不代表沒問題。但把所有警告打開，輸出多到沒人看。' })
.p('用 <code>~/ch25-lab/demo/demo.c</code>，一個故意寫壞的小 module：一個沒有宣告原型的非 static 函式、一個沒用到的區域變數、一個沒用到的 <code>static const</code>。在 <code>~/ch25-lab/demo</code> 裡，分別用預設和 <code>W=1</code> 編。<code>-C</code> 指到 kernel 原始碼樹，<code>O=</code> 指到 <code>B3</code> 的 build 目錄（要先編過 B3），<code>M=\$PWD</code> 指到 module 自己的目錄。<code>modules_prepare</code> 只要做一次。教材的 build 沒有編 module，所以沒有 <code>Module.symvers</code>；<code>KBUILD_MODPOST_WARN=1</code> 讓因此產生的符號錯誤只當警告。下面只列編譯器對 <code>demo.c</code> 的警告，你還會看到 <code>Module.symvers is missing</code>，那和 <code>demo.c</code> 無關：')
.p(pre(`
$ cd ~/ch25-lab/demo
$ make -s -C \$K O=\$HOME/build/b3 modules_prepare
$ make -C \$K O=\$HOME/build/b3 M=\$PWD KBUILD_MODPOST_WARN=1 modules
demo.c:7:5: warning: no previous prototype for ‘demo_copy’ [-Wmissing-prototypes]
demo.c:9:13: warning: unused variable ‘unused’ [-Wunused-variable]

$ make -C \$K O=\$HOME/build/b3 M=\$PWD KBUILD_MODPOST_WARN=1 W=1 modules
demo.c:7:5: warning: no previous prototype for ‘demo_copy’ [-Wmissing-prototypes]
demo.c:9:13: warning: unused variable ‘unused’ [-Wunused-variable]
demo.c:5:18: warning: ‘demo_limit’ defined but not used [-Wunused-const-variable=]`))
.code({ file: 'scripts/Makefile.warn', fn: '# W=1 - warnings which may be relevant', end: 'KBUILD_CPPFLAGS += -DKBUILD_EXTRA_WARN1',
  focus: { u: 'KBUILD_CFLAGS += -Wunused-const-variable' } })
.aside('<p><b>未確認</b>：本回的 <code>make</code> 指令配上這份 <code>demo.c</code> 沒有完整實測，行號、欄號和你看到的可能有出入。照上面的指令跑一次，只數 <code>demo.c</code> 開頭的行，看是不是預設 2 個警告、<code>W=1</code> 3 個。</p>', { kind: 'note' })
.p('第三個警告只有 <code>W=1</code> 才出現，因為這一行加了 <code>-Wunused-const-variable</code>。netdev 的最低要求是 <code>allyesconfig</code> 和 <code>allmodconfig</code> 帶 <code>W=1</code> 編過、沒有新警告。比較的是<b>新增</b>的警告：先在修改前編一次，再比。',
  { cite: [DOC + 'maintainer-netdev.rst', 'At the very minimum your changes must survive an ``allyesconfig``'] })
.aside('<p>這個 build 的 <code>CONFIG_WERROR</code> 沒開，所以有警告還是編得成功。看到 <code>LD [M]</code> 不代表沒警告，要讀輸出。</p>', { kind: 'warn', title: '成功不等於乾淨' })
.conclude('<b>手法：只管自己新增的警告，但一個都不放過</b>。',
  { proof: '上面列的輸出：預設 2 個警告，<code>W=1</code> 3 個。', cite: [['scripts/Makefile.warn', 'KBUILD_CFLAGS += -Wunused-const-variable'], ['Documentation/kbuild/modules.rst', '$ make -C <path_to_kernel_dir> M=$PWD']] })

.section('確認靜態分析真的有跑', {
  goal: '知道 sparse 檢查什麼，以及怎麼發現它被跳過。',
  problem: '同一個小 module 把 <code>__user</code> 指標強轉成一般指標後解參考。C 編譯器不在意：對它來說 <code>__user</code> 什麼都不是。' })
.p('<b>sparse</b> 是專門理解 kernel 註記的檢查器：<code>__user</code> 指標、endian 型別、鎖的標記。用 <code>make C=1</code>（只查這次重編的檔）或 <code>C=2</code>（全部）啟動。在這台 VM 上跑的結果：')
.p(pre(`
$ make -C \$K O=\$HOME/build/b3 M=\$PWD KBUILD_MODPOST_WARN=1 C=1 modules
/Volumes/LinuxSrc/linux/Makefile:1295: C=1 specified, but sparse is not available or not up to date
  CC [M]  demo.o
  ...
  LD [M]  demo.ko`))
.code({ file: 'Makefile', fn: '# Validate the checker is available and functional', end: 'endif', 
  focus: { chk: 'checker-valid.sh', off: 'KBUILD_CHECKSRC = 0' } })
.p('VM 裝了發行版的 <code>sparse 0.6.4</code>，但它解不了腳本拿來試的 <code>__typeof_unqual__</code>，於是 build <b>印一行警告後把檢查關掉，照樣成功</b>。如果沒讀到那一行，你會以為 sparse 通過了。需要更新的 sparse 時，從它的 git 樹編。',
  { cite: [['scripts/checker-valid.sh', '__typeof_unqual__(*q) v = *q;'], ['Documentation/dev-tools/sparse.rst', 'git://git.kernel.org/pub/scm/devel/sparse/sparse.git']] })
.p('看 build 在哪裡分成兩條路，又在哪裡會合：')
.fig({ type: 'tree', id: 'skip', title: '檢查被關掉，編譯一樣成功',
  alt: 'make C=1 先拿一小段程式試 sparse。能用就邊編邊檢查，不能用就印一行警告、關掉檢查。兩條路最後都編譯成功',
  width: 390, height: 362, legend: '這台 VM 走右邊，左邊沒有實測。',
  items: {
    c: { shape: 'box', x: 195, y: 30, w: 200, h: 44, label: 'make C=1', tone: 'accent' },
    t: { shape: 'box', x: 195, y: 114, w: 250, h: 48, label: '先試 sparse 能不能用', sub: 'checker-valid.sh' },
    y: { shape: 'box', x: 98, y: 236, w: 164, h: 52, label: '邊編邊檢查', sub: '有問題會印出來', tone: 'ok' },
    n: { shape: 'box', x: 292, y: 236, w: 164, h: 52, label: '印一行警告', sub: '然後關掉檢查', tone: 'warn' },
    e: { shape: 'box', x: 195, y: 332, w: 250, h: 44, label: 'LD [M] demo.ko：成功' } },
  edges: { a: { from: 'c', to: 't' }, b: { from: 't', to: 'y', label: '能用' }, d: { from: 't', to: 'n', label: '不能用' },
    f: { from: 'y', to: 'e' }, g: { from: 'n', to: 'e' } }, hot: ['n'] })
.p('只看最後一行的「成功」，分不出走的是哪一條。要往上找那一行 <code>C=1 specified, but …</code>。')
.p('submit checklist 還有幾項是工具以外的：改 Kconfig 要試 <code>=y</code>、<code>=m</code>、<code>=n</code>；memory barrier 要有註解說明配對對象；把鎖和 sleep 相關的除錯選項一起開起來跑（Ch17 第 6 回的 lockdep、Ch17 第 5 回的 KASAN；本教材的 <code>B2</code>）。新的使用者介面要有文件。',
  { cite: [[DOC + 'submit-checklist.rst', 'All memory barriers'], [DOC + 'submit-checklist.rst', 'Has been tested with ``CONFIG_PREEMPT``']] })
.aside('<p><code>__user</code> 那一行在預設與 <code>W=1</code> 的輸出都沒有被提到。要看到 sparse 對它的訊息需要能用的 sparse；本章未實跑（<b>未確認</b>：編一個新版 sparse 後用 <code>make C=1 CHECK=&lt;路徑&gt;</code> 重跑）。</p>', { kind: 'note' })
.conclude('<b>手法：工具沒抱怨時，先確認它有執行</b>。',
  { proof: '實際輸出的第一行：<code>C=1 specified, but sparse is not available or not up to date</code>，之後 <code>LD [M]  demo.ko</code> 成功。', cite: ['Makefile', 'specified, but $(CHECK) is not available or not up to date'] })

.verify('<p>回到 <code>~/ch25-lab</code>，對修正版的 commit 用 git 模式跑一次：</p>' + pre(`
$ \$K/scripts/checkpatch.pl --root=\$K -g fix-ring-space
total: 0 errors, 0 warnings, 8 lines checked

Commit 44038cbcdb42 ("lib: ch25_ring: fix off-by-one in ch25_ring_space()") has no obvious style problems and is ready for submission.`) +
'<p>對照本回目標：checkpatch 通過、知道誤報怎麼認、<code>W=1</code> 有實際比較、sparse 這一項<b>沒有跑成</b>，要在投稿時誠實寫或先換新版工具。</p>')
.next('格式沒問題不代表行為正確。下一回寫測試：KUnit 和 kselftest。')
.emit();
