'use strict';
const { P, r, series } = require('./common');
const DR = 'drivers/base/devres.c', CL = 'include/linux/cleanup.h', GK = 'drivers/input/keyboard/gpio_keys.c';

P.chapter({ series, n: 6 })
.recall('上回說到，裝置可能在 probe 一半退回去，也可能隨時被解除。每一種路徑都要把拿過的資源還掉。')

.section('每拿一樣就記一筆歸還動作', {
  goal: 'driver 只寫取得的程式，歸還由 core 在正確時機做。',
  problem: '課本的 driver 有 <code>init</code> 和 <code>exit</code> 兩段對稱的程式。真實的 probe 拿十幾樣東西，每一步失敗都要退掉前面的，<code>remove</code> 再寫一次。這些路徑很少被執行，bug 藏得久。' })
.p('<b>devres</b> 的想法：每個裝置身上掛一條清單。每次取得資源時，順便掛一筆「怎麼還」。')
.code({ file: DR, fn: 'struct devres {', focus: { n: { has: 'struct devres_node		node;', refs: ['q0'] }, rel: 'dr_release_t			release;', data: 'u8 __aligned(ARCH_DMA_MINALIGN) data[];' } })
.p('管理資料和使用者資料配在同一塊 <code>kmalloc</code> 裡，<code>data</code> 是交給你的部分。<code>devm_kmalloc()</code> 就是配這樣一塊再掛上去：')
.code({ file: DR, fn: 'void *devm_kmalloc(struct device *dev, size_t size, gfp_t gfp)', focus: { a: 'dr = alloc_dr(devm_kmalloc_release, size, gfp, dev_to_node(dev));', add: { has: 'devres_add(dev, dr->data);', refs: ['q0'] }, ret: 'return dr->data;' } })
.p('任何別的資源用 <code>devm_add_action()</code> 登記一個函式加一個參數。driver 自己的清理也能掛進同一條清單。')
.fig({ type: 'queue', id: 'dl', title: 'dev->devres_head（依登記順序）', slots: [ { id: 'q0', label: 'memory', idx: '0' }, { id: 'q1', label: 'ioremap', idx: '1' }, { id: 'q2', label: 'irq', idx: '2' }, { id: 'q3', label: 'input', idx: '3' } ], caption: '示意。新的加在尾端。' })
.conclude('<b>手法：取得和登記歸還寫在同一個呼叫裡</b>，漏寫的機會就沒了。',
  { proof: 'B1 上每個 devm 管理區塊是 <code>devres_node</code> 加 release 指標加資料；<code>verify/run.sh ch15-devres-b1</code> 列出 <code>9030000.pl061</code> 有 6 筆。', cite: [DR, 'devres_node_add(dev, &devres->node);'] })

.section('倒著歸還讓相依保持成立', {
  goal: '後拿的東西依賴先拿的，所以歸還時從最後一筆開始。',
  problem: '中斷處理函式用到記憶體、用到工作佇列。如果先放記憶體、後關中斷，中間進來的中斷會踩到已釋放的記憶體。順序必須跟取得相反。' })
.code({ file: DR, fn: 'static void release_nodes(struct device *dev, struct list_head *todo)', focus: { rev: 'list_for_each_entry_safe_reverse(node, tmp, todo, entry) {', call: 'node->release(dev, node);' } })
.p('真實例子是 <code>gpio-keys</code>。它在 <b>request irq 之前</b>先登記取消 timer 的動作：')
.code({ file: GK, fn: 'static int gpio_keys_setup_key(struct platform_device *pdev', from: 'error = devm_add_action(dev, gpio_keys_quiesce_key, bdata);', to: 'desc, bdata);', toNear: 675, focus: { q: 'error = devm_add_action(dev, gpio_keys_quiesce_key, bdata);', irq: 'error = devm_request_any_context_irq(dev, bdata->irq, isr, irqflags,' } })
.p('倒著放時，<b>先放中斷</b>（之後不會再排工作），<b>再取消 timer 或 work</b>。如果順序顛倒，取消完之後中斷仍可能再排一次。下圖是 GDB 在 bind 完成時走訪清單看到的 8 筆，由上往下看：每還完一筆，誰就不會再被用到。')
.fig({ type: 'tree', id: 'gk', title: '先收會用到別人的，最後收被別人用的', alt: 'gpio-keys 登記的資源由新到舊排列，歸還從最新的開始：先下架輸入裝置，再放中斷，再取消 timer，再放接腳和輸入裝置物件，最後放記憶體。中斷會排 timer，timer 會讀接腳',
  width: 390, height: 404, legend: '編號是登記順序，由 GDB 在綁好時讀到。實線箭頭是「會用到」，只畫了兩條。第 5 筆登記的是「取消」這個動作。',
  items: {
    h1: { shape: 'text', x: 130, y: 20, label: '登記在 gpio-keys 身上的', size: 14 },
    h2: { shape: 'text', x: 302, y: 20, label: '還完之後', size: 14 },
    g7: { shape: 'box', x: 130, y: 62, w: 172, h: 36, label: '7 輸入裝置的註冊' },
    g6: { shape: 'box', x: 130, y: 124, w: 172, h: 36, label: '6 中斷', tone: 'warn' },
    g5: { shape: 'box', x: 130, y: 186, w: 172, h: 36, label: '5 timer、work', tone: 'warn' },
    g4: { shape: 'box', x: 130, y: 248, w: 172, h: 36, label: '4 GPIO 接腳' },
    g3: { shape: 'box', x: 130, y: 310, w: 172, h: 36, label: '3 輸入裝置物件' },
    g0: { shape: 'box', x: 130, y: 372, w: 172, h: 36, label: '0–2 記憶體', tone: 'ok' },
    t7: { shape: 'text', x: 230, y: 62, label: '使用者空間看不到它', size: 14, anchor: 'start' },
    t6: { shape: 'text', x: 230, y: 124, label: '沒有人再排 timer', size: 14, anchor: 'start' },
    t5: { shape: 'text', x: 230, y: 186, label: '沒有人再讀接腳', size: 14, anchor: 'start' },
    t4: { shape: 'text', x: 230, y: 248, label: '接腳還回去', size: 14, anchor: 'start' },
    t3: { shape: 'text', x: 230, y: 310, label: '放掉自己的引用', size: 14, anchor: 'start' },
    t0: { shape: 'text', x: 230, y: 372, label: '沒有人在用，才釋放', size: 14, anchor: 'start', tone: 'ok' },
    n1: { shape: 'text', x: 4, y: 62, label: '先還', size: 13, anchor: 'start' },
    n2: { shape: 'text', x: 4, y: 372, label: '後還', size: 13, anchor: 'start' },
  },
  edges: { a: { from: 'g6', to: 'g5' }, b: { from: 'g5', to: 'g4' }, o: { from: 'n1', to: 'n2', dashed: true } } })
.p('所以從最新的開始還，每還一筆，就少一個會用到下面東西的人。由先到後，執行的 release 函式是 <code>devm_input_device_unregister</code>、<code>devm_irq_release</code>、<code>gpio_keys_quiesce_key</code>、<code>devm_gpiod_release</code>、<code>devm_input_device_release</code>，最後三筆都是 <code>devm_kmalloc_release</code>。中斷太晚釋放會怎樣，見 Ch8 第 5 回。')
.p('最後登記的是 input 裝置的註冊，所以解除時最先下架，使用者空間看不到它之後，才開始拆中斷。', { cite: [GK, 'error = input_register_device(input);'] })
.aside('<p>想提早放掉一組資源時有 <code>devres_open_group()</code> 與 <code>devres_release_group()</code>，可以只退回某一段。一般 driver 用不到。</p>', { kind: 'deep' })
.conclude('<b>手法：用一條清單保存取得順序，倒序走訪就是正確的拆除順序</b>。',
  { proof: '<code>verify/ch15-devres-b1.expected</code> 的索引 0 到 7；實驗 <code>order</code> 印出 <code>release step 3、2、1</code>。' })

.section('登記失敗時當場歸還', {
  goal: '登記動作本身失敗時，資源不能漏掉。',
  problem: '<code>devm_add_action()</code> 自己要配記憶體，也可能失敗。這時資源已經拿到手，清單上卻沒有它。' })
.code({ file: 'include/linux/device/devres.h', fn: 'static inline int __devm_add_action_or_reset(struct device *dev', focus: { add: 'ret = __devm_add_action(dev, action, data, name);', re: 'if (ret)', act: 'action(data);' } })
.p('<code>_or_reset</code> 版本在登記失敗時<b>立刻執行那個動作</b>，再回錯誤。呼叫端一律只要檢查回傳值。實驗的 <code>con.c</code> 用它。')
.p('例外要看清楚：<code>devm_add_action()</code>（不帶 <code>_or_reset</code>）失敗時什麼都不做，呼叫端要自己處理。上一節 <code>gpio-keys</code> 用的是它，因為那時 timer 還沒啟動，失敗直接回傳就好。')
.conclude('<b>手法：讓「登記失敗」有安全的預設行為</b>。',
  { proof: '未確認：本章沒有用 fault injection 讓 <code>devm_add_action_or_reset</code> 真的失敗。可開 <code>CONFIG_FAULT_INJECTION</code> 和 <code>failslab</code> 驗證。上面的行為直接讀自程式碼。', cite: ['include/linux/device/devres.h', 'action(data);'] })

.section('函式裡的暫時引用離開範圍就歸還', {
  goal: '只在一個函式裡用的引用和鎖，任何 <code>return</code> 路徑都自動放掉。',
  problem: 'devm 的生命期是「整個 bind 期間」。查一個 device tree 節點、拿一把鎖，只需要活到函式結束。手寫 <code>goto</code> 很容易在新增的提早回傳上漏掉 <code>of_node_put()</code>。' })
.p('<code>cleanup.h</code> 用編譯器的 <code>cleanup</code> 屬性：變數離開範圍時自動呼叫指定函式。')
.code({ file: CL, fn: '#define DEFINE_FREE(_name, _type, _free)', end: 'return no_free_ptr(p)', title: 'cleanup.h（節錄）', skip: [['#define __get_and_null(p, nullvalue)', '{ return val; }']], focus: { def: '#define DEFINE_FREE(_name, _type, _free)', fr: '#define __free(_name)	__cleanup(__free_##_name)', nf: '#define no_free_ptr(p) \\' } })
.p('要把指標交出去，用 <code>return_ptr(p)</code> 或 <code>no_free_ptr(p)</code>，它們把變數清成 <code>NULL</code>，清理函式就不做事。<code>DEFINE_FREE</code> 的清理式要自己檢查 <code>NULL</code>。')
.p('同樣是自動歸還，三種方式管的時間不一樣長。看每一條在哪裡結束：<code>np</code> 是 probe 呼叫的小函式裡暫時拿的節點引用，<code>priv</code> 是 driver 用 devm 配的私有資料。')
.fig({ type: 'timeline', id: 'span', title: '三種歸還方式，管三段不同長度的時間', alt: '__free 只管到函式或區塊結束，devm 管到解除綁定，引用計數管到最後一個人放手',
  width: 390, height: 268, legend: '不按比例。假設 probe 成功，而且解除之後還有人拿著裝置的引用。',
  items: {
    p1: { shape: 'bar', x: 94, y: 16, w: 96, h: 28, label: 'probe', tone: 'accent' },
    p2: { shape: 'bar', x: 192, y: 16, w: 80, h: 28, label: '運作中', tone: 'plain' },
    p3: { shape: 'bar', x: 274, y: 16, w: 110, h: 28, label: '解除之後', tone: 'mute' },
    v1: { shape: 'vline', x: 191, y: 128, h: 92 },
    v2: { shape: 'vline', x: 273, y: 128, h: 92 },
    l1: { shape: 'text', x: 6, y: 62, label: '__free', size: 14, anchor: 'start' },
    a: { shape: 'bar', x: 110, y: 62, w: 48, h: 28, label: 'np', tone: 'ok' },
    a2: { shape: 'text', x: 166, y: 62, label: '函式一結束就還', size: 14, anchor: 'start' },
    l2: { shape: 'text', x: 6, y: 106, label: 'devm', size: 14, anchor: 'start' },
    b: { shape: 'bar', x: 124, y: 106, w: 148, h: 28, label: 'priv', tone: 'ok' },
    b2: { shape: 'text', x: 280, y: 106, label: '解除時還', size: 14, anchor: 'start' },
    l3: { shape: 'text', x: 6, y: 150, label: '引用計數', size: 14, anchor: 'start' },
    c: { shape: 'bar', x: 74, y: 150, w: 286, h: 28, label: 'struct device', tone: 'ok' },
    t1: { shape: 'text', x: 6, y: 200, label: '別人還會拿著的東西，不能交給 devm：', size: 14, anchor: 'start' },
    t2: { shape: 'text', x: 6, y: 224, label: '解除時 devm 就放掉它，', size: 14, anchor: 'start', tone: 'red' },
    t3: { shape: 'text', x: 6, y: 248, label: '不管還有沒有人拿著。', size: 14, anchor: 'start', tone: 'red' },
  },
  edges: {  } })
.p('所以先問「這個東西最晚誰還會用到」，再選歸還方式。<code>__free</code> 精確地說是管到變數的<b>範圍</b>結束，寫在迴圈或 <code>if</code> 的大括號裡就更早還。')
.p('實驗的 <code>con.c</code> 用 <code>struct device_node *np __free(device_node)</code>，即使回傳 <code>-EPROBE_DEFER</code> 也不會漏掉引用。<code>life.c</code> 量清理順序：')
.p('<pre>ch15 scope error return\nch15 scope cleanup b\nch15 scope cleanup a\nch15 scope success return, keep b\nch15 scope cleanup a</pre>')
.p('清理順序跟宣告相反。第二次呼叫 <code>b</code> 被 <code>return_ptr</code> 交出去，只清 <code>a</code>。')
.p('<code>guard(mutex)(&amp;lock)</code> 持鎖到<b>範圍</b>結束，<code>scoped_guard</code> 只包住後面的區塊：')
.code({ file: 'drivers/base/core.c', fn: 'static void fw_devlink_link_device(struct device *dev)', focus: { g: 'guard(mutex)(&fwnode_link_lock);' } })
.aside('<p>宣告順序就是清理的反序。<code>cleanup.h</code> 開頭舉的反例：函式最上面先宣告 <code>struct object *obj __free(remove_free) = NULL;</code>，<b>之後</b>才寫 <code>guard(mutex)(&amp;lock);</code>。清理反序執行，所以出錯時先解鎖，<code>remove_free()</code> 後跑，而它需要持鎖。</p><p>正確寫法是先拿鎖，再把宣告和賦值寫成一句：</p><pre>guard(mutex)(&amp;lock);\nstruct object *obj __free(remove_free) = alloc_add();</pre><p>同一份文件也要求：同一個函式裡<b>不要混用 <code>goto</code> 和 cleanup</b>。</p><p>子系統偏好不同。<code>Documentation/process/maintainer-netdev.rst</code> 說 netdev 不鼓勵直接用 <code>__free()</code>，超過 20 行的函式不鼓勵 <code>guard()</code>。送 patch 前先看該子系統的慣例。</p>', { kind: 'warn' })
.conclude('<b>手法：讓編譯器替每個離開路徑插入歸還</b>；但引用交出去時要明確說一聲。',
  { proof: '實驗 <code>life</code> 的 log：<code>cleanup b</code> 先於 <code>cleanup a</code>（<code>apps/ch15-lab/output-life-b1.txt</code>）。', cite: [CL, 'reverse order of definition (last defined, first cleanup)'] })

.section('抓出漏掉取消的延遲工作', {
  goal: 'devm 放掉記憶體之前，沒有任何東西還指向它。',
  problem: '自動歸還只管清單上的東西。排出去的 <code>delayed_work</code>、註冊到別的子系統的 callback、其他 thread 持有的指標都不在清單上。' })
.p('<code>uaf.c</code> 的 probe 只有這幾行。<code>fixed=0</code> 時沒有人取消工作：')
.p('<pre>priv = devm_kzalloc(&amp;pdev-&gt;dev, sizeof(*priv), GFP_KERNEL);\nif (fixed)\n    devm_delayed_work_autocancel(&amp;pdev-&gt;dev, &amp;priv-&gt;poll, uaf_poll);\nelse\n    INIT_DELAYED_WORK(&amp;priv-&gt;poll, uaf_poll);\nschedule_delayed_work(&amp;priv-&gt;poll, msecs_to_jiffies(500));</pre>')
.code({ file: 'include/linux/devm-helpers.h', fn: 'static inline int devm_delayed_work_autocancel(struct device *dev', focus: { init: 'INIT_DELAYED_WORK(w, worker);', add: 'return devm_add_action(dev, devm_delayed_work_drop, w);' } })
.p('取消動作<b>在配置記憶體之後登記</b>，所以解除時先取消（<code>cancel_delayed_work_sync</code> 會等正在跑的 work 結束），才釋放記憶體。')
.p('在 <code>B1</code> 上漏掉取消什麼都不會說。在 <code>B2</code> 上 KASAN 指出三個位置：')
.p('<pre>BUG: KASAN: slab-use-after-free in __run_timer_base+0x964/0x988\nWrite of size 8 ...\nCall trace: ... __run_timer_base  run_timer_softirq  handle_softirqs ...\nAllocated by task 76:  devm_kmalloc  uaf_probe  platform_probe  really_probe\nFreed by task 76:      kfree  dr_node_free  release_nodes  devres_release_all\n                       device_unbind_cleanup  platform_device_unregister</pre>')
.p('讀法：第一段是<b>誰在踩</b>（kernel 的 timer 程式，因為 timer 還在 wheel 上），第二段是這塊記憶體<b>是誰配的</b>，第三段是<b>誰放掉的</b>。第三段是 <code>devres_release_all</code> 就知道是 devm 釋放、driver 還留著指向它的東西。')
.p('對照兩種情形，看 <code>priv</code> 釋放的時候，timer 是不是還掛著：')
.fig({ type: 'timeline', id: 'uaf', title: '記憶體先走，timer 還在等', alt: '沒有取消時，unbind 放掉 priv，500 毫秒後 timer 到期寫進已釋放的記憶體；有登記取消時，先取消 timer 再釋放 priv',
  width: 390, height: 306, legend: '不按比例。delayed_work 裡有一個 timer，到期才排 work；它就放在 priv 裡面，所以 priv 釋放後，timer 自己也在已釋放的記憶體上。',
  items: {
    h1: { shape: 'text', x: 6, y: 16, label: 'fixed=0：沒有人取消', size: 14, anchor: 'start' },
    e1: { shape: 'text', x: 168, y: 16, label: 'unbind', size: 14, anchor: 'start' },
    v1: { shape: 'vline', x: 160, y: 68, h: 88 },
    l1: { shape: 'text', x: 6, y: 48, label: 'priv', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 52, y: 48, w: 112, h: 28, label: '還在', tone: 'ok' },
    a2: { shape: 'bar', x: 166, y: 48, w: 218, h: 28, label: '已釋放', tone: 'mute' },
    l2: { shape: 'text', x: 6, y: 88, label: 'timer', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 66, y: 88, w: 232, h: 28, label: '掛著，等 500 ms', tone: 'warn' },
    b2: { shape: 'bar', x: 300, y: 88, w: 84, h: 28, label: '到期，寫入', tone: 'red' },
    r1: { shape: 'text', x: 6, y: 124, label: 'KASAN 抓到的就是這次寫入。', size: 14, anchor: 'start', tone: 'red' },
    h2: { shape: 'text', x: 6, y: 174, label: 'fixed=1：登記了取消', size: 14, anchor: 'start' },
    e2: { shape: 'text', x: 168, y: 174, label: 'unbind', size: 14, anchor: 'start' },
    v2: { shape: 'vline', x: 160, y: 226, h: 88 },
    l3: { shape: 'text', x: 6, y: 206, label: 'priv', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 52, y: 206, w: 172, h: 28, label: '還在', tone: 'ok' },
    c2: { shape: 'bar', x: 226, y: 206, w: 158, h: 28, label: '已釋放', tone: 'mute' },
    l4: { shape: 'text', x: 6, y: 246, label: 'timer', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 66, y: 246, w: 94, h: 28, label: '掛著', tone: 'warn' },
    d2: { shape: 'bar', x: 162, y: 246, w: 60, h: 28, label: '取消', tone: 'ok' },
    r2: { shape: 'text', x: 6, y: 284, label: '先取消，再釋放。順序來自倒著還。', size: 14, anchor: 'start', tone: 'ok' },
    d3: { shape: 'text', x: 230, y: 246, label: '不會再到期', size: 14, anchor: 'start' },
  },
  edges: {  }, hot: ['b2', 'd2'] })
.p('差別只在清單上有沒有「取消」這一筆：有，倒著還時就會先執行它，再釋放 <code>priv</code>。')
.p('改 driver 時的檢查清單：')
.fig({ type: 'table', id: 'rules', title: '解除前必須停掉的東西', cols: ['來源', '怎麼收'], rows: [
  { cells: ['中斷', '<code>devm_request_irq</code>，但注意它跟手動清理的相對順序'] }, { cells: ['work、delayed_work、timer', '<code>devm_delayed_work_autocancel</code> 或自己掛 action，且<b>登記在中斷之前</b>，讓它在中斷釋放之後才執行'] }, { cells: ['註冊到子系統的 callback', '用該子系統的 <code>devm_*_register</code>，或在 <code>remove</code> 反註冊'] }, { cells: ['被使用者空間打開的檔案', '引用計數保命，不能靠 devm'] } ] })
.p('<code>devm-helpers.h</code> 的檔頭註解指出混用的典型坑：中斷用 devm，工作佇列在 <code>remove</code> 手動清。<code>remove</code> 跑完到中斷真的被釋放之間，中斷還能再排一個沒人取消的 work。', { cite: ['include/linux/devm-helpers.h', 'Thus mixing devm and manual resource management can easily cause problems'] })
.conclude('<b>手法：一個 driver 裡，清理要嘛全走 devm，要嘛明確知道兩者的先後</b>；改完用 KASAN 跑一次 unbind。',
  { proof: '<code>tools/vm.sh apps/ch15-lab/lab.sh uaf b2</code> 印出上面的 KASAN 報告；<code>uaf-fixed b2</code> 只有 <code>ch15</code> 的訊息，沒有 <code>BUG:</code>（<code>apps/ch15-lab/output-uaf-fixed-b2.txt</code>）。' })

.verify('<p>總目標是「失敗路徑和移除路徑不用手寫」。已經量到：probe 失敗與 unbind 都倒序執行 devm；<code>__free</code> 在每個 <code>return</code> 生效；漏掉的工作在 <code>B2</code> 被 KASAN 抓到，改成 <code>devm_delayed_work_autocancel</code> 就乾淨。重跑：</p><pre>verify/run.sh ch15-devres-b1\ntools/module.sh apps/ch15-lab b1 &amp;&amp; tools/vm.sh apps/ch15-lab/lab.sh life\ntools/module.sh apps/ch15-lab b2 &amp;&amp; tools/vm.sh apps/ch15-lab/lab.sh uaf b2\ntools/vm.sh apps/ch15-lab/lab.sh uaf-fixed b2</pre>')
.emit();
