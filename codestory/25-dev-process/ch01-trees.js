'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');

P.chapter({ series, n: 1 })

.section('讓一個人能收下幾萬個修改', {
  goal: '你知道 patch 從作者到 mainline 中間經過哪些人，以及為什麼不能跳過。',
  problem: '課堂專案的作法是：大家 push 到同一個 repo，開 pull request，在網頁上按合併。kernel 每個版本有上萬個 commit，涵蓋排程器、網路、幾百種硬體。沒有人同時懂全部。一個共用的合併按鈕，要交給誰按？' })
.p('mainline 是 Linus Torvalds 管的那棵 git 樹。能把 patch 放進去的<b>只有他一個人</b>。他自己直接挑的 patch 很少：2.6.38 的 9,500 多個 patch 裡只有 112 個（約 1.3%）。其餘是他整批 pull 進來的。',
  { cite: [DOC + '2.Process.rst', 'There is exactly one person who can merge patches'] })
.code({ file: DOC + '2.Process.rst', fn: 'The kernel code base is logically broken down', end: 'patch for inclusion into the mainline kernel.',
  focus: { gate: 'subsystem maintainers are the gatekeepers' } })
.p('kernel 依子系統分工。每個子系統有 <b>maintainer</b>（負責人），手上有自己的 git 樹。maintainer 收 patch、審查、測試，累積一段時間後請上一層 pull。上一層可能是另一個 maintainer，也可能是 Linus。文件把這叫 chain of trust：每一層信任下一層篩過的東西。')
.p('看下圖的粗箭頭：每往上一層，交出去的是一整批。')
.fig({ type: 'tree', id: 'fan', title: '每一層只看自己懂的，往上交的是一整批',
  alt: '作者用 email 把 patch 寄給子系統的負責人。wireless 的樹被網路的樹整批拉走，網路的樹和記憶體管理的樹再被 Linus 整批拉進 mainline',
  width: 390, height: 346, legend: '甲、乙、丙是負責人。粗箭頭是整批拉走，細箭頭是用信寄 patch。只畫三棵樹，實際有幾百棵；層數不固定，文件說很少超過兩三層。',
  items: {
    m: { shape: 'box', x: 195, y: 32, w: 190, h: 48, label: 'mainline', sub: '只有 Linus 能放', tone: 'ok' },
    n: { shape: 'box', x: 110, y: 128, w: 140, h: 48, label: '網路的樹', sub: '甲：只審網路', tone: 'accent' },
    k: { shape: 'box', x: 300, y: 128, w: 150, h: 48, label: '記憶體管理的樹', sub: '乙：只審記憶體', tone: 'accent' },
    w: { shape: 'box', x: 70, y: 224, w: 124, h: 48, label: 'wireless 的樹', sub: '丙：只審無線', tone: 'accent' },
    a1: { shape: 'box', x: 70, y: 314, w: 72, h: 36, label: '作者' },
    a2: { shape: 'box', x: 196, y: 314, w: 72, h: 36, label: '作者' },
    a3: { shape: 'box', x: 300, y: 314, w: 72, h: 36, label: '作者' } },
  edges: { p1: { from: 'n', to: 'm', label: 'pull' }, p2: { from: 'k', to: 'm', label: 'pull' }, p3: { from: 'w', to: 'n', label: 'pull' },
    e1: { from: 'a1', to: 'w', label: 'patch' }, e2: { from: 'a2', to: 'n', label: 'patch' }, e3: { from: 'a3', to: 'k', label: 'patch' } },
  hot: ['p1', 'p2', 'p3'] })
.p('patch 是用信傳的，樹之間是用 git pull。Linus 面對的是幾位負責人送來的整批結果，不必逐個看 patch。')
.p('這跟網頁上的 pull request 差在一個地方：<b>審查發生在 email 上</b>，不綁在任何一個網站。patch 本文就在信裡，任何人按回覆就能針對某一行發問。')
.aside(`<p>自己量一下分工的規模。<code>MAINTAINERS</code> 檔裡，以 <code>M:</code> 開頭（要寄給誰）的行有 4510 行，<code>L:</code>（mailing list）3205 行，<code>T:</code>（git 樹的位置）865 行。同一個人或同一棵樹會重複出現，所以這些是行數，不是人數。</p>`, { kind: 'note' })
.conclude('<b>手法：把「誰能改」分成多層，每層只審自己懂的部分</b>，最上層收的是整批結果。',
  { proof: '在 v7.4 的 <code>MAINTAINERS</code> 用 <code>grep -c "^T:"</code> 得到 865 行指向某棵樹的紀錄。', cite: ['MAINTAINERS', 'L: *Mailing list* that is relevant to this area'] })

.section('讓版本按時間前進，不等功能做完', {
  goal: '你看到版本號就知道現在收什麼樣的 patch。',
  problem: '如果「功能都做完」才發行，日期永遠定不下來：總有下一個功能快好了。如果隨時收任何東西，又永遠沒有穩定的一版可用。需要一個固定的節奏，讓收新東西和修東西分開。' })
.code({ file: DOC + '2.Process.rst', fn: 'A relatively straightforward discipline is followed', end: 'per day.',
  focus: { mw: 'is said to be open' } })
.p('每個週期開頭有大約兩週的 <b>merge window</b>。maintainer 在這段時間把事先準備好的東西送給 Linus。window 關閉時發出 <code>-rc1</code>（release candidate，候選版）。之後大約每週一個 rc，只收修正，通常走到 rc6 到 rc9，然後發行正式版，下一個 merge window 打開。')
.p('假設你的新功能想進 7.6。沿著下圖的粗箭頭，看它該在什麼時候寄出。')
.fig({ type: 'timeline', id: 'cycle', title: '新功能要在前一個週期就被收下',
  alt: 'mainline 先開約兩週的 merge window 收新功能，之後六到十週只收修正，發行 7.5，再開下一個 merge window。你的新功能在 7.5 的 rc 期間寄出、被負責人的樹收下，7.6 的 merge window 打開時才進 mainline。到 7.6 這一輪才寄，就要等 7.7。修正隨時可以寄',
  width: 390, height: 314, legend: '寬度不按比例。mainline 那排的「新功能」就是 merge window，約 2 週；rc 期間是 6 到 10 週。灰色直線是 7.5 正式發行的時刻。',
  items: {
    h1: { shape: 'text', x: 8, y: 16, label: '7.5 這一輪', size: 13, anchor: 'start' },
    h2: { shape: 'text', x: 228, y: 16, label: '7.6 這一輪', size: 13, anchor: 'start' },
    v: { shape: 'vline', x: 222, y: 64, h: 108 },
    l1: { shape: 'text', x: 8, y: 42, label: 'mainline 收什麼', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 8, y: 70, w: 68, h: 28, label: '新功能', tone: 'accent' },
    a2: { shape: 'bar', x: 80, y: 70, w: 136, h: 28, label: 'rc：只收修正' },
    a3: { shape: 'bar', x: 228, y: 70, w: 68, h: 28, label: '新功能', tone: 'accent' },
    a4: { shape: 'bar', x: 300, y: 70, w: 82, h: 28, label: '只收修正' },
    l2: { shape: 'text', x: 8, y: 116, label: '負責人的樹', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 80, y: 144, w: 136, h: 28, label: '先收下、測試', tone: 'accent' },
    l3: { shape: 'text', x: 8, y: 190, label: '你的新功能', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 80, y: 218, w: 76, h: 28, label: '這時寄', tone: 'ok' },
    c2: { shape: 'bar', x: 228, y: 218, w: 154, h: 28, label: '這時才寄：等 7.7', tone: 'warn' },
    l4: { shape: 'text', x: 8, y: 262, label: '你的修正', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 8, y: 290, w: 374, h: 28, label: '隨時可以寄', tone: 'ok' } },
  edges: { e1: { from: 'c1', to: 'b1' }, e2: { from: 'b1', to: 'a3' } }, hot: ['e1', 'e2'] })
.p('例外是存在的。文件舉的例子：支援新硬體、不動到既有程式碼的 driver，可能在 window 之外被收。')
.p(`這裡的 ${r('cycle-b1', '「事先」')}很重要。merge window 裡的東西不是當場寫的，是前一個週期就收在 maintainer 樹裡、測過的。所以你的新功能要趕 7.6，得在 <b>7.5 開發期間</b>就被 maintainer 收下。`,
  { cite: [DOC + '2.Process.rst', 'merge window do not come out of thin air'] })
.p('決定何時結束 rc 的主要依據是 <b>regression</b>：以前能用、現在壞掉的東西。造成 regression 的 patch 很可能在穩定期被 revert。',
  { cite: [DOC + '2.Process.rst', 'The most significant metric used is the list of'] })
.aside('<p>版本號 <code>9.x</code> 不是 semantic versioning：<code>x</code> 每版加一，<code>9</code> 只在 <code>x</code> 太大時進位。所以從 6.x 到 7.0 不代表介面大改。</p><p>本教材的樹，頂層 <code>Makefile</code> 寫的是 <code>VERSION = 7</code>、<code>PATCHLEVEL = 4</code>、<code>EXTRAVERSION =</code>（空的），也就是正式版 7.4。rc 版的 <code>EXTRAVERSION</code> 會是 <code>-rc1</code> 之類。</p>', { kind: 'deep' })
.conclude('<b>手法：固定發行節奏，錯過就等下一班</b>，讓「收新功能」和「穩定下來」不互相干擾。',
  { proof: '文件列的 5.4 週期：2019-09-15 發 5.3，09-30 發 5.4-rc1（window 關閉），11-24 發 5.4，中間有 rc1 到 rc8。', cite: [DOC + '2.Process.rst', '5.4-rc1, merge window closes'] })

.section('讓互相衝突的修改在合併前就現形', {
  goal: '你知道 linux-next 和各種 staging、mm 樹各自的用途。',
  problem: '幾百棵子系統樹各自開發。A 樹改了一個函式的參數，B 樹新增了一個用舊參數的呼叫。兩棵樹各自都編得過。如果等到 merge window 才第一次放在一起，兩週內根本修不完。' })
.p('解法是一棵每天把大家「準備給下一版」的內容合在一起的樹：<b>linux-next</b>。它的設計目標是預覽「下一個 merge window 關閉後 mainline 的樣子」。',
  { cite: [DOC + '2.Process.rst', "the mainline is expected to look like after the next merge window closes."] })
.code({ file: 'MAINTAINERS', fn: 'LINUX-NEXT TREE', end: 'git/next/linux-next.git/',
  focus: { m: 'Mark Brown', t: 'T:\tgit git://git.kernel.org/pub/scm/linux/kernel/git/next/linux-next.git/' } })
.p('它由 Mark Brown 維護。衝突和編譯錯誤在這裡先爆出來，maintainer 有幾週可以處理。原則是：merge window 裡合併的東西，事先都應該在 linux-next 待過。')
.p('下圖往上是試合，往下是真的進 mainline。注意兩條路是分開的。')
.fig({ type: 'tree', id: 'next', title: 'linux-next 只試合，不是進 mainline 的中繼站',
  alt: 'A 樹改了函式的參數，B 樹新增用舊參數的呼叫，各自都編得過。兩棵樹先被合進 linux-next，在那裡編不過。進 mainline 時，是在 merge window 從 A 樹和 B 樹各自拉走，不經過 linux-next',
  width: 390, height: 350, legend: '例子是示意：A、B 兩棵樹各自都編得過。只畫兩棵樹，只看新功能。',
  items: {
    x: { shape: 'box', x: 195, y: 34, w: 220, h: 50, label: 'linux-next', sub: '合在一起，編不過', tone: 'red' },
    a: { shape: 'box', x: 88, y: 174, w: 156, h: 52, label: 'A 樹', sub: '改了函式的參數', tone: 'accent' },
    b: { shape: 'box', x: 302, y: 174, w: 156, h: 52, label: 'B 樹', sub: '新呼叫用舊參數', tone: 'accent' },
    m: { shape: 'box', x: 195, y: 314, w: 220, h: 50, label: 'mainline', sub: '不從 linux-next 拉', tone: 'ok' },
    g1: { shape: 'text', x: 195, y: 222, label: 'merge window', size: 14 },
    g2: { shape: 'text', x: 195, y: 242, label: '才 pull', size: 14 } },
  edges: { e1: { from: 'a', to: 'x', label: '現在就試合' }, e2: { from: 'b', to: 'x', label: '現在就試合' },
    e3: { from: 'a', to: 'm' }, e4: { from: 'b', to: 'm' } }, hot: ['x'] })
.p('所以 A、B 的負責人在 merge window 之前就看到衝突，有時間先處理好，再讓 Linus 各自拉走。',
  { cite: [DOC + 'howto.rst', 'they need to be integration-tested.  For this purpose, a special'] })
.fig({ type: 'table', id: 'trees', title: '除了 mainline 之外常聽到的樹', cols: ['樹', '放什麼', '注意'], rows: [
    { cells: ['子系統樹（例 <code>net-next</code>、<code>slab</code>）', '該子系統收下的 patch', '你的 patch 通常要以它為 base'] },
    { cells: ['<code>linux-next</code>', '各樹準備給下一版的內容', '用來提早發現衝突；不是你長期開發的 base'] },
    { cells: ['<code>-mm</code>（Andrew Morton）', '記憶體管理，加上沒有專屬樹的 patch', '找不到歸屬的 patch 常走這裡'] },
    { cells: ['<code>drivers/staging/</code>', '品質還不到主線標準的 driver', '長期沒進展會被移除'] } ],
  caption: '-mm 大約占每個週期進入 mainline 的 patch 的 5% 到 10%（文件的數字）。' })
.aside('<p>2.Process.rst 說 subsystem 樹「通常」用 git，但不一定。上面的 <code>-mm</code> 有一部分用 quilt 管理：quilt 管的是一疊 patch，不是歷史。<code>get_maintainer.pl --scm</code> 查 <code>mm/slub.c</code> 時，列出的位置裡就有一行 <code>quilt git://…/akpm/25-new</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：另開一棵只做整合的樹，讓衝突提早發生</b>，而且不讓它的歷史汙染任何開發樹。',
  { proof: '<code>MAINTAINERS</code> 的 <code>LINUX-NEXT TREE</code> 一節列出維護者與 git 位置（上面的 code block）。', cite: [DOC + '2.Process.rst', 'The primary tree for next-cycle patch merging is linux-next'] })

.section('讓已經發行的版本拿到修正', {
  goal: '你知道一個修正要符合什麼條件才會進 stable，以及怎麼標記。',
  problem: '正式版發出去，使用者就停在那一版。mainline 繼續往前走，帶著新功能和新風險。使用者要的是「只修 bug、不換功能」的更新。誰決定哪些修正往回送？' })
.p('<b>stable</b> 樹發 <code>X.Y.Z</code> 版本（例 7.4.1）。收的東西有嚴格條件：')
.code({ file: DOC + 'stable-kernel-rules.rst', fn: 'Rules on what kind of patches are accepted', end: 'cleanups, etc).',
  focus: { up: 'It or an equivalent fix must already exist in Linux mainline', ok: 'It must be obviously correct and tested', size: 'It cannot be bigger than 100 lines', real: 'It must either fix a real bug that bothers people', race: 'condition", unless an explanation', triv: 'No "trivial" fixes without benefit for users' } })
.p('清單後半決定「什麼值得送回去」。修正必須解決<b>真的有人受害的 bug</b>，或只是加一個 device ID。oops、hang、資料損毀、安全問題、build error 算。只是理論上的 race（沒說明怎麼觸發或利用）、拼字、空白清理都不收。')
.p('先看清單第一條在防什麼。下圖上半假設只修舊版，下半是實際的作法。')
.fig({ type: 'timeline', id: 'back', title: '只修舊版，下一版又會壞',
  alt: '假設只在 7.4.1 修好，mainline 沒修，7.5 發行時同一個 bug 又出現。實際的規則是先在 mainline 修好，再抄回 7.4.1，兩邊都是好的',
  width: 390, height: 318, legend: '左端是 7.4 發行的時刻。黃色是 bug 還在，綠色是已經修好。版本號是示意，寬度不按比例。',
  items: {
    t1: { shape: 'text', x: 8, y: 18, label: '假設：只修舊版', size: 14, anchor: 'start' },
    m1: { shape: 'text', x: 8, y: 50, label: 'mainline', size: 13, anchor: 'start' },
    a1: { shape: 'bar', x: 80, y: 50, w: 182, h: 28, label: '壞的，沒有人修', tone: 'warn' },
    a2: { shape: 'bar', x: 266, y: 50, w: 116, h: 28, label: '7.5 又壞了', tone: 'red' },
    s1: { shape: 'text', x: 8, y: 100, label: '7.4.y', size: 13, anchor: 'start' },
    b1: { shape: 'bar', x: 80, y: 100, w: 90, h: 28, label: '7.4 壞的', tone: 'warn' },
    b2: { shape: 'bar', x: 174, y: 100, w: 208, h: 28, label: '7.4.1 修好', tone: 'ok' },
    t2: { shape: 'text', x: 8, y: 170, label: '實際：先修 mainline', size: 14, anchor: 'start' },
    m2: { shape: 'text', x: 8, y: 206, label: 'mainline', size: 13, anchor: 'start' },
    c0: { shape: 'bar', x: 80, y: 206, w: 52, h: 28, label: '壞的', tone: 'warn' },
    c1: { shape: 'bar', x: 136, y: 206, w: 126, h: 28, label: '先在這裡修好', tone: 'ok' },
    c2: { shape: 'bar', x: 266, y: 206, w: 116, h: 28, label: '7.5 是好的', tone: 'ok' },
    et: { shape: 'text', x: 284, y: 246, label: '抄回來', size: 14, anchor: 'start' },
    s2: { shape: 'text', x: 8, y: 286, label: '7.4.y', size: 13, anchor: 'start' },
    d1: { shape: 'bar', x: 80, y: 286, w: 132, h: 28, label: '7.4 壞的', tone: 'warn' },
    d2: { shape: 'bar', x: 216, y: 286, w: 166, h: 28, label: '7.4.1 修好', tone: 'ok' } },
  edges: { e: { from: 'c1', to: 'd2' } }, hot: ['a2', 'e'] })
.p('第一條最重要：<b>修正要先在 mainline</b>。這樣下一個版本不會把同一個 bug 帶回來。所以你不是「寄給 stable」，而是寄給 mainline，同時在 commit message 加一行標記：')
.code({ file: DOC + 'stable-kernel-rules.rst', fn: 'To have a patch you submit for mainline inclusion later', end: 'anything else needing to be done by the author or subsystem maintainer.',
  focus: { tag: 'Cc: stable@vger.kernel.org' } })
.p('這一行寫在 <code>Signed-off-by:</code> 那一區。patch 進了 mainline，stable 團隊的工具就會拿到它。想指定範圍可以加註解，例如 <code># 6.12.x</code>。patch 已經在 mainline 而當初忘了標，可以另外寄信給 <code>stable@vger.kernel.org</code>，附 commit ID 和理由。')
.aside('<p><code>Fixes:</code> 標記（指出哪個 commit 引入 bug）<b>不能代替</b> <code>Cc: stable</code>，也不會繞過上面的收錄規則。文件原文：「Attaching a Fixes: tag does not subvert the stable kernel rules process nor the requirement to Cc: stable@vger.kernel.org on all stable patch candidates.」工具確實會拿 <code>Fixes:</code> 去挑候選（文件提到 AUTOSEL 和掃描 <code>Fixes:</code> 的腳本），但不要靠它。</p>', { kind: 'warn', title: '常見誤會' })
.p('不公開的安全漏洞走另一條路：標記用 <code>Cc: stable@kernel.org</code>（沒有 <code>vger</code>），寄到那個位址的信不會投遞到任何地方，避免 <code>git send-email</code> 自動把修正寄出去而曝光。安全問題先讀 <code>security-bugs.rst</code>。',
  { cite: [DOC + 'stable-kernel-rules.rst', 'Use ``Cc: stable@kernel.org`` instead when fixing unpublished vulnerabilities'] })
.conclude('<b>手法：修正只往一個方向流（先 mainline，再往回送）</b>，新舊版本不會各修各的。',
  { proof: '規則清單：已在 mainline、含 context 不超過 100 行、修真的有人受害的 bug 或只加 device ID。', cite: [DOC + 'stable-kernel-rules.rst', 'It cannot be bigger than 100 lines, with context.'] })

.section('讓你的修改基於正確的樹', {
  goal: '拿到一個修改，能說出它的 base 和寄送時機。',
  problem: '同一個子系統常常不只一棵樹。base 選錯，patch 套不上去，或是新功能在不收新功能的時候寄出。reviewer 第一件事就會退回。' })
.p('網路子系統是最清楚的例子。它有兩棵樹：<code>net</code> 收既有程式的修正，<code>net-next</code> 收下一版的新東西。查 <code>MAINTAINERS</code> 就看得到：')
.code({ file: 'MAINTAINERS', fn: 'NETWORKING [GENERAL]', end: 'netdev/net-next.git',
  focus: { p: 'maintainer-netdev.rst', t1: 'netdev/net.git', t2: 'netdev/net-next.git' } })
.p('<code>P:</code> 指向這個子系統自己的規則文件。<b>寄之前先讀它</b>。netdev 要求標題註明目標樹：<code>[PATCH net]</code> 或 <code>[PATCH net-next]</code>。merge window 期間 <code>net-next</code> 關閉，新功能不要寄，只能寄標明 RFC 的版本徵求意見。',
  { cite: [DOC + 'maintainer-netdev.rst', 'Do not send new ``net-next`` content to netdev during the'] })
.fig({ type: 'flow', id: 'base', title: '選 base 的順序', nodes: [
    { id: 'b-q', label: '子系統有 P: 文件或 T: 樹？', sub: 'MAINTAINERS', kind: 'note', col: 1, row: 1 },
    { id: 'b-sub', label: '照它指定的樹', sub: '例：net / net-next', kind: 'ok', col: 2, row: 1 },
    { id: 'b-main', label: 'mainline 的 tag', sub: 'rc 或正式版', kind: 'ok', col: 2, row: 2 } ],
  edges: [ { from: 'b-q', to: 'b-sub', kind: 'pass', label: '有指定' }, { from: 'b-q', to: 'b-main', kind: 'pass', label: '沒有', route: 'vh' } ],
  caption: '以 mainline 為 base 時，挑一個有名字的點（-rc 或正式版），不要從歷史中間任意分支。' })
.p('一般的起點是 mainline；需要時才改用 -mm、linux-next 或子系統樹。',
  { cite: [DOC + '5.Posting.rst', 'a patch should be based on the current mainline as found in'] })
.conclude('<b>先查規則再動手</b>：<code>T:</code> 給樹，<code>P:</code> 給該子系統的額外規矩。',
  { proof: '<code>./scripts/get_maintainer.pl --nogit --nogit-fallback --scm --no-email --no-l -f net/core/dev.c</code> 印出 <code>netdev/net.git</code>、<code>netdev/net-next.git</code>、<code>torvalds/linux.git</code> 三行。' })

.verify('<p>在原始碼樹根目錄查兩個檔案的樹在哪：</p>' + pre(`
$ ./scripts/get_maintainer.pl --nogit --nogit-fallback --scm --no-email --no-l -f net/core/dev.c
git git://git.kernel.org/pub/scm/linux/kernel/git/netdev/net.git
git git://git.kernel.org/pub/scm/linux/kernel/git/netdev/net-next.git
git git://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git

$ ./scripts/get_maintainer.pl --nogit --nogit-fallback --scm --no-email --no-l -f mm/slub.c
git git://git.kernel.org/pub/scm/linux/kernel/git/mm/slab.git slab/for-next
git git://git.kernel.org/pub/scm/linux/kernel/git/akpm/mm
quilt git://git.kernel.org/pub/scm/linux/kernel/git/akpm/25-new
git git://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git`) +
'<p>對照本回目標：<code>net/core/dev.c</code> 的 bug fix 基於 <code>net</code>、標題寫 <code>[PATCH net]</code>；它的新功能基於 <code>net-next</code>，而且 merge window 期間不寄。<code>mm/slub.c</code> 的修改看 <code>slab</code> 樹。</p>')
.next('知道要進哪棵樹了。下一個問題：信要寄給誰？下回讀 <code>MAINTAINERS</code> 和 <code>get_maintainer.pl</code>。')
.emit();
