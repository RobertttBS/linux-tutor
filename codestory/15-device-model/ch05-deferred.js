'use strict';
const { P, r, series } = require('./common');
const DD = 'drivers/base/dd.c', CORE = 'drivers/base/core.c', PROP = 'drivers/of/property.c';

P.chapter({ series, n: 5 })
.recall('上回說到，<code>really_probe()</code> 先問供應者好了沒，driver 的 probe 也可以回 <code>-EPROBE_DEFER</code>。這回看這兩件事背後的機制。')

.section('讓缺東西的 driver 說晚點再來', {
  goal: 'probe 拿不到時鐘、GPIO 或別的裝置時，有一個不算失敗的回法。',
  problem: 'UART 要時鐘，按鍵要 GPIO 控制器。driver 的初始化順序由連結順序和 module 載入時間決定，跟硬體相依無關。與其讓每個人寫對順序，不如允許「現在還不行」。' })
.p('供應者還沒好時，延後有兩個來源。這一回會交錯出現，先分清楚：')
.fig({ type: 'table', id: 'src', title: '誰發現供應者還沒好', cols: ['誰發現', 'probe 有沒有跑', '之後'], rows: [
  { cells: ['driver 自己（這一節）', '跑到一半，回 <code>-EPROBE_DEFER</code>', '進延後清單，有裝置綁好就重試'] },
  { cells: ['core 看相依關係（第 4、5 節）', '沒有跑', '進同一條清單，同樣重試'] } ] })
.p('先看第一種。實驗的消費者 <code>con.c</code> 自己找供應者。找不到，或供應者還沒設好 <code>drvdata</code>，就回 <code>-EPROBE_DEFER</code>：')
.p('<pre>struct device_node *np __free(device_node) =\n    of_parse_phandle(dev-&gt;of_node, "resets", 0);\nstruct platform_device *sup;\nint *magic;\n...\nsup = of_find_device_by_node(np);      /* 拿一個引用 */\nif (!sup)\n    return -EPROBE_DEFER;\nmagic = platform_get_drvdata(sup);\nput_device(&amp;sup-&gt;dev);\nif (!magic)\n    return dev_err_probe(dev, -EPROBE_DEFER, "supplier has no drvdata\\n");</pre>')
.aside('<p>這是教學簡化。<code>drvdata</code> 非 <code>NULL</code> 只代表供應者的 probe 已經設過它，不代表供應者 bind 完成：那個 probe 之後仍可能失敗。這裡也沒有擋住供應者同時被解除。正式的 driver 用子系統的 get API 取資源，需要解除順序時再用 <code>device_link_add()</code>（第 4 回）。</p>', { kind: 'warn' })
.p('<code>dev_err_probe()</code> 對 <code>-EPROBE_DEFER</code> 特別處理：不印錯誤，只把理由記在裝置上。之後 <code>/sys/kernel/debug/devices_deferred</code> 就能看到為什麼卡住。', { cite: [CORE, 'device_set_deferred_probe_reason(dev, &vaf);'] })
.p('<code>driver_probe_device()</code> 收到正值或負值的 <code>EPROBE_DEFER</code> 都會處理。負值來自 core（供應者未就緒），正值來自 driver 的 probe（被取過負號）：')
.code({ file: DD, fn: 'static int driver_probe_device(const struct device_driver *drv, struct device *dev)', focus: { cnt: 'int trigger_count = atomic_read(&deferred_trigger_count);', df: 'if (ret == -EPROBE_DEFER || ret == EPROBE_DEFER) {', add: 'driver_deferred_probe_add(dev);', race: 'if (trigger_count != atomic_read(&deferred_trigger_count) &&' } })
.p('<code>trigger_count</code> 處理一個 race。裝置 A 正在 probe，還沒進清單。這時供應者 B bind 成功、掃過清單（裡面沒有 A）。A 隨後回 defer 進清單，就沒人叫它了，要等到又有別的裝置綁好。所以進清單後比一下計數，變過就再觸發一次。', { cite: [DD, 'Note, there is a race condition in multi-threaded probe.'] })
.p('看 B 的觸發落在 A 的哪兩步之間，再看計數那一列。')
.fig({ type: 'timeline', id: 'race', title: '剛好錯過一次觸發，靠計數發現', alt: 'A 找不到 B 之後、進清單之前，B 綁好並觸發重試，當時清單是空的；A 進清單後發現計數從 5 變成 6，自己再觸發一次',
  width: 390, height: 290, legend: '不按比例。計數的 5、6、7 是示意。假設這段時間只有 A 和 B 在 probe。',
  items: {
    l1: { shape: 'text', x: 6, y: 24, label: 'A', size: 14, anchor: 'start' }, a1: { shape: 'bar', x: 48, y: 24, w: 58, h: 28, label: 'B 沒好', tone: 'warn' }, a2: { shape: 'bar', x: 208, y: 24, w: 54, h: 28, label: '進清單', tone: 'plain' },
    a3: { shape: 'bar', x: 266, y: 24, w: 54, h: 28, label: '比計數', tone: 'accent' }, a4: { shape: 'bar', x: 324, y: 24, w: 60, h: 28, label: '再觸發', tone: 'ok' }, l2: { shape: 'text', x: 6, y: 68, label: 'B', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 108, y: 68, w: 42, h: 28, label: '綁好', tone: 'ok' }, b2: { shape: 'bar', x: 154, y: 68, w: 50, h: 28, label: '觸發', tone: 'ok' }, l3: { shape: 'text', x: 6, y: 112, label: '清單', size: 14, anchor: 'start' },
    q1: { shape: 'bar', x: 48, y: 112, w: 158, h: 28, label: '空的，沒人可叫', tone: 'mute' }, q2: { shape: 'bar', x: 208, y: 112, w: 176, h: 28, label: 'A 在等', tone: 'warn' }, l4: { shape: 'text', x: 6, y: 156, label: '計數', size: 14, anchor: 'start' },
    n1: { shape: 'bar', x: 48, y: 156, w: 104, h: 28, label: '5', tone: 'plain' }, n2: { shape: 'bar', x: 154, y: 156, w: 168, h: 28, label: '6', tone: 'accent' }, n3: { shape: 'bar', x: 324, y: 156, w: 60, h: 28, label: '7', tone: 'ok' }, t1: { shape: 'text', x: 6, y: 200, label: '不比計數：B 已經觸發過，沒有人會再叫 A，', size: 14, anchor: 'start', tone: 'red' },
    t1b: { shape: 'text', x: 6, y: 222, label: '要等到又有別的裝置綁好。', size: 14, anchor: 'start', tone: 'red' }, t2: { shape: 'text', x: 6, y: 254, label: '比計數：開始時記下 5，現在是 6，', size: 14, anchor: 'start', tone: 'ok' }, t3: { shape: 'text', x: 6, y: 276, label: '表示錯過了，自己補一次。', size: 14, anchor: 'start', tone: 'ok' } },
  edges: {}, hot: ['b2', 'a3'] })
.p('這和 Ch7 第 2 回「先檢查再宣告」是同一類錯誤：兩步之間發生的事會漏掉。這裡的補法是事後比計數，變過就補觸發一次。')
.aside('<p>限制：<b>probe 已經建立子裝置後不能回 <code>-EPROBE_DEFER</code></b>。子裝置 bind 成功會觸發重試，重試又建子裝置、又 defer，可能形成無限迴圈。<code>Documentation/driver-api/driver-model/driver.rst</code> 有警告。同一份文件也要求越早 defer 越好，少做白工。</p>', { kind: 'warn' })
.conclude('<b>手法：把「相依未滿足」做成一種獨立的回傳值</b>，它不是錯誤，是排程訊號。',
  { proof: '實驗 <code>off</code>（<code>fw_devlink=off</code>）：<code>insmod con.ko</code> 印 <code>ch15 con probe returns -517</code>，<code>devices_deferred</code> 出現 <code>tutor-con tutor-con: supplier has no drvdata</code>。', cite: ['include/linux/errno.h', 'Driver requests probe retry'] })

.section('讓別人成功時把清單重跑一次', {
  goal: '任何裝置 bind 成功，所有被擋住的裝置都再試一次。',
  problem: 'core 不知道被擋住的裝置在等誰（driver 回的只是一個錯誤碼）。最簡單可靠的作法是：有任何進展，就全部重試。重試又不能在 bind 成功的那個呼叫 stack 裡做，否則遞迴。' })
.p('清單有兩條：<code>pending</code>（在等）和 <code>active</code>（排隊重試中）。觸發只做搬移和排工作：')
.code({ file: DD, fn: 'void driver_deferred_probe_trigger(void)', focus: { en: 'if (!driver_deferred_probe_enable)', inc: 'atomic_inc(&deferred_trigger_count);', mv: { has: 'list_splice_tail_init(&deferred_probe_pending_list,', refs: ['q-fp', 'q-fa'] }, q: { has: 'queue_work(system_dfl_wq, &deferred_probe_work);', refs: ['q-fa'] } } })
.code({ file: DD, fn: 'static void deferred_probe_work_func(struct work_struct *work)', from: 'mutex_lock(&deferred_probe_mutex);', to: 'mutex_unlock(&deferred_probe_mutex);', toNear: 130, focus: { get: 'get_device(dev);', unl: { has: 'mutex_unlock(&deferred_probe_mutex);', near: 110 }, retry: 'bus_probe_device_deferred(dev);', put: 'put_device(dev);' } })
.p('兩個工程重點。解鎖後才 probe，因為 probe 可能再改這條清單。解鎖前先 <code>get_device()</code>，避免裝置在解鎖期間被釋放。中間還有兩件事：清掉舊理由，和把裝置移到電源管理清單尾端（讓睡眠順序跟著實際起來的順序）。')
.p('三個裝置連成一串時會怎樣？注意甲：它第一次重試會失敗。')
.fig({ type: 'anim', id: 'q', title: '每次有人成功，就把在等的全部再叫一次', alt: '甲等乙，乙等丙。丙綁好後整串搬到 active，甲先重試又失敗，乙成功後再把甲搬過去，甲也成功',
  width: 390, height: 300, legend: '甲、乙、丙是示意的裝置，甲和乙的 driver 已經載入。程式碼節錄自 2 個函式，省略鎖和取出清單的那幾行，名稱用 … 縮短。',
  code: { cite: 'drivers/base/dd.c',
    lines: ['…_probe_trigger(void) /* 有人綁好 */', '  if (!…_probe_enable)', '      return;', '  list_splice_tail_init(&…pending_list,', '          &…active_list);', '  queue_work(system_dfl_wq, …);', '…_work_func(…) /* 背景工作 */', '  while (!list_empty(&…active_list)) {', '      /* 取出第一個 dev */', '      bus_probe_device_deferred(dev);', '  }'],
    src: ['void driver_deferred_probe_trigger(void)', 'if (!driver_deferred_probe_enable)', 'return;', 'list_splice_tail_init(&deferred_probe_pending_list,', '&deferred_probe_active_list);', 'queue_work(system_dfl_wq, &deferred_probe_work);', 'static void deferred_probe_work_func(struct work_struct *work)', 'while (!list_empty(&deferred_probe_active_list)) {', [], 'bus_probe_device_deferred(dev);', '}'] },
  items: {
    fp: { shape: 'box', x: 100, y: 100, w: 180, h: 136 }, fa: { shape: 'box', x: 290, y: 100, w: 180, h: 136 }, fb: { shape: 'box', x: 195, y: 252, w: 370, h: 68 },
    hp: { shape: 'text', x: 100, y: 16, label: 'pending：在等', size: 14 }, ha: { shape: 'text', x: 290, y: 16, label: 'active：要重試', size: 14 }, hb: { shape: 'text', x: 195, y: 200, label: '已綁定', size: 14 },
    a: { shape: 'box', x: 100, y: 68, w: 104, h: 44, label: '甲', sub: '缺乙', tone: 'warn' }, b: { shape: 'box', x: 100, y: 130, w: 104, h: 44, label: '乙', sub: '缺丙', tone: 'warn' }, c: { shape: 'box', x: 320, y: 252, w: 104, h: 44, label: '丙', sub: '綁好了', tone: 'ok' } },
  edges: {}, hidden: ['c'],
  steps: [
    { say: '甲缺乙，乙缺丙，都回了「晚點再來」。kernel 只知道它們在等，不知道在等誰。', hot: ['a', 'b'] },
    { say: '丙的 driver 載入，丙綁好了。', show: ['c'], hot: ['c'] },
    { say: 'kernel 不查誰在等丙，把 pending 整串搬到 active，再叫背景工作來處理。', line: 3, set: { a: { x: 290 }, b: { x: 290 } }, hot: ['a', 'b'] },
    { say: '背景工作從頭拿。甲先試，但乙還沒好，甲又回到 pending。這次是白做工。', line: 9, set: { a: { x: 100 } }, hot: ['a'] },
    { say: '輪到乙。丙已經在了，乙綁好。', line: 9, set: { b: { x: 195, y: 252, sub: '綁好了', tone: 'ok' } }, hot: ['b'] },
    { say: '乙綁好也算有人成功，所以再觸發一次：甲又搬到 active。', line: 3, set: { a: { x: 290 } }, hot: ['a'] },
    { say: '甲再試一次。乙在了，甲綁好。順序自己排出來，沒有人寫死。', line: 9, set: { a: { x: 70, y: 252, sub: '綁好了', tone: 'ok' } }, hot: ['a'] } ] })
.p('第 6 步的觸發發生在背景工作裡。它把甲搬到 <code>active</code>，<code>while</code> 迴圈接著就會拿到甲。代價是第 4 步那種白做的重試。')
.p('<code>driver_deferred_probe_enable</code> 在 <code>late_initcall</code> 才打開。開機時大量 driver 還在註冊，早期觸發只是白做工。', { cite: [DD, 'late_initcall(deferred_probe_initcall);'] })
.conclude('<b>手法：有進展就整批重試</b>，用兩條清單把「累積」和「處理」分開，不需要知道誰在等誰。',
  { proof: '實驗 <code>off</code>：<code>insmod sup.ko</code> 後 <code>ch15 sup probe</code>，緊接著自動出現 <code>ch15 con probe enter</code> 和 <code>ch15 con probe done</code>。', cite: [DD, 'driver_deferred_probe_trigger();', 467] })

.section('不讓清單永遠等下去', {
  goal: '供應者永遠不會出現時，系統仍能走下去，並告訴你誰卡住了。',
  problem: '供應者的 driver 可能根本沒編進 kernel，也沒有人 <code>insmod</code>。一直等下去，消費者永遠不起來，例如網卡，開機就卡死。' })
.p('<code>late_initcall</code> 除了打開重試，還啟動一個倒數。有 module 支援的 kernel 預設 10 秒（<code>deferred_probe_timeout=</code> 可改）：')
.code({ file: DD, fn: 'static int deferred_probe_initcall(void)', from: 'driver_deferred_probe_enable = true;', to: 'return 0;', focus: { a: 'driver_deferred_probe_enable = true;', done: 'initcalls_done = true;', to: 'schedule_delayed_work(&deferred_probe_timeout_work,' } })
.code({ file: DD, fn: 'static void deferred_probe_timeout_work_func(struct work_struct *work)', focus: { drv: 'fw_devlink_drivers_done();', zero: 'driver_deferred_probe_timeout = 0;', warn: 'dev_warn(p->device, "deferred probe pending: %s", p->deferred_probe_reason ?: "(reason unknown)\\n");' } })
.p('超時之前，每次有 driver 註冊，倒數會重設。超時後做三件事。放鬆那些「供應者根本沒有 driver 能配」的推斷相依。再重試一次。把仍在清單上的裝置印成警告。', { cite: ['drivers/base/driver.c', 'deferred_probe_extend_timeout();'] })
.p('實驗 <code>timeout</code> 用預設值。開機後睡 15 秒，不載入供應者，直接 <code>insmod con.ko</code>。跟把超時拉長到 300 秒、還沒超時就載入的實驗 <code>order</code> 比：')
.fig({ type: 'table', id: 'to', title: '同一個 insmod con.ko', cols: ['條件', 'probe 有沒有被呼叫', '原因'], rows: [
  { cells: ['超時前（timeout=300）', '沒有', 'core 先檢查供應者，沒好就擋掉'] }, { cells: ['超時後（預設 10 秒）', '<b>有</b>，回 <code>-517</code>', '那條 link 已放鬆，輪到 driver 自己判斷'] } ] })
.p('<pre>---- 等了 15 秒\n$ insmod /con.ko\nch15 con probe enter\nch15 con got step 1\nch15 con probe returns -517</pre>')
.p('這說明一件開發時很重要的事：<b>driver 不能依賴 core 一定幫你擋</b>。供應者拿不到時，probe 仍要自己回 <code>-EPROBE_DEFER</code>。')
.aside('<p><code>driver_deferred_probe_check_state()</code> 是給子系統用的：超時後它回 <code>-ETIMEDOUT</code> 而不是 <code>-EPROBE_DEFER</code>，讓呼叫者決定不要再等。需要子系統主動採用，例如 power domain。</p>', { kind: 'deep' })
.conclude('<b>手法：任何無上限的等待都要有逃生門和診斷輸出</b>。',
  { proof: '實驗 <code>timeout</code>（<code>apps/ch15-lab/output-timeout-b1.txt</code>）：超時後 <code>con probe enter</code> 被印出，超時前的 <code>order</code> 情境沒有。', cite: [DD, 'driver_deferred_probe_timeout * HZ);'] })

.section('從硬體描述讀出誰依賴誰', {
  goal: '不靠 driver 回報，kernel 自己知道「這個裝置依賴那個裝置」。',
  problem: '「撞牆重試」能動，但浪費：每個相依都要 driver 先跑一段、失敗、再清掉。而且移除順序、睡眠順序也需要知道相依。device tree 裡其實已經寫了誰指向誰。' })
.p('<code>fw_devlink</code> 掃描節點的屬性，看哪些是「指向供應者」的 phandle。有一張表認得 <code>clocks</code>、<code>resets</code>、<code>gpios</code>、<code>interrupts</code> 等屬性，每個一個解析函式：')
.code({ file: PROP, fn: 'static const struct supplier_bindings of_supplier_bindings[] = {', title: 'of_supplier_bindings[]（節錄）', from: 'static const struct supplier_bindings of_supplier_bindings[] = {', to: '{ .parse_prop = parse_iommu_maps, .optional = true, },', focus: { ck: '{ .parse_prop = parse_clocks, },' } })
.p('掃描分兩步。第一步只在韌體節點之間記一條 <code>fwnode_link</code>，此時兩邊可能還沒有 <code>struct device</code>。第二步在 <code>device_add()</code> 裡，兩邊都有裝置時轉成 <code>device_link</code>：')
.code({ file: CORE, fn: 'static void fw_devlink_link_device(struct device *dev)', focus: { parse: 'fw_devlink_parse_fwtree(fwnode);', lock: 'guard(mutex)(&fwnode_link_lock);', c: '__fw_devlink_link_to_consumers(dev);', s: '__fw_devlink_link_to_suppliers(dev, fwnode);' } })
.p('有了 <code>device_link</code>，狀態就跟著兩邊走。由上往下對齊看三列：')
.fig({ type: 'timeline', id: 'state', title: 'link 的狀態，就是兩邊的 driver 走到哪裡', alt: 'sup 沒有綁好時 link 是 dormant，con 被擋；sup 綁好變 available；con 在 probe 時是 consumer_probe；con 綁好變 active',
  width: 390, height: 184, legend: '不按比例。依實驗 order：con 的 driver 先載入，sup 後載入。灰色是還沒有開始 probe。解除時的狀態不畫。',
  items: {
    l1: { shape: 'text', x: 6, y: 24, label: 'sup', size: 14, anchor: 'start' }, s1: { shape: 'bar', x: 40, y: 24, w: 44, h: 28, label: '沒綁', tone: 'mute' }, s2: { shape: 'bar', x: 86, y: 24, w: 46, h: 28, label: 'probe', tone: 'warn' },
    s3: { shape: 'bar', x: 134, y: 24, w: 252, h: 28, label: '已綁定', tone: 'ok' }, l2: { shape: 'text', x: 6, y: 66, label: 'con', size: 14, anchor: 'start' }, c0: { shape: 'bar', x: 40, y: 66, w: 92, h: 28, label: '被擋下', tone: 'mute' },
    c1: { shape: 'bar', x: 134, y: 66, w: 78, h: 28, label: '等重試', tone: 'mute' }, c2: { shape: 'bar', x: 214, y: 66, w: 118, h: 28, label: 'probe', tone: 'warn' }, c3: { shape: 'bar', x: 334, y: 66, w: 52, h: 28, label: '已綁定', tone: 'ok' },
    l3: { shape: 'text', x: 6, y: 114, label: 'link', size: 14, anchor: 'start' }, k1: { shape: 'bar', x: 40, y: 114, w: 92, h: 28, label: 'dormant', tone: 'plain' }, k2: { shape: 'bar', x: 134, y: 114, w: 78, h: 28, label: 'available', tone: 'accent' },
    k3: { shape: 'bar', x: 214, y: 114, w: 118, h: 28, label: 'consumer_probe', tone: 'warn' }, k4: { shape: 'bar', x: 334, y: 114, w: 52, h: 28, label: 'active', tone: 'ok' }, v1: { shape: 'vline', x: 133, y: 76, h: 132 },
    v2: { shape: 'vline', x: 213, y: 76, h: 132 }, v3: { shape: 'vline', x: 333, y: 76, h: 132 }, t: { shape: 'text', x: 6, y: 164, label: 'link 變成 available，con 才過得了檢查。', size: 14, anchor: 'start', tone: 'accent' } },
  edges: {}, hot: ['k2'] })
.p('<code>struct device_link</code> 記下 <code>supplier</code>、<code>consumer</code>、<code>status</code>，還有 <code>flags</code>。<code>flags</code> 決定這條 link 擋不擋 probe（下一節）。')
.p('有 link 之後，kernel 就知道誰在等誰。<code>fw_devlink</code> 建的一般 link 帶 <code>DL_FLAG_AUTOPROBE_CONSUMER</code>：sup 綁好時，如果 con 配到過 driver，kernel 會確保它在 pending 清單裡，再觸發重試。前面說的「不知道在等誰」，是指 driver 自己回 <code>-EPROBE_DEFER</code> 的情況。', { cite: ['drivers/base/core.c', 'if (device_link_test(link, DL_FLAG_AUTOPROBE_CONSUMER))'] })
.p('狀態跟著兩邊的 driver 走。兩邊都沒有 driver 是 <code>dormant</code>。供應者綁好是 <code>available</code>。消費者綁定中是 <code>consumer_probe</code>，綁好是 <code>active</code>。', { cite: ['include/linux/device.h', '* @DL_STATE_DORMANT: None of the supplier/consumer drivers is present.'] })
.p('板子描述可能有迴圈（兩個裝置互相指向）。照做會兩邊都永遠等對方。<code>fw_devlink</code> 偵測迴圈，把圈裡由它推斷的 link 降級成 <code>SYNC_STATE_ONLY</code>（另加 <code>CYCLE</code> 旗標）。這種 link 不擋 probe，也不排睡眠順序，只延後供應者的 <code>sync_state</code>。', { cite: [[CORE, 'fw_devlink=permissive just between the devices in the cycle'], [CORE, 'if (device_link_flag_is_sync_state_only(link->flags))', 473], ['drivers/base/power/main.c', '!device_link_flag_is_sync_state_only(link->flags))', 297]] })
.p('<code>sync_state</code> 是供應者 driver 可以提供的 callback。用 link 登記過的消費者全部綁好後，kernel 才呼叫它，只呼叫一次。典型用途是從開機韌體手上接管硬體：韌體可能留著某個電源沒關，供應者先維持原樣，等消費者都到齊、說出自己的需求，才調整成實際需要的狀態。所以不擋 probe 的 link 仍然有用：它讓供應者知道還有人沒到。', { cite: ['Documentation/driver-api/driver-model/driver.rst', 'A typical use case for sync_state() is to have the kernel cleanly take over'] })
.aside('<p><code>fw_devlink=off|permissive|on|rpm</code> 控制行為，<code>rpm</code> 是預設。除錯相依問題時，先用 <code>fw_devlink=off</code> 或 <code>permissive</code> 分辨問題是 driver 自己的 defer，還是推斷出來的 link。<code>fw_devlink.strict</code> 則把選用相依也當必要。</p>', { kind: 'note' })
.conclude('<b>手法：從已經存在的描述推出相依圖</b>，而不是要求每個 driver 再宣告一次。',
  { proof: '<code>ls /sys/class/devlink/</code> 有 <code>platform:tutor-sup--platform:tutor-con</code>，開機時 <code>status=dormant</code>；沒有任何 driver 呼叫 <code>device_link_add()</code>。', cite: [CORE, 'if (con != sup_dev && !device_link_add(con, sup_dev, flags)) {'] })

.section('供應者沒好就不呼叫 probe', {
  goal: '相依沒滿足時，driver 一行都不執行。',
  problem: '有了 link，就可以在呼叫 probe 之前檢查，省掉一輪白做工，也避免 driver 在半套資源下做錯事。' })
.code({ file: CORE, fn: 'int device_links_check_suppliers(struct device *dev)', title: 'device_links_check_suppliers()（節錄）', from: 'sup_fw = fwnode_links_check_suppliers(dev->fwnode);', to: 'dev->links.status = DL_DEV_PROBING;', focus: {
  fw: 'sup_fw = fwnode_links_check_suppliers(dev->fwnode);', walk: 'list_for_each_entry(link, &dev->links.suppliers, c_node) {', st: 'if (link->status != DL_STATE_AVAILABLE &&', ret: 'ret = dev_err_probe(dev, -EPROBE_DEFER,', ok: 'WRITE_ONCE(link->status, DL_STATE_CONSUMER_PROBE);' } })
.p('兩層檢查（只看受管理的 link）。供應者連裝置都還沒建出來（只有 <code>fwnode_link</code>），回「wait for supplier」。裝置在但 driver 沒綁，回「supplier … not ready」。過關的 link 轉成 <code>consumer_probe</code>，之後供應者想解除必須等你。')
.p('對照兩個情境。同樣先 <code>insmod con.ko</code>：')
.fig({ type: 'table', id: 'cmp', title: 'fw_devlink 開與關', cols: ['', 'fw_devlink 預設', 'fw_devlink=off'], rows: [
  { cells: ['<code>con probe enter</code>', '沒出現', '出現'] }, { cells: ['<code>devices_deferred</code> 理由', '<code>platform: supplier tutor-sup not ready</code>', '<code>tutor-con: supplier has no drvdata</code>'] }, { cells: ['<code>insmod sup.ko</code> 之後', '<code>con</code> 自動 probe 成功', '<code>con</code> 自動 probe 成功'] } ] })
.p('但<b>不是每條 link 都擋 probe</b>。開機時的真實例子是 <code>gpio-keys</code>：它的 <code>gpios</code> 寫在子節點 <code>poweroff</code> 裡，而這個子節點沒有自己的裝置。<code>fw_devlink</code> 只好替父裝置建一條「代理」link。左右對照，看屬性寫在哪個節點：')
.fig({ type: 'tree', id: 'proxy', title: '屬性寫在子節點上，父裝置的 link 就不擋 probe', alt: 'tutor-con 的 resets 寫在自己的節點，一般 link 會擋 probe；gpio-keys 的 gpios 寫在沒有裝置的子節點 poweroff，父裝置只得到代理 link，不擋 probe',
  width: 390, height: 420, legend: '上半是 device tree 的節點，下半是 kernel 的裝置。link 的箭頭從消費者指向供應者。',
  items: {
    h1: { shape: 'text', x: 80, y: 16, label: '寫在自己身上', size: 14 }, h2: { shape: 'text', x: 270, y: 16, label: '寫在子節點上', size: 14 }, n1: { shape: 'box', x: 80, y: 62, w: 144, h: 48, label: '節點 tutor-con', sub: '有 resets' },
    n2: { shape: 'box', x: 246, y: 62, w: 144, h: 48, label: '節點 gpio-keys', sub: '沒寫 gpios' }, n3: { shape: 'box', x: 338, y: 164, w: 100, h: 48, label: 'poweroff', sub: '有 gpios', tone: 'warn' }, k: { shape: 'text', x: 326, y: 106, label: '子節點', size: 14 },
    x: { shape: 'text', x: 336, y: 208, label: '沒有自己的裝置', size: 14 }, d1: { shape: 'box', x: 80, y: 254, w: 144, h: 48, label: '裝置 tutor-con', tone: 'accent' }, d2: { shape: 'box', x: 246, y: 254, w: 144, h: 48, label: '裝置 gpio-keys', tone: 'accent' },
    s1: { shape: 'box', x: 80, y: 356, w: 144, h: 48, label: '裝置 tutor-sup' }, s2: { shape: 'box', x: 246, y: 356, w: 144, h: 48, label: '裝置 pl061' }, t1: { shape: 'text', x: 80, y: 402, label: 'sup 沒好就擋', size: 14, tone: 'ok' },
    t2: { shape: 'text', x: 266, y: 402, label: '不擋，靠 driver 自己等', size: 14, tone: 'warn' } },
  edges: { a: { from: 'n1', to: 'd1', label: '建出' }, b: { from: 'n2', to: 'd2', label: '建出' }, c: { from: 'n2', to: 'n3' }, l1: { from: 'd1', to: 's1', label: '一般 link' }, l2: { from: 'd2', to: 's2', label: '代理 link', dashed: true } }, hot: ['l1', 'l2', 'n3'] })
.p('屬性寫在自己的節點上，link 才會擋 probe。看建立時怎麼決定旗標：')
.code({ file: CORE, fn: 'static int fw_devlink_create_devlink(struct device *con,', title: 'fw_devlink_create_devlink()（節錄）', from: 'if (con->fwnode == link->consumer)', to: 'flags = FW_DEVLINK_FLAGS_PERMISSIVE;', focus: { own: 'if (con->fwnode == link->consumer)', perm: 'flags = FW_DEVLINK_FLAGS_PERMISSIVE;' } })
.p('代理 link 拿到 <code>PERMISSIVE</code>，裡面含 <code>SYNC_STATE_ONLY</code>。上面的檢查迴圈遇到這個旗標<b>不會因為供應者沒好而擋下</b>。它只用來延後供應者的 <code>sync_state</code>。消費者綁好後，這條 link 就被刪掉。GDB 在 <code>gpio-keys</code> 走到 <code>driver_bound()</code>、link 還沒刪時讀到 <code>flags=0x1c0</code>，正是 <code>INFERRED | SYNC_STATE_ONLY | MANAGED</code>。所以 <code>gpio-keys</code> 的順序仍靠它自己取 GPIO 時可能回 <code>-EPROBE_DEFER</code> 來保證。', { cite: [['drivers/base/core.c', '#define FW_DEVLINK_FLAGS_PERMISSIVE'], ['include/linux/device.h', '#define DL_FLAG_SYNC_STATE_ONLY']] })
.p('三種 link 和「沒有 link」的差別：')
.fig({ type: 'table', id: 'kinds', title: 'device link 種類對照', cols: ['種類', '供應者沒綁時擋 probe', '解除供應者時連帶解除消費者', '依相依排睡眠順序'], rows: [
  { cells: ['受管理的一般 link（<code>device_link_add()</code> 預設、<code>fw_devlink=on</code>／<code>rpm</code>）', '擋', '會', '會'] },
  { cells: ['<code>SYNC_STATE_ONLY</code>（代理 link、迴圈降級、<code>permissive</code>）', '不擋', '不會', '不會'] },
  { cells: ['<code>DL_FLAG_STATELESS</code>（自己 <code>device_link_del()</code>）', '不擋', '不會', '會'] },
  { cells: ['沒有 link', '不擋', '不會', '不會（父子順序照舊）'] } ] })
.p('表裡的「擋」指 core 在 probe 前檢查。超時或 best effort 會放鬆推斷出來的 link。沒被擋時，driver 仍可以自己回 <code>-EPROBE_DEFER</code>。', { cite: [[CORE, 'if (!device_link_test(link, DL_FLAG_MANAGED) ||', 1660], [CORE, 'device_reorder_to_tail(consumer, NULL);', 991], [CORE, 'if (!(flags & DL_FLAG_STATELESS))', 826]] })
.p('<code>/sys/…/waiting_for_supplier</code> 顯示的是還沒轉成 device link 的 <code>fwnode_link</code>。實驗裡一開始就是 <code>0</code>，因為供應者裝置已存在，link 早已轉換。所以<b>看相依要看 <code>/sys/class/devlink/</code> 和 <code>devices_deferred</code></b>，不要只看這個值。', { cite: [CORE, 'val = !!fwnode_links_check_suppliers(dev->fwnode);'] })
.conclude('<b>手法：能事先檢查的前提就事先檢查</b>，讓失敗不進入使用者的程式碼。',
  { proof: '實驗 <code>order</code> 的 <code>insmod con.ko</code> 沒有印出 <code>con probe enter</code>（<code>apps/ch15-lab/output-order-b1.txt</code>）。' })

.verify('<p>總目標是「不寫死順序」。三個情境走了三條路，最後都 bind 成功：</p><pre>tools/module.sh apps/ch15-lab b1\ntools/vm.sh apps/ch15-lab/lab.sh order     # core 擋住，供應者好了自動重試\ntools/vm.sh apps/ch15-lab/lab.sh off       # driver 自己 defer，bind 事件觸發重試\ntools/vm.sh apps/ch15-lab/lab.sh timeout   # 超時放鬆 link 後，回到 driver 自己判斷</pre>')
.next('bind 能依序完成了。剩下最常出 bug 的部分：probe 裡拿的資源，什麼時候、用什麼順序還。')
.emit();
