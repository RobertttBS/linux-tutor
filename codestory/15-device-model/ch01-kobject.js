'use strict';
const { P, r, series } = require('./common');
const KO = 'lib/kobject.c', CORE = 'drivers/base/core.c', KF = 'fs/kernfs/dir.c';
// 時間圖的小工具：文字、左側標籤、區間、時刻線
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });

P.chapter({ series, n: 1 })

.section('給所有裝置一個共同的骨架', {
  goal: '不管是 UART 還是磁碟，core 都能用同一套程式管它的生命期和名字。',
  problem: '課本的 driver 是「中斷處理加讀寫介面」。真實系統有上百個裝置，每個都要能列出來、有名字、有上下層關係、拔掉時安全釋放。這些事跟硬體是什麼無關，不該每個子系統寫一次。' })
.p('Linux 用的是上一部看過的手法：把共同部分做成一個小結構，<b>嵌進</b>各種大物件裡。這個小結構是 <code>kobject</code>：')
.code({ file: 'include/linux/kobject.h', fn: 'struct kobject {', focus: {
  name: { has: 'const char		*name;', refs: ['f-name'] }, parent: { has: 'struct kobject		*parent;', refs: ['f-parent'] },
  sd: { has: 'struct kernfs_node	*sd;', refs: ['f-sd'] }, kref: { has: 'struct kref		kref;', refs: ['f-kref'] } } })
.p('<code>struct device</code> 的第一個欄位就是一個 <code>kobject</code>。core 只操作 <code>kobject</code>，需要整個 <code>device</code> 時用 <code>container_of</code> 走回去。')
.fig({ type: 'struct', id: 'dev', structs: [
  { name: 'struct device（節錄）', fields: [
    { id: 'f-kobj', name: 'kobj', type: 'kobject', note: '名字、上層、引用計數、sysfs 目錄', cls: 'hot' },
    { id: 'f-dparent', name: 'parent', type: 'device *', note: '硬體上掛在誰下面' },
    { id: 'f-bus', name: 'bus', type: 'bus_type *', note: '在哪個 bus 上配對' },
    { id: 'f-drv', name: 'driver', type: 'device_driver *', note: 'NULL 表示還沒 bind' },
    { id: 'f-data', name: 'driver_data', type: 'void *', note: 'driver 自己的狀態' },
    { id: 'f-devres', name: 'devres_head', type: 'list_head', note: '登記過的待釋放資源', cls: 'meta' },
    { id: 'f-of', name: 'of_node', type: 'device_node *', note: '對應的 device tree 節點' } ] },
  { name: 'struct kobject', fields: [
    { id: 'f-name', name: 'name', type: 'const char *', note: '也是 sysfs 目錄名' },
    { id: 'f-parent', name: 'parent', type: 'kobject *', note: '決定 sysfs 路徑' },
    { id: 'f-kset', name: 'kset', type: 'kset *', note: '所屬的集合' },
    { id: 'f-ktype', name: 'ktype', type: 'kobj_type *', note: 'release 與 sysfs 操作' },
    { id: 'f-sd', name: 'sd', type: 'kernfs_node *', note: 'sysfs 裡的目錄項' },
    { id: 'f-kref', name: 'kref', type: 'kref', note: '引用計數', cls: 'hot' } ] } ],
  caption: '左邊欄位順序只是分組示意，不是記憶體排列。右邊是 lib 層看到的全部。' })
.p(`注意有兩個不同的「上層」。<code>device.parent</code> 是硬體拓撲（這顆 UART 掛在哪個 bus 控制器下）。<code>kobject.parent</code> 只決定 sysfs 路徑。兩者多半一致，但 class 裝置會在中間插一層目錄，由 <code>get_device_parent()</code> 決定。`, { cite: [CORE, 'kobj = get_device_parent(dev, parent);'] })
.conclude('<b>手法：把「生命期、名字、階層」抽成一個嵌入式基底</b>，各子系統只加自己的欄位。',
  { proof: 'B1 上 GDB 的 <code>sizeof</code>：<code>kobject</code> 64 位元組，<code>device</code> 800，<code>platform_device</code> 872（<code>verify/run.sh ch15-probe-b1</code>）。' })

.section('登記到系統並長出目錄', {
  goal: '裝置物件掛進階層，使用者空間在 <code>/sys</code> 看得到它。',
  problem: '物件剛配出來只是一塊記憶體。要先有引用計數的初值，再掛到上層下面。掛上去的途中任何一步都可能失敗（名字重複、記憶體不足），失敗後必須知道物件歸誰收。' })
.p('<code>device_register()</code> 明確分成兩半：<code>device_initialize()</code> 把計數設成 1，<code>device_add()</code> 才讓別人看得到。')
.code({ file: CORE, fn: 'int device_register(struct device *dev)', note: '上面的 kerneldoc 寫著：呼叫過之後，即使回傳錯誤也<b>不要</b>直接 <code>kfree</code>，一律用 <code>put_device()</code>。', focus: { i: 'device_initialize(dev);', a: 'return device_add(dev);' } })
.p('原因是 <code>device_initialize()</code> 之後，引用計數已經生效。<code>device_add()</code> 中途可能已經發出 uevent 或建了 sysfs 檔，別人也許已經拿到引用。')
.p('<code>device_add()</code> 裡真正建立目錄的是 <code>kobject_add()</code>，它走到 <code>kobject_add_internal()</code>：')
.code({ file: KO, fn: 'static int kobject_add_internal(struct kobject *kobj)', from: 'parent = kobject_get(kobj->parent);', to: 'kobj->state_in_sysfs = 1;', focus: {
  get: 'parent = kobject_get(kobj->parent);', join: 'kobj_kset_join(kobj);', dir: 'error = create_dir(kobj);', put: 'kobject_put(parent);' } })
.p('<b>登記期間，子物件持有上層的引用</b>。所以 child 還沒被 <code>device_del()</code> 之前，上層不會先死。建目錄失敗就把引用還回去。<code>create_dir()</code> 除了建目錄，還會建立 <code>ktype</code> 的預設屬性群組。', { cite: [KO, 'error = sysfs_create_groups(kobj, ktype->default_groups);'] })
.p('這個保證<b>到移除為止</b>。<code>kobject_del()</code> 會 put 上層並清掉 <code>kobj-&gt;parent</code>，<code>device_del()</code> 也會 <code>put_device(parent)</code>。之後就算有人握著 child 的引用，上層也可能已經釋放。移除後還要用上層，就自己 <code>get_device(parent)</code>，用完 <code>put_device()</code>。', { cite: [[KO, 'kobj->parent = NULL;', 609], [CORE, 'cleanup_glue_dir(dev, glue_dir);', 3988]] })
.p('<code>device_add()</code> 接下來的順序很講究：建屬性、掛上 bus、送 <code>KOBJ_ADD</code> 事件、建 device link，最後才嘗試配對 driver。')
.p('掛上 bus 之後，別的 thread 就可能掃到這個裝置，但前面的準備還沒做完。看下圖，有人剛好在這時載入 driver 會怎樣：')
.fig({ type: 'timeline', id: 'rdy', title: '別人已經看得到裝置，但還不能 probe', alt: '裝置掛上 bus 之後、開放 probe 之前，另一條 thread 載入的 driver 掃到它，但會被擋下；開放後由 device_add 自己掃到那個 driver',
  width: 390, height: 218, legend: '不按比例。這是 driver 剛好在開放之前掃到裝置的情形。省略中間的建檔步驟。',
  items: { l1: L(16, '建立裝置的人：device_add()'), a1: bar(6, 82, 46, '掛上 bus'), a2: bar(86, 188, 46, '通知、建 link'), a3: bar(192, 282, 46, '開放 probe', 'ok'), a4: bar(286, 384, 46, '掃到 driver', 'ok'),
    l2: L(92, '另一條 thread：載入 driver'), b1: bar(86, 128, 122, '登記'), b2: bar(132, 186, 122, '掃裝置', 'warn'), v: V(190, 84, 110),
    r1: T(200, 122, '看得到，但還沒開放：擋下', { anchor: 'start', tone: 'red' }), r2: L(174, '不會漏掉：driver 已經登記在 bus 上，', { tone: 'ok' }), r3: L(198, '開放之後 device_add() 自己會掃到它。', { tone: 'ok' }) },
  edges: {}, hot: ['a3', 'b2'] })
.p('擋下的方式是檢查 <code>ready_to_probe</code>：還沒設，那次 probe 就回 <code>-EPROBE_DEFER</code>。裝置不會進延後清單（第 5 回），因為 <code>can_match</code> 也還沒設，<code>device_add()</code> 稍後會自己再試。', { cite: ['drivers/base/dd.c', 'if (!dev_ready_to_probe(dev))'] })
.code({ file: CORE, fn: 'int device_add(struct device *dev)', from: 'device_lock(dev);', to: 'bus_probe_device(dev);', focus: { rdy: 'dev_set_ready_to_probe(dev);', probe: 'bus_probe_device(dev);' } })
.conclude('<b>手法：先建好再公開；擋不住公開時間的，用一個旗標擋住使用</b>。',
  { proof: '實驗 <code>tree</code>：<code>readlink /sys/bus/platform/devices/tutor-sup</code> 得到 <code>../../../devices/platform/tutor-sup</code>，bus 目錄裡只是指向真目錄的 symlink。' })

.section('最後一個放手的人負責釋放', {
  goal: '移除裝置時，仍拿著指標的人不會踩到已釋放的記憶體。',
  problem: '移除者不知道誰還拿著指標：可能有人正在走訪清單、有 deferred work、有子裝置。移除者直接 <code>kfree</code> 就是 use-after-free。' })
.p('<code>get_device()</code> 和 <code>put_device()</code> 只是 <code>kobject_get()</code> 和 <code>kobject_put()</code> 的薄包裝。計數歸零時才進 <code>kobject_cleanup()</code>：')
.code({ file: KO, fn: 'static void kobject_cleanup(struct kobject *kobj)', focus: {
  warn: 'if (t && !t->release)', del: '__kobject_del(kobj);', rel: 't->release(kobj);', pp: { has: 'kobject_put(parent);', near: 699 } } })
.p('<code>ktype-&gt;release</code> 由建立物件的人提供。對 device 來說是 <code>device_release()</code>：它先清掉殘留的 devm 資源，再依序找 <code>dev-&gt;release</code>、<code>type</code>、<code>class</code> 的 release。三個都沒有就 <code>WARN</code>。')
.code({ file: CORE, fn: 'static void device_release(struct kobject *kobj)', from: 'devres_release_all(dev);', to: 'kfree(p);', focus: {
  dr: 'devres_release_all(dev);', r1: 'dev->release(dev);', r2: 'dev->type->release(dev);', r3: 'dev->class->dev_release(dev);', w: 'WARN(1, KERN_ERR "Device \'%s\' does not have a release() function, it is broken and must be fixed. See Documentation/core-api/kobject.rst.\\n",' } })
.p('實驗 module <code>life.ko</code> 自己持有一個引用，再呼叫 <code>device_unregister()</code>（即 <code>device_del()</code> 加 <code>put_device()</code>）：')
.p('<pre>ch15 life device_initialize        ref=1 registered=0\nch15 life device_add               ref=1 registered=1\nch15 life get_device               ref=2 registered=1\nch15 life device_unregister        ref=1 registered=0\nch15 life last put_device\nch15 life release runs\nch15 life after last put</pre>')
.p('把這段 log 畫成時間圖。<code>life.ko</code> 一人演兩個角色：建立裝置的人，和多拿一個引用的「你」。看 unregister 那一刻，哪些結束了、哪些還在：')
.fig({ type: 'timeline', id: 'alive', title: '離開系統和釋放記憶體，是兩個時刻', alt: '建立者和你各有一個引用，unregister 時裝置離開系統、建立者放手，計數剩 1，記憶體到你放手才釋放',
  width: 390, height: 264, legend: '不按比例。計數是實驗 life 印出的值，最後的 0 是推得的。這個裝置沒有 bus、class、上層和子裝置，kernel 沒有多拿引用。',
  items: { e1: T(134, 14, 'add'), e2: T(192, 14, 'get'), e3: T(262, 14, 'unregister'), e4: T(346, 14, '你 put'),
    v1: V(134, 124, 196), v2: V(192, 124, 196), v3: V(262, 124, 196), v4: V(346, 124, 196),
    l1: L(44, '系統找得到'), s1: bar(134, 262, 44, '在 /sys 裡', 'accent'),
    l2: L(86, '建立者引用'), c1: bar(92, 262, 86, '拿著'), l3: L(120, '你的引用'), c2: bar(192, 346, 120, '拿著'),
    l4: L(160, '計數'), n1: bar(92, 190, 160, '1'), n2: bar(194, 260, 160, '2'), n3: bar(264, 344, 160, '1', 'warn'), n4: bar(348, 384, 160, '0', 'mute'),
    l5: L(202, '記憶體'), m1: bar(92, 346, 202, '還在，可以安全使用', 'ok'), m2: bar(348, 384, 202, '沒了', 'mute'),
    t: L(244, '計數就是上面「拿著」的條數。變 0 才呼叫 release。') },
  edges: {}, hot: ['n3', 'm1'] })
.p('unregister 之後物件<b>已經不在系統裡，但記憶體還在</b>。<code>release runs</code> 出現在最後一次 <code>put_device()</code> 裡面。這個裝置沒有 bus、class，也沒有上層，kernel 沒有別處拿它的引用，所以 <code>device_add()</code> 之後計數仍是 1；一般裝置可能更高，不能假設數字。')
.aside('<p>開發者常見錯法：</p><ul><li>把 <code>struct device</code> 嵌在自己的結構裡，卻在 remove 直接 <code>kfree</code> 整個結構。正確做法是在 <code>release</code> 裡 <code>kfree</code>。</li><li>寫一個空的 <code>release</code> 讓警告消失。<code>Documentation/core-api/kobject.rst</code> 明確說不要這樣做。</li><li>用 <code>devm_kzalloc</code> 配一塊含有 <code>struct device</code> 或 <code>kref</code> 的記憶體。devm 在 unbind 時釋放，不看引用計數。</li></ul>', { kind: 'warn' })
.aside('<p><code>CONFIG_DEBUG_KOBJECT_RELEASE</code> 會把 <code>kobject_cleanup()</code> 延後數秒執行，讓「以為 put 完就立刻釋放」的 bug 浮出來。B2 沒有開它。</p>', { kind: 'deep' })
.conclude('<b>手法：移除（從清單拿掉）和釋放（還記憶體）分開</b>；釋放由引用計數歸零的那一方觸發。',
  { proof: '上面的 log：<code>device_unregister</code> 後 <code>ref=1</code>，<code>release</code> 到最後一次 <code>put_device</code> 才跑（<code>tools/vm.sh apps/ch15-lab/lab.sh life</code>）。', cite: [KO, 'kref_put(&kobj->kref, kobject_release);'] })

.section('把屬性做成檔案', {
  goal: 'driver 用兩個函式就能把一個值開放給使用者空間讀寫。',
  problem: 'sysfs 檔案在使用者空間是路徑字串，driver 這邊要拿到的是自己的物件指標。中間要有人把檔案、屬性、物件對起來。' })
.p('sysfs 的檔案操作最後走到 <code>ktype-&gt;sysfs_ops</code>。device 的版本把 <code>kobject</code> 轉回 <code>device</code>，把通用的 <code>attribute</code> 轉回 <code>device_attribute</code>，然後呼叫 driver 寫的函式：')
.code({ file: CORE, fn: 'static ssize_t dev_attr_show(struct kobject *kobj', focus: { a: 'struct device_attribute *dev_attr = to_dev_attr(attr);', d: 'struct device *dev = kobj_to_dev(kobj);', call: 'ret = dev_attr->show(dev, dev_attr, buf);' } })
.p('兩次轉換都是 <code>container_of</code>。實驗的 <code>sup.c</code> 只寫了這些：')
.p('<pre>static ssize_t slow_show(struct device *dev, struct device_attribute *attr, char *buf)\n{ ... return sysfs_emit(buf, "%d\\n", magic); }\nstatic DEVICE_ATTR_RO(slow);\n/* ATTRIBUTE_GROUPS(sup) 後掛到 .driver.dev_groups */</pre>')
.p('屬性掛在 <code>driver.dev_groups</code> 上，core 在 bind 成功後建立、unbind 時移除。driver 不用自己呼叫 <code>device_create_file()</code>，也就沒有「忘了移除」或「uevent 送出時檔案還不存在」的問題。', { cite: ['drivers/base/dd.c', 'ret = device_add_groups(dev, drv->dev_groups);'] })
.p('規矩有兩條。輸出用 <code>sysfs_emit()</code>，它知道緩衝區是一頁。一個檔案放一個值。', { cite: ['Documentation/filesystems/sysfs.rst', 'sysfs_emit', 1] })
.conclude('<b>手法：在通用層用 container_of 做型別轉接</b>，子系統的函式拿到的就是自己的型別。',
  { proof: '實驗 <code>tree</code> 在 <code>insmod sup.ko</code> 後，裝置目錄多出 <code>slow</code> 和 <code>driver</code>，<code>cat slow</code> 印 <code>42</code>。' })

.section('讓移除等正在讀的人走完', {
  goal: '移除屬性檔之後，保證沒有任何 CPU 還在執行它的 show 或 store。',
  problem: '引用計數保住了 <code>device</code>。但 <code>show</code> 用的 driver 私有資料會在 remove 後釋放，module 的程式碼也可能卸載。如果有人正在 <code>show</code> 裡面睡覺，移除者不能直接往下走。' })
.p('sysfs 底層是 kernfs。每個檔案節點有一個 <code>active</code> 計數。執行 <code>show</code>/<code>store</code> 期間加一。移除時先停用節點，再<b>等計數排空</b>：')
.code({ file: KF, fn: 'struct kernfs_node *kernfs_get_active(struct kernfs_node *kn)', focus: { inc: 'if (!atomic_inc_unless_negative(&kn->active))', ld: 'rwsem_acquire_read(&kn->dep_map, 0, 1, _RET_IP_);' } })
.code({ file: KF, fn: 'static void kernfs_drain(struct kernfs_node *kn, bool drop_supers)', from: 'up_write(&root->kernfs_rwsem);', to: 'atomic_read(&kn->active) == KN_DEACTIVATED_BIAS);', focus: { wait: 'wait_event(root->deactivate_waitq,' } })
.p('停用的方式是給計數加一個很大的負偏移，之後 <code>atomic_inc_unless_negative</code> 失敗，新的存取拿到錯誤。已經在裡面的人做完後喚醒移除者。')
.p('下圖是「有人正在讀的時候移除」。看 <code>active</code> 那一列怎麼變，移除者又等到什麼時候：')
.fig({ type: 'timeline', id: 'drain', title: '先擋新的，再等舊的走完', alt: '有人在 show 裡面時移除屬性：計數加上很大的負數，新讀者直接失敗，移除者等 show 結束後才繼續執行 remove',
  width: 390, height: 226, legend: '不按比例。「負很多」是 KN_DEACTIVATED_BIAS。省略開檔時短暫的加一。',
  items: { e1: T(150, 14, 'unbind'), e2: T(290, 14, 'show 結束'), v1: V(150, 112, 172), v2: V(290, 112, 172),
    l1: L(46, '正在讀'), a: bar(84, 290, 46, 'show() 執行中', 'accent'),
    l2: L(88, 'active'), n0: bar(62, 82, 88, '0'), n1: bar(84, 148, 88, '1'), n2: bar(152, 288, 88, '負很多 + 1', 'warn'), n3: bar(292, 384, 88, '負很多', 'ok'),
    l3: L(130, '移除者'), r1: bar(150, 206, 130, '擋新的', 'warn'), r2: bar(208, 288, 130, '睡著等'), r3: bar(292, 384, 130, 'remove()', 'ok'),
    l4: L(172, '新讀者'), x: bar(208, 384, 172, '直接失敗', 'red'), t: L(212, '剩下「負很多」，表示裡面沒人了。') },
  edges: {}, hot: ['n2', 'n3'] })
.p('所以 <code>remove()</code> 開始時，已經沒有人在 <code>show()</code> 裡，也不會再有人進去。下面的實驗裡，睡 2 秒的 <code>slow_show</code> 就是圖上第一列。')
.p('實驗 <code>sysfs</code>：<code>slow_show</code> 故意睡 2 秒。讀到一半時 unbind：')
.p('<pre>$ cat .../tutor-sup/slow &amp;  (0.5 秒後) echo tutor-sup &gt; .../tutor-sup/unbind\nch15 sup slow_show begin\nch15 sup slow_show end\nch15 sup remove\nstate cat 讀到：42\ncat: read error: No such device</pre>')
.p('unbind 卡在移除屬性那一步，直到 <code>slow_show end</code>，<code>sup remove</code> 才印出來。<code>cat</code> 拿到第一次的 <code>42</code>，下一次 read 已經沒有裝置。')
.aside('<p>這個等待帶來一條鎖規則：<b>不要拿著某把鎖去移除屬性，而那個屬性的 show/store 也要拿同一把鎖</b>。移除者持鎖等 show 結束，show 等鎖，兩邊卡死。<code>kn-&gt;dep_map</code> 讓 lockdep 把「等排空」當成一把鎖來追蹤，所以開了 <code>CONFIG_PROVE_LOCKING</code> 時可能在真的死結前就回報。未確認：本章沒有寫出這個死結並在 B2 上跑。要確認就讓 <code>remove</code> 持一把 mutex 時呼叫 <code>device_remove_file()</code>，<code>show</code> 裡拿同一把。</p><p>屬性要移除自己時（例如寫入 <code>1</code> 就刪掉裝置的檔案），用 <code>device_remove_file_self()</code>，否則是自己等自己。</p>', { kind: 'warn' })
.conclude('<b>手法：移除介面時分兩步：先擋新的進入，再等舊的離開</b>。',
  { proof: '實驗 <code>sysfs</code> 的順序：<code>slow_show end</code> 在 <code>sup remove</code> 之前（<code>apps/ch15-lab/output-sysfs-b1.txt</code>）。' })

.verify('<p>對照總目標，兩件事都量到了：</p><ul><li><code>life.ko</code>：<code>device_unregister()</code> 後物件仍在（<code>ref=1 registered=0</code>），最後一次 <code>put_device()</code> 才執行 <code>release</code>。</li><li><code>sysfs</code> 情境：移除動作等正在執行的 <code>show</code> 走完。</li></ul><p>重跑：</p><pre>tools/module.sh apps/ch15-lab b1\ntools/vm.sh apps/ch15-lab/lab.sh life\ntools/vm.sh apps/ch15-lab/lab.sh tree\ntools/vm.sh apps/ch15-lab/lab.sh sysfs</pre>')
.next('有了裝置物件的骨架。下一個問題是：板子上的 UART、GPIO 不會自己報到，誰替它們建立物件？下回看 device tree。')
.emit();
