'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const PK = 'kernel/printk/printk.c';
const RB = 'kernel/printk/printk_ringbuffer.c';
const IN = 'kernel/printk/internal.h';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('把記下訊息和送出訊息分開', {
  goal: '呼叫 printk() 的人很快回來，而且不會因為 console 正被別人佔著而卡死。',
  problem: '課本的輸出是一個函式：格式化字串，寫到裝置。kernel 裡這樣做很危險。serial port 一個字元一個字元送，很慢。呼叫者可能正關著中斷、握著 spinlock，甚至在 NMI 裡打斷了握有 console 鎖的人。如果 printk() 非要拿到 console 不可，它自己就會是當機原因。' })
.p('<code>printk()</code> 最後走到 <code>vprintk_emit()</code>。它分兩段：先<b>存</b>（<code>vprintk_store()</code>），再決定<b>誰來印</b>：')
.code({ file: PK, fn: 'asmlinkage int vprintk_emit(', from: 'printk_get_console_flush_type(&ft);', to: 'return printed_len;', skip: [['/* If called from the scheduler', 'ft.legacy_direct = false;']], toNear: 2489, title: 'vprintk_emit()（節錄）',
  focus: { store: 'printed_len = vprintk_store(facility, level, dev_info, fmt, args);', atomic: 'nbcon_atomic_flush_pending();', off: 'nbcon_kthreads_wake();', direct: 'if (console_trylock_spinning())', defer: 'defer_console_output();' } })
.p('注意順序：<b>訊息在任何輸出動作之前就已經存好</b>。之後四條路都只是「把已經存好的東西送出去」。送不成功，訊息仍在 buffer 裡。<code>legacy_direct</code> 那條路用的是 <code>trylock</code>：拿不到 console 時，第一個等的人會短暫原地等著接手，其他人直接走，都不會睡著。')
.p('看下圖每個讀者的箭頭指到哪一則。寫的人和讀的人各在不同的位置：')
.fig({ type: 'tree', id: 'pipe', title: '寫的人只管往前寫，每個讀者各記自己讀到哪',
  alt: 'buffer 裡有五則紀錄。printk() 剛存下 #44。printer thread 輪到 #41，/dev/kmsg 的讀者輪到 #43，各走各的',
  width: 390, height: 262, legend: '號碼是舉例。buffer 其實是一個環，寫滿一圈後會蓋掉最舊的紀錄。',
  items: {
    w: { shape: 'box', x: 320, y: 32, w: 132, h: 44, label: 'printk()', sub: '存完就回去', tone: 'accent' },
    r40: { shape: 'box', x: 43, y: 122, w: 66, h: 42, label: '#40' },
    r41: { shape: 'box', x: 119, y: 122, w: 66, h: 42, label: '#41' },
    r42: { shape: 'box', x: 195, y: 122, w: 66, h: 42, label: '#42' },
    r43: { shape: 'box', x: 271, y: 122, w: 66, h: 42, label: '#43' },
    r44: { shape: 'box', x: 347, y: 122, w: 66, h: 42, label: '#44', tone: 'accent' },
    kt: { shape: 'box', x: 100, y: 224, w: 172, h: 52, label: 'printer thread', sub: '裝置慢，輪到 #41', tone: 'warn' },
    us: { shape: 'box', x: 292, y: 224, w: 172, h: 52, label: '/dev/kmsg 的讀者', sub: '讀得快，輪到 #43', tone: 'ok' } },
  edges: { a: { from: 'w', to: 'r44', label: '存' }, b: { from: 'kt', to: 'r41', label: '讀' }, c: { from: 'us', to: 'r43', label: '讀' } },
  hot: ['r44', 'r41', 'r43'] })
.p('讀 buffer 的人彼此獨立。console 落後不會擋住寫的人，落後太多時舊訊息被覆蓋。printer thread 是把訊息送到 serial port 的 kernel thread，<code>dmesg</code> 這類程式可以從 <code>/dev/kmsg</code> 讀。')
.aside('<p><code>printk_delay()</code> 是除錯用的旋鈕：每則訊息存下之前先停一下。開機訊息刷太快時可以用 <code>boot_delay=</code>（需要 <code>CONFIG_BOOT_PRINTK_DELAY</code>）。panic 之後，非 panic CPU 的訊息預設被丟掉，避免蓋住原因。</p>', { kind: 'deep' })
.conclude('<b>手法：把「產生紀錄」和「消費紀錄」用一個 buffer 拆開</b>，生產端就不必等任何慢的東西。',
  { proof: '<code>ps</code> 看得到一個 <code>[pr/ttyAMA0]</code> kernel thread（PID 34），它就是送這個 console 的人。', cite: ['kernel/printk/nbcon.c', 'static int nbcon_kthread_func(void *__console)'] })

.section('讓多個寫者同時寫進同一個環', {
  goal: '任何 CPU、任何脈絡都能寫入紀錄，不拿任何 lock。',
  problem: '一個 buffer、很多寫者，直覺做法是一把 spinlock。但 NMI 可能打斷正握著那把鎖的同一顆 CPU，結果自己等自己。需要一種寫法：被打斷、被巢狀呼叫都安全。' })
.p('buffer 由<b>兩個環</b>組成：descriptor 環放每則紀錄的中繼資料和狀態，text 環放字串本身。寫一則紀錄分三步：保留空間、填內容、提交。狀態放在一個原子變數裡，和紀錄 ID 合在一起用 compare-and-swap 改。')
.fig({ type: 'table', id: 'st', title: 'descriptor 的四個狀態', cols: ['狀態', '意思', '讀者看得到嗎'], rows: [
    { id: 's-res', cells: ['reserved', '寫者正在填', '否'] },
    { id: 's-com', cells: ['committed', '寫完了，但同一個寫者還能重新打開接著寫', '否'] },
    { id: 's-fin', cells: ['finalized', '定稿，不能再改', '是'] },
    { id: 's-reu', cells: ['reusable', '內容可能已被新紀錄蓋掉', '否'] } ] })
.p('<code>vprintk_store()</code> 一開頭就做防遞迴和取時間，接著才保留空間。先看它的入口：')
.code({ file: PK, fn: 'int vprintk_store(int facility, int level,', from: 'if (!printk_enter_irqsave(recursion_ptr, irqflags))', to: 'printk_parse_prefix(&prefix_buf[0], &level, &flags);', title: 'vprintk_store()（節錄：入口）',
  focus: { rec: 'if (!printk_enter_irqsave(recursion_ptr, irqflags))', ts: 'ts_nsec = local_clock();', size: 'reserve_size = vsnprintf(&prefix_buf[0], sizeof(prefix_buf), fmt, args2) + 1;' } })
.p('格式化做了兩次。第一次只為了算長度（寫進 8 位元組的小陣列），拿到長度才能向 text 環保留剛好的空間。時間戳在最前面取，記的是「呼叫 printk() 的時刻」，不是寫完的時刻。')
.p('長度知道了，就保留、填入、提交：')
.code({ file: PK, fn: 'int vprintk_store(int facility, int level,', from: 'prb_rec_init_wr(&r, reserve_size);', fromNear: 2355, to: 'prb_final_commit(&e);', toNear: 2397, title: 'vprintk_store()（節錄：保留到提交）', skip: [['r.info->facility = facility;', 'printk_store_execution_ctx(r.info);'], ['if (trunc_msg_len)', 'memcpy(&r.text_buf[text_len], trunc_msg, trunc_msg_len);']],
  focus: { r1: 'if (!prb_reserve(&e, prb, &r)) {', fill: 'text_len = printk_sprint(&r.text_buf[0], reserve_size, facility, &flags, fmt, args);', c1: 'prb_commit(&e);', c2: 'prb_final_commit(&e);' } })
.p('結尾<b>沒有換行</b>的訊息只做 <code>prb_commit()</code>，之後的 <code>pr_cont()</code> 才接得上去。有換行就直接定稿。')
.p('最難的情況是填到一半被 NMI 打斷。看下圖的 #41：它還沒定稿時，後來的寫者和讀者各怎麼做。')
.fig({ type: 'anim', id: 'nmi', title: '填到一半被打斷，後來的人不用等',
  alt: '寫者 A 佔住 #41，填到一半被 NMI 打斷。NMI 直接拿 #42，寫完定稿。讀者停在 #41，等 A 定稿後才讀 #41，再前進到 #42',
  width: 390, height: 250, legend: '程式碼有省略。一格是一個 descriptor（字串在另一個環），灰色是還沒佔用的格子。例外：發生 panic 的 CPU 讀取時，通常會跳過沒定稿的紀錄。',
  code: { cite: PK,
    lines: ['/* A 和 NMI 各自跑這一段 */', 'if (!prb_reserve(&e, prb, &r)) {', '    /* 佔不到：截短再試一次 */', '    if (!prb_reserve(&e, prb, &r))', '        goto out;', '}', 'text_len = printk_sprint(…);', 'if (!(flags & LOG_NEWLINE))', '    prb_commit(&e);', 'else', '    prb_final_commit(&e);'],
    src: [[], null, ['truncate_msg(&reserve_size, &trunc_msg_len);', 'prb_rec_init_wr(&r, reserve_size + trunc_msg_len);'], null, null, null, 'text_len = printk_sprint(&r.text_buf[0], reserve_size, facility, &flags, fmt, args);', null, null, null, null] },
  items: {
    A: { shape: 'box', x: 100, y: 34, w: 150, h: 48, label: '寫者 A', sub: '一般程式', tone: 'accent' },
    N: { shape: 'box', x: 290, y: 34, w: 150, h: 48, label: 'NMI', sub: '打斷了 A', tone: 'warn' },
    s40: { shape: 'box', x: 54, y: 130, w: 84, h: 50, label: '#40', sub: '定稿', tone: 'ok' },
    s41: { shape: 'box', x: 148, y: 130, w: 84, h: 50, label: '#41', sub: '空', tone: 'mute' },
    s42: { shape: 'box', x: 242, y: 130, w: 84, h: 50, label: '#42', sub: '空', tone: 'mute' },
    s43: { shape: 'box', x: 336, y: 130, w: 84, h: 50, label: '#43', sub: '空', tone: 'mute' },
    R: { shape: 'box', x: 54, y: 220, w: 84, h: 48, label: '讀者', sub: '別顆 CPU' } },
  edges: { a: { from: 'A', to: 's41' }, n: { from: 'N', to: 's42' }, r: { from: 'R', to: 's40' }, r1: { from: 'R', to: 's41' }, r2: { from: 'R', to: 's42' } },
  hidden: ['a', 'n', 'N', 'r1', 'r2'],
  steps: [
    { say: 'A 先佔下 #41。佔下之後，別的寫者就不會再拿到這一格。', line: 1, set: { s41: { sub: '填寫中', tone: 'accent' } }, show: ['a'], hot: ['s41'] },
    { say: 'A 正在填內容，NMI 打斷它。A 停在原地，要等 NMI 結束才能繼續。', line: 6, set: { A: { sub: '停在一半', tone: 'plain' } }, show: ['N'], hot: ['N', 'A'] },
    { say: 'NMI 也要印訊息。#41 有人了，它直接拿下一格 #42，不等 A。', line: 1, set: { s42: { sub: '填寫中', tone: 'warn' } }, show: ['n'], hot: ['s42'] },
    { say: 'NMI 填完了。這則訊息有換行，所以直接把 #42 定稿。', line: 10, set: { s42: { sub: '定稿', tone: 'ok' } }, hot: ['s42'] },
    { say: '讀者讀完 #40，來到 #41。它還沒定稿，讀者就停在這裡，不會跳去讀 #42。', set: { R: { x: 148 } }, hide: ['r'], show: ['r1'], hot: ['R', 's41'] },
    { say: 'NMI 結束，A 從停下的地方接著填 #41。', line: 6, set: { A: { sub: '繼續填', tone: 'accent' } }, hide: ['N', 'n'], hot: ['A'] },
    { say: 'A 填完，把 #41 定稿。', line: 10, set: { A: { sub: '填完了' }, s41: { sub: '定稿', tone: 'ok' } }, hot: ['s41'] },
    { say: '#41 讀完了，讀者前進到 #42。順序沒有亂，也沒有人拿過鎖。', set: { R: { x: 242 } }, hide: ['r1'], show: ['r2'], hot: ['R', 's42'] } ] })
.p('寫者之間不互等，因為每個人佔的是不同的格子。會等的只有讀者，它等的是「定稿」這個狀態。')
.aside('<p>保留到提交之間中斷是關的。註解說明原因：停在 reserved 的 descriptor 在環繞一圈後會擋住之後所有的保留。</p>', { kind: 'deep', title: '進階（可跳過）：為什麼 reserve 期間要關中斷' })
.p('遞迴深度有上限。printk 路徑自己觸發 WARN 時，會再進來一層。<code>printk_enter_irqsave()</code> 先檢查計數是否大於 <code>PRINTK_MAX_RECURSION</code>（3），再加一。所以同一顆 CPU 上，連最外層最多疊 4 層，第 5 層直接丟掉。NMI 用另一個計數器。')
.conclude('紀錄靠狀態欄位和原子操作協調，不靠鎖。<b>保留、填寫、發布</b>分三步，讀者只看得到發布後的東西。',
  { proof: 'GDB 讀到 <code>B1</code> 的 descriptor 環 4096 格、text 環 131072 位元組（<code>CONFIG_LOG_BUF_SHIFT=17</code>）。', cite: [RB, 'Descriptors have four states:'] })

.section('讓印得慢的裝置不拖住任何人', {
  goal: '平常由專屬 thread 慢慢印；出大事時改由出事的 CPU 自己馬上印。',
  problem: '交給 thread 印，一般情況很好。但 kernel 正在當掉時，排程器可能已經不能用，那個 thread 永遠輪不到。兩種需求相反：平常要非同步，出事要同步。' })
.p('Linux 把新式的 console 叫 <code>nbcon</code>（no big console lock）。選哪條路看目前的<b>優先權</b>：')
.code({ file: IN, fn: 'static inline void printk_get_console_flush_type(', from: 'switch (nbcon_get_default_prio()) {', to: 'case NBCON_PRIO_EMERGENCY:', title: 'printk_get_console_flush_type()（節錄：NORMAL 分支）',
  focus: { n: 'case NBCON_PRIO_NORMAL:', off: 'ft->nbcon_offload = true;', at: 'ft->nbcon_atomic = true;', leg: 'ft->legacy_direct = true;' } })
.p('一般情況（<code>NORMAL</code>）且 printer thread 已在跑：只叫醒 thread（offload）。WARN 和 oops 的處理程式會先呼叫 <code>nbcon_cpu_emergency_enter()</code> 把這顆 CPU 升到 <code>EMERGENCY</code>，之後的訊息就走 <code>nbcon_atomic</code>：當場印完。panic 再升一級。')
.p('下圖比較同一個呼叫者在兩種情況下，存完訊息之後做什麼：')
.fig({ type: 'timeline', id: 'who', title: '平常交給別人印，出事時自己印完才走',
  alt: '平常呼叫者存完就繼續做事，由 printer thread 慢慢印。WARN 或 oops 時呼叫者存完後自己印，printer thread 停住',
  width: 390, height: 268, legend: '不按比例，由左到右是時間。畫的是 nbcon console，而且 printer thread 已經建立。WARN、oops 有很多則訊息，這裡只畫一則。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, label: '平常的 pr_info()', size: 14, anchor: 'start' },
    a0: { shape: 'text', x: 8, y: 54, label: '呼叫者', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 84, y: 54, w: 38, h: 28, label: '存', tone: 'accent' },
    a2: { shape: 'bar', x: 126, y: 54, w: 256, h: 28, label: '繼續做事', tone: 'ok' },
    b0: { shape: 'text', x: 8, y: 96, label: 'thread', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 84, y: 96, w: 58, h: 28, label: '睡', tone: 'mute' },
    b2: { shape: 'bar', x: 146, y: 96, w: 204, h: 28, label: '慢慢印', tone: 'warn' },
    h2: { shape: 'text', x: 8, y: 152, label: 'WARN、oops', size: 14, anchor: 'start' },
    c0: { shape: 'text', x: 8, y: 188, label: '呼叫者', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 84, y: 188, w: 38, h: 28, label: '存', tone: 'accent' },
    c2: { shape: 'bar', x: 126, y: 188, w: 204, h: 28, label: '自己印', tone: 'warn' },
    c3: { shape: 'bar', x: 334, y: 188, w: 48, h: 28, label: '往下', tone: 'ok' },
    d0: { shape: 'text', x: 8, y: 230, label: 'thread', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 84, y: 230, w: 246, h: 28, label: '停住，不插手', tone: 'mute' } },
  edges: {}, hot: ['a2', 'c2'] })
.p('有 CPU 正在處理 WARN 或 oops 時，thread 會故意停住，免得一則訊息印到一半被優先權更高的人搶走 console。panic 也是由呼叫者直接寫硬體，優先權最高，必要時還會強行接管 console。')
.p('<code>ttyAMA0</code> 在這個版本就是 nbcon console：driver 提供兩個寫入函式，一個給 thread 用（<code>write_thread</code>），一個給緊急情況用（<code>write_atomic</code>）。介面的註解要求緊急版本能在任何脈絡被呼叫（含 NMI），不能用任何 lock。', { cite: ['include/linux/console.h', 'The callback can be called from any context (including NMI).'] })
.aside('<p>舊式（legacy）console 仍用全域的 <code>console_lock</code>，由呼叫 printk() 的人代印。<code>console_trylock_spinning()</code> 讓下一個呼叫者接棒，避免一個倒楣的 CPU 永遠在印別人的訊息。</p>', { kind: 'deep' })
.conclude('<b>手法：同一件事準備兩條路</b>：平時走便宜的非同步路，故障時走不依賴排程器的同步路。',
  { proof: '<code>/proc/consoles</code> 顯示 <code>ttyAMA0 -W- (EC Np a)</code>，<code>N</code> 是 <code>CON_NBCON</code>。GDB 看到它的 <code>write_atomic</code> 和 <code>write_thread</code> 都非 0、thread 已建立。', cite: ['fs/proc/consoles.c', '{ CON_NBCON,'] })

.section('讓你知道訊息為什麼沒出現', {
  goal: '看不到訊息時，能判斷是沒印到 console、被編譯掉，還是被讀漏了。',
  problem: '加了一行 printk，螢幕上沒東西。原因至少三種，修法完全不同。課本的 print 沒有這一層。' })
.p('每則訊息有一個 0～7 的等級，數字越小越嚴重。<code>pr_err()</code> 是 3，<code>pr_warn()</code> 是 4，<code>pr_info()</code> 是 6，<code>pr_debug()</code> 是 7。console 只印<b>小於</b> <code>console_loglevel</code> 的訊息：')
.code({ file: PK, fn: 'static bool suppress_message_printing(int level)', focus: { c: 'return (level >= console_loglevel && !ignore_loglevel);' } })
.p('這個過濾<b>只影響 console</b>。訊息照樣進 buffer，<code>dmesg</code> 讀得到。第二種情況更徹底：<code>pr_debug()</code> 在沒開 <code>CONFIG_DYNAMIC_DEBUG</code>、原始檔也沒定義 <code>DEBUG</code> 時，整行不產生呼叫：')
.code({ file: 'include/linux/printk.h', fn: '#define no_printk(fmt, ...)', end: '})', focus: { dead: 'if (0)', call: '_printk(fmt, ##__VA_ARGS__);' } })
.p('<code>if (0)</code> 讓編譯器仍檢查格式字串和參數型別，但產不出任何指令。<code>B1</code> 沒開 dynamic debug，所以它的 <code>pr_debug()</code> 在任何 loglevel 下都不會出現。開了 dynamic debug 的 kernel 則是編進去、預設關閉，可在執行期逐行打開。')
.fig({ type: 'table', id: 'why', title: '看不到訊息時的排查順序', cols: ['檢查', '怎麼看', '怎麼修'], rows: [
    { cells: ['console 過濾', '<code>dmesg</code> 有，螢幕沒有', '開機加 <code>ignore_loglevel</code> 或 <code>loglevel=8</code>，或 <code>dmesg -n 8</code>'] },
    { cells: ['被編掉', '<code>dmesg</code> 也沒有，是 <code>pr_debug</code>', '開 <code>CONFIG_DYNAMIC_DEBUG</code>，或在該檔 <code>#define DEBUG</code>'] },
    { cells: ['被覆蓋', '開頭的訊息不見了', '開機加 <code>log_buf_len=4M</code>'] },
    { cells: ['根本沒執行到', '上面三項都排除', '改用 ftrace 確認（第 3 回）'] } ] })
.aside('<p>自己寫程式讀 <code>/dev/kmsg</code> 時，一次 <code>read()</code> 拿一則紀錄。buffer 放不下時回 <code>EINVAL</code>，而且讀取位置已經前進，那一則就跳過了。讀得太慢、紀錄被覆蓋時回 <code>EPIPE</code>。</p>', { kind: 'deep', title: '進階（可跳過）：讀 /dev/kmsg 的兩個錯誤' })
.conclude('訊息消失有不同層的原因，<b>先用 <code>dmesg</code> 分出「沒印」和「沒記」</b>。',
  { proof: '測試 module 連續呼叫 <code>pr_err</code>、<code>pr_warn</code>、<code>pr_info</code>、<code>pr_debug</code>，輸出有前三行，沒有 <code>log debug</code>，即使先下了 <code>dmesg -n 8</code>。', cite: ['include/linux/printk.h', 'no_printk(KERN_DEBUG pr_fmt(fmt), ##__VA_ARGS__)', 641] })

.section('不讓重複的訊息淹掉重要的訊息', {
  goal: '一個壞掉的熱路徑不會把 log 和 serial port 塞爆。',
  problem: '封包處理每秒跑幾百萬次。錯誤路徑裡一行 pr_err()，一秒就能洗掉整個 buffer，最早那則說明原因的訊息也跟著不見。' })
.p('kernel 提供「只印一次」和「限速」兩類巨集。限速版在每個呼叫點放一個靜態的計數狀態：')
.code({ file: 'include/linux/printk.h', fn: '#define printk_ratelimited(fmt, ...)', near: 698, end: '})', focus: { st: 'static DEFINE_RATELIMIT_STATE(_rs,', itv: 'DEFAULT_RATELIMIT_INTERVAL,', burst: 'DEFAULT_RATELIMIT_BURST);', chk: 'if (__ratelimit(&_rs))' } })
.p('預設值是每 <b>5 秒最多 10 則</b>。<code>static</code> 寫在巨集裡，所以每個呼叫點各有自己的額度，互不影響。被擋掉的數量之後會以 <code>callbacks suppressed</code> 回報。')
.fig({ type: 'table', id: 'tools', title: '寫 driver 時怎麼選', cols: ['情況', '用'], rows: [
    { cells: ['初始化失敗，一個裝置一次', '<code>dev_err()</code>（帶裝置名稱）'] },
    { cells: ['使用者或硬體可以重複觸發', '<code>dev_err_ratelimited()</code>、<code>pr_warn_ratelimited()</code>'] },
    { cells: ['「不該發生」的內部狀態', '<code>WARN_ON_ONCE()</code>（下一回）'] },
    { cells: ['開發時的細節', '<code>pr_debug()</code>／<code>dev_dbg()</code>'] },
    { cells: ['熱路徑、NMI、probe handler 裡追蹤', '<code>trace_printk()</code>，不送 console（用完移除）'] } ] })
.conclude('<b>能被外部反覆觸發的訊息一律限速或只印一次</b>；這是 review 會被要求改的地方。',
  { proof: '迴圈呼叫 <code>pr_info_ratelimited()</code> 100 次，<code>dmesg</code> 只出現 <code>i=0</code> 到 <code>i=9</code> 共 10 行。', cite: ['include/linux/ratelimit_types.h', '#define DEFAULT_RATELIMIT_BURST'] })

.verify('<p>用 <code>apps/ch17-oops</code> 的 <code>mode=log</code> 和 <code>verify/run.sh ch17-printk-b1</code> 驗收。</p>' +
  '<pre>ch17 log err\nch17 log warn\nch17 log info\nch17 ratelimited i=0 … i=9      (共 10 行，迴圈跑了 100 次)\nch17 cont part1 part2</pre>' +
  '<pre>ch17 console_printk current=7 default=4 minimum=1 boot_default=7\nch17 log_buf_len=131072 desc_count=4096 text_ring=131072\nch17 console ttyAMA0 flags=0x117 CON_NBCON=1 write_atomic=1 write_thread=1 kthread=1</pre>' +
  '<p><code>log debug</code> 沒有出現（被編掉）。<code>pr_cont()</code> 接在同一行。沒指定等級的訊息用 <code>default=4</code>。</p>')
.next('你現在能留下訊息了。但最重要的訊息不是你寫的，是 kernel 當掉時自己寫的那一大段。下一回把它逐行讀懂。')
.emit();
