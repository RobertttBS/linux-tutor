'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const JL = 'include/linux/jump_label.h';
const AJL = 'arch/arm64/include/asm/jump_label.h';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('上回的間接呼叫在執行時讀一個指標。這回的機制更進一步：它直接改寫 kernel 自己的指令。')

.section('讓關閉中的功能幾乎不花成本', {
  goal: '很少打開的檢查，在關閉時不用讀任何變數。',
  problem: 'tracepoint 放在排程、記憶體配置這些最熱的路徑上，平常全部關閉。寫成 <code>if (enabled)</code>，每次都要載入一個全域變數再比較。' })
.p('tracepoint 是寫在 kernel 程式裡的觀察點。平常不做事；打開後，每次經過都會呼叫掛上來的函式，通常用來記一筆。')
.p('每個 tracepoint 產生一個 <code>trace_名稱()</code> 函式。它的判斷長這樣：')
.code({ title: '__DECLARE_TRACE（節錄）', file: 'include/linux/tracepoint.h', fn: '#define __DECLARE_TRACE(name, proto, args, cond, data_proto)			\\', from: 'static inline void trace_##name(proto)				\\', to: '__do_trace_##name(args);			\\', toNear: 322,
  end: '__do_trace_##name(args);				\\',
  focus: { br: 'if (static_branch_unlikely(&__tracepoint_##name.key))	\\' } })
.p('例如 <code>__schedule()</code> 裡的 <code>trace_sched_switch()</code> 每次 context switch 都經過這裡。<code>static_branch_unlikely()</code> 看起來像讀 <code>key</code>，其實不讀。')
.p('它屬於 static key（也叫 jump label）：開關很少變、讀取極頻繁時用的機制。同樣的東西也用在很多「預設關閉」的功能上。')
.conclude('問題不是「怎麼讓比較更快」，而是<b>怎麼讓比較消失</b>。',
  { proof: '下一節的 module 量測：key 關閉時，分支位置是 <code>d503201f</code>（<code>nop</code>）。', cite: ['Documentation/staging/static-keys.rst', 'Currently, tracepoints are implemented using a conditional branch'] })

.section('讓分支本身就是一條指令', {
  goal: '開關的值直接寫在指令裡。',
  problem: '不讀變數，CPU 要怎麼知道走哪邊？唯一的辦法是讓「走哪邊」成為指令本身：直走，或跳走。' })
.p('arm64 的實作是一段內嵌組語。<code>asm goto</code> 是允許組語跳到 C label 的寫法：')
.code({ file: AJL, fn: '#define JUMP_TABLE_ENTRY(key, label)			\\', end: '".popsection\\n\\t"', title: '每個分支點留一筆紀錄', focus: { tab: '".pushsection	__jump_table, \\"aw\\"\\n\\t"	\\' } })
.code({ file: AJL, fn: 'static __always_inline bool arch_static_branch(struct static_key * const key,', focus: { no: 'return false;', yes: 'return true;' },
  note: '<code>ARCH_STATIC_BRANCH_ASM</code> 就是一條 <code>nop</code> 加上一筆 <code>__jump_table</code> 紀錄。' })
.p('編譯出來的指令是 <code>nop</code>，所以 CPU 直接往下走到 <code>return false</code>。<code>__jump_table</code> 記下三件事：這條指令在哪、要跳去哪、屬於哪個 key。')
.fig({ type: 'memory', id: 'mem', title: 'demo() 的指令（ch01key.ko）', states: [
  { name: '關閉', note: '直走就是回傳 x', regions: [
    { id: 'm0', label: 'nop nop', sub: 'ftrace 預留', w: 3, cls: 'dim' }, { id: 'm1', label: 'nop', sub: '+0x08', w: 2, cls: 'hot' },
    { id: 'm2', label: 'ret', sub: 'return x', w: 2, cls: 'ok' }, { id: 'm3', label: 'add add ret', sub: 'x*3+1', w: 4, cls: 'dim' } ] },
  { name: '打開', note: '跳到 x*3+1', regions: [
    { id: 'm0', label: 'nop nop', sub: 'ftrace 預留', w: 3, cls: 'dim' }, { id: 'm1', label: 'b +8', sub: '+0x08', w: 2, cls: 'hot' },
    { id: 'm2', label: 'ret', sub: '跳過', w: 2, cls: 'dim' }, { id: 'm3', label: 'add add ret', sub: 'x*3+1', w: 4, cls: 'ok' } ] } ],
  caption: '只有 +0x08 那一條指令改變。' })
.p('<code>unlikely</code> 讓少走的程式放在函式後面，直線路徑不跳。<code>likely</code> 相反。初始值和方向的四種組合，決定一開始放 <code>nop</code> 還是 <code>b</code>：')
.code({ title: 'static_branch_unlikely（節錄）', file: JL, fn: '#define static_branch_unlikely(x)						\\', end: 'unlikely_notrace(branch);							\\',
  focus: { t: 'branch = arch_static_branch_jump(&(x)->key, false);		\\', f: 'branch = arch_static_branch(&(x)->key, false);			\\' } })
.aside('<p>巨集用 <code>__builtin_types_compatible_p</code> 分辨 key 是「預設真」還是「預設假」。所以 key 要宣告成 <code>static_key_true</code> 或 <code>static_key_false</code>，不要直接用 <code>struct static_key</code>（已標為 deprecated）。</p>', { kind: 'deep' })
.conclude('<b>手法：把很少改變的資料編進指令</b>。讀取端沒有載入，代價移到修改端。',
  { proof: '<code>objdump</code> 看 <code>demo()</code>：<code>unlikely</code> 版在 <code>+0x08</code> 是 <code>nop</code> 後接 <code>ret</code>；<code>likely</code> 版同一位置是 <code>b</code>。' })

.section('讓打開開關的人負擔全部代價', {
  goal: '執行中安全地把所有分支點改掉。',
  problem: '一個 key 可能被上百個地方用。打開它時，每一處的指令都要改，而且其他 CPU 可能正在執行那些指令。kernel 的程式區段平常還是唯讀的。' })
.p('<code>static_branch_enable()</code> 先鎖住 CPU hotplug（執行中讓 CPU 上線或下線），再拿一個 mutex：')
.code({ file: 'kernel/jump_label.c', fn: 'void static_key_enable_cpuslocked(struct static_key *key)', focus: { lock: 'jump_label_lock();', upd: 'jump_label_update(key);' } })
.p('<code>jump_label_lock()</code> 是 <code>mutex_lock()</code>，可能睡眠。<b>所以不能在中斷處理或持有 spinlock 時切換 static key。</b>接著依 <code>__jump_table</code> 逐筆改寫：')
.code({ title: 'arch/arm64/kernel/jump_label.c（節錄）', file: 'arch/arm64/kernel/jump_label.c', fn: 'bool arch_jump_label_transform_queue(struct jump_entry *entry,', end: 'kick_all_cpus_sync();', focus: {
    j: 'insn = aarch64_insn_gen_branch_imm(jump_entry_code(entry),', n: 'insn = aarch64_insn_gen_nop();', w: 'aarch64_insn_patch_text_nosync(addr, insn);', k: 'kick_all_cpus_sync();' } })
.p('<code>aarch64_insn_patch_text_nosync()</code> 經由另一個可寫的映射改指令，再清 cache。全部改完後 <code>kick_all_cpus_sync()</code> 讓其他每顆 CPU 執行一次空的 IPI（一顆 CPU 對另一顆 CPU 發的中斷），確保它們都看到新指令。這是很慢的操作。開關每秒切換很多次的功能不該用 static key。')
.p('下圖打開一個用在兩處的 key。看打開的人要動哪些東西，執行的人又看了什麼。')
.fig({ type: 'anim', id: 'flip',
  title: '打開開關的人改完每一處，執行的人只照指令走',
  alt: 'key A 指向表裡自己的第一筆紀錄；打開時沿著表逐筆把兩個位置的 nop 改成 b，遇到 key B 的紀錄就停，再通知其他 CPU，最後把 enabled 設成 1',
  width: 390, height: 330,
  legend: '以 static_branch_unlikely() 配預設關閉的 key 為例；likely 時 nop 和 b 相反。省略 CPU hotplug 鎖、使用這個 key 的其他 module 各自的表，以及開機後不再改的 __init 位置。',
  code: { cite: 'kernel/jump_label.c', lines: [
    'atomic_set(&key->enabled, -1);',
    'entry = static_key_entries(key);',
    'for (; (entry < stop) && (jump_entry_key(entry) == key); entry++) {',
    'if (!arch_jump_label_transform_queue(entry, jump_label_type(entry))) {',
    'arch_jump_label_transform_apply();',
    'atomic_set_release(&key->enabled, 1);' ] },
  items: {
    prog: { shape: 'box', x: 328, y: 111, w: 100, h: 126 },
    ht: { shape: 'text', x: 194, y: 22, label: '__jump_table', size: 14 },
    hp: { shape: 'text', x: 328, y: 22, label: '程式裡的位置', size: 14 },
    key: { shape: 'box', x: 57, y: 82, w: 102, h: 50, label: 'key A', sub: 'enabled = 0' },
    e1: { shape: 'box', x: 194, y: 82, w: 104, h: 50, label: '第 1 筆', sub: '屬於 key A' },
    e2: { shape: 'box', x: 194, y: 140, w: 104, h: 50, label: '第 2 筆', sub: '屬於 key A' },
    e3: { shape: 'box', x: 194, y: 198, w: 104, h: 50, label: '第 3 筆', sub: '屬於 key B' },
    p1: { shape: 'box', x: 328, y: 82, w: 84, h: 50, label: '位置 1', sub: 'nop' },
    p2: { shape: 'box', x: 328, y: 140, w: 84, h: 50, label: '位置 2', sub: 'nop' },
    run: { shape: 'text', x: 358, y: 220, label: '執行', size: 14 },
    me: { shape: 'box', x: 76, y: 290, w: 140, h: 54, label: '打開開關的 CPU', sub: '改指令', tone: 'accent' },
    oth: { shape: 'box', x: 328, y: 290, w: 120, h: 54, label: '其他 CPU', sub: '照指令走' } },
  edges: {
    'key-e1': { from: 'key', to: 'e1' }, 'e1-p1': { from: 'e1', to: 'p1' }, 'e2-p2': { from: 'e2', to: 'p2' },
    'oth-prog': { from: 'oth', to: 'prog' }, 'me-oth': { from: 'me', to: 'oth', label: 'IPI' } },
  hidden: ['me-oth'],
  steps: [
    { say: '開關關著。兩個位置都是 nop，CPU 直接往下走。它只執行指令，沒有讀 key A。', hot: ['oth-prog'] },
    { say: '有人打開 key A。先拿 mutex，再把 enabled 設成 -1，表示「正在打開」。指令還沒變。', line: 0, set: { key: { sub: 'enabled = -1', tone: 'warn' } }, hot: ['key'] },
    { say: 'key A 記著自己在表裡的第一筆，所以不用搜尋整張表。從第 1 筆開始。', line: 1, set: { e1: { tone: 'accent' } }, hot: ['key-e1'] },
    { say: '第 1 筆記著位置 1，把那裡的 nop 改成 b。位置 2 還是 nop，這時新舊並存。', line: 3, set: { p1: { sub: 'b（跳走）', tone: 'ok' } }, hot: ['e1-p1'] },
    { say: '往下一筆，還是 key A 的。把位置 2 也改成 b。', line: 3, set: { e1: { tone: 'plain' }, e2: { tone: 'accent' }, p2: { sub: 'b（跳走）', tone: 'ok' } }, hot: ['e2-p2'] },
    { say: '再下一筆屬於 key B，迴圈條件 jump_entry_key(entry) == key 不成立，停止。要改幾處，只看 key A 用在幾個地方。', line: 2, set: { e2: { tone: 'plain' }, e3: { tone: 'mute' } }, hot: ['e3'] },
    { say: '發 IPI 給其他 CPU，並等它們都回應。之後它們一定執行新指令。', line: 4, show: ['me-oth'], set: { oth: { sub: '確定看到新指令', tone: 'ok' } }, hot: ['me-oth'] },
    { say: '全部改完才把 enabled 設成 1，然後放開 mutex。', line: 5, hide: ['me-oth'], set: { key: { sub: 'enabled = 1', tone: 'ok' } }, hot: ['key'] } ],
})
.p('改寫、通知、等待都由打開的人做。其他 CPU 只多處理一次 IPI，執行分支時從頭到尾沒有讀過 key。')
.aside('<p>同一個 key 被多個使用者打開時，用 <code>static_branch_inc()</code> / <code>static_branch_dec()</code> 計數。最後一個使用者離開才關。<code>enable</code> / <code>disable</code> 不計數。</p>', { kind: 'deep' })
.p('使用 static key 的 patch，審查時常看這幾點：')
.fig({ type: 'table', id: 'mist', title: '常見錯法', cols: ['錯法', '後果', '改法'], rows: [
  { cells: ['在持有 spinlock 時 <code>static_branch_enable()</code>', '裡面拿 mutex，可能睡眠', '移到可睡眠的地方，或用 work 延後'] },
  { cells: ['用 static key 表示每個裝置、每個 task 的狀態', 'key 是全 kernel 一份的指令，一改大家一起改', '用一般欄位；key 只表示「有沒有任何人用」'] },
  { cells: ['每秒切換很多次', '每次都打擾全部 CPU', '用一般變數或 <code>READ_ONCE()</code>'] },
  { cells: ['打開後立刻假設別的 CPU 已經走新路徑完成設定', '開關只換指令，不替你的資料做同步', '先發布資料（含必要的同步），再打開 key'] } ] })
.p('想在執行中看開關狀態：讀 key 的 <code>enabled</code> 欄位（上面 GDB 的做法），或在 module 裡印 <code>static_key_count()</code>。想確認指令：在 GDB 對分支位置用 <code>x/i</code>。')
.conclude('修改端要能睡眠，成本是改指令加上打擾全部 CPU；讀取端只執行一條 <code>nop</code> 或 <code>b</code>。',
  { proof: '<code>ch01key.ko</code>：打開前 <code>demo(5)=5</code>，打開後 <code>16</code>；<code>demo+0x08: d503201f -> 14000002</code>。' })

.section('分辨看起來像靜態呼叫的函式指標', {
  goal: '看到 <code>static_call()</code> 時，知道它在這個 build 上是什麼。',
  problem: 'static call 是同一個想法用在函式呼叫：換目標時改寫指令，平常是直接呼叫。但改寫指令需要架構支援。沒有支援時呢？' })
.p('標頭檔有三種實作，沒有架構支援時用通用版。更新只是寫一個指標：')
.code({ file: 'include/linux/static_call.h', fn: 'void __static_call_update(struct static_call_key *key, void *tramp, void *func)', near: 337, focus: { w: 'WRITE_ONCE(key->func, func);' } })
.p('arm64 只在開了 CFI（控制流完整性檢查）時才提供架構支援：')
.code({ file: 'arch/arm64/Kconfig', fn: 'select HAVE_STATIC_CALL if CFI', end: 'select HAVE_STATIC_CALL if CFI', focus: { c: 'select HAVE_STATIC_CALL if CFI' } })
.p('B1 沒有 <code>HAVE_STATIC_CALL</code>。所以這個 build 的 <code>static_call()</code> <b>就是一次函式指標呼叫</b>。在 x86 讀到的說明不能直接套到這裡。')
.conclude('<code>static_call</code> 是介面，不是保證。實際是直接呼叫還是間接呼叫，看架構和 <code>.config</code>。',
  { proof: '<code>builds/b1/.config</code> 裡沒有任何 <code>CONFIG_HAVE_STATIC_CALL</code>。在 CFI build 上的指令未確認：用有 CFI 的編譯器另開 build 後反組譯。' })

.section('讓多個使用者共用一個開關', {
  goal: '知道什麼時候用 <code>enable</code>，什麼時候用 <code>inc</code>。',
  problem: '一個功能可能被好幾個地方要求打開。第一個使用者離開時，其他使用者還在用，不能關掉。' })
.p('static key 內部是一個計數器，大於 0 就是打開。<code>static_branch_inc()</code> 加一，<code>static_branch_dec()</code> 減一。只有從 0 變 1、從 1 變 0 才改寫指令：')
.code({ title: 'static_key_slow_inc_cpuslocked()（節錄）', file: 'kernel/jump_label.c', fn: 'bool static_key_slow_inc_cpuslocked(struct static_key *key)', from: 'if (static_key_fast_inc_not_disabled(key))', to: 'jump_label_update(key);', toNear: 176,
  focus: { fast: 'if (static_key_fast_inc_not_disabled(key))', zero: 'if (!atomic_cmpxchg(&key->enabled, 0, -1)) {', p: 'jump_label_update(key);' },
  note: '<code>-1</code> 代表「正在打開」。其他呼叫者要等第一個完成改寫，才能當成已打開。' })
.p('下圖是 CPU1 在 CPU0 改寫到一半時也呼叫 <code>inc</code>。看 CPU1 什麼時候才返回。')
.fig({ type: 'timeline', id: 'wait',
  title: '第二個 inc 要等指令全部改完才返回',
  alt: '時間軸：CPU0 拿著 mutex 改寫所有位置，enabled 是 -1；CPU1 這時呼叫 inc，看到 -1 就去等 mutex，等 CPU0 寫入 1 並放開後才加成 2 並返回',
  width: 390, height: 262,
  legend: '橫軸是時間，不按比例。兩顆 CPU 都呼叫 static_branch_inc()。省略 CPU hotplug 鎖。',
  items: {
    l0: { shape: 'text', x: 6, y: 34, label: 'CPU0', anchor: 'start', size: 14 },
    l1: { shape: 'text', x: 6, y: 138, label: 'CPU1', anchor: 'start', size: 14 },
    lv: { shape: 'text', x: 6, y: 196, label: 'enabled', anchor: 'start', size: 14 },
    lock: { shape: 'bar', x: 76, y: 34, w: 204, h: 28, label: '拿著 mutex', tone: 'accent' },
    patch: { shape: 'bar', x: 96, y: 70, w: 140, h: 28, label: '改寫所有位置', tone: 'warn' },
    see: { shape: 'text', x: 126, y: 110, label: 'inc 看到 -1', anchor: 'start', size: 14 },
    w1: { shape: 'bar', x: 126, y: 138, w: 154, h: 28, label: '等 mutex', tone: 'mute' },
    add: { shape: 'bar', x: 284, y: 138, w: 36, h: 28, label: '+1', tone: 'accent' },
    ret: { shape: 'text', x: 328, y: 138, label: '返回', anchor: 'start', size: 14 },
    v0: { shape: 'bar', x: 68, y: 196, w: 24, h: 28, label: '0' },
    vn: { shape: 'bar', x: 96, y: 196, w: 154, h: 28, label: '-1', tone: 'warn' },
    v1: { shape: 'bar', x: 254, y: 196, w: 50, h: 28, label: '1', tone: 'ok' },
    v2: { shape: 'bar', x: 308, y: 196, w: 74, h: 28, label: '2', tone: 'ok' },
    done: { shape: 'vline', x: 243, y: 125, h: 218 },
    dl: { shape: 'text', x: 243, y: 248, label: '全部位置都是新指令', size: 14 } },
  edges: {},
})
.p('如果 CPU0 一開始就寫入 1，CPU1 會直接加一並返回，但有些位置還是舊指令。<code>-1</code> 擋住的就是這個情況。之後的 <code>inc</code> 看到大於 0，直接加一，不拿 mutex。')
.p('<code>enable</code> / <code>disable</code> 不計數：打開兩次再關一次，就是關。兩種用法不要混在同一個 key 上。實測（<code>ch01key.ko</code> 的第二個 key）：')
.fig({ type: 'table', id: 'cnt', cols: ['操作', 'static_key_count()'], rows: [
  { cells: ['<code>inc</code>、<code>inc</code>、<code>dec</code>', '1（仍然打開）'] },
  { cells: ['再 <code>dec</code> 之後：<code>enable</code>、<code>enable</code>、<code>disable</code>', '0（關閉）'] } ] })
.p('實際 kernel 用例是 cgroup BPF：每掛上一支程式 <code>static_branch_inc</code>，拿下時 <code>static_branch_dec</code>。沒有任何程式時，網路路徑上的分支是 <code>nop</code>。')
.conclude('<b>手法：有多個使用者就計數</b>，讓「最後一個人關燈」由機制保證。',
  { proof: '<code>ch01 inc inc dec: count=1</code>、<code>ch01 enable enable disable: count=0</code>。', cite: ['kernel/bpf/cgroup.c', 'static_branch_inc(&cgroup_bpf_enabled_key[atype]);', 1117] })

.section('讓其他改寫指令的機制不嚇到你', {
  goal: '看到反組譯和原始碼對不上時，知道還有誰會改指令。',
  problem: '上面的 <code>demo()</code> 開頭有兩個 <code>nop</code>，原始碼裡沒有任何對應。如果你對映像做反組譯，再看執行中的記憶體，也可能不同。' })
.p('arm64 打開 ftrace 時，編譯器在每個函式開頭留兩條 <code>nop</code>（<code>B1</code> 另在入口前多放兩條當資料欄位，見 Ch17 第 3 回）。開機時 kernel 改寫第一條，打開追蹤時改寫第二條：')
.code({ file: 'arch/arm64/kernel/ftrace.c', fn: '* | Compiled | Disabled   | Enabled    |', end: '* | NOP      | NOP        | BL <entry> |', title: '原始碼註解裡的對照表' })
.p('<code>MOV X9, LR</code> 是把返回位址先存起來，之後打開追蹤只要把一條 <code>nop</code> 換成 <code>bl</code>。用 <code>vfs_read</code> 比對映像和記憶體：')
.fig({ type: 'table', id: 'ft', cols: ['看哪裡', 'vfs_read 前兩條指令'], rows: [
  { cells: ['<code>objdump</code> 看 <code>vmlinux</code> 檔案', '<code>nop</code>、<code>nop</code>'] },
  { cells: ['GDB 看執行中的記憶體', '<code>mov x9, x30</code>、<code>nop</code>'], cls: 'hot' } ] })
.p('所以同一台機器上至少有三種開機後改指令的機制：ftrace 的函式入口、static key 的分支、以及開機時依 CPU 能力替換的 <code>ALTERNATIVE</code>。除錯時，<b>以執行中的記憶體為準</b>，不要只看 <code>vmlinux</code>。')
.aside('<p>自己寫的程式要改 kernel 指令時，用現成的介面（static key、ftrace、kprobes），不要直接寫記憶體。kernel 程式區段是唯讀映射的。</p>', { kind: 'warn' })
.conclude('原始碼、映像、記憶體是三個版本。<b>差異來自有紀錄的改寫機制</b>，每一種都查得到。',
  { proof: '<code>verify/run.sh ch01-ftrace-b1</code>：<code>vfs_read+0 = aa1e03e9</code>（<code>mov x9, x30</code>），<code>+4 = d503201f</code>（<code>nop</code>）；<code>objdump</code> 兩條都是 <code>d503201f</code>。' })

.section('讓開機時先把所有分支點整理好', {
  goal: '知道開機前後 static key 能不能用，以及有多少分支點。',
  problem: '開關一個 key 要找到它所有的分支點。這些點散在整個映像裡。每次打開都線性掃描太慢。' })
.p('每個分支點已經在 <code>__jump_table</code> 留了紀錄。開機早期 <code>jump_label_init()</code> 把整張表依 key 排序，讓每個 key 記住自己第一筆的位置：')
.code({ file: 'kernel/jump_label.c', fn: 'void __init jump_label_init(void)', title: 'jump_label_init()（節錄）', from: 'jump_label_sort_entries(iter_start, iter_stop);', to: 'static_key_initialized = true;',
  focus: { sort: 'jump_label_sort_entries(iter_start, iter_stop);', nop: 'arch_jump_label_transform_static(iter, JUMP_LABEL_NOP);', done: 'static_key_initialized = true;' } })
.p('迴圈裡的 <code>arch_jump_label_transform_static()</code> 在 arm64 是空函式。arm64 沒有覆寫它，用的是通用檔案裡 <code>#ifndef</code> 的預設版本。', { cite: ['kernel/jump_label.c', '#ifndef arch_jump_label_transform_static'] })
.p('打開時從 key 記住的位置往後走，遇到別的 key 就停。成本跟這個 key 的使用點數目成正比，不是跟整張表成正比。')
.p('<code>static_key_initialized</code> 之前呼叫開關函式，會觸發 <code>WARN</code>。<b>不變量：static key 在 <code>jump_label_init()</code> 之後才能切換。</b>arm64 在 <code>setup_arch()</code> 裡就先呼叫，因為 CPU 功能偵測和早期參數可能要切換 key。<code>start_kernel()</code> 稍後再呼叫一次，那次會直接返回。只有非常早期的 arch 程式要在意這件事。',
  { cite: [['arch/arm64/kernel/setup.c', '* Initialise the static keys early as they may be enabled by the'], ['kernel/jump_label.c', 'if (static_key_initialized)']] })
.p('只在開機時設定、之後不變的 key，用 <code>DEFINE_STATIC_KEY_FALSE_RO()</code> 宣告。它放進開機後唯讀的區域，避免被意外改寫。')
.conclude('<b>手法：讓每個使用點登記自己</b>，再一次排序建索引。跟第 3 回的 initcall 表是同一招。',
  { proof: 'B1 的 <code>vmlinux</code> 有 5010 筆 <code>__jump_table</code> 紀錄，每筆 16 位元組。<code>sched_switch</code> tracepoint 的 key 計數是 0（沒打開）（<code>verify/run.sh ch01-jumptable-b1</code>）。' })

.verify('<p>跑 <code>apps/ch01-lab/lab.sh</code>：</p>' +
  '<pre>ch01 key off: demo(5)=5\nch01 key on:  demo(5)=16\nch01 demo+0x08: d503201f -> 14000002</pre>' +
  '<p>對照目標：原始碼沒有改、沒有重新載入，同一個函式的一條指令從 <code>nop</code> 變成 <code>b</code>。之後在 GDB 或反組譯看到的 <code>nop</code>，可能就是一個關著的 <code>if</code>。</p>')
.emit();
