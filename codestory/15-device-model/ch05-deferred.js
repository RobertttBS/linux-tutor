'use strict';
const { P, r, series } = require('./common');
const DD = 'drivers/base/dd.c', CORE = 'drivers/base/core.c', PROP = 'drivers/of/property.c';

P.chapter({ series, n: 5 })
.recall('上回說到，<code>really_probe()</code> 先問供應者好了沒，driver 的 probe 也可以回 <code>-EPROBE_DEFER</code>。這回看這兩件事背後的機制。')

.section('讓缺東西的 driver 說晚點再來', {
  goal: 'probe 拿不到時鐘、GPIO 或別的裝置時，有一個不算失敗的回法。',
  problem: 'UART 要時鐘，按鍵要 GPIO 控制器。driver 的初始化順序由連結順序和 module 載入時間決定，跟硬體相依無關。與其讓每個人寫對順序，不如允許「現在還不行」。' })
.p('實驗的消費者 <code>con.c</code> 自己找供應者。找不到，或供應者還沒設好 <code>drvdata</code>，就回 <code>-EPROBE_DEFER</code>：')
.p('<pre>struct device_node *np __free(device_node) =\n    of_parse_phandle(dev-&gt;of_node, "resets", 0);\nstruct platform_device *sup;\nint *magic;\n...\nsup = of_find_device_by_node(np);      /* 拿一個引用 */\nif (!sup)\n    return -EPROBE_DEFER;\nmagic = platform_get_drvdata(sup);\nput_device(&amp;sup-&gt;dev);\nif (!magic)\n    return dev_err_probe(dev, -EPROBE_DEFER, "supplier has no drvdata\\n");</pre>')
.aside('<p>這是教學簡化。<code>drvdata</code> 非 <code>NULL</code> 只代表供應者的 probe 已經設過它，不代表供應者 bind 完成：那個 probe 之後仍可能失敗。這裡也沒有擋住供應者同時被解除。正式的 driver 用子系統的 get API 取資源，需要解除順序時再用 <code>device_link_add()</code>（第 4 回）。</p>', { kind: 'warn' })
.p('<code>dev_err_probe()</code> 對 <code>-EPROBE_DEFER</code> 特別處理：不印錯誤，只把理由記在裝置上。之後 <code>/sys/kernel/debug/devices_deferred</code> 就能看到為什麼卡住。', { cite: [CORE, 'device_set_deferred_probe_reason(dev, &vaf);'] })
.p('<code>driver_probe_device()</code> 收到正值或負值的 <code>EPROBE_DEFER</code> 都會處理。負值來自 core（供應者未就緒），正值來自 driver 的 probe（被取過負號）：')
.code({ file: DD, fn: 'static int driver_probe_device(const struct device_driver *drv, struct device *dev)', focus: { cnt: 'int trigger_count = atomic_read(&deferred_trigger_count);', df: 'if (ret == -EPROBE_DEFER || ret == EPROBE_DEFER) {', add: 'driver_deferred_probe_add(dev);', race: 'if (trigger_count != atomic_read(&deferred_trigger_count) &&' } })
.p('<code>trigger_count</code> 處理一個 race。裝置 A 正在 probe，還沒進清單。這時供應者 B bind 成功、掃過清單（裡面沒有 A）。A 隨後回 defer 進清單，就再也沒人叫它。所以進清單後比一下計數，變過就再觸發一次。', { cite: [DD, 'Note, there is a race condition in multi-threaded probe.'] })
.aside('<p>限制：<b>probe 已經建立子裝置後不能回 <code>-EPROBE_DEFER</code></b>。子裝置 bind 成功會觸發重試，重試又建子裝置、又 defer，可能形成無限迴圈。<code>Documentation/driver-api/driver-model/driver.rst</code> 有警告。同一份文件也要求越早 defer 越好，少做白工。</p>', { kind: 'warn' })
.conclude('<b>手法：把「相依未滿足」做成一種獨立的回傳值</b>，它不是錯誤，是排程訊號。',
  { proof: '實驗 <code>off</code>（<code>fw_devlink=off</code>）：<code>insmod con.ko</code> 印 <code>ch15 con probe returns -517</code>，<code>devices_deferred</code> 出現 <code>tutor-con tutor-con: supplier has no drvdata</code>。', cite: ['include/linux/errno.h', 'Driver requests probe retry'] })

.section('讓別人成功時把清單重跑一次', {
  goal: '任何裝置 bind 成功，所有被擋住的裝置都再試一次。',
  problem: 'core 不知道被擋住的裝置在等誰（driver 回的只是一個錯誤碼）。最簡單可靠的作法是：有任何進展，就全部重試。重試又不能在 bind 成功的那個呼叫堆疊裡做，否則遞迴。' })
.p('清單有兩條：<code>pending</code>（在等）和 <code>active</code>（排隊重試中）。觸發只做搬移和排工作：')
.code({ file: DD, fn: 'void driver_deferred_probe_trigger(void)', focus: { en: 'if (!driver_deferred_probe_enable)', inc: 'atomic_inc(&deferred_trigger_count);', mv: { has: 'list_splice_tail_init(&deferred_probe_pending_list,', refs: ['q-p', 'q-a'] }, q: { has: 'queue_work(system_dfl_wq, &deferred_probe_work);', refs: ['q-a'] } } })
.code({ file: DD, fn: 'static void deferred_probe_work_func(struct work_struct *work)', from: 'mutex_lock(&deferred_probe_mutex);', to: 'mutex_unlock(&deferred_probe_mutex);', toNear: 130, focus: { get: 'get_device(dev);', unl: { has: 'mutex_unlock(&deferred_probe_mutex);', near: 110 }, retry: 'bus_probe_device_deferred(dev);', put: 'put_device(dev);' } })
.p('兩個工程重點。解鎖後才 probe，因為 probe 可能再改這條清單。解鎖前先 <code>get_device()</code>，避免裝置在解鎖期間被釋放。中間還有兩件事：清掉舊理由，和把裝置移到電源管理清單尾端（讓睡眠順序跟著實際起來的順序）。')
.fig({ type: 'flow', id: 'q', title: 'deferred 裝置的循環', nodes: [
  { id: 'q-pr', label: 'probe 回 defer', kind: 'code', col: 1, row: 1 }, { id: 'q-p', label: 'pending 清單', kind: 'mem', col: 2, row: 1 }, { id: 'q-b', label: '某裝置 bind 成功', kind: 'ok', col: 3, row: 1 },
  { id: 'q-a', label: 'active 清單', sub: 'workqueue 處理', kind: 'mem', col: 2, row: 2 } ],
  edges: [ { from: 'q-pr', to: 'q-p', kind: 'data' }, { from: 'q-b', to: 'q-p', kind: 'call', label: 'trigger' }, { from: 'q-p', to: 'q-a', kind: 'data', label: '整串搬過去' }, { from: 'q-a', to: 'q-pr', kind: 'back', label: '重試', route: 'hv' } ] })
.p('<code>driver_deferred_probe_enable</code> 在 <code>late_initcall</code> 才打開。開機時大量 driver 還在註冊，早期觸發只是白做工。', { cite: [DD, 'late_initcall(deferred_probe_initcall);'] })
.conclude('<b>手法：有進展就整批重試</b>，用兩條清單把「累積」和「處理」分開，不需要知道誰在等誰。',
  { proof: '實驗 <code>off</code>：<code>insmod sup.ko</code> 後 <code>ch15 sup probe</code>，緊接著自動出現 <code>ch15 con probe enter</code> 和 <code>ch15 con probe done</code>。', cite: [DD, 'driver_deferred_probe_trigger();', 467] })

.section('不讓清單永遠等下去', {
  goal: '供應者永遠不會出現時，系統仍能走下去，並告訴你誰卡住了。',
  problem: '供應者的 driver 可能根本沒編進核心，也沒有人 <code>insmod</code>。一直等下去，消費者永遠不起來，例如網卡，開機就卡死。' })
.p('<code>late_initcall</code> 除了打開重試，還啟動一個倒數。有 module 支援的核心預設 10 秒（<code>deferred_probe_timeout=</code> 可改）：')
.code({ file: DD, fn: 'static int deferred_probe_initcall(void)', from: 'driver_deferred_probe_enable = true;', to: 'return 0;', focus: { a: 'driver_deferred_probe_enable = true;', done: 'initcalls_done = true;', to: 'schedule_delayed_work(&deferred_probe_timeout_work,' } })
.code({ file: DD, fn: 'static void deferred_probe_timeout_work_func(struct work_struct *work)', focus: { drv: 'fw_devlink_drivers_done();', zero: 'driver_deferred_probe_timeout = 0;', warn: 'dev_warn(p->device, "deferred probe pending: %s", p->deferred_probe_reason ?: "(reason unknown)\\n");' } })
.p('超時之前，每次有 driver 註冊，倒數會重設。超時後做三件事。放鬆那些「供應者根本沒有 driver 能配」的推斷相依。再重試一次。把仍在清單上的裝置印成警告。', { cite: ['drivers/base/driver.c', 'deferred_probe_extend_timeout();'] })
.p('實驗 <code>timeout</code> 用預設值。開機後睡 15 秒，不載入供應者，直接 <code>insmod con.ko</code>。跟 5 秒內就載入的情況比：')
.fig({ type: 'table', id: 'to', title: '同一個 insmod con.ko', cols: ['條件', 'probe 有沒有被呼叫', '原因'], rows: [
  { cells: ['超時前（timeout=300）', '沒有', 'core 在 <code>device_links_check_suppliers()</code> 就擋掉'] }, { cells: ['超時後（預設 10 秒）', '<b>有</b>，回 <code>-517</code>', '那條 link 已放鬆，輪到 driver 自己判斷'] } ] })
.p('<pre>---- 等了 15 秒\n$ insmod /con.ko\nch15 con probe enter\nch15 con got step 1\nch15 con probe returns -517</pre>')
.p('這說明一件開發時很重要的事：<b>driver 不能依賴 core 一定幫你擋</b>。供應者拿不到時，probe 仍要自己回 <code>-EPROBE_DEFER</code>。')
.aside('<p><code>driver_deferred_probe_check_state()</code> 是給子系統用的：超時後它回 <code>-ETIMEDOUT</code> 而不是 <code>-EPROBE_DEFER</code>，讓呼叫者決定不要再等。需要子系統主動採用，例如 power domain。</p>', { kind: 'deep' })
.conclude('<b>手法：任何無上限的等待都要有逃生門和診斷輸出</b>。',
  { proof: '實驗 <code>timeout</code>（<code>apps/ch15-lab/output-timeout-b1.txt</code>）：超時後 <code>con probe enter</code> 被印出，超時前的 <code>order</code> 情境沒有。', cite: [DD, 'driver_deferred_probe_timeout * HZ);'] })

.section('從硬體描述讀出誰依賴誰', {
  goal: '不靠 driver 回報，核心自己知道「這個裝置依賴那個裝置」。',
  problem: '「撞牆重試」能動，但浪費：每個相依都要 driver 先跑一段、失敗、再清掉。而且移除順序、睡眠順序也需要知道相依。device tree 裡其實已經寫了誰指向誰。' })
.p('<code>fw_devlink</code> 掃描節點的屬性，看哪些是「指向供應者」的 phandle。有一張表認得 <code>clocks</code>、<code>resets</code>、<code>gpios</code>、<code>interrupts</code> 等屬性，每個一個解析函式：')
.code({ file: PROP, fn: 'static const struct supplier_bindings of_supplier_bindings[] = {', title: 'of_supplier_bindings[]（節錄）', from: 'static const struct supplier_bindings of_supplier_bindings[] = {', to: '{ .parse_prop = parse_iommu_maps, .optional = true, },', focus: { ck: '{ .parse_prop = parse_clocks, },' } })
.p('掃描分兩步。第一步只在韌體節點之間記一條 <code>fwnode_link</code>，此時兩邊可能還沒有 <code>struct device</code>。第二步在 <code>device_add()</code> 裡，兩邊都有裝置時轉成 <code>device_link</code>：')
.code({ file: CORE, fn: 'static void fw_devlink_link_device(struct device *dev)', focus: { parse: 'fw_devlink_parse_fwtree(fwnode);', lock: 'guard(mutex)(&fwnode_link_lock);', c: '__fw_devlink_link_to_consumers(dev);', s: '__fw_devlink_link_to_suppliers(dev, fwnode);' } })
.fig({ type: 'struct', id: 'dl', name: 'struct device_link（節錄）', fields: [ { id: 'l-sup', name: 'supplier', type: 'device *', note: 'tutor-sup' }, { id: 'l-con', name: 'consumer', type: 'device *', note: 'tutor-con' }, { id: 'l-st', name: 'status', type: 'device_link_state', note: 'dormant → available → consumer_probe → active', cls: 'hot' }, { id: 'l-fl', name: 'flags', type: 'u32', note: 'MANAGED、INFERRED、SYNC_STATE_ONLY …' } ] })
.p('狀態跟著兩邊的 driver 走。兩邊都沒有 driver 是 <code>dormant</code>。供應者綁好是 <code>available</code>。消費者綁定中是 <code>consumer_probe</code>，綁好是 <code>active</code>。', { cite: ['include/linux/device.h', '* @DL_STATE_DORMANT: None of the supplier/consumer drivers is present.'] })
.p('板子描述可能有迴圈（兩個裝置互相指向）。照做會兩邊都永遠等對方。<code>fw_devlink</code> 偵測迴圈，把圈裡由它推斷的 link 降級成 <code>SYNC_STATE_ONLY</code>（另加 <code>CYCLE</code> 旗標）。這種 link 只延後供應者的 <code>sync_state</code>：不擋 probe，也不排睡眠順序。', { cite: [[CORE, 'fw_devlink=permissive just between the devices in the cycle'], [CORE, 'if (device_link_flag_is_sync_state_only(link->flags))', 473], ['drivers/base/power/main.c', '!device_link_flag_is_sync_state_only(link->flags))', 297]] })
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
.p('但<b>不是每條 link 都擋 probe</b>。開機時的真實例子是 <code>gpio-keys</code>：它的 <code>gpios</code> 寫在子節點 <code>poweroff</code> 裡，而這個子節點沒有自己的裝置。<code>fw_devlink</code> 只好替父裝置建一條「代理」link。看建立時怎麼決定旗標：')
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
