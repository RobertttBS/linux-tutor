'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const M = 'apps/ch26-kasan/notes.c';
const R = 'mm/kasan/report.c';

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('<p>上回的 oops 把出錯的地方直接指給你看。記憶體寫壞的 bug 不會這麼客氣：寫錯的當下多半沒事，壞掉的是很久以後的另一個人。這回的案例是一個記事 module <code>notes</code>。</p>')

.section('先把症狀變成可重現的輸入', {
  goal: '有一串固定指令，每次都得到同樣的錯誤結果。',
  problem: '回報只有一句：「<code>cat last</code> 偶爾印出別則筆記的內容。」<code>notes</code> 支援 <code>add</code>、<code>open</code>、<code>del</code>，<code>last</code> 顯示最後一次 <code>open</code> 的那則。「偶爾」的意思是跟記憶體配置的時機有關。要先找到一個一定發生的順序。' })
.p('從資料結構找懷疑對象。全域指標 <code>last</code> 指向某個 <code>note</code>，而 <code>del</code> 會釋放 <code>note</code>。所以順序是：open 一則、刪掉它、立刻新增一則、讀 <code>last</code>。在沒開任何檢查的 <code>B1</code> 上跑：')
.p('<pre>== add alice (13 bytes of text)\n== add bob, open alice\nopens=1 name=alice text=meet-at-three\n== del alice, add carol\n== cat last\nopens=0 name=carol text=secret-pin-4711\n== tainted=4096</pre>')
.p('你 <code>open</code> 的是 alice，<code>last</code> 卻印出 carol 的內容，而且是從沒被 <code>open</code> 過的那則。<b>沒有任何 kernel 訊息</b>。換到真實系統，這就是資訊洩漏。')
.fig({ type: 'memory', id: 'reuse', title: '同一塊記憶體換了主人', states: [
  { name: 'open', note: 'last 指向 alice 的 note。', regions: [ { id: 'r-a', label: 'note: alice', sub: 'kmalloc-64', w: 5, cls: 'data' }, { id: 'r-b', label: 'note: bob', w: 5, cls: 'dim' } ], ptrs: [ { id: 'r-last', label: 'last', at: 'r-a' } ] },
  { name: 'del', note: '記憶體還給 allocator，last 沒有清掉。', regions: [ { id: 'r-a', label: '已釋放', w: 5, cls: 'free' }, { id: 'r-b', label: 'note: bob', w: 5, cls: 'dim' } ], ptrs: [ { id: 'r-last', label: 'last（懸空）', at: 'r-a' } ] },
  { name: 'add', note: '下一次同大小的配置拿到同一塊。last 現在指著 carol。', regions: [ { id: 'r-a', label: 'note: carol', w: 5, cls: 'bad' }, { id: 'r-b', label: 'note: bob', w: 5, cls: 'dim' } ], ptrs: [ { id: 'r-last', label: 'last', at: 'r-a' } ] } ] })
.conclude('<b>先把「偶爾」換成一串固定的指令</b>。用到已釋放記憶體的症狀，要在「釋放」和「使用」之間放一次同大小的配置才看得到。',
  { proof: '<code>B1</code> 連跑 3 次，<code>last</code> 都印 <code>opens=0 name=carol text=secret-pin-4711</code>。' })

.section('讀第一份回報的類型、位置和大小', {
  goal: '從回報的前三行知道錯誤種類、出事的指令和被碰的範圍。',
  problem: '猜到是 use-after-free 了，換 <code>B2</code> 讓工具指出來。跑同一串指令，回報卻是另一個東西，而且出現在第一個 <code>add</code>：' })
.p('<pre>BUG: KASAN: slab-out-of-bounds in note_add+0xb4/0x198 [notes]\nWrite of size 14 at addr ffff00000adc08e0 by task test/71</pre>')
.p('三件事都在這兩行。類型是 <code>slab-out-of-bounds</code>：寫超出 slab 物件。位置是 <code>note_add+0xb4</code>。大小是寫入 14 位元組，而 <code>meet-at-three</code> 是 13 個字。call trace 上 <code>note_add</code> 底下是 <code>__asan_memcpy</code>：')
.code({ file: M, fn: 'static noinline int note_add(', from: 'size_t len = strlen(text);', to: 'memcpy(n->text, text, len + 1);', title: 'note_add()（案例程式）', focus: { m: 'n->text = kmalloc(len, GFP_KERNEL);', c: 'memcpy(n->text, text, len + 1);' } })
.p('配置 <code>len</code>，複製 <code>len + 1</code>。結尾的 <code>\\0</code> 寫到外面。這是第二個 bug，跟 use-after-free 無關，卻先被抓到。')
.p('為什麼沒開 KASAN 時毫無症狀？<code>kmalloc(13)</code> 實際拿到 <code>kmalloc-16</code> 的一格，多出的 3 個位元組本來就沒人用。KASAN 知道你只要了 13 個：')
.p('<pre>which belongs to the cache kmalloc-16 of size 16\nThe buggy address is located 0 bytes inside of\n allocated 13-byte region [ffff00000adc08e0, ffff00000adc08ed)</pre>')
.conclude('<b>類型、函式、讀寫與大小，是回報裡要先抄下來的四樣</b>。slab 的 bucket 會把小越界藏起來，byte 精度的檢查看得到。',
  { proof: 'verify 停在第一次 <code>kasan_report</code>：<code>size=14 write=1</code>。' })

.section('用影子位元組確認邊界在哪一個位元組', {
  goal: '看懂回報最後那張十六進位表。',
  problem: '回報最後有一段 <code>Memory state around the buggy address</code>。那些 <code>00 05 fc fc</code> 不是你的資料。要知道一格代表多少、數字是什麼意思，才能拿它檢查自己的推論。' })
.p('<code>B2</code> 用 generic KASAN：<b>每 8 個位元組的記憶體，對應 1 個影子位元組</b>。回報的每一列有 16 格，所以一列是 128 位元組。出事那一列：')
.p('<pre>&gt;ffff00000adc0880: 00 06 fc fc 00 06 fc fc fa fb fc fc 00 05 fc fc\n                                                          ^</pre>')
.p('最後四格 <code>00 05 fc fc</code> 就是這個 32 位元組的槽（16 位元組物件加 16 位元組 redzone）。<code>00</code> 表示 8 個位元組全可用。<code>05</code> 表示只有前 5 個可用。8 + 5 = 13，和配置大小一致。箭頭停在 <code>05</code> 那格：寫入範圍的第 14 個位元組落在這裡。')
.fig({ type: 'memory', id: 'sh', title: 'kmalloc(13) 的影子', regions: [
    { id: 'g0', label: '00', sub: 'byte 0–7', w: 8, cls: 'ok' },
    { id: 'g1', label: '05', sub: 'byte 8–12 可用', w: 8, cls: 'hot' },
    { id: 'g2', label: 'fc', sub: 'redzone', w: 8, cls: 'bad' },
    { id: 'g3', label: 'fc', sub: 'redzone', w: 8, cls: 'bad' } ],
  spans: [ { id: 'sp', label: 'memcpy 寫 14 bytes', from: 'g0', to: 'g1', side: 'top' } ],
  caption: '第 14 個位元組（偏移 13）在第二格裡超過 05。' })
.p('其他常見的值定義在 <code>mm/kasan/kasan.h</code>：')
.code({ file: 'mm/kasan/kasan.h', fn: '#define KASAN_PAGE_FREE', near: 143, end: '#define KASAN_SLAB_FREE		0xFB', focus: { r: '#define KASAN_SLAB_REDZONE	0xFC', f: '#define KASAN_SLAB_FREE		0xFB' }, title: '影子值（節錄）' })
.aside('<p><code>fa</code> 是 <code>KASAN_SLAB_FREE_META</code>（<code>0xFA</code>）：已釋放，而且 KASAN 在這裡存了釋放者的資訊。看到某格的第一個是 <code>fa</code>、後面接 <code>fb</code>，就是一個已釋放物件。</p>', { kind: 'deep' })
.conclude('<b>影子值 <code>00</code> 全可用、<code>01–07</code> 部分可用、負值各有名字</b>。用它核對你算的大小。',
  { proof: 'verify 印出事位址起的影子：<code>00 05 fc fc</code>。', cite: ['mm/kasan/kasan.h', '#define KASAN_SLAB_FREE_META	0xFA'] })

.section('讓被蓋住的第二個錯誤現形', {
  goal: '一次開機看到全部回報，並拿到 use-after-free 的配置與釋放紀錄。',
  problem: '原本要找的 use-after-free 呢？同一次開機裡 <code>cat last</code> 沒有任何 KASAN 回報，<code>KASAN reports: 1</code>。更奇怪的是它印出 <code>name=alice</code>、<code>text=</code> 是空的。' })
.p('KASAN 預設整次開機只回報第一個錯誤：')
.code({ file: R, fn: 'static bool report_enabled(void)', focus: { m: 'if (test_bit(KASAN_BIT_MULTI_SHOT, &kasan_flags))', once: 'return !test_and_set_bit(KASAN_BIT_REPORTED, &kasan_flags);' } })
.p('另外兩個怪現象也來自 KASAN。<code>alice</code> 還在，是因為 KASAN 把剛釋放的物件先放進 <b>quarantine</b>，延後重用。<code>text</code> 這次是空的。原因是被回報的那一次 <code>memcpy</code> <b>整個沒有執行</b>，緩衝區留著 <code>kmalloc()</code> 給的舊內容，換一次開機可能是亂碼：')
.code({ file: 'mm/kasan/shadow.c', fn: 'void *__asan_memcpy(void *dest, const void *src, ssize_t len)', focus: { c: '!kasan_check_range(dest, len, true, _RET_IP_))', r: 'return NULL;' } })
.p('不過這份輸出並非完全安靜。<code>cat last</code> 那裡有一份 <code>BUG: KFENCE: use-after-free read in last_show+0x6c</code>。KFENCE 是另一套偵測器，<code>B2</code> 也開著。它只抽樣一小部分配置（預設每 100 ms 一個），被抽中的物件放在專用頁面，由它自己檢查。抽不抽得中看時機，所以這次有，下次可能沒有。它不受 KASAN「只報第一份」的限制。要排除它的干擾，開機加 <code>kfence.sample_interval=0</code>。', { cite: [['Documentation/dev-tools/kfence.rst', 'Kernel Electric-Fence (KFENCE) is a low-overhead sampling-based memory safety'], ['Documentation/dev-tools/kfence.rst', 'the kernel boot parameter ``kfence.sample_interval``']] })
.p('<b>開了工具的 build，行為會和原本不同</b>。不要拿它的程式輸出當成 bug 的症狀，只看它的回報。')
.p('加開機參數 <code>kasan_multi_shot</code> 重跑，回報變成 16 份：三個 <code>add</code> 各一次越界，加上 <code>cat last</code> 讀 freed 物件的好幾次。第一份 use-after-free 是：')
.p('<pre>BUG: KASAN: slab-use-after-free in last_show+0x110/0x120 [notes]\nRead of size 4 at addr ffff000011cbb998 by task cat/78\nAllocated by task 71:\n  __kmalloc_cache_noprof / note_add+0x64 [notes] / cmd_write …\nFreed by task 71:\n  kfree / note_del+0xf4 [notes] / cmd_write …\nThe buggy address is located 24 bytes inside of\n freed 64-byte region [ffff000011cbb980, ffff000011cbb9c0)\nMemory state: &gt;ffff000011cbb980: fa fb fb fb fb fb fb fb fc fc …</pre>')
.p('三段 stack 回答三個問題：誰在用（<code>last_show</code>）、誰配置的（<code>note_add</code>）、誰放掉的（<code>note_del</code>）。偏移 24、讀 4 位元組，對照結構是 <code>opens</code>：', { walk: { href: '../../codeviz/26-debug-cases/intro.html', label: '逐步看：KASAN 怎麼認出 use-after-free' } })
.code({ file: M, fn: 'struct note {', end: 'char name[16];', title: 'struct note（案例程式，節錄）', focus: { t: 'char *text;', o: 'unsigned int opens;' } })
.fig({ type: 'table', id: 'three', title: '一份 use-after-free 回報的三段', cols: ['段落', '本例', '回答'], rows: [
  { cells: ['<code>BUG:</code> 與第一個 call trace', '<code>last_show</code> 讀 4 bytes', '誰在用一塊不該用的記憶體'] },
  { cells: ['<code>Allocated by</code>', '<code>note_add</code>', '它原本是什麼'] },
  { cells: ['<code>Freed by</code>', '<code>note_del</code>', '什麼時候失效的。修法通常在這裡'] } ] })
.aside('<p>每份 report 結束時，<code>end_report()</code> 會加上 <code>B</code> taint 並關掉 lockdep。開了 <code>panic_on_warn</code>、又沒開 multi_shot 時，第一份回報就會 panic。</p>', { kind: 'deep' })
.conclude('<b>只有一份回報，不代表只有一個 bug</b>。修掉第一個、重開機再跑；要一次看完就加 <code>kasan_multi_shot</code>。',
  { proof: '預設開機 <code>KASAN reports: 1</code>；加 <code>kasan_multi_shot</code> 後是 16，其中第一份 use-after-free 指到 <code>note_del</code> 是釋放者。', cite: [[R, '__setup("kasan_multi_shot", kasan_set_multi_shot);'], [R, 'add_taint(TAINT_BAD_PAGE, LOCKDEP_NOW_UNRELIABLE);']] })

.section('修掉釋放者和持有者之間的約定', {
  goal: '物件釋放前，每一個指向它的指標都已經拿掉。',
  problem: '<code>Freed by</code> 指到 <code>note_del()</code>。它做了兩件對的事：從串列拿掉、釋放。它漏了第三件。' })
.code({ file: M, fn: 'static noinline void note_del(', focus: { d: 'list_del(&n->node);', fx: 'if (last == n)', f: 'kfree(n);' }, title: 'note_del()（案例程式，含 FIXED 版）' })
.p('<code>note</code> 有兩條路可以被找到：串列，和全域指標 <code>last</code>。<b>刪除要拿掉所有的路</b>。修法是 <code>if (last == n) last = NULL;</code>，加上配置改成 <code>len + 1</code>。兩邊都在 <code>notes_lock</code> 內，不需要另外的同步。')
.p('真實子系統裡「別的指標」常在另一顆 CPU、另一把鎖，或一個還沒跑的 timer、work 裡。那時候要用 reference count 或 RCU，不是清一個變數。')
.aside('<p>另一類記憶體損壞是串列指標本身被寫壞。<code>B2</code> 開了 <code>CONFIG_LIST_HARDENED</code> 和 <code>CONFIG_DEBUG_LIST</code>，<code>list_add</code>、<code>list_del</code> 會先檢查鄰居是否互指，不對就印 <code>list_del corruption</code> 之類的訊息。它抓的是串列一致性，抓不到本例的懸空指標。</p>', { kind: 'deep' })
.conclude('<b>手法：替每個物件列出「誰可能還指著它」</b>，刪除函式逐一處理。',
  { proof: '修正版：<code>cat last</code> 印 <code>(none)</code>，<code>KASAN reports: 0</code>，<code>debug_locks: 1</code>，<code>tainted=4096</code>。', cite: ['lib/list_debug.c', '"list_del corruption. prev->next should be %px, but was %px. (prev=%px)\\n",'] })

.verify('<p><code>verify/run.sh ch26-kasan-b2</code>：</p><pre>ch26 report: size=14 write=1 addr_align16=0\nch26 shadow at addr: 00 05 fc fc\nch26 before: debug_locks=1 tainted=4096\nch26 after: debug_locks=0 taint_B=1 kasan_reported=1</pre><p>三份完整輸出在 <code>apps/ch26-kasan/output-*.txt</code>。對照目標：shadow 和配置大小一致；預設只有一份；修正版零回報。</p>')
.next('這兩個案例的證據都在出事當下。死結不一樣：兩條路徑要剛好撞在一起才會卡。下回看怎麼在沒撞上時就抓到它。')
.emit();
