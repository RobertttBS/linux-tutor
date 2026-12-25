'use strict';
const { P, r, series } = require('./common');
const DD = 'drivers/base/dd.c', PF = 'drivers/base/platform.c', BUS = 'drivers/base/bus.c';

P.chapter({ series, n: 3 })
.recall('上回說到，device tree 節點變成了 platform device 和 amba device，每個都經過 <code>device_add()</code>。現在要替它們找 driver。')

.section('讓匯流排定義自己的配對規則', {
  goal: 'core 不需要懂 PCI ID 或 compatible 字串，也能做配對。',
  problem: '每種匯流排認裝置的方法不同：PCI 看 vendor/device ID，USB 看描述子，platform 看 compatible 字串。core 要能掃描「所有 driver × 所有裝置」，但比對的判斷不能寫在 core 裡。' })
.p('三個物件分工。<code>bus_type</code> 是規則：怎麼比對、怎麼 probe。<code>device</code> 是硬體實體。<code>device_driver</code> 是能服務某類裝置的程式。裝置和 driver 各自掛在 bus 的清單上。')
.code({ file: 'include/linux/device/bus.h', fn: 'struct bus_type {', focus: { m: 'int (*match)(struct device *dev, const struct device_driver *drv);', ue: 'int (*uevent)(const struct device *dev, struct kobj_uevent_env *env);', p: { has: 'int (*probe)(struct device *dev);', refs: ['lists-bus'] }, rm: 'void (*remove)(struct device *dev);' } })
.p('platform bus 填上自己的版本。本章看 <code>match</code>、<code>probe</code>、<code>uevent</code>、<code>remove</code> 四個：')
.code({ file: PF, fn: 'const struct bus_type platform_bus_type = {', focus: { mt: { has: '.match		= platform_match,', refs: ['lists-bus'] }, pr: { has: '.probe		= platform_probe,', refs: ['lists-bus'] } } })
.p('看下圖的箭頭：誰已經有 driver，誰還沒有。')
.fig({ type: 'tree', id: 'lists', title: '一條 bus，兩條清單，配上了才有箭頭',
  alt: 'platform bus 有裝置清單和 driver 清單，兩個 virtio_mmio 裝置都指向同一個 driver，tutor-con 還沒有 driver',
  width: 390, height: 330,
  legend: '箭頭是 dev->driver。每條清單只節錄三個，箭頭只畫這三個裝置的。',
  items: {
    bus: { shape: 'box', x: 195, y: 32, w: 230, h: 48, label: 'platform bus', sub: '規則：match()、probe()', tone: 'accent' },
    f1: { shape: 'box', x: 92, y: 204, w: 172, h: 236 },
    f2: { shape: 'box', x: 300, y: 204, w: 168, h: 236 },
    h1: { shape: 'text', x: 92, y: 104, label: '裝置清單', size: 14 },
    h2: { shape: 'text', x: 300, y: 104, label: 'driver 清單', size: 14 },
    d1: { shape: 'box', x: 92, y: 146, w: 148, h: 48, label: 'virtio_mmio', sub: 'a003c00', tone: 'ok' },
    d2: { shape: 'box', x: 92, y: 212, w: 148, h: 48, label: 'virtio_mmio', sub: 'a003e00', tone: 'ok' },
    d3: { shape: 'box', x: 92, y: 282, w: 148, h: 52, label: 'tutor-con', sub: '還沒有 driver' },
    r1: { shape: 'box', x: 300, y: 178, w: 144, h: 48, label: 'virtio-mmio', sub: '一個管很多個', tone: 'ok' },
    r2: { shape: 'box', x: 300, y: 240, w: 144, h: 44, label: 'gpio-keys' },
    r3: { shape: 'box', x: 300, y: 290, w: 144, h: 44, label: 'psci-cpuidle' },
  },
  edges: { a: { from: 'd1', to: 'r1' }, b: { from: 'd2', to: 'r1' } }, hot: ['a', 'b'] })
.p('配對就是替左邊的裝置，在右邊找到一個 driver。一個裝置最多一個 driver，一個 driver 可以管很多個裝置。圖中的 VM 多插了兩個 virtio-mmio 裝置。平常的 VM 沒插，那些位置是空的，probe 會失敗，不會有箭頭。')
.p('清單放在另一個結構 <code>subsys_private</code>，所以 <code>bus_type</code> 可以宣告成 <code>const</code>。', { cite: [BUS, 'klist_add_tail(&priv->knode_bus, &sp->klist_drivers);'] })
.conclude('<b>手法：core 只做掃描和排程，判斷交給 bus 的函式指標</b>。',
  { proof: '<code>bus_type</code> 的 <code>match</code> 可以是 <code>NULL</code>，這時 core 視為一律相符。', cite: ['drivers/base/base.h', 'return drv->bus->match ? drv->bus->match(dev, drv) : 1;'] })

.section('讓剛出現的裝置去找驅動', {
  goal: '<code>device_add()</code> 之後，裝置嘗試所有已註冊的 driver。',
  problem: '裝置加入時，driver 可能早就註冊好了。這時不能等 driver 再做什麼，要主動掃一遍。掃描途中裝置又可能被拔掉。' })
.p('<code>device_add()</code> 最後的 <code>bus_probe_device()</code> 走到 <code>__device_attach()</code>。它拿著裝置鎖，對 bus 上每個 driver 呼叫同一個函式：')
.code({ file: DD, fn: 'static int __device_attach(struct device *dev, bool allow_async)', title: '__device_attach()（節錄）', from: 'device_lock(dev);', to: 'ret = bus_for_each_drv(dev->bus, NULL, &data,', toNear: 1130, skip: [['} else if (dev->driver) {', '} else {', 1105, 1127]], focus: { lk: 'device_lock(dev);', dead: 'if (dev->p->dead) {', walk: 'ret = bus_for_each_drv(dev->bus, NULL, &data,' } })
.p('<code>device_lock</code> 是每個裝置一把的 mutex。<code>probe</code>、<code>remove</code> 和手動 bind 都在它下面，所以同一個裝置不會同時被兩個 driver 抓走。')
.code({ file: DD, fn: 'static int __device_attach_driver(struct device_driver *drv, void *_data)', from: 'ret = driver_match_device(drv, dev);', to: 'return ret == 0;', skip: [['async_allowed = driver_allows_async_probing(drv);', 'return 0;', 1018, 1023]], focus: {
  m: 'ret = driver_match_device(drv, dev);', no: 'if (ret == 0) {', df: '} else if (ret == -EPROBE_DEFER) {', pr: 'ret = driver_probe_device(drv, dev);', er: { has: 'if (ret < 0)', near: 1028 }, ok: 'return ret == 0;' } })
.p('回傳值決定掃描是否繼續。非零就停。所以：')
.fig({ type: 'table', id: 'rv', title: 'driver 這一輪的結果', cols: ['情況', '掃描下一個 driver？'], rows: [
  { cells: ['match 回 0（不相符）', '是'] }, { cells: ['match 回 <code>-EPROBE_DEFER</code>', '否，裝置進 deferred 清單'] },
  { cells: ['probe 成功（<code>ret == 0</code>）', '否'], cls: 'ok' }, { cells: ['driver 的 probe 回錯誤（core 轉成<b>正值</b>）', '<b>是</b>，給下一個 driver 機會'] },
  { cells: ['<code>driver_probe_device</code> 回<b>負值</b>（如裝置已有 driver、或供應者未就緒的 <code>-EPROBE_DEFER</code>）', '否'] } ] })
.p('probe 失敗的錯誤碼被取負號變成正數，就是為了跟「整個掃描該停了」的負值區分開。', { cite: [DD, 'Return probe errors as positive values so that the callers'] })
.conclude('<b>手法：用回傳值的正負編碼兩種失敗</b>：「這個不行，換下一個」和「現在不能配，停」。',
  { proof: '原始碼註解：probe 的錯誤以正值回傳，讓呼叫者能跟其他錯誤區分。本章沒有放兩個 driver 配同一裝置的實驗：未確認，可寫兩個 module、第一個 probe 回 <code>-EINVAL</code>，看第二個是否被呼叫。', cite: [DD, 'Ignore errors returned by ->probe so that the next driver can try'] })

.section('讓剛註冊的驅動去找裝置', {
  goal: '<code>insmod</code> 一個 driver，bus 上還沒人服務的裝置立刻被它配走。',
  problem: '另一個方向也要能走：裝置早就在了，driver 是後來載入的 module。對稱地掃一遍裝置清單，但鎖要怎麼拿才不會跟上一節打架？' })
.p('<code>module_platform_driver()</code> 產生 <code>module_init</code>，呼叫 <code>platform_driver_register()</code> → <code>driver_register()</code> → <code>bus_add_driver()</code>：')
.code({ file: BUS, fn: 'int bus_add_driver(struct device_driver *drv)', title: 'bus_add_driver()（節錄）', from: 'klist_init(&priv->klist_devices, NULL, NULL);', to: 'goto out_del_list;', focus: { add: 'klist_add_tail(&priv->knode_bus, &sp->klist_drivers);', auto: 'if (sp->drivers_autoprobe) {', att: 'error = driver_attach(drv);' } })
.p('<b>先掛上 bus 清單，再掃裝置。</b>如果反過來，掃描期間新增的裝置會兩邊都漏掉。看下圖兩組的順序：')
.fig({ type: 'timeline', id: 'cross', title: '先登記自己，再掃對方，才不會兩邊都漏掉',
  alt: '先登記再掃時，後登記的一邊一定掃得到對方；假設先掃再登記，兩邊可能都掃不到對方',
  width: 390, height: 322,
  legend: '不按比例，畫的是兩邊剛好同時來。登記是把自己掛上 bus 的清單。',
  items: {
    h1: { shape: 'text', x: 6, y: 16, label: 'kernel 的做法：先登記，再掃', size: 14, anchor: 'start' },
    l1: { shape: 'text', x: 6, y: 48, label: '裝置', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 58, y: 48, w: 54, h: 28, label: '登記', tone: 'plain' },
    a2: { shape: 'bar', x: 176, y: 48, w: 94, h: 28, label: '掃到 driver', tone: 'ok' },
    l2: { shape: 'text', x: 6, y: 86, label: 'driver', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 100, y: 86, w: 54, h: 28, label: '登記', tone: 'plain' },
    b2: { shape: 'bar', x: 214, y: 86, w: 84, h: 28, label: '掃到裝置', tone: 'ok' },
    r1: { shape: 'text', x: 6, y: 120, label: 'driver 後登記，它開始掃時，裝置已經在清單上。', size: 14, anchor: 'start', tone: 'ok' },
    r2: { shape: 'text', x: 6, y: 142, label: '兩邊都掃到也沒關係：後到的會收手。', size: 14, anchor: 'start', tone: 'ok' },
    h2: { shape: 'text', x: 6, y: 188, label: '假設反過來：先掃，再登記', size: 14, anchor: 'start' },
    l3: { shape: 'text', x: 6, y: 220, label: '裝置', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 58, y: 220, w: 76, h: 28, label: '掃：沒人', tone: 'red' },
    c2: { shape: 'bar', x: 188, y: 220, w: 54, h: 28, label: '登記', tone: 'plain' },
    l4: { shape: 'text', x: 6, y: 258, label: 'driver', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 100, y: 258, w: 76, h: 28, label: '掃：沒人', tone: 'red' },
    d2: { shape: 'bar', x: 206, y: 258, w: 54, h: 28, label: '登記', tone: 'plain' },
    r3: { shape: 'text', x: 6, y: 294, label: '都登記了，但兩邊都已經掃完，錯過了。', size: 14, anchor: 'start', tone: 'red' },
  },
  edges: {}, hot: ['c1', 'd1'] })
.p('只要有一邊先掃再登記，就可能兩邊都漏掉。這和 Ch7 第 2 回的「先檢查再宣告」是同一類錯誤。兩邊都掃到時，裝置鎖讓它們排隊，後到的看到已經有 driver 就放棄。')
.p('掃裝置的函式跟上一節幾乎對稱，但有兩點不同。第一，錯誤一律吞掉回 <code>0</code>，因為這個 driver 配不上這顆裝置不代表配不上下一顆。第二，它拿鎖的位置在迴圈裡：')
.code({ file: DD, fn: 'static int __driver_attach(struct device *dev, void *data)', from: '__device_driver_lock(dev, dev->parent);', fromNear: 1300, to: 'return 0;', toNear: 1312, focus: { l: '__device_driver_lock(dev, dev->parent);', p: 'driver_probe_device(drv, dev);' } })
.p('<code>__device_driver_lock</code> 在裝置類型要求時（<code>need_parent_lock</code>，例如 USB 介面）先鎖 parent 再鎖裝置。非同步 probe 的 driver 走另一條分支：記下 <code>async_driver</code> 後丟給 async thread。', { cite: [DD, 'if (dev->type && dev->type->need_parent_lock && parent)', 1044] })
.p('兩個方向最後都呼叫 <code>driver_probe_device()</code>，下一回拆開它。')
.aside('<p>手動介面最後也是呼叫 <code>really_probe()</code>：寫 <code>/sys/bus/platform/drivers/X/bind</code> 呼叫 <code>device_driver_attach()</code>，寫 <code>unbind</code> 呼叫 <code>device_driver_detach()</code>。除錯時用它重跑 probe，不必重開機。</p><p>有一點不同：它不經過 <code>driver_probe_device()</code>，而把裝置放進延後清單的正是那一層（第 5 回）。所以 probe 回 <code>-EPROBE_DEFER</code> 時，寫 <code>bind</code> 的人得到 <code>-EAGAIN</code>，裝置不會因為這次失敗進清單。別指望它自動重試，供應者好了之後再寫一次 <code>bind</code>。例外是裝置先前已經在清單裡，或供應者綁好時由 device link 把它加進去（第 5 回）。實測時關掉了 device link（<code>fw_devlink=off</code>）：供應者不在時寫 <code>bind</code> 印 <code>Resource temporarily unavailable</code>，<code>devices_deferred</code> 是空的；供應者綁回來後，消費者沒有自己重試，再寫一次 <code>bind</code> 才成功（<code>lab.sh rebind</code>）。</p>', { kind: 'note' })
.conclude('<b>手法：兩個註冊方向各掃對方一次，「先公開自己再掃描」保證不漏</b>。',
  { proof: '實驗 <code>order</code>：裝置開機就在，<code>insmod sup.ko</code> 當下印出 <code>ch15 sup probe tutor-sup</code>。' })

.section('依固定順序比對名字', {
  goal: '一個 platform driver 能服務 device tree、ACPI 和手寫 C 建出的裝置，而且誰優先是確定的。',
  problem: '同一個 platform bus 上有多種來源的裝置。它們能拿來比對的資料不同：有的有 <code>compatible</code>，有的只有名字。還要允許管理者強制指定 driver。' })
.code({ file: PF, fn: 'static int platform_match(struct device *dev, const struct device_driver *drv)', focus: {
  ov: 'ret = device_match_driver_override(dev, drv);', of: 'if (of_driver_match_device(dev, drv))', acpi: 'if (acpi_driver_match_device(dev, drv))', id: 'if (pdrv->id_table)', name: 'return (strcmp(pdev->name, drv->name) == 0);' } })
.p('順序是：<code>driver_override</code>（寫 sysfs 強制指定）、device tree、ACPI、<code>id_table</code>、最後才是名字相同。<b>有 <code>id_table</code> 的 driver 就不再退回名字比對</b>。')
.p('device tree 那一步不只是「字串相等」。裝置的 <code>compatible</code> 清單從特定到通用，越前面的符合分數越高：')
.code({ file: 'drivers/of/base.c', fn: 'static int __of_device_is_compatible(', title: '__of_device_is_compatible()（節錄）', from: 'if (compat && compat[0]) {', to: 'return 0;', toNear: 390, focus: { s: 'score = INT_MAX/2 - (index << 2);' } })
.p('<code>__of_match_node()</code> 走完<b>同一個 driver</b> 的 <code>of_match_table</code>（它支援的 <code>compatible</code> 清單），留分數最高的一筆。所以裝置寫 <code>"vendor,new-chip", "vendor,old-chip"</code>，而表裡兩筆都有時，選到的是 <code>new-chip</code> 那一筆。', { cite: ['drivers/of/base.c', 'if (score > best_score) {'] })
.p('<b>分數不拿來比兩個 driver</b>。<code>platform_match()</code> 只回配或不配。兩個 driver 都配得上時，先掃到的先試，probe 成功就停，分數高低不影響。（標成非同步 probe 的 driver 會排在後面試。）')
.aside('<p><code>match</code> 本身也能回 <code>-EPROBE_DEFER</code>。amba bus 要先讀裝置的 peripheral ID 暫存器才能比對，時鐘沒準備好時讀不到，就回這個值。</p>', { kind: 'deep' })
.conclude('<b>手法：比對規則有明確優先序，並且用分數在同一張表裡選最特定的一筆</b>。',
  { proof: 'GDB 量測中開機時的配對（只代表開始 probe，不代表綁定成功）：<code>9000000.pl011 → uart-pl011</code>（amba）、<code>a000000.virtio_mmio → virtio-mmio</code>（platform）、<code>virtio0 → virtio_net</code>（virtio bus）。', cite: ['drivers/of/base.c', 'const struct of_device_id *__of_match_node('] })

.section('讓對的驅動自動被載入', {
  goal: '裝置出現後，使用者空間知道要載入哪個 <code>.ko</code>。',
  problem: 'driver 是 module 時，core 裡根本沒有它的程式。kernel 要把「我是什麼」告訴使用者空間，而 module 檔要能反查「我支援什麼」。' })
.p('兩邊用同一種字串對上。裝置這邊，bus 的 <code>uevent</code> callback 把 <code>MODALIAS</code> 放進事件：')
.code({ file: PF, fn: 'static int platform_uevent(const struct device *dev', focus: { of: 'rc = of_device_uevent_modalias(dev, env);', pf: 'add_uevent_var(env, "MODALIAS=%s%s", PLATFORM_MODULE_PREFIX, pdev->name);' } })
.p('module 這邊，<code>MODULE_DEVICE_TABLE(of, …)</code> 讓建置工具把表轉成 <code>alias</code> 寫進 <code>.ko</code>。實驗 <code>match</code> 印出兩邊：')
.p('<pre>$ cat /sys/bus/platform/devices/tutor-con/uevent\nOF_NAME=tutor-con\nOF_FULLNAME=/tutor-con\nOF_COMPATIBLE_0=tutor,con\nOF_COMPATIBLE_N=1\nMODALIAS=of:Ntutor-conT(null)Ctutor,con\n$ tr \'\\0\' \'\\n\' &lt;/con.ko | grep ^alias=\nalias=of:N*T*Ctutor,conC*\nalias=of:N*T*Ctutor,con</pre>')
.p('alias 裡的 <code>*</code> 是萬用字元。一般發行版由 <code>udev</code> 收到事件後用 <code>MODALIAS</code> 跑 <code>modprobe</code>。本章的 initramfs 沒有 <code>udev</code>，所以手動 <code>insmod</code>。<b>少寫 <code>MODULE_DEVICE_TABLE</code> 不會讓 driver 壞掉，只會讓它不自動載入</b>，是很常見的漏寫。', { cite: ['scripts/mod/file2alias.c', 'len = sprintf(alias, "of:N%sT%s", (*name)[0] ? *name : "*",'] })
.p('把上面兩行字串拆開，一欄一欄比：')
.fig({ type: 'tree', id: 'alias', title: '裝置報出三欄，.ko 用同樣三欄說它支援誰',
  alt: '裝置的 MODALIAS 和 ko 的 alias 逐欄比較：節點名和型態是星號，任何值都符合，型號要相同',
  width: 390, height: 270,
  legend: '字串來自實驗 match。(null) 表示節點沒寫型態。.ko 還有一筆結尾多了 C* 的 alias，這裡不畫。',
  items: {
    h1: { shape: 'text', x: 128, y: 16, label: '裝置說（MODALIAS）', size: 14 },
    h2: { shape: 'text', x: 300, y: 16, label: '.ko 寫（alias）', size: 14 },
    n: { shape: 'text', x: 6, y: 56, label: 'N 節點名', size: 14, anchor: 'start' },
    t: { shape: 'text', x: 6, y: 110, label: 'T 型態', size: 14, anchor: 'start' },
    c: { shape: 'text', x: 6, y: 164, label: 'C 型號', size: 14, anchor: 'start' },
    n1: { shape: 'box', x: 142, y: 56, w: 112, h: 38, label: 'tutor-con' },
    t1: { shape: 'box', x: 142, y: 110, w: 112, h: 38, label: '(null)' },
    c1: { shape: 'box', x: 142, y: 164, w: 112, h: 38, label: 'tutor,con', tone: 'accent' },
    n2: { shape: 'box', x: 300, y: 56, w: 120, h: 38, label: '*' },
    t2: { shape: 'box', x: 300, y: 110, w: 120, h: 38, label: '*' },
    c2: { shape: 'box', x: 300, y: 164, w: 120, h: 38, label: 'tutor,con', tone: 'accent' },
    e: { shape: 'text', x: 6, y: 216, label: '* 什麼都符合，所以真正在比的是型號。', size: 14, anchor: 'start' },
    r: { shape: 'text', x: 6, y: 244, label: '符合：modprobe 載入這個 .ko。', size: 14, anchor: 'start', tone: 'ok' },
  },
  edges: { a: { from: 'n1', to: 'n2' }, b: { from: 't1', to: 't2' }, d: { from: 'c1', to: 'c2' } }, hot: ['d'] })
.p('對上型號就知道要載入哪個 <code>.ko</code>。載入之後，driver 註冊，再照第 3 節的路掃到這個裝置。')
.conclude('<b>手法：讓可擴充的部分用宣告式的表格描述自己</b>，一份表同時給 kernel 比對和給使用者空間查找。',
  { proof: '實驗 <code>match</code>（<code>apps/ch15-lab/output-match-b1.txt</code>）的 <code>MODALIAS</code> 和 <code>alias=of:N*T*Ctutor,con</code> 對得上。' })

.verify('<p>總目標是「誰先出現都能配上」。實驗 <code>order</code> 先 <code>insmod con.ko</code>（裝置早已存在）再 <code>insmod sup.ko</code>，兩個都從 driver 端掃到裝置。開機量測 <code>ch15-probe-b1</code> 則是裝置出現時掃 driver。兩條路都走到 <code>really_probe()</code>。</p><pre>verify/run.sh ch15-probe-b1\ntools/module.sh apps/ch15-lab b1\ntools/vm.sh apps/ch15-lab/lab.sh match\ntools/vm.sh apps/ch15-lab/lab.sh order</pre>')
.next('配上了，但還沒 bind。下回拆開 <code>really_probe()</code>：它做了哪些準備、失敗時怎麼退。')
.emit();
