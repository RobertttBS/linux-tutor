'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('上回看到 <code>read()</code> 從例外向量走到 <code>vfs_read()</code>。前半段在 <code>arch/arm64/</code>，後半段在 <code>fs/</code>。這回看整棵樹怎麼分，以及哪些部分會被編譯。')

.section('讓目錄告訴你該往哪裡找', {
  goal: '看到一個問題，能猜到它在哪個目錄、由誰維護。',
  problem: '原始碼樹有三萬多個 <code>.c</code> 檔。全文搜尋會給你幾百個結果，其中很多屬於別的架構或別的 driver。需要先把範圍縮小。' })
.p('最上層的目錄就是第一層分類。根目錄的 <code>Kbuild</code> 檔列出哪些目錄要進去編：')
.code({ file: 'Kbuild', fn: '# Ordinary directory descending', end: 'obj-$(CONFIG_DRM_HEADER_TEST)	+= include/',
  focus: { arch: 'obj-y			+= arch/$(SRCARCH)/', kernel: 'obj-y			+= kernel/', mm: 'obj-y			+= mm/', fs: 'obj-y			+= fs/', net: 'obj-$(CONFIG_NET)	+= net/' },
  note: '<code>obj-y += 目錄/</code> 的意思是「進這個目錄，把它產生的目的檔連進 vmlinux」。' })
.fig({ type: 'table', id: 'dirs', title: '常去的目錄', cols: ['目錄', '裡面是什麼'], rows: [
  { cells: ['<code>arch/arm64/</code>', '只有 arm64 需要的部分：開機、例外入口、page table 格式、TLB'] },
  { cells: ['<code>kernel/</code>', '排程、鎖、時間、中斷的通用部分、module 載入'] },
  { cells: ['<code>mm/</code>', '記憶體管理'] },
  { cells: ['<code>fs/</code>、<code>net/</code>、<code>block/</code>', 'VFS 和各檔案系統、網路、block 層'] },
  { cells: ['<code>drivers/</code>', '裝置 driver，量最大'] },
  { cells: ['<code>include/linux/</code>', '子系統之間的介面'] },
  { cells: ['<code>include/asm-generic/</code>', '架構沒有自己版本時用的預設實作'] },
  { cells: ['<code>Documentation/</code>', '規則和設計說明'] } ] })
.p('<code>$(SRCARCH)</code> 只會是一個架構。樹裡有二十多個 <code>arch/</code> 子目錄，你讀 arm64 時其他的全部可以排除。搜尋時常見的做法是限定路徑：<code>git grep 名稱 -- arch/arm64 include kernel mm</code>。')
.p('要知道一段程式歸誰管、patch 寄到哪裡，查根目錄的 <code>MAINTAINERS</code>。每一條用 <code>F:</code> 列出它管的路徑：')
.code({ file: 'MAINTAINERS', fn: 'EXT4 FILE SYSTEM', end: 'F:	fs/ext4/', focus: { m: "M:	\"Theodore Ts'o\" <tytso@mit.edu>", l: 'L:	linux-ext4@vger.kernel.org', f: 'F:	fs/ext4/' } })
.p('不用自己比對。給腳本一個檔案路徑即可：')
.p('<code>scripts/get_maintainer.pl --no-git --no-git-fallback -f arch/arm64/kernel/head.S</code>')
.p('它輸出 Catalin Marinas、Will Deacon、Mark Rutland 和 <code>linux-arm-kernel</code> 郵件列表。兩個 <code>--no-git</code> 選項是因為本教材的樹是 shallow clone，沒有歷史可查。')
.conclude('<b>目錄回答「哪一層」，<code>MAINTAINERS</code> 回答「哪個子系統、找誰」。</b>',
  { proof: '上面的 <code>get_maintainer.pl</code> 指令在本機實際跑過；對 <code>fs/ext4/file.c</code> 會多列出 <code>linux-ext4@vger.kernel.org</code>。' })

.section('讓一個選項決定整個檔案要不要編', {
  goal: '能解釋為什麼某個 <code>.o</code> 存在，另一個不存在。',
  problem: '同一棵樹要能編出手錶的 kernel，也要能編出伺服器的 kernel。不能靠手改 Makefile。需要一份「功能清單」，而且功能之間有相依。' })
.p('清單由 <code>Kconfig</code> 檔描述。根目錄的 <code>Kconfig</code> 用 <code>source</code> 把各子目錄的串起來。以 ext4 為例：')
.code({ file: 'fs/ext4/Kconfig', fn: 'config EXT4_FS', near: 2, end: 'select FS_ENCRYPTION_ALGS if FS_ENCRYPTION', focus: { tri: 'tristate "The Extended 4 (ext4) filesystem"', sel: 'select JBD2' } })
.p('<code>tristate</code> 表示三個值：<code>y</code> 編進 vmlinux，<code>m</code> 編成 module，<code>n</code> 不編。<code>bool</code> 只有 <code>y</code> 和 <code>n</code>。<code>depends on</code> 是「前提不成立就不能開」。<code>select</code> 是反向的：「開我就強制開它」。')
.p('你選的結果寫進 build 目錄的 <code>.config</code>。Makefile 直接把值當成清單名稱的一部分：')
.code({ file: 'fs/Makefile', fn: 'obj-$(CONFIG_EXT4_FS)		+= ext4/', end: 'obj-$(CONFIG_EXT4_FS)		+= ext4/', focus: { d: 'obj-$(CONFIG_EXT4_FS)		+= ext4/' } })
.code({ file: 'fs/ext4/Makefile', fn: 'obj-$(CONFIG_EXT4_FS) += ext4.o', end: 'ext4-$(CONFIG_EXT4_FS_SECURITY)		+= xattr_security.o', focus: {
    obj: 'obj-$(CONFIG_EXT4_FS) += ext4.o', acl: 'ext4-$(CONFIG_EXT4_FS_POSIX_ACL)	+= acl.o' } })
.p('<code>CONFIG_EXT4_FS=y</code> 時第一行變成 <code>obj-y += ext4.o</code>。<code>ext4.o</code> 由 <code>ext4-y</code> 清單裡的檔案組成。沒開的選項讓清單名變成 <code>ext4-</code>，沒人讀這個清單，檔案就不編。')
.fig({ type: 'chain', id: 'kb', title: '一個選項的兩條輸出', items: [
  { id: 'k', fn: 'Kconfig', depth: 0, note: '選項與相依' },
  { id: 'c', fn: '.config', depth: 1, note: '你的選擇' },
  { id: 'mk', fn: 'auto.conf', depth: 2, note: 'make 讀：編哪些檔' },
  { id: 'h', fn: 'autoconf.h', depth: 2, note: 'C 讀：開哪些分支' } ] })
.aside('<p>原始碼註解和文件都提醒：<code>select</code> 不檢查被選者的相依，亂用會產生不合法的組合。新增選項時，優先用 <code>depends on</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：把「要不要」做成資料</b>，Makefile 只寫 <code>obj-$(CONFIG_X) += x.o</code>。新增 driver 時不用改任何中央清單。',
  { proof: '<code>apps/ch01-lab/kbuild.sh</code>：<code>fs/ext4</code> 有 60 個 <code>.c</code>，B1 只有 35 個 <code>.o</code>。<code>acl.o</code> 在（<code>POSIX_ACL=y</code>），<code>verity.o</code> 不在（<code>FS_VERITY</code> 沒開）。', cite: ['Documentation/kbuild/kconfig-language.rst', 'select should be used with care. select will force'] })

.section('讓同一個選項也決定檔案裡的分支', {
  goal: '讀到條件編譯時，知道哪一段在你的映像裡。',
  problem: '一個功能常常只需要在某個函式裡多兩行。為兩行拆一個檔案不划算。C 程式也得看得到設定值。' })
.p('建置系統把選擇轉成 <code>include/generated/autoconf.h</code>，每個編譯單元都先 include 它。<code>=y</code> 定義 <code>CONFIG_X</code>，<code>=m</code> 定義的是 <code>CONFIG_X_MODULE</code>。所以 <code>#ifdef CONFIG_BTRFS_FS</code> 在 Btrfs 編成 module 時是<b>假</b>的。')
.p('第一種寫法是 <code>#ifdef</code>。ext4 的讀取函式裡有一段：')
.code({ file: 'fs/ext4/file.c', fn: 'static ssize_t ext4_file_read_iter(struct kiocb *iocb, struct iov_iter *to)', focus: {
    dio: 'if (iocb->ki_flags & IOCB_DIRECT)', gen: 'return generic_file_read_iter(iocb, to);' },
  note: '灰色的兩行是 <code>CONFIG_FS_DAX</code> 區塊。B1 沒開，前處理器直接刪掉。' })
.p('第二種寫法是 <code>IS_ENABLED()</code>。它在 C 的 <code>if</code> 裡用，<code>y</code> 和 <code>m</code> 都算真：')
.code({ file: 'include/linux/kconfig.h', fn: '#define IS_ENABLED(option) __or(IS_BUILTIN(option), IS_MODULE(option))', end: '#define IS_ENABLED(option) __or(IS_BUILTIN(option), IS_MODULE(option))', focus: { e: '#define IS_ENABLED(option) __or(IS_BUILTIN(option), IS_MODULE(option))' } })
.p('兩者產生的機器碼可以一樣，因為編譯器會刪掉 <code>if (0)</code>。差別在<b>編譯器有沒有看到那段程式</b>。coding style 建議優先用 <code>IS_ENABLED()</code>：被關掉的分支仍然要通過語法和型別檢查，不會放到某天有人打開選項才發現壞了。')
.p('把這兩節合起來，就能判斷一行 C 程式會不會編進映像。第一關要看的不只一個選項：從檔案、它併入的 <code>.o</code> 到上層目錄，每一層都要是 <code>=y</code> 或固定要編。順著粗箭頭往下看，再看每一關有誰從右邊離開：')
.fig({ type: 'tree', id: 'gate',
  title: '一行程式要過兩關，才會在 vmlinux 裡',
  alt: '由上往下兩個問題：檔案有沒有編、外面的 #ifdef 成不成立。兩關都過才進 vmlinux，沒過就從右邊離開，每個出口附一個 B1 的例子',
  width: 390, height: 418,
  legend: '粗箭頭是留在 vmlinux 的路。方框旁的小字是 B1 的真實例子。「一路」指檔案、它併入的 .o、上層目錄；有一層是 =m 就走右邊的 =m。',
  items: {
    src: { shape: 'box', x: 88, y: 28, w: 150, h: 36, label: '任選一行程式' },
    q1: { shape: 'box', x: 88, y: 130, w: 164, h: 60, label: '① 檔案有沒有編？', sub: 'Makefile 決定', tone: 'accent' },
    ko: { shape: 'box', x: 304, y: 92, w: 160, h: 36, label: '只進 .ko 檔', tone: 'mute' },
    koE: { shape: 'text', x: 304, y: 124, label: 'fs/btrfs/acl.c', size: 13 },
    no: { shape: 'box', x: 304, y: 176, w: 160, h: 36, label: '整個檔案不編', tone: 'mute' },
    noE: { shape: 'text', x: 304, y: 208, label: 'fs/ext4/verity.c', size: 13 },
    a1: { shape: 'text', x: 100, y: 188, label: '一路都是 =y，', size: 14, anchor: 'start' },
    a1b: { shape: 'text', x: 100, y: 210, label: '或固定要編', size: 14, anchor: 'start' },
    q2: { shape: 'box', x: 88, y: 270, w: 164, h: 60, label: '② #ifdef 成立嗎？', sub: '前處理器決定', tone: 'accent' },
    cut: { shape: 'box', x: 304, y: 270, w: 160, h: 36, label: '這一段被刪掉', tone: 'mute' },
    cutE: { shape: 'text', x: 304, y: 302, label: 'ext4_dax_read_iter(…)', size: 13 },
    a2: { shape: 'text', x: 100, y: 332, label: '是，或沒有 #ifdef', size: 14, anchor: 'start' },
    yes: { shape: 'box', x: 88, y: 386, w: 164, h: 44, label: '編進 vmlinux', tone: 'ok' },
    yesE: { shape: 'text', x: 182, y: 386, label: 'generic_file_read_iter(…)', size: 13, anchor: 'start' } },
  edges: {
    'src-q1': { from: 'src', to: 'q1' },
    'q1-ko': { from: 'q1', to: 'ko', label: '=m' },
    'q1-no': { from: 'q1', to: 'no', label: '沒開' },
    'q1-q2': { from: 'q1', to: 'q2' },
    'q2-cut': { from: 'q2', to: 'cut', label: '否' },
    'q2-yes': { from: 'q2', to: 'yes' } },
  hot: ['q1-q2', 'q2-yes'] })
.p('第一關最容易看錯的是 <code>fs/btrfs/acl.c</code>。它自己的選項 <code>CONFIG_BTRFS_FS_POSIX_ACL</code> 是 <code>=y</code>，但它併入的 <code>btrfs.o</code> 由 <code>CONFIG_BTRFS_FS=m</code> 決定，所以它只進 <code>btrfs.ko</code>。只要有一層是 <code>=m</code>，就不會進 vmlinux；只要有一層沒開，就不編。只跑 <code>make Image</code> 不會產生 <code>.ko</code>。')
.p('圖中第二關的兩個例子都在 <code>ext4_file_read_iter()</code> 裡：同一個檔案、同一個函式，一行留下，一行被刪掉。所以<b>檔案有編，不代表裡面每一行都在</b>。編進 <code>.ko</code> 的檔案同樣要過第二關。過了兩關，編譯器仍可能刪掉永遠不成立的分支，例如 <code>IS_ENABLED()</code> 為 0 的 <code>if</code>。')
.aside('<p>如果分支裡用到的符號在選項關閉時根本不存在（例如某個只在該選項下宣告的欄位），只能用 <code>#ifdef</code>。改程式時，最常見的疏漏是只用自己的 <code>.config</code> 編過。改到 <code>#ifdef</code> 區塊時，開和關各編一次。</p>', { kind: 'warn' })
.conclude('讀任何函式前先問：<b>這個 build 的 <code>.config</code> 是什麼</b>。沒有 <code>.config</code>，原始碼只是一組可能性。',
  { proof: '<code>autoconf.h</code> 裡是 <code>#define CONFIG_EXT4_FS 1</code> 和 <code>#define CONFIG_BTRFS_FS_MODULE 1</code>。<code>make Image</code> 之後 <code>fs/btrfs</code> 底下是 0 個 <code>.o</code>。', cite: ['Documentation/process/coding-style.rst', 'Within code, where possible, use the IS_ENABLED macro'] })

.section('讓設定改動真的生效', {
  goal: '打開一個選項時，知道它有沒有真的被打開。',
  problem: '你在 <code>.config</code> 加了 <code>CONFIG_FS_DAX=y</code>，重新編譯，功能卻沒有出現。建置沒有任何錯誤。' })
.p('<code>FS_DAX</code> 的宣告有兩個前提：')
.code({ file: 'fs/Kconfig', fn: 'config FS_DAX', near: 58, end: 'select DAX', focus: { d1: 'depends on MMU', d2: 'depends on ZONE_DEVICE' } })
.p('前提不成立的選項，<code>make olddefconfig</code> 會<b>直接丟掉</b>，不報錯。arm64 的 defconfig 沒開 <code>ZONE_DEVICE</code>。在一個暫時的 build 目錄實測：')
.fig({ type: 'table', id: 'dax', title: '手動加一行 CONFIG_FS_DAX=y', cols: ['時間點', '.config 裡和 FS_DAX 相關的行'], rows: [
  { cells: ['加完之後', '<code>CONFIG_FS_DAX=y</code>'] },
  { cells: ['跑 <code>make olddefconfig</code> 之後', '消失；<code># CONFIG_ZONE_DEVICE is not set</code>'], cls: 'bad' } ] })
.p('本教材的 <code>tools/build.sh</code> 在 defconfig 上用 <code>scripts/kconfig/merge_config.sh</code> 疊 fragment，再跑 <code>olddefconfig</code>。改完 fragment 要做一件事：')
.p('<b>在最後的 <code>.config</code> 裡 grep 你要的選項。</b>不在的話，查它的 <code>depends on</code>。互動式的 <code>make menuconfig</code> 在搜尋結果裡會列出缺哪個前提。')
.aside('<p>新增一個選項時的最小步驟：在該目錄的 <code>Kconfig</code> 加 <code>config MY_FEATURE</code>（含 <code>depends on</code> 和 help），在 <code>Makefile</code> 加 <code>obj-$(CONFIG_MY_FEATURE) += my_feature.o</code>，開和關各編一次。</p>', { kind: 'note' })
.conclude('<b>Kconfig 的相依是硬限制</b>：你寫的值只是要求。最後以 <code>.config</code> 為準。',
  { proof: '上表是實際跑出來的結果（<code>make O=暫存目錄 defconfig</code>，加一行，<code>olddefconfig</code>）。' })

.section('讓工具只看你真的編到的程式', {
  goal: '讓編輯器和除錯器指到這個 build 實際使用的定義。',
  problem: '編輯器掃整棵原始碼樹時，同一個函式名稱會出現在很多架構和很多 <code>#ifdef</code> 分支裡。跳到定義常常跳錯地方。' })
.p('建置過程替每個目的檔留下一個 <code>.cmd</code> 檔，裡面是完整的編譯指令。腳本把它們整理成 <code>compile_commands.json</code>。clangd 等工具讀這個檔，只索引真的編過的檔案，而且用同一組 <code>-D</code> 巨集。')
.p('在 build 目錄上執行，輸出指到原始碼樹外：')
.p('<code>python3 scripts/clang-tools/gen_compile_commands.py -d ~/build/b1 -o /tmp/compile_commands.json</code>')
.p('要問「這個函式在映像裡的哪一行」，可以直接問 <code>vmlinux</code>。它有除錯資訊時：')
.p('<code>gdb -batch -ex "info line ext4_file_read_iter" ~/build/b1/vmlinux</code>')
.fig({ type: 'chain', id: 'tool', title: '兩份從 build 得到的索引', items: [
  { id: 'bd', fn: 'build 目錄', depth: 0, note: '.cmd 與 vmlinux' },
  { id: 'cc', fn: 'compile_commands', depth: 1, note: '每個 .c 的編譯指令' },
  { id: 'dw', fn: 'DWARF', depth: 1, note: '位址對應原始碼行' } ] })
.aside('<p>被 inline 的函式不一定有自己的位址。<code>info line</code> 查不到時，改查呼叫者，或用 <code>scripts/faddr2line</code> 把 oops 裡的 <code>函式+偏移</code> 轉回行號。</p>', { kind: 'deep' })
.conclude('<b>讀原始碼的索引應該由 build 產生</b>，不是由整棵樹猜。',
  { proof: '本機實測：<code>compile_commands.json</code> 有 4479 筆，其中 <code>fs/ext4/</code> 35 筆，和上面的 <code>.o</code> 數一致。<code>info line</code> 回答 <code>fs/ext4/file.c</code> 第 135 行附近。' })

.verify('<p>跑 <code>apps/ch01-lab/kbuild.sh</code>，它比對原始碼、<code>.config</code> 和 build 目錄：</p>' +
  '<pre>ch01 .c in source tree=37807 compiled into B1=4326\nch01 .config =y: 3336 =m: 1592\nch01 CONFIG_EXT4_FS=y\nch01 CONFIG_EXT4_FS_POSIX_ACL=y\nch01 CONFIG_BTRFS_FS=m\nch01 # CONFIG_FS_VERITY is not set\nch01 fs/ext4: .c=60 .o=35\nch01 ls: cannot access \'fs/ext4/verity.o\': No such file or directory\nch01 fs/ext4/acl.o\nch01 fs/btrfs .o=0</pre>' +
  '<p>對照目標：<code>acl.o</code> 存在和 <code>verity.o</code> 不存在，都能從 <code>.config</code> 的一行解釋。<code>=m</code> 的 Btrfs 在只編 <code>Image</code> 時沒有任何目的檔，要另外 <code>make modules</code>。</p>')
.next('<code>=y</code> 和 <code>=m</code> 編的是同一份原始碼。可是內建的 driver 沒有人去插入它，誰來呼叫它的初始化函式？')
.emit();
