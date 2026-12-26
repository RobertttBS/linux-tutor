'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b2/.config') });
const M = 'apps/ch26-ftrace/batch.c';
const X = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
// 一種請求一欄：[標籤, 顏色, 小字]
const col = (p, x, rows) => Object.fromEntries(rows.map(([l, tone, sub], i) => [p + i, B(x, 58 + 50 * i, 122, 42, l, { tone, ...(sub ? { sub } : {}) })]));
// 一次請求一列：[請求, ptr, 有沒有 kfree]
const PAIR = [['w 64', '5128df20', 1], ['w 0', '2ee71dbd', 0], ['s 64', 'd2420c08', 1], ['w 0', 'a5306c27', 0]];

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('<p>前三回都有東西替你喊：oops、KASAN、lockdep。這回的 module <code>batch</code> 什麼都不喊。<code>dmesg</code> 乾淨，每次寫入都成功。ftrace 的原理在 Ch17 講過。</p>')

.section('把不對勁寫成一條算式', {
  goal: '有一個固定工作量，和「正確時應該是多少」的預期值。',
  problem: '回報是「同步寫入比預期慢，而且跑久了記憶體一直長」。兩個形容詞都不能測。<code>batch</code> 有四個計數器：請求數、同步請求數、flush 次數、未歸還的 buffer 數。先決定它們之間<b>應該</b>有什麼關係。' })
.p('規格很簡單：每個請求借一塊 buffer、用完歸還；同步請求（<code>s</code>）flush 一次，長度 0 也一樣，一般請求（<code>w</code>）不 flush。所以沒有請求正在處理時，一定要 <code>flushes == sync</code>、<code>outstanding == 0</code>。工作量固定為 5 個 <code>w 64</code>、3 個 <code>s 64</code>、2 個 <code>w 0</code>（長度 0 的寫入）：')
.p('<pre>== workload: 5 x \'w 64\', 3 x \'s 64\', 2 x \'w 0\'\nreqs=10 sync=3 flushes=6 outstanding=2</pre>')
.p('兩條算式都不成立：<code>flushes</code> 是 <code>sync</code> 的兩倍，<code>outstanding</code> 是 2。而 2 剛好等於 <code>w 0</code> 的個數，這是一條線索，還不是證據。')
.conclude('<b>先寫下不變量，再量</b>。「慢」和「一直長」要換成兩個可比較的數字。',
  { proof: '固定工作量下 <code>flushes=6</code>（應為 3）、<code>outstanding=2</code>（應為 0）。' })

.section('確認要追的函式真的追得到', {
  goal: '知道哪些函式在 ftrace 眼裡存在，哪些消失了。',
  problem: '下一步想看一個請求走過哪些函式。但編譯器會 inline，被併掉的函式沒有自己的入口，ftrace 看不到。如果不先確認，「trace 裡沒有它」會被讀成「它沒被呼叫」。' })
.p('要在 <code>shell</code> 映像裡手動照做（開法見本章目錄的「自己查一次」），先掛好兩個虛擬檔案系統。追蹤的檔案在 <code>/sys/kernel/tracing</code>，送請求的 <code>req</code> 在 debugfs。這一回後面的追蹤指令都在這個目錄執行，<code>$B</code> 就是 <code>req</code>（這段手動步驟未驗證）：')
.p('<pre>mount -t debugfs none /sys/kernel/debug\nmount -t tracefs none /sys/kernel/tracing\ninsmod /batch.ko\ncd /sys/kernel/tracing\nB=/sys/kernel/debug/batch/req</pre>')
.p('列出這個 module 可追蹤的函式：')
.p('<pre>$ grep \'\\[batch\\]\' /sys/kernel/tracing/available_filter_functions\nbatch_flush  batch_commit  stats_open  stats_show  batch_fill\nbatch_get    batch_put     batch_handle  req_write\n_sub_D_65535_0  _sub_I_65535_1</pre>')
.p('原始碼裡還有一個 <code>op_is_sync()</code>，清單上沒有：')
.code({ file: M, fn: 'static inline bool op_is_sync(char op)', title: 'op_is_sync()（案例程式）' })
.p('就算編譯器沒有併掉它，也追不到。kernel 把 <code>inline</code> 關鍵字重新定義過，所有標 <code>inline</code> 的函式都帶 <code>notrace</code>：')
.code({ file: 'include/linux/compiler_types.h', fn: '#define inline inline __gnu_inline __inline_maybe_unused notrace', end: '#define inline inline __gnu_inline __inline_maybe_unused notrace', focus: { n: '#define inline inline __gnu_inline __inline_maybe_unused notrace' } })
.p('兩個 <code>_sub_…</code> 是 KASAN 在 <code>B2</code> 幫 module 產生的建構／解構函式，和本案無關；<code>B3</code> 的清單沒有它們。')
.p('驗收時 GDB 停在 <code>batch_init()</code> 執行之前，那時記錄了 12 個入口，比清單多 1 個。由原始碼推得，多的是 <code>batch_init()</code>：init 段跑完後，它的紀錄會被移除（未用 GDB 確認）。', { cite: ['kernel/module/main.c', 'ftrace_free_mem(mod, mod->mem[MOD_INIT_TEXT].base,'] })
.conclude('<b>先看清單，再解讀 trace</b>。<code>inline</code> 和被併掉的函式不會出現。',
  { proof: '<code>available_filter_functions</code> 有 <code>batch_*</code> 6 個可追的入口，沒有 <code>op_is_sync</code>。' })

.section('比較三種請求的呼叫樹', {
  goal: '一眼看出哪種請求多做了事、哪種少做了事。',
  problem: '六次 flush 和兩塊沒還的 buffer，是哪個分支造成的？把三種請求各送一次，並排看。' })
.p('只追這個 module 的函式。<code>set_ftrace_filter</code> 支援 <code>:mod:</code>，tracer 用 <code>function_graph</code>，再關掉時間欄位（QEMU 的時間沒有參考價值）：')
.p('<pre>echo \':mod:batch\' &gt; set_ftrace_filter\necho function_graph &gt; current_tracer\necho 0 &gt; options/funcgraph-duration\necho "w 64" &gt; $B; echo "s 64" &gt; $B; echo "w 0" &gt; $B\ncat trace</pre>')
.p('<pre>w 64                    s 64                          w 0\nreq_write() {           req_write() {                 req_write() {\n  batch_handle() {        batch_handle() {              batch_handle() {\n    batch_get();            batch_get();                  batch_get();\n    batch_fill();           batch_fill();               }\n    batch_commit();         batch_commit() {          }\n    batch_put();              batch_flush();\n  }                         }                             (沒有 batch_put)\n}                           batch_flush();   &lt;- 多一次\n                            batch_put();\n                          }\n                        }</pre>')
.p('（三棵樹在真正的輸出裡是上下排列，這裡併排。）中間那棵有兩次 <code>batch_flush</code>：一次在 <code>batch_commit</code> 裡，一次直接在 <code>batch_handle</code> 裡。右邊那棵只有 <code>batch_get</code>，沒有 <code>batch_put</code>。兩個症狀各對到一棵樹。')
.code({ file: M, fn: 'static noinline int batch_handle(', from: '#else', to: '#endif', title: 'batch_handle()（案例程式，節錄：原版那一支）', focus: { z: { has: 'if (!len)', near: 72 }, r: { has: 'return 0;', near: 73 }, c: { has: 'batch_commit(op_is_sync(op));', near: 75 }, f: { has: 'batch_flush();', near: 77 } } })
.p('看下圖：以正常的 <code>w 64</code> 為準，橫著比每一列，看另外兩種請求在哪一列不一樣。')
.fig({ type: 'tree', id: 'paths', title: '和正常的請求比，多一步和少一步都看得到',
  alt: '三種請求的步驟由上往下對齊。w 64 借了有還，沒有 flush。s 64 在 batch_commit 裡 flush 一次，出來後又 flush 一次。w 0 借了 buffer 後因為長度是 0 直接 return，後面都沒走到，所以沒有歸還',
  width: 390, height: 414, legend: '同一列是同一個步驟，由上往下執行。紅色是出錯的地方，灰色是沒有執行。省略 req_write 和 batch_handle 這兩層。',
  items: { h1: X(68, 18, 'w 64（正常）'), h2: X(195, 18, 's 64'), h3: X(322, 18, 'w 0'),
    ...col('w', 68, [['batch_get', 'plain', '借 buffer'], ['長度不是 0', 'plain', '往下走'], ['batch_fill', 'plain'], ['batch_commit', 'plain'], ['不 flush', 'mute', 'commit 裡'], ['不 flush', 'mute', '出來後'], ['batch_put', 'plain', '歸還']]),
    ...col('s', 195, [['batch_get', 'plain', '借 buffer'], ['長度不是 0', 'plain', '往下走'], ['batch_fill', 'plain'], ['batch_commit', 'plain'], ['batch_flush', 'plain', '在 commit 裡'], ['batch_flush', 'red', '出來後又一次'], ['batch_put', 'plain', '歸還']]),
    ...col('z', 322, [['batch_get', 'plain', '借 buffer'], ['長度是 0', 'red', '直接 return'], ['沒走到', 'mute'], ['沒走到', 'mute'], ['沒走到', 'mute'], ['沒走到', 'mute'], ['沒有歸還', 'red']]),
    r1: X(68, 398, '借 1 還 1'), r2: X(195, 398, 'flush 2 次', { tone: 'red' }), r3: X(322, 398, '借 1 還 0', { tone: 'red' }) },
  edges: {}, hot: ['s5', 'z1', 'z6'] })
.p('漏呼叫是一個<b>提早 return</b>：配置之後、歸還之前離開。多呼叫是兩層都以為自己負責 flush。')
.aside('<p>函式很多的子系統裡，改用 <code>set_graph_function</code> 指定根函式，就只記它底下的呼叫。已經知道 module 名時，<code>:mod:</code> 是最快的起點。</p>', { kind: 'deep' })
.conclude('<b>拿好的請求當對照組</b>，差異直接指到分支。',
  { proof: '<code>s 64</code> 的樹有 2 個 <code>batch_flush</code>；<code>w 0</code> 的樹沒有 <code>batch_put</code>；GDB 在固定工作量跑完時數到 <code>batch_handle=10 batch_flush=6 batch_put=8</code>。' })

.section('找出多出來那次呼叫是誰發的', {
  goal: '不知道呼叫樹時，也能從被呼叫端反查呼叫者。',
  problem: '上一節靠的是整棵樹。真實情況常常相反：你只知道某個函式被呼叫太多次，而呼叫它的地方有十幾個。' })
.p('只追被呼叫的那個函式，打開 <code>func_stack_trace</code>，每次呼叫都印出當時的 stack。文件提醒要先設好 filter，不然整台機器每個函式都印 stack：')
.p('<pre>echo batch_flush &gt; set_ftrace_filter\necho function &gt; current_tracer\necho 1 &gt; options/func_stack_trace\necho "s 64" &gt; $B\ncat trace\necho 0 &gt; options/func_stack_trace\necho nop &gt; current_tracer</pre>')
.p('看完一定要把 <code>func_stack_trace</code> 寫回 0。它是獨立的選項，換 tracer 或清 filter 不會替你關。filter 一清空，下次開 <code>function</code> tracer 就是整台機器每個函式都印 stack。')
.p('<pre>batch_flush &lt;-batch_commit\n =&gt; batch_flush =&gt; batch_commit =&gt; batch_handle =&gt; req_write =&gt; full_proxy_write =&gt; vfs_write …\nbatch_flush &lt;-batch_handle\n =&gt; batch_flush =&gt; batch_handle =&gt; req_write =&gt; full_proxy_write =&gt; vfs_write …</pre>')
.p('一個同步請求、兩個呼叫者。第二個就是多出來的那次。')
.p('如果要看<b>參數</b>，<code>B2</code> 的函式追蹤給不了。編進 <code>CONFIG_FUNCTION_TRACE_ARGS</code> 的 kernel 才有 <code>func-args</code> 選項，<code>B2</code> 沒有（<code>B3</code> 有，本回沒有實測）。這裡改用 kprobe event。<code>B2</code> 也沒開 <code>CONFIG_KPROBES</code>，所以換 <code>B3</code>。<code>shell</code> 映像是 <code>B2</code>，沒有 <code>kprobe_events</code>，這一段只能看自動映像的輸出：', { cite: [['kernel/trace/Kconfig', 'config FUNCTION_TRACE_ARGS'], ['kernel/trace/trace_functions.c', '{ TRACER_OPT(func-args, TRACE_FUNC_OPT_ARGS) },']] })
.p('<pre>echo \'p:handle batch:batch_handle op=$arg1:u8 len=$arg2:u32\' &gt;&gt; kprobe_events\necho \'p:flush batch:batch_flush\' &gt;&gt; kprobe_events\necho 1 &gt; events/kprobes/enable\nfor op in "w 64" "s 64" "w 0"; do echo "$op" &gt; $B; done\ncat trace</pre>')
.p('兩行 <code>kprobe_events</code> 只是定義，寫 <code>enable</code> 之後才開始記。輸出（節錄）：')
.p('<pre>handle: (batch_handle+0x0/0xc0 [batch]) op=119 len=64\nhandle: (batch_handle+0x0/0xc0 [batch]) op=115 len=64\nflush: (batch_flush+0x0/0x28 [batch])\nflush: (batch_flush+0x0/0x28 [batch])\nhandle: (batch_handle+0x0/0xc0 [batch]) op=119 len=0</pre>')
.p('119 是 <code>w</code>，115 是 <code>s</code>。兩次 flush 都落在 <code>s</code> 之後。出問題的輸入是 <code>len=0</code>，不用猜。')
.p('要自己看這段輸出，先跑 <code>apps/ch26-lab/build.sh</code>，再用 <code>B3</code> 開它做好的映像。映像會自動用原版 module 把這一回的追蹤步驟跑一遍，然後關機。<code>B3</code> 沒開 kmemleak，下一節的掃描不會跑：')
.p('<pre>tools/vm.sh tools/qemu.sh b3 -initrd /var/tmp/linux-tutor-ch26-ftrace-b3.cpio</pre>')
.conclude('<b>多呼叫：追被呼叫端加 stack。要參數：kprobe event，或 kernel 有編進時用 func-args</b>。',
  { proof: '<code>func_stack_trace</code> 列出兩個不同的呼叫者 <code>batch_commit</code>、<code>batch_handle</code>；<code>B3</code> 的 kprobe 記到 <code>len=0</code> 那次沒有伴隨任何 <code>flush</code>。' })

.section('用配置事件抓出沒歸還的那幾塊', {
  goal: '列出「配置了、沒有釋放」的物件，並知道現成的洩漏偵測器這次沒幫上忙。',
  problem: '函式追蹤看的是呼叫，不是物件。同一個函式借了很多塊，哪一塊沒還？kernel 的 slab 配置有現成的 tracepoint，可以逐筆對帳。' })
.p('<code>kmem:kmalloc</code> 和 <code>kmem:kfree</code> 事件都帶呼叫點 <code>call_site</code> 和指標 <code>ptr</code>。整機的配置太多，用 filter 只留本 module 的兩個呼叫點。<code>.function</code> 後綴讓一個位址跟「整個函式的範圍」比較：')
.p('<pre>echo \'call_site.function == batch_get\' &gt; events/kmem/kmalloc/filter\necho \'call_site.function == batch_put\' &gt; events/kmem/kfree/filter\necho 1 &gt; events/kmem/kmalloc/enable\necho 1 &gt; events/kmem/kfree/enable\nfor op in "w 64" "w 0" "s 64" "w 0"; do echo "$op" &gt; $B; done\ncat trace</pre>')
.p('<pre>kmalloc: call_site=batch_get+0x44 ptr=000000005128df20 bytes_req=192 bytes_alloc=256\nkfree:   call_site=batch_put+0x2c ptr=000000005128df20\nkmalloc: call_site=batch_get+0x44 ptr=000000002ee71dbd\nkmalloc: call_site=batch_get+0x44 ptr=00000000d2420c08\nkfree:   call_site=batch_put+0x2c ptr=00000000d2420c08\nkmalloc: call_site=batch_get+0x44 ptr=00000000a5306c27</pre>')
.p('看下圖：每一筆 <code>kmalloc</code> 往右找同一個 <code>ptr</code> 的 <code>kfree</code>。')
.fig({ type: 'tree', id: 'pair', title: '用 ptr 配對，剩下的就是沒還的',
  alt: '四次 kmalloc，照時間由上往下。5128df20 和 d2420c08 有對應的 kfree。2ee71dbd 和 a5306c27 沒有，兩次都是 w 0',
  width: 390, height: 246, legend: '由上往下是時間順序，ptr 只寫末八位。綠色是配對成功，紅色是沒有對應的 kfree。',
  items: { h1: X(36, 18, '請求'), h2: X(150, 18, 'kmalloc 的 ptr'), h3: X(318, 18, 'kfree 的 ptr'),
    ...Object.fromEntries(PAIR.flatMap(([q, p, ok], i) => { const y = 58 + 52 * i; return [['q' + i, X(36, y, q)], ['k' + i, B(150, y, 124, 40, p, { tone: ok ? 'ok' : 'red' })], ['f' + i, B(318, y, 124, 40, ok ? p : '沒有', { tone: ok ? 'ok' : 'mute' })]]; })) },
  edges: { a: { from: 'k0', to: 'f0' }, b: { from: 'k2', to: 'f2' } }, hot: ['k1', 'k3'] })
.p('逐筆配對，<code>2ee71dbd</code> 和 <code>a5306c27</code> 沒有對應的 <code>kfree</code>，就是兩個 <code>w 0</code>。指標是雜湊過的值，只能拿來配對，不能拿來解參考。對帳要照時間順序：釋放過的位址可能馬上被下一次配置重用。<code>B3</code> 的輸出就有兩次，例如 <code>1db63f46</code> 剛被 <code>w 64</code> 釋放，下一筆 <code>w 0</code> 的 <code>kmalloc</code> 又拿到它。')
.p('<code>B2</code> 其實開了 <code>CONFIG_DEBUG_KMEMLEAK</code>。跑完工作量後手動掃描四次，每次間隔 6 秒：<code>suspects: 0</code>。此時 <code>outstanding</code> 是 5。kmemleak 是保守掃描：記憶體裡任何看起來像指向該區塊的值，都算「還有人指著」，文件也寫了這會造成漏報。本例漏掉的確切原因<b>未確認</b>。')
.fig({ type: 'table', id: 'tools', title: '同一個洩漏，兩種工具', cols: ['方法', '看的是', '本例結果'], rows: [
  { cells: ['kmalloc／kfree 事件配對', '每一次配置與釋放', '抓到，逐筆有呼叫點'], cls: 'ok' },
  { cells: ['kmemleak 掃描', '有沒有指標還指著', '0 筆'], cls: 'bad' } ] })
.conclude('<b>工具沒報不等於沒有洩漏</b>。已知呼叫點時，直接對帳最可靠。',
  { proof: '四筆 <code>kmalloc</code> 只有兩筆有 <code>kfree</code>；kmemleak 四次掃描都是 <code>suspects: 0</code>。', cite: ['Documentation/dev-tools/kmemleak.rst', 'To keep the algorithm simple, kmemleak scans for values pointing to any'] })

.verify('<p><code>verify/run.sh ch26-ftrace-b2</code> 用 <code>add-symbol-file</code> 把 <code>batch.ko</code> 的符號載到 module 的實際位址，在三個函式下中斷點數次數：</p><pre>ch26 module=batch num_ftrace_callsites=12\nch26 batch_handle=10 batch_flush=6 batch_put=8</pre><p>12 比第 2 節的清單多 1，原因寫在那一節。計數停在工作量結束、第一次讀 <code>stats</code> 時。10 個請求裡 3 個同步，應該 flush 3 次、歸還 10 次；實際 6 次和 8 次。修正版跑原本的工作量：<code>reqs=10 sync=3 flushes=3 outstanding=0</code>。修正版拿掉提早 return（長度 0 只跳過 <code>batch_fill</code>）和第二次 flush。只在提早 return 前補歸還是不夠的：<code>s 0</code> 會算進 <code>sync</code> 卻沒有 flush。所以另跑兩次 <code>s 0</code>：原版 <code>reqs=2 sync=2 flushes=0 outstanding=2</code>，修正版 <code>reqs=2 sync=2 flushes=2 outstanding=0</code>。</p>')
.next('到這裡都是「讀現在的程式找 bug」。如果只知道上個版本是好的，可以反過來：讓機器找出是哪次改動。')
.emit();
