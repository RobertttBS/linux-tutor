'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const MOD = 'include/linux/module.h';
const INIT = 'include/linux/init.h';
const MAIN = 'kernel/module/main.c';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('上回看到 <code>tristate</code> 選項可以是 <code>y</code> 或 <code>m</code>。同一份 <code>.c</code> 要在兩種編法下都能啟動。')

.section('讓同一行宣告在兩種編法下做不同的事', {
  goal: 'driver 作者只寫一行 <code>module_init(fn)</code>，不用管自己會被怎麼編。',
  problem: '課本把 kernel 分成兩種：monolithic 把服務全部放進 kernel，microkernel 把服務放到使用者空間。Linux 選前者，但不想每加一個 driver 就重編整個 kernel。同一行程式要有兩種意思。' })
.p('答案是前處理器。<code>module_init</code> 有兩個定義，由 <code>MODULE</code> 有沒有定義來選。第一個給內建用：')
.code({ title: 'module.h（節錄：MODULE 沒定義的分支）', file: MOD, fn: '#ifndef MODULE', near: 80, end: '#define module_exit(x)	__exitcall(x);', focus: { i: '#define module_init(x)	__initcall(x);', e: '#define module_exit(x)	__exitcall(x);' },
  note: '內建時 <code>module_exit</code> 的函式不會被呼叫：編進 vmlinux 的 driver 不能卸載。' })
.p('第二個給 module 用：')
.code({ file: MOD, fn: '/* Each module must use one module_init(). */', end: '___ADDRESSABLE(init_module, __initdata);', focus: {
    chk: '{ return initfn; }', alias: '__attribute__((alias(#initfn)));' } })
.p('它宣告一個固定名字 <code>init_module</code>，當成你的函式的<b>別名</b>。載入器只要找這個名字。前面那個沒人呼叫的 <code>__inittest</code> 是型別檢查：簽名不對就編譯失敗。')
.p('<code>MODULE</code> 是誰定義的？Makefile 編 module 目的檔時加 <code>-DMODULE</code>。')
.aside('<p>module 裡的 <code>core_initcall()</code>、<code>device_initcall()</code> 等分級巨集，全部退化成 <code>module_init()</code>。分級只對內建有意義。</p>', { kind: 'deep' })
.conclude('<b>手法：用一個巨集把「怎麼啟動」從 driver 裡拿掉</b>，由建置方式決定。',
  { proof: '<code>nm ch01who.ko</code>：<code>ch01who_init</code> 和 <code>init_module</code> 位址都是 <code>0000000000000008</code>。', cite: ['Makefile', 'KBUILD_CFLAGS_MODULE  := -DMODULE'] })

.section('讓開機程式不用認識任何一個內建 driver', {
  goal: '幾千個內建的初始化函式，在開機時依固定順序被呼叫。',
  problem: '最直接的做法是寫一個函式，裡面列出每個 driver 的 init。這份清單要隨 <code>.config</code> 改變，而且每加一個 driver 都要改同一個檔案。' })
.p('<code>__initcall(x)</code> 最後走到這個巨集。它把函式位址寫進一個<b>專用的 section</b>（目的檔裡有名字的一段）：')
.code({ file: INIT, fn: '#define ____define_initcall(fn, __stub, __name, __sec)		\\', end: 'static_assert(__same_type(initcall_t, &fn));',
  focus: { sec: 'asm(".section	\\"" __sec "\\", \\"a\\"		\\n"	\\', long: '".long	" __stringify(__stub) " - .	\\n"	\\' },
  note: '<code>.long fn - .</code> 存的是「函式位址減這一格的位址」，4 位元組。比存 8 位元組指標省一半，也不需要重定位。' })
.p('linker script 把各級 section 按數字順序排在一起，並在每級開頭放一個符號。開機時的迴圈只要從一個符號走到下一個：')
.code({ file: 'init/main.c', fn: 'static void __init do_initcall_level(int level, char *command_line)', focus: {
    loop: 'for (fn = initcall_levels[level]; fn < initcall_levels[level+1]; fn++)', call: 'do_one_initcall(initcall_from_entry(fn));' } })
.fig({ type: 'memory', id: 'sec', title: 'initcall 表', regions: [
    { id: 's1', label: 'early…core', w: 3, cls: 'dim' }, { id: 's5', label: 'arch…fs', w: 4, cls: 'info' },
    { id: 's6', label: 'level 6 device', sub: '1164 項', w: 8, cls: 'data' }, { id: 's7', label: 'late', w: 3, cls: 'info' } ],
  ptrs: [ { id: 'p0', label: '__initcall_start', at: 's1' }, { id: 'p6', label: '__initcall6_start', at: 's6' }, { id: 'pe', label: '__initcall_end', at: 's7:end' } ],
  caption: '寬度只是示意。loop_init 是 level 6 裡的一項。' })
.p('<code>module_init</code> 對應 level 6（<code>device_initcall</code>）。同一級再分兩段：一般項目先跑，名字帶 <code>_sync</code> 的最後跑（見 Ch3 第 5 回）。每一段裡由連結順序決定。所以 driver 之間有相依時，不能只靠「我寫在後面」。',
  { cite: ['include/asm-generic/vmlinux.lds.h', 'KEEP(*(.initcall##level##s.init))'] })
.aside('<p>查開機卡在哪個 initcall：kernel 參數 <code>initcall_debug</code> 會印出每一個的名字、回傳值和耗時。</p>', { kind: 'note' })
.conclude('<b>手法：讓 linker 收集清單</b>。每個檔案自己登記，中央迴圈只認得起點和終點。',
  { proof: 'B1 的表有 1963 項，level 6 有 1164 項。<code>System.map</code> 有 <code>__initcall__kmod_loop__716_2241_loop_init6</code>。GDB 停在 <code>loop_init</code>，呼叫者依序是 <code>do_one_initcall</code>、<code>do_initcall_level</code>、<code>do_initcalls</code>。' })

.section('讓執行中的 kernel 接上新的程式', {
  goal: '<code>insmod</code> 之後，module 的初始化函式在 kernel 裡執行。',
  problem: '開機那個迴圈早就跑完了。這次要在執行中把 <code>.ko</code> 讀進 kernel、配置記憶體、把它對 kernel 符號的引用接上，最後呼叫 <code>init_module</code>。' })
.p('<code>insmod</code> 用 <code>finit_module</code> 系統呼叫交出檔案。<code>load_module()</code> 做完配置和重定位後，呼叫這個函式：')
.code({ file: MAIN, fn: 'static noinline int do_init_module(struct module *mod)', from: '/* Start the module */', to: 'mod->state = MODULE_STATE_LIVE;',
  focus: { init: 'ret = do_one_initcall(mod->init);', fail: 'if (ret < 0) {', live: 'mod->state = MODULE_STATE_LIVE;' } })
.p('呼叫端和內建時是同一個 <code>do_one_initcall()</code>。它還會檢查你的函式有沒有改壞 preempt 計數（記錄目前能不能被搶佔，拿 spinlock 會加一），或忘記開中斷。<code>init</code> 回傳負的 errno，module 就整個退掉。所以<b>失敗路徑要自己把已經註冊的東西撤銷</b>，因為 <code>module_exit</code> 不會被呼叫。')
.p('把內建和 module 兩條路放在一起，看它們在哪裡會合：')
.fig({ type: 'tree', id: 'two', title: '兩條路找到 init 函式，最後匯到同一個地方', alt: '內建從 initcall 表找到 init 函式，module 從 mod->init 找到，兩條路都呼叫 do_one_initcall。',
  width: 390, height: 478,
  items: {
    hb: { shape: 'text', x: 99, y: 22, label: '內建：開機時', size: 15 }, hm: { shape: 'text', x: 295, y: 22, label: 'module：insmod 時', size: 15 },
    a1: { shape: 'box', x: 99, y: 214, w: 186, h: 48, label: 'do_initcalls()', sub: '逐級走' },
    a2: { shape: 'box', x: 99, y: 292, w: 186, h: 48, label: 'do_initcall_level()', sub: '從 initcall 表取函式', tone: 'accent' },
    b1: { shape: 'box', x: 295, y: 58, w: 172, h: 48, label: 'finit_module', sub: 'system call' },
    b2: { shape: 'box', x: 276, y: 136, w: 222, h: 48, label: 'init_module_from_file()', sub: '讀進 .ko' },
    b3: { shape: 'box', x: 295, y: 214, w: 172, h: 48, label: 'load_module()', sub: '配置、重定位' },
    b4: { shape: 'box', x: 295, y: 292, w: 172, h: 48, label: 'do_init_module()', sub: '從 mod->init 取函式', tone: 'accent' },
    one: { shape: 'box', x: 195, y: 376, w: 200, h: 44, label: 'do_one_initcall(fn)', tone: 'ok' },
    fn: { shape: 'box', x: 195, y: 448, w: 250, h: 48, label: '你的 init 函式', sub: 'loop_init 或 ch01who_init' } },
  edges: { 'a1-a2': { from: 'a1', to: 'a2' }, 'b1-b2': { from: 'b1', to: 'b2' }, 'b2-b3': { from: 'b2', to: 'b3' }, 'b3-b4': { from: 'b3', to: 'b4' },
    'a2-one': { from: 'a2', to: 'one' }, 'b4-one': { from: 'b4', to: 'one' }, 'one-fn': { from: 'one', to: 'fn' } },
  hot: ['one'],
  legend: '右路省略 idempotent_init_module()。load_module() 可能被編譯器併進呼叫者，所以實際的呼叫 stack 不一定看得到它。' })
.p('兩條路從不同的地方取得函式，會合之後呼叫 init 的過程一樣。module 的 init 傳回負值時，kernel 會把這個 module 退掉。用一個小 module 看實際情況（<code>apps/ch01-lab/ch01who.c</code>）：它在 init 裡印出 <code>CurrentEL=1</code>，和 kernel 同一層。')
.p('module 不是另一個 process。它和 kernel 同一個權限層、同一個位址空間。它的一個野指標就能弄壞整台機器。這是 monolithic 和 microkernel 的實際差別：<b>module 只分開了「何時載入」，沒有分開「誰能碰誰」</b>。')
.aside('<p><code>__init</code> 標記的函式放在 <code>.init.text</code>，init 成功後記憶體會釋放。不要讓執行期還會走到的程式指向它。建置時的 <code>modpost</code> 會檢查 section mismatch。</p>', { kind: 'warn' })
.conclude('內建和 module 最後都經過 <code>do_one_initcall()</code>。差別只在誰找到函式、何時呼叫。',
  { proof: '<code>insmod ch01who.ko</code> 的輸出：<code>ch01 CurrentEL=1</code>、<code>caller of init: do_one_initcall+0x5c</code>，stack 往上是 <code>do_init_module</code>、<code>init_module_from_file</code>。' })

.section('擋下版本對不上的 module', {
  goal: '版本不同的 module 會被拒絕，也知道哪些不同是擋不住的。',
  problem: 'module 直接用 kernel 的結構和函式。上回看到，結構的欄位會隨 <code>.config</code> 增減。偏移對不上時，module 會寫到錯的欄位，所以載入時要盡量擋下。' })
.p('<code>.ko</code> 裡帶著一個描述字串（version magic）。載入時比對：')
.code({ file: MAIN, fn: 'static int check_modinfo(struct module *mod, struct load_info *info, int flags)', from: '} else if (!same_magic(modmagic, vermagic, info->index.vers)) {', to: 'return -ENOEXEC;', toNear: 2672,
  focus: { m: 'pr_err("%s: version magic \'%s\' should be \'%s\'\\n",' } })
.p('這個字串只記少數幾項。拿 B1 當例子，module 和執行中的 kernel 差在下面這些地方時：', { cite: ['include/linux/vermagic.h', '#define VERMAGIC_STRING'] })
.fig({ type: 'table', id: 'magic', title: 'version magic 擋得住什麼', cols: ['差在哪裡', '載入時'], rows: [
  { cells: ['版本字串，例如 <code>7.4.0</code>', '拒絕'] },
  { cells: ['SMP、搶佔標記（沒有、<code>preempt</code>、<code>preempt_rt</code>）、<code>MODULE_UNLOAD</code>、<code>MODVERSIONS</code>', '拒絕'] },
  { cells: ['架構名稱、<code>RANDSTRUCT</code>（打亂欄位順序）的種子', '拒絕'] },
  { cells: ['其他設定，例如 <code>CONFIG_SCHEDSTATS</code>', '<b>字串一樣，擋不住</b>'], cls: 'hot' } ] })
.p('<code>CONFIG_SCHEDSTATS</code> 會在 <code>task_struct</code> 中間多放一組欄位，後面的欄位都往後移。module 仍照自己編譯時的偏移讀寫，就會碰到錯的欄位。實測把只多開這一項的設定編出的 module 載入 B1：<code>insmod</code> 成功、沒有任何關於結構不合的警告，但 module 以為 <code>comm</code> 在偏移 2072，B1 實際放在 1816，讀到的行程名稱是空的（<code>apps/ch01-lab/layout/lab.sh</code>）。</p><p>載入器另外會比對 <code>struct module</code> 的大小，但不檢查其他結構。<b>所以 <code>insmod</code> 成功不代表結構對得上。module 要用目標 kernel 的 build 目錄編。</b>',
  { cite: [['include/linux/sched.h', 'struct sched_statistics         stats;'], [MAIN, 'if (shdr->sh_size != sizeof(struct module)) {'], ['Documentation/kbuild/modules.rst', 'that contains the configuration and header files used in the build.']] })
.aside('<p>開啟 <code>MODVERSIONS</code> 後，載入器另外比對每個用到的符號的 CRC，能多抓到一部分結構差異。這時 version magic 開頭的版本字串不比對，其餘部分仍要一致（<code>kernel/module/version.c</code> 的 <code>same_magic()</code>）。</p>', { kind: 'deep' })
.p('另一道限制是符號。module 只能用 kernel 明確 export 的函式。<code>EXPORT_SYMBOL_GPL</code> 的那些還要求 module 宣告 GPL 相容授權：')
.code({ file: MAIN, fn: 'if (!fsa->gplok && (sym_flags & KSYM_FLAG_GPL_ONLY))', end: 'if (!fsa->gplok && (sym_flags & KSYM_FLAG_GPL_ONLY))', focus: { g: 'if (!fsa->gplok && (sym_flags & KSYM_FLAG_GPL_ONLY))' } })
.p('kernel<b>不保證</b>這些 export 的介面在版本之間穩定。樹外的 module 要跟著每個版本修。樹裡的 driver 由改介面的人一起改。')
.conclude('B1 上 module 的主要門檻有兩個（開啟 <code>MODVERSIONS</code> 或 module 簽章的設定會多檢查）：version magic 要一致，用到的符號要有 export 而且授權相符。兩個都看不出結構偏移不同，所以要用目標 kernel 的 build 目錄編。',
  { proof: '把 <code>.ko</code> 裡的 <code>7.4.0</code> 改成 <code>7.4.9</code> 再 <code>insmod</code>。dmesg 印 <code>version magic \'7.4.9 SMP preempt mod_unload aarch64\' should be \'7.4.0 SMP preempt mod_unload aarch64\'</code>，insmod 回報 <code>invalid module format</code>。', cite: ['Documentation/process/stable-api-nonsense.rst', 'You think you want a stable kernel interface'] })

.section('讓失敗的初始化不留下殘骸', {
  goal: '<code>init</code> 中途失敗時，之前登記過的東西全部收回。',
  problem: 'init 函式通常要連續登記好幾樣東西：裝置節點、區塊裝置號、記憶體。第三步失敗時，前兩步已經讓別人看得到了。' })
.p('看一個真的 driver：loop 裝置的 <code>loop_init()</code>。它先登記 misc 裝置，再登記區塊裝置號：')
.code({ file: 'drivers/block/loop.c', fn: 'static int __init loop_init(void)', from: 'err = misc_register(&loop_misc);', to: 'return err;', toNear: 2207, near: 2150,
  focus: { m: 'err = misc_register(&loop_misc);', b: 'if (__register_blkdev(LOOP_MAJOR, "loop", loop_probe)) {', g: 'goto misc_out;', u: 'misc_deregister(&loop_misc);' } })
.p('失敗時用 <code>goto</code> 跳到對應的清理標籤。標籤排列順序<b>和登記順序相反</b>，所以跳到任何一個，之後自然掉進更早的清理。這是整個 kernel 的慣用法。')
.p('kernel 端收到負值後，整個 module 被移除。<code>module_exit</code> 不會跑：')
.fig({ type: 'table', id: 'fail', title: 'insmod ch01fail.ko（init 回傳 -ENODEV）', cols: ['觀察', '結果'], rows: [
  { cells: ['dmesg', '<code>ch01 fail: init returns -ENODEV</code>'] },
  { cells: ['<code>insmod</code> 的結束碼', '19（<code>ENODEV</code>）'] },
  { cells: ['<code>/proc/modules</code> 裡有沒有它', '沒有（0 行）'] },
  { cells: ['<code>ch01 fail: exit called</code>', '沒有出現'] } ] })
.p('另外兩個細節。第一，<code>do_one_initcall()</code> 會比對呼叫前後的 preempt 計數，不一致就 <code>WARN</code> 並修正。它抓的是「拿了鎖沒放就返回」。第二，回傳正值不會讓載入失敗，只會印 <code>suspiciously returned</code> 的警告。失敗一律回傳負的 errno。')
.conclude('<b>手法：用反向排列的 <code>goto</code> 標籤清理</b>，讓每一步失敗只有一條路。',
  { proof: '上表是 <code>apps/ch01-lab/lab.sh</code> 的輸出摘要：<code>ch01 insmod ch01fail exit status=19</code>、<code>ch01 ch01fail in /proc/modules: 0</code>。' })

.section('讓只用一次的程式用完就還', {
  goal: '知道 <code>__init</code> 的函式開機後去哪裡了，以及為什麼不能留著它的指標。',
  problem: '幾千個初始化函式只跑一次。它們的程式和資料一直佔著記憶體，就浪費了。可是如果丟掉，任何還指向它們的指標都會指到垃圾。' })
.p('<code>__init</code> 只是一個屬性：把函式放到 <code>.init.text</code> 這個 section。linker script 把所有 init section 排在 <code>__init_begin</code> 和 <code>__init_end</code> 之間。開機尾聲整段釋放：')
.code({ file: 'init/main.c', fn: 'static int __ref kernel_init(void *unused)', from: 'async_synchronize_full();', to: 'mark_readonly();', title: 'kernel_init()（節錄）',
  focus: { sync: 'async_synchronize_full();', free: 'free_initmem();', ro: 'mark_readonly();' } })
.p('順序很重要。先做完有登記的非同步工作（解 initramfs 另由 <code>wait_for_initramfs()</code> 等，見 Ch3 第 5 回），再釋放。不然某個工作可能正在執行即將消失的程式。kernel 的程式區段從開機早期就映射成唯讀、可執行。最後的 <code>mark_readonly()</code> 改的是 rodata（含 <code>__ro_after_init</code>）和 <code>_text</code> 到 <code>_stext</code> 這一段。第 5 回改寫指令時，面對的就是唯讀的程式區段。', { cite: ['arch/arm64/kernel/pi/map_kernel.c', 'pgprot_t text_prot = PAGE_KERNEL_ROX;'] })
.p('module 走同樣的路：<code>do_init_module()</code> 成功後，把 module 的 init 區段排入延後釋放。')
.p('這給你兩條不變量。')
.fig({ type: 'table', id: 'initrule', cols: ['不能做', '為什麼'], rows: [
  { cells: ['把 <code>__init</code> 函式存進執行期還會用的函式指標表', '開機後指標指向已釋放的記憶體'] },
  { cells: ['執行期的函式呼叫 <code>__init</code> 函式', '同上；建置時 <code>modpost</code> 報 section mismatch'] } ] })
.aside('<p>section mismatch 是建置時的警告，不是錯誤。自己的 patch 要沒有新增任何一條。<code>__ref</code> 是告訴 <code>modpost</code> 這個引用是故意的。</p>', { kind: 'deep' })
.conclude('<b>手法：按生命週期分區放</b>，整區一起丟掉，不用一個一個追蹤。',
  { proof: 'GDB 在第一次 <code>vfs_read</code>：<code>loop_init</code> 的位址落在 <code>__init_begin</code> 和 <code>__init_end</code> 之間（<code>ch01 loop_init in init section: 1</code>）。開機訊息有 <code>Freeing unused kernel memory: 4416K</code>。' })

.verify('<p>跑 <code>apps/ch01-lab/lab.sh</code>（module 路徑）和 <code>verify/run.sh ch01-initcall-b1</code>（內建路徑）：</p>' +
  '<pre>ch01 CurrentEL=1\nch01 caller of init: do_one_initcall+0x5c/0x380\nch01 built-in: stopped in loop_init, initcall count=1963, device level=1164\nch01 caller 1: do_one_initcall\nch01 caller 2: do_initcall_level\nch01 caller 3: do_initcalls</pre>' +
  '<p>對照目標：兩條路都收斂到 <code>do_one_initcall()</code>，往上一層不同。</p>')
.next('driver 在 init 裡通常做一件事：把一組函式指標交給某個子系統。之後的呼叫都經過指標。下回學怎麼追它。')
.emit();
