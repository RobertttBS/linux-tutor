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
.p('<code>+++</code> 和 <code>---</code> 開頭的行給出檔案路徑。它也順手記下 <code>Fixes:</code> 後面的 commit ID，下一節用到。用我們的例子跑一次（在原始碼樹根目錄）：')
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
.p('這需要 repo 裡真的有那個 commit。<code>apps/ch25-lab/maintainer-demo.sh</code> 做一個暫時的假 kernel tree：用練習 repo 的歷史，加上指向真原始碼頂層檔案的連結。在裡面跑同一個 patch：')
.p(pre(`
$ sh apps/ch25-lab/maintainer-demo.sh ~/ch25-lab/out/0001-*.patch
Andrew Morton <akpm@linux-foundation.org> (maintainer:LIBRARY CODE)
Bob Refactor <bob@example.org> (blamed_fixes:1/1=100%)
linux-kernel@vger.kernel.org (open list:LIBRARY CODE)`))
.p('多了一個人：<code>Bob Refactor</code>，就是那個把 <code>- 1</code> 刪掉的 commit 的簽名者。所以 <code>Fixes:</code> 不只是紀錄，它會改變誰看得到你的修正。')
.p('腳本另外會在<b>沒有精確比中</b>的檔案上，用最近一年的 git 簽名者補人（git fallback）。本教材的原始碼是 <code>--depth 1</code> 的 shallow clone，歷史只有一個 commit。在 <code>kernel/groups.c</code> 上不加 <code>--nogit</code>，腳本印出 <code>Bad divisor in main::vcs_assign: 0</code>，沒有補到任何人。<b>要寄真的 patch，用有完整歷史的 clone。</b>')
.fig({ type: 'flow', id: 'src', title: '名單的三個來源', nodes: [
    { id: 's-m', label: 'MAINTAINERS', sub: 'M: R: L:', kind: 'mem', col: 1, row: 1 },
    { id: 's-f', label: 'Fixes: 指的 commit', sub: 'blamed_fixes', kind: 'mem', col: 1, row: 2 },
    { id: 's-g', label: '近期 git 簽名者', sub: '沒精確比中時', kind: 'note', col: 1, row: 3 },
    { id: 's-o', label: '收件人', kind: 'ok', col: 2, row: 2 } ],
  edges: [ { from: 's-m', to: 's-o', kind: 'data' }, { from: 's-f', to: 's-o', kind: 'data' }, { from: 's-g', to: 's-o', kind: 'data', dashed: true } ] })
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
