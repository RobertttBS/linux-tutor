'use strict';
const { P, r, esc, pre, DOC, series } = require('./_common.js');
const GM = 'scripts/get_maintainer.pl';

P.chapter({ series, n: 2 })

.recall('上回說到：patch 要基於正確的樹，再經過 maintainer 一層一層往上收。假設你在 <code>lib/</code> 修好了一個 bug。第一個實際問題是：這封信要寄給誰？')

.section('讓每個檔案都查得到負責人', {
  goal: '你能讀懂 <code>MAINTAINERS</code> 的一節，知道每一行是什麼意思。',
  problem: 'kernel 沒有自動指派 reviewer 的伺服器。幾千個子系統、幾萬個檔案，誰管哪裡這件事會一直變動。需要一份跟程式碼放在一起、能用工具讀、改它也走同一套審查流程的清單。' })
.p('答案是頂層的純文字檔 <code>MAINTAINERS</code>。檔頭定義了每個欄位：')
.code({ file: 'MAINTAINERS', fn: 'M: *Mail* patches to', end: 'P: *Subsystem Profile* document', 
  focus: { m: 'M: *Mail* patches to', rv: 'R: Designated *Reviewer*', l: 'L: *Mailing list*', s: 'S: *Status*', o: 'Orphan:' } })
.p('<code>S:</code> 是現況，寄之前值得看一眼。<code>Supported</code> 表示有人領薪水照顧；<code>Maintained</code> 表示有人在看；<code>Odd Fixes</code> 只偶爾收；<code>Orphan</code> 沒有人。往後面是比對規則的欄位：')
.code({ file: 'MAINTAINERS', fn: 'F: *Files* and directories wildcard patterns.', end: 'N:	[^a-z]tegra',
  focus: { slash: 'A trailing slash includes all files', dir: 'F:	drivers/net/	all files in and below', star: 'F:	drivers/net/*	all files in drivers/net, but not below', x: 'X: *Excluded* files' } })
.p('<code>F:</code> 是路徑樣式，<code>X:</code> 是排除，<code>N:</code> 是對路徑做 regex。注意結尾：<code>drivers/net/</code> 包含子目錄，<code>drivers/net/*</code> 不包含。這個差別等一下會真的影響收件人。')
.fig({ type: 'struct', id: 'sec', name: 'LIBRARY CODE（完整一節）', fields: [
    { id: 'f-m', name: 'M:', val: 'Andrew Morton', note: '寄給他' },
    { id: 'f-l', name: 'L:', val: 'linux-kernel@vger.kernel.org', note: '副本給這個 list' },
    { id: 'f-s', name: 'S:', val: 'Supported' },
    { id: 'f-t', name: 'T:', val: 'akpm/mm.git mm-nonmm-unstable', note: '他的樹' },
    { id: 'f-f', name: 'F:', val: 'lib/*', note: '只有 lib/ 這一層', cls: 'hot' } ] })
.conclude('<b>手法：把「誰負責」寫成版本控制裡的資料</b>，改負責人就是送一個 patch。',
  { proof: 'v7.4 的 <code>MAINTAINERS</code>：<code>S:	Maintained</code> 2285 行、<code>Supported</code> 825 行、<code>Orphan</code> 145 行。', cite: ['MAINTAINERS', 'LIBRARY CODE'] })

.section('讓 patch 自己決定收件人', {
  goal: '把 patch 檔丟給一支腳本，直接得到名單。',
  problem: '手動查表會漏：一個 patch 常常改好幾個目錄，每個目錄屬於不同的節。要有工具從 patch 本身讀出改了哪些檔案。' })
.p('<code>scripts/get_maintainer.pl</code> 吃 patch 檔或（加 <code>-f</code>）原始碼路徑。給 patch 時，它一行一行掃：')
.code({ file: GM, fn: '	    } elsif (m/^Fixes:\\s+([0-9a-fA-F]{6,40})/) {', end: '#Now parsing the actual patch', 
  focus: { fx: 'push(@fixes, $1) if ($email_fixes);', pp: 'm/^\\+\\+\\+\\s+(\\S+)/ or', push: 'push(@files, $filename);' } })
.p('<code>+++</code> 和 <code>---</code> 開頭的行給出檔案路徑。它也順手記下 <code>Fixes:</code> 後面的 commit ID，第 4 節用到。')
.p('自己跑之前，先建好練習用的 repo。後面每一回都用同一份。進 VM（<code>tools/vm.sh bash</code>，會停在教材根目錄）執行一次：')
.p(pre(`
$ sh apps/ch25-lab/setup-repo.sh
repo: /home/<你的帳號>/ch25-lab（停在 main）
9d5e6d4dcb44 lib: ch25_ring: shorten header comment
fa845bf9e880 lib: ch25_ring: simplify space calculation
f32c5c3956d2 lib: ch25_ring: add ring space helper
修正（分支 fix-ring-space）：
44038cbcdb42 lib: ch25_ring: fix off-by-one in ch25_ring_space()
bad/0001-Fixed-the-ring-bug.patch
demo
out/0001-lib-ch25_ring-fix-off-by-one-in-ch25_ring_space.patch`))
.fig({ type: 'table', id: 'lab', title: '~/ch25-lab 裡有什麼', cols: ['東西', '內容', '哪一回用'], rows: [
    { cells: ['分支 <code>main</code>', '3 個 commit，第 2 個弄壞了函式', '第 3、6 回'] },
    { cells: ['分支 <code>fix-ring-space</code>', '修正那個 bug 的 commit', '第 3、4、6 回'] },
    { cells: ['<code>out/0001-*.patch</code>', '修正做成的 patch 檔', '第 2、4、6 回'] },
    { cells: ['<code>bad/0001-*.patch</code>', '故意寫得很爛的 patch', '第 4 回'] },
    { cells: ['<code>demo/</code>', '故意寫壞的小 module', '第 4 回'] } ],
  caption: '作者和日期固定，所以你會得到同樣的 commit ID。想重來就先刪掉 ~/ch25-lab 再跑一次。' })
.p('patch 的內容第 3 回才解釋，現在只看它會寄給誰。到原始碼樹根目錄（<code>cd /Volumes/LinuxSrc/linux</code>）跑：')
.p(pre(`
$ ./scripts/get_maintainer.pl --nogit --nogit-fallback ~/ch25-lab/out/0001-*.patch
Andrew Morton <akpm@linux-foundation.org> (maintainer:LIBRARY CODE)
linux-kernel@vger.kernel.org (open list:LIBRARY CODE)
fatal: ambiguous argument 'fa845bf9e880': unknown revision or path not in the working tree.
Use '--' to separate paths from revisions, like this:
'git <command> [<revision>...] -- [<file>...]'`))
.p('前兩行就是名單：一個人、一個 list，括號說明理由。下面的 <code>fatal:</code> 也有意義：腳本拿著 <code>Fixes:</code> 的 ID 去問 git，而這棵樹裡沒有那個 commit（它在我們的練習 repo）。結束碼仍是 0，名單照樣可用。<code>lib/ch25_ring.c</code> 這個檔在 kernel tree 裡也不存在；給 patch 時腳本只比對路徑字串。')
.aside('<p><code>--nogit</code> 和 <code>--nogit-fallback</code> 叫腳本不要翻 git 歷史。為什麼在這份教材要加，第 4 節說明。</p>', { kind: 'note' })
.conclude('<b>手法：收件人從修改內容推導，不靠作者的記憶</b>。',
  { proof: '上面的實際輸出：<code>akpm</code>（maintainer）和 <code>linux-kernel</code>（open list），都來自 <code>LIBRARY CODE</code> 一節。' })

.section('讓樣式比對只抓到真正負責的節', {
  goal: '你能解釋為什麼兩個都在 <code>lib/</code> 底下的檔案，收件人完全不同。',
  problem: '<code>MAINTAINERS</code> 最後有一節 <code>THE REST</code>，樣式是 <code>*</code> 和 <code>*/</code>，比到所有檔案。如果照單全收，每個 patch 都會寄給 Linus。樣式之間也會重疊。' })
.p('單一樣式怎麼比對：')
.code({ file: GM, fn: 'sub file_match_pattern {', focus: { sl: "if (substr($pattern, -1) eq \"/\") {", depth: 'if ($s1 == $s2 || $pattern =~ /\\(\\?:/) {' } })
.p('樣式結尾是 <code>/</code>：路徑開頭符合就算，子目錄全包。否則還要求兩邊的 <code>/</code> 數量相同。所以 <code>lib/*</code> 比得到 <code>lib/list_debug.c</code>，比不到 <code>lib/tests/list-test.c</code>。')
.p('下圖的兩個檔案都在 <code>lib/</code> 底下，看各自落在哪個框裡。')
.fig({ type: 'tree', id: 'pat', title: 'lib/* 只包到這一層，lib/ 才包到底',
  alt: 'lib 目錄裡有 list_debug.c 和子目錄 tests，tests 裡有 list-test.c。樣式 lib/* 只比得到第一層的 list_debug.c；假設寫成結尾是斜線的 lib/，連 tests 裡的檔案都比得到',
  width: 390, height: 256, legend: 'LIBRARY CODE 實際寫的是 lib/*，最外框的 lib/ 是拿來對照的假設寫法。綠色是 lib/* 比得到的檔案，灰色是比不到的。',
  items: {
    o: { shape: 'box', x: 195, y: 128, w: 374, h: 240 },
    ot: { shape: 'text', x: 20, y: 26, label: '如果改寫成 lib/：兩個檔案都算', size: 14, anchor: 'start' },
    i: { shape: 'box', x: 195, y: 92, w: 342, h: 82, tone: 'accent' },
    it: { shape: 'text', x: 36, y: 68, label: '實際寫 lib/*：只有這一格算', size: 14, anchor: 'start' },
    f1: { shape: 'box', x: 195, y: 104, w: 230, h: 40, label: 'lib/list_debug.c', tone: 'ok' },
    d: { shape: 'box', x: 195, y: 192, w: 342, h: 92, tone: 'mute' },
    dt: { shape: 'text', x: 36, y: 166, label: '子目錄 lib/tests/：多一條斜線', size: 14, anchor: 'start' },
    f2: { shape: 'box', x: 195, y: 206, w: 230, h: 40, label: 'lib/tests/list-test.c', tone: 'mute' } },
  edges: {}, hot: ['f2'] })
.p('<code>MAINTAINERS</code> 另有一節指名 <code>lib/tests/list-test.c</code>，所以它有自己的收件人。')
.code({ file: GM, fn: '# THE REST matches every file, so only fall back to it when no', end: 'delete $hash{$the_rest};' })
.p('<code>THE REST</code> 只是保底：只要有別的節提供了 mailing list，它就被丟掉。三個實測：')
.fig({ type: 'table', id: 'match', title: '同樣的指令，-f 三個不同檔案', cols: ['檔案', '中的節', '名單'], rows: [
    { id: 'm1', cells: ['<code>lib/list_debug.c</code>', 'LIBRARY CODE（<code>lib/*</code>）', 'akpm、linux-kernel'] },
    { id: 'm2', cells: ['<code>lib/tests/list-test.c</code>', 'LIST KUNIT TEST（指名這個檔）', 'David Gow、linux-kselftest、kunit-dev'] },
    { id: 'm3', cells: ['<code>kernel/groups.c</code>', '只剩 THE REST', 'linux-kernel（沒有人名）'] } ],
  caption: '指令：./scripts/get_maintainer.pl --nogit --nogit-fallback -f <檔案>' })
.p('第三列值得注意。<code>THE REST</code> 的 <code>M:</code> 是 Linus，但腳本預設把他從收件人拿掉。結果只有一個 list。投稿指南也要你盡量<b>不要</b>寄給他。',
  { cite: [[DOC + 'submitting-patches.rst', 'so typically you should do your best to -avoid-'], [GM, '@email_to = grep($_->[0] !~ /${email_address}/, @email_to);']] })
.aside('<p>找不到任何 maintainer 時，投稿指南指定的最後收件人是 Andrew Morton；list 的保底是 linux-kernel。</p>', { kind: 'deep' })
.conclude('<b>手法：有一個比到所有東西的保底規則，但只在沒有更精確的規則時才用</b>。',
  { proof: '<code>-f lib/tests/list-test.c</code> 的輸出裡沒有 akpm；<code>-f lib/list_debug.c</code> 有。' })

.section('讓引入 bug 的人也收到信', {
  goal: '知道 <code>Fixes:</code> 會改變名單，以及 shallow clone 上的限制。',
  problem: '最有能力判斷你的修正對不對的人，常常是寫出那個 bug 的人。<code>MAINTAINERS</code> 裡不一定有他。git 歷史裡有。' })
.p('腳本在最後對每個記下的 <code>Fixes:</code> ID，去 git 找那個 commit 的簽名者，加上 <code>blamed_fixes</code> 角色：')
.code({ file: GM, fn: 'foreach my $fix (@fixes) {', end: 'vcs_add_commit_signers($fix, "blamed_fixes");', focus: { c: 'vcs_add_commit_signers($fix, "blamed_fixes");' } })
.p('這需要 repo 裡真的有那個 commit。<code>apps/ch25-lab/maintainer-demo.sh</code> 做一個暫時的假 kernel tree：用練習 repo 的歷史，加上指向真原始碼頂層檔案的連結。回到教材根目錄，用它跑同一個 patch：')
.p(pre(`
$ sh apps/ch25-lab/maintainer-demo.sh ~/ch25-lab/out/0001-*.patch
Andrew Morton <akpm@linux-foundation.org> (maintainer:LIBRARY CODE)
Bob Refactor <bob@example.org> (blamed_fixes:1/1=100%)
linux-kernel@vger.kernel.org (open list:LIBRARY CODE)`))
.p('多了一個人：<code>Bob Refactor</code>，就是那個把 <code>- 1</code> 刪掉的 commit 的簽名者。所以 <code>Fixes:</code> 不只是紀錄，它會改變誰看得到你的修正。')
.p('腳本另外會在<b>沒有精確比中</b>的檔案上，用最近一年的 git 簽名者補人（git fallback）。本教材的原始碼是 <code>--depth 1</code> 的 shallow clone，歷史只有一個 commit。在 <code>kernel/groups.c</code> 上不加 <code>--nogit</code>，腳本印出 <code>Bad divisor in main::vcs_assign: 0</code>，沒有補到任何人。<b>要寄真的 patch，用有完整歷史的 clone。</b>')
.p('回到剛才那個 patch。下圖從頭走一次，看名單上的每個人是哪一步加進來的。程式碼是 Perl：<code>push(@x, 值)</code> 把值加進陣列，<code>$1</code> 是剛才比對抓到的字，<code>$hash{…}</code> 是查表。')
.fig({ type: 'anim', id: 'list', title: '名單是從 patch 一步一步長出來的',
  alt: '從 patch 讀出 Fixes 的 ID 和檔案路徑。路徑比中 LIBRARY CODE 和 THE REST 兩節，THE REST 被丟掉，留下的一節給出 Andrew Morton 和 linux-kernel，最後再加上 Fixes 指到的 commit 的簽名者 Bob',
  width: 390, height: 324, legend: '結果和本節的實測輸出相同。程式碼節錄自主程式和 get_maintainers()，「…」是省略的部分；第 1 步還沒開始讀，所以沒有標出哪一行。這個 patch 有精確比中的節，不會用近期的 git 簽名者補人，所以沒畫。',
  code: { cite: GM,
    lines: ['# 主程式：先讀到 Fixes:，再讀到 +++', 'push(@fixes, $1) if ($email_fixes);', 'push(@files, $filename);',
      '# get_maintainers()：$tvi 是某一節', 'if (file_match_pattern(…) && …) {', '    $hash{$tvi} = $value_pd; }',
      'if (… $_ != $the_rest &&', '    section_has_list($_) …) {', '    delete $hash{$the_rest}; }', 'add_categories($line, ""); # 留下的節',
      'foreach my $fix (@fixes) {', '    vcs_add_commit_signers($fix, …); }'],
    src: [[], null, null, [], ['if (file_match_pattern($file, $value)) {', 'if ($pattern_depth == 0 ||'], ['$hash{$tvi} = $value_pd;', '}'],
      ['if (defined($the_rest) &&', 'grep { $_ != $the_rest && section_has_list($_) } keys %hash) {'], ['grep { $_ != $the_rest && section_has_list($_) } keys %hash) {'], ['delete $hash{$the_rest};', '}'], 'add_categories($line, "");',
      null, ['vcs_add_commit_signers($fix, "blamed_fixes");', '}']] },
  items: {
    p: { shape: 'box', x: 195, y: 30, w: 180, h: 44, label: '你的 patch', tone: 'accent' },
    f: { shape: 'box', x: 100, y: 110, w: 170, h: 40, label: 'lib/ch25_ring.c' },
    x: { shape: 'box', x: 300, y: 110, w: 160, h: 40, label: 'Fixes: fa845bf' },
    s1: { shape: 'box', x: 68, y: 196, w: 126, h: 48, label: 'LIBRARY CODE', sub: '樣式 lib/*' },
    s2: { shape: 'box', x: 195, y: 196, w: 98, h: 48, label: 'THE REST', sub: '樣式 */' },
    c: { shape: 'box', x: 322, y: 196, w: 122, h: 48, label: '那個 commit', sub: '簽名的是 Bob' },
    o1: { shape: 'box', x: 76, y: 290, w: 140, h: 48, label: 'Andrew Morton', sub: '和 linux-kernel', tone: 'ok' },
    o2: { shape: 'box', x: 320, y: 290, w: 124, h: 48, label: 'Bob Refactor', sub: 'blamed_fixes', tone: 'ok' },
    ol: { shape: 'text', x: 202, y: 290, label: '收件人', size: 14 } },
  edges: { a: { from: 'p', to: 'f' }, b: { from: 'p', to: 'x' }, m1: { from: 'f', to: 's1' }, m2: { from: 'f', to: 's2' },
    g1: { from: 's1', to: 'o1' }, n1: { from: 'x', to: 'c' }, g2: { from: 'c', to: 'o2' } },
  hidden: ['f', 'x', 's1', 's2', 'c', 'o1', 'o2', 'ol', 'a', 'b', 'm1', 'm2', 'g1', 'n1', 'g2'],
  steps: [
    { say: '手上只有一個 patch 檔，還不知道要寄給誰。', hot: ['p'] },
    { say: '讀到 Fixes: 那一行，先記下 commit ID，最後才用。', line: 1, show: ['x', 'b'], hot: ['x'] },
    { say: '再往下讀到 diff，記下改了哪個檔。', line: 2, show: ['f', 'a'], hot: ['f'] },
    { say: '拿路徑比對 MAINTAINERS 的每一節。中了兩節，因為 THE REST 什麼檔案都比得到。', line: 5, show: ['s1', 's2', 'm1', 'm2'], hot: ['s1', 's2'] },
    { say: 'THE REST 以外還有一節有 mailing list，所以保底的 THE REST 被丟掉。', line: 8, hide: ['m2'], set: { s2: { tone: 'mute', sub: '丟掉' } }, hot: ['s2'] },
    { say: '留下的那一節給出一個人和一個 list。', line: 9, show: ['o1', 'g1', 'ol'], hot: ['o1'] },
    { say: '最後去 git 找 Fixes: 指的 commit，把簽名的人也加進名單。', line: 11, show: ['c', 'n1', 'o2', 'g2'], hot: ['c', 'o2'] } ] })
.p('名單有兩個主要來源：<code>MAINTAINERS</code> 依路徑給出負責人，<code>Fixes:</code> 依歷史給出寫了那個 bug 的人。')
.conclude('<b>手法：清單給固定的負責人，歷史給最了解那幾行的人</b>，兩者合起來。',
  { proof: '假 tree 裡的輸出多出 <code>Bob Refactor ... (blamed_fixes:1/1=100%)</code>。' })

.section('讓討論公開而且查得到', {
  goal: '知道信寄到 list 之後發生什麼事，以及什麼時候不能公開寄。',
  problem: '名單裡有 mailing list。只寄給 maintainer 本人不是比較不打擾嗎？' })
.p('審查意見、拒絕理由、設計取捨，都留在 list 的信裡。私下寄的話，別人看不到，也沒辦法補充。netdev 的文件明講：不要私下聯絡 maintainer 或 reviewer 要求特別注意。',
  { cite: [DOC + 'maintainer-netdev.rst', "Don't reach out to maintainers or reviewers via private email"] })
.p('list 有公開存檔 <b>lore.kernel.org</b>。每封信有唯一的 <code>Message-ID</code>，拿它就能組出永久連結 <code>https://lore.kernel.org/&lt;Message-ID&gt;</code>。commit message 裡的 <code>Link:</code> 就是這樣指回討論。',
  { cite: [DOC + 'submitting-patches.rst', 'When linking to mailing list archives, preferably use the lore.kernel.org'] })
.p('收件原則：一定寄給子系統的 maintainer 和 list。沒有專屬 list 的才用 linux-kernel。不要灑給不相關的人。回覆時保留原本所有的 <code>Cc:</code>。',
  { cite: [[DOC + 'submitting-patches.rst', 'You should also normally choose at least one mailing list'], [DOC + '2.Process.rst', 'preserve']] })
.aside('<p><b>例外：安全問題。</b>投稿指南要你先讀 <code>security-bugs.rst</code>，它說明哪些 bug 要私下處理、寄給誰。大多數這類修正仍然公開寄，但<b>重現程式和 exploit 絕對不能公開貼</b>。</p>', { kind: 'warn', title: '寄之前先判斷' })
.conclude('<b>手法：讓審查紀錄變成公開、可引用的資料</b>，幾年後追 bug 的人能讀到當時的理由。',
  { proof: '投稿指南給的連結格式：<code>Link: https://lore.kernel.org/30th.anniversary.repost@klaava.Helsinki.FI</code>。', cite: [DOC + 'submitting-patches.rst', 'Link: https://lore.kernel.org/30th.anniversary.repost'] })

.verify('<p>對 v7.4 的原始碼樹實際跑過：</p>' + pre(`
$ ./scripts/get_maintainer.pl --nogit --nogit-fallback -f mm/slub.c
Vlastimil Babka <vbabka@kernel.org> (maintainer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
Harry Yoo <harry@kernel.org> (maintainer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
Hao Li <hao.li@linux.dev> (reviewer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
Christoph Lameter <cl@gentwo.org> (reviewer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
David Rientjes <rientjes@google.com> (reviewer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
Roman Gushchin <roman.gushchin@linux.dev> (reviewer:MEMORY MANAGEMENT - SLAB ALLOCATOR)
Andrew Morton <akpm@linux-foundation.org> (maintainer:MEMORY MANAGEMENT)
linux-mm@kvack.org (open list:MEMORY MANAGEMENT - SLAB ALLOCATOR)`) +
'<p>對照本回目標：你能看出前兩個是 slab 的 maintainer（<code>M:</code>），四個是 reviewer（<code>R:</code>），akpm 因為上一層的記憶體管理節而在名單上，最後是 list。</p>')
.next('收件人有了。下一回寫內容：找出弄壞它的 commit，寫出一個審得下去的 patch。')
.emit();
