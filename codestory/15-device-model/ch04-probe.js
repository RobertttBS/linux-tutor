'use strict';
const { P, r, series } = require('./common');
const DD = 'drivers/base/dd.c', PF = 'drivers/base/platform.c', CORE = 'drivers/base/core.c';
// 圖的座標小工具：T 文字、B 方塊、S 左欄第 i 步
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const S = (i, label, o) => B(98, 58 + 50 * i, 184, 36, label, o);

P.chapter({ series, n: 4 })
.recall('上回說到，match 成功後兩條路都呼叫 <code>driver_probe_device()</code>。這回看它到「綁好了」之間做了什麼。')

.section('先擋掉不該開始的情況', {
  goal: '只在裝置還活著、沒人佔用、而且初始化完成時才進入 probe。',
  problem: '配對可能從好幾個 thread 同時發生：裝置加入、driver 註冊、deferred 重試、使用者寫 bind。等拿到鎖時，裝置可能已經被拔掉，或已經有 driver。' })
.code({ file: DD, fn: 'static int __driver_probe_device(const struct device_driver *drv, struct device *dev)', title: '__driver_probe_device()（節錄）', skip: [['/*', '*/'], ['if (initcall_debug)', 'ret = really_probe_debug(dev, drv);']], focus: {
  dead: 'if (dev->p->dead || !device_is_registered(dev))', busy: 'if (dev->driver)', ready: 'if (!dev_ready_to_probe(dev))', can: 'dev_set_can_match(dev);',
  par: 'pm_runtime_get_sync(dev->parent);', go: 'ret = really_probe(dev, drv);' } })
.p('這些檢查在裝置鎖下做，所以結果不會過期。<code>dead</code> 由 <code>device_del()</code> 在同一把鎖下設定。<code>ready_to_probe</code> 由 <code>device_add()</code> 設定：在那之前裝置雖然在 bus 清單上，也不能被抓走。')
.p('runtime PM 是系統運作中的省電機制：裝置閒置時進入低功耗，要用時再醒來。進入 probe 前，core 先叫醒父裝置和供應者，probe 期間不讓它們睡。供應者只包含 device link 帶 <code>DL_FLAG_PM_RUNTIME</code> 的那些（link 在第 5 回講）。', { cite: ['drivers/base/power/runtime.c', 'if (device_link_test(link, DL_FLAG_PM_RUNTIME)) {'] })
.p('外層的 <code>driver_probe_device()</code> 維護一個全域 <code>probe_count</code>。<code>wait_for_device_probe()</code> 靠它知道「還有沒有人在 probe」。', { cite: [DD, 'wait_event(probe_waitqueue, atomic_read(&probe_count) == 0);'] })
.fig({ type: 'flow', id: 'chk', title: '進入 really_probe() 前的關卡', nodes: [
  { id: 'c1', label: 'dead?', sub: '-ENODEV', kind: 'note', col: 1, row: 1 }, { id: 'c2', label: '已有 driver?', sub: '-EBUSY', kind: 'note', col: 1, row: 2 },
  { id: 'c3', label: 'ready_to_probe?', sub: '-EPROBE_DEFER', kind: 'note', col: 1, row: 3 }, { id: 'c4', label: 'runtime PM 喚醒', sub: '供應者與 parent', kind: 'code', col: 1, row: 4 }, { id: 'c5', label: 'really_probe', kind: 'code', col: 1, row: 5 } ],
  edges: [ { from: 'c1', to: 'c2', kind: 'pass' }, { from: 'c2', to: 'c3', kind: 'pass' }, { from: 'c3', to: 'c4', kind: 'pass' }, { from: 'c4', to: 'c5', kind: 'call' } ] })
.conclude('<b>手法：拿到鎖後重新驗證所有前提</b>，不相信上鎖前看到的狀態。',
  { proof: '原始碼裡這三項檢查全在 <code>__driver_probe_device()</code>，而它的呼叫者 <code>__driver_attach()</code> 和 <code>__device_attach()</code> 都持有 <code>device_lock</code>。', cite: [DD, 'This function must be called with @dev lock held.  When called for a', 888] })

.section('替 driver 把匯流排的事先做好', {
  goal: 'driver 的 probe 一開始，接腳、DMA 設定和 sysfs 關係都已就緒。',
  problem: '每個 driver 都要切接腳功能、設定 DMA 遮罩、掛 power domain。漏做一項，症狀是「中斷不來」或「DMA 寫到錯的地方」，很難查。這些不該由每個 driver 重寫。' })
.p('<code>really_probe()</code> 開頭先做兩個總開關檢查：暫停 probe 中、供應者還沒好（第 5 回）。然後要求裝置身上<b>沒有任何殘留的 devm 資源</b>：')
.code({ file: DD, fn: 'static int really_probe(struct device *dev, const struct device_driver *drv)', title: 'really_probe()（節錄）', from: 'link_ret = device_links_check_suppliers(dev);', to: 'goto done;', toNear: 690, focus: { sup: 'link_ret = device_links_check_suppliers(dev);', res: 'if (!list_empty(&dev->devres_head)) {', cr: 'dev_crit(dev, "Resources present before probing\\n");' } })
.p('這個檢查會抓到一種真實錯誤：有人在 probe 之外對裝置呼叫 <code>devm_*</code>。那樣的資源永遠不會照預期釋放。')
.code({ file: DD, fn: 'static int really_probe(struct device *dev, const struct device_driver *drv)', title: 'really_probe()（節錄）', from: 're_probe:', to: 'ret = call_driver_probe(dev, drv);', focus: {
  set: { has: 'device_set_driver(dev, drv);', refs: ['s1'] }, pin: { has: 'ret = pinctrl_bind_pins(dev);', refs: ['s2'] }, dma: { has: 'ret = dev->bus->dma_configure(dev);', refs: ['s3'] }, sys: { has: 'ret = driver_sysfs_add(dev);', refs: ['s4'] }, pm: { has: 'ret = dev->pm_domain->activate(dev);', refs: ['s5'] }, call: { has: 'ret = call_driver_probe(dev, drv);', refs: ['s6'] } } })
.fig({ type: 'flow', id: 'steps', title: 'probe 前的準備順序', nodes: [
  { id: 's1', label: 'dev->driver = drv', sub: '佔位', kind: 'mem', col: 1, row: 1 }, { id: 's2', label: 'pinctrl', sub: '接腳功能', kind: 'hw', col: 1, row: 2 }, { id: 's3', label: 'dma_configure', sub: 'DMA / IOMMU', kind: 'code', col: 1, row: 3 },
  { id: 's4', label: 'sysfs 連結', sub: 'driver ↔ device', kind: 'code', col: 1, row: 4 }, { id: 's5', label: 'pm_domain', kind: 'code', col: 1, row: 5 }, { id: 's6', label: '呼叫 probe', kind: 'hook', col: 1, row: 6, badge: 'probe' } ],
  edges: [ { from: 's1', to: 's2', kind: 'pass' }, { from: 's2', to: 's3', kind: 'pass' }, { from: 's3', to: 's4', kind: 'pass' }, { from: 's4', to: 's5', kind: 'pass' }, { from: 's5', to: 's6', kind: 'call' } ] })
.p('<code>dev->driver</code> 在呼叫 probe <b>之前</b>就設好。所以在 probe 裡 <code>dev->driver</code> 非 NULL 不代表 probe 成功。要判斷「綁好了」用 <code>device_is_bound()</code>，它看的是 klist 節點。', { cite: [DD, 'return dev->p && klist_node_attached(&dev->p->knode_driver);'] })
.conclude('<b>手法：把每個 driver 都要做的前置工作收進框架</b>，順序由框架保證。',
  { proof: '量測 <code>ch15-probe-b1</code> 停在 <code>really_probe()</code> 入口。<code>gpio-keys</code> 的 driver 還沒執行，裝置上已經登記了供應者（輸出的 <code>suppliers_empty=0</code>）。其他印出來的裝置都沒有（<code>1</code>）。' })

.section('讓匯流排決定怎麼呼叫 driver', {
  goal: '每種 driver 收到自己匯流排的型別，不是通用的 <code>struct device</code>。',
  problem: 'platform driver 要的是 <code>struct platform_device *</code>。PCI driver 還要拿到匹配到的 ID。由 core 直接呼叫 <code>drv-&gt;probe(dev)</code> 做不到。' })
.p('很多人以為「probe 就是呼叫 driver 的 probe」。實際上 <b>bus 有定義 probe 時，只呼叫 bus 的</b>：')
.code({ file: DD, fn: 'static int call_driver_probe(struct device *dev, const struct device_driver *drv)', focus: { bus: 'if (dev->bus->probe)', busc: 'ret = dev->bus->probe(dev);', drv: 'ret = drv->probe(dev);', df: 'case -EPROBE_DEFER:', enodev: 'case -ENODEV:' } })
.code({ file: PF, fn: 'static int platform_probe(struct device *_dev)', focus: { conv: 'struct platform_device *dev = to_platform_device(_dev);', clk: 'ret = of_clk_set_defaults(_dev->of_node, false);', pd: 'ret = dev_pm_domain_attach(_dev, PD_FLAG_ATTACH_POWER_ON |', call: 'ret = drv->probe(dev);', np: 'if (drv->prevent_deferred_probe && ret == -EPROBE_DEFER) {' } })
.p('<code>driver_register()</code> 還會警告同時填了 <code>bus-&gt;probe</code> 和 <code>drv-&gt;probe</code> 的 driver，因為後者永遠不會被呼叫。', { cite: ['drivers/base/driver.c', 'pr_warn("Driver \'%s\' needs updating - please use "'] })
.p('開機量測印出兩種情況：')
.fig({ type: 'table', id: 'bp', title: '開機時各 bus 有沒有自己的 probe', cols: ['bus', 'bus->probe', 'drv->probe'], rows: [
  { cells: ['platform、amba、virtio、pci', '有', '沒有（driver 函式掛在子類結構裡）'] }, { cells: ['serial-base（<code>ctrl</code>、<code>port</code>）', '沒有', '有'] } ] })
.p('<code>probe</code> 的回傳值分四類。<code>0</code> 成功。<code>-EPROBE_DEFER</code> 稍後重試。<code>-ENODEV</code>、<code>-ENXIO</code> 表示「這顆裝置我不管」，只印 debug 訊息。其他值才印 <code>probe with driver … failed</code>。')
.conclude('<b>手法：通用層呼叫中間層，中間層做型別轉換和共通準備</b>，實作只看自己的型別。',
  { proof: '<code>verify/run.sh ch15-probe-b1</code>：platform、amba、virtio、pci 是 <code>bus-&gt;probe=1 drv-&gt;probe=0</code>，<code>serial-base</code> 相反。' })

.section('任何一步失敗都退回原狀', {
  goal: 'probe 失敗後，裝置跟沒 probe 過一樣。',
  problem: '失敗可能發生在任一步，每一步要退的東西不同。手寫一堆 <code>if</code> 很容易漏。driver 自己拿的資源也要一起退。' })
.p('<code>really_probe()</code> 用傳統的 <code>goto</code> 階梯，標籤順序就是準備步驟的相反順序：')
.code({ file: DD, fn: 'static int really_probe(struct device *dev, const struct device_driver *drv)', title: 'really_probe()（節錄）', from: 'dev_sysfs_state_synced_failed:', to: 'return ret;', focus: { rm: { has: 'device_remove(dev);', near: 764, refs: ['ladder-u1'] }, sys: { has: 'driver_sysfs_remove(dev);', near: 766, refs: ['ladder-u2'] }, dma: { has: 'dev->bus->dma_cleanup(dev);', near: 770, refs: ['ladder-u3'] }, lk: { has: 'device_links_no_driver(dev);', near: 772 }, cl: { has: 'device_unbind_cleanup(dev);', near: 773 } } })
.p('<code>probe</code> 成功後，kernel 還會建 driver 要求的 sysfs 屬性檔，這是第 7 步。把準備和退路並排。看每一步失敗時，箭頭從右邊哪一格進去：')
.fig({ type: 'tree', id: 'ladder', title: '做到哪一步失敗，就從那一步往回退', alt: '左邊七個步驟由上往下做，右邊四個還原動作由下往上做，第 2 到第 7 步失敗時各接到對應的還原動作',
  width: 390, height: 386, legend: '向右的箭頭是「這一步失敗」，粗的是 probe 失敗走的路。省略通知、device link 與電源管理。',
  items: { h1: T(98, 16, '做：由上往下'), h2: T(312, 16, '退：由下往上'),
    s1: S(0, '1 設 dev->driver'), s2: S(1, '2 切接腳'), s3: S(2, '3 設定 DMA'), s4: S(3, '4 建 sysfs 連結'), s5: S(4, '5 開電源域'), s6: S(5, '6 呼叫 probe', { tone: 'accent' }), s7: S(6, '7 建 driver 屬性檔'),
    u1: B(312, 358, 148, 44, '叫 remove()', { sub: 'probe 已成功，要收尾' }), u2: B(312, 283, 148, 44, '拆 sysfs 連結'), u3: B(312, 208, 148, 44, '清 DMA 設定'), u4: B(312, 133, 148, 52, '還 devm', { sub: 'driver = NULL', tone: 'ok' }) },
  edges: { f7: { from: 's7', to: 'u1' }, f6: { from: 's6', to: 'u2' }, f5: { from: 's5', to: 'u2' }, f4: { from: 's4', to: 'u3' }, f3: { from: 's3', to: 'u4' }, f2: { from: 's2', to: 'u4' }, g1: { from: 'u1', to: 'u2' }, g2: { from: 'u2', to: 'u3' }, g3: { from: 'u3', to: 'u4' } }, hot: ['f6', 'g2', 'g3'] })
.p('不管從哪一格進去，都會一路退到最上面。第 1 步只是設指標，不會失敗。<code>probe</code> 自己失敗時<b>不會</b>叫 <code>remove()</code>。建屬性檔失敗時才會叫，因為那時 <code>probe</code> 已經成功。')
.p('最後一步 <code>device_unbind_cleanup()</code> 釋放 driver 拿的東西，並清掉 <code>dev-&gt;driver</code> 和 <code>driver_data</code>：')
.code({ file: DD, fn: 'static void device_unbind_cleanup(struct device *dev)', focus: { dr: { has: 'devres_release_all(dev);', refs: ['ladder-u4'] }, drv: 'device_set_driver(dev, NULL);', data: 'dev_set_drvdata(dev, NULL);' } })
.p('實驗 <code>fail</code> 讓消費者在拿到第 2 個資源後回傳 <code>-EINVAL</code>。driver 沒寫任何清除程式：')
.p('<pre>ch15 con probe enter\nch15 con got step 1\nch15 con sees supplier magic=42\nch15 con got step 2\nch15 con fail after step 2\ntutor-con tutor-con: probe with driver tutor-con failed with error -22\nch15 con release step 2\nch15 con release step 1</pre>')
.aside('<p>錯誤訊息印在釋放<b>之前</b>，因為 <code>call_driver_probe()</code> 先回傳，才走到 <code>probe_failed</code> 標籤。看 dmesg 時不要以為釋放已經做完。</p>', { kind: 'note' })
.conclude('<b>手法：失敗路徑和解除路徑共用同一個清理函式</b>。',
  { proof: '實驗 <code>fail</code>（<code>apps/ch15-lab/output-fail-b1.txt</code>）：釋放順序是 2、1；之後 sysfs 的 <code>driver</code> 連結不存在。' })

.section('成功後通知依賴它的人', {
  goal: 'bind 完成時，等著這個裝置的消費者會被重試。',
  problem: '有些裝置剛才回了 <code>-EPROBE_DEFER</code>，因為它們的供應者就是這一個。如果沒人叫它們，它們永遠不會動。' })
.code({ file: DD, fn: 'static void driver_bound(struct device *dev)', focus: { kl: 'klist_add_tail(&dev->p->knode_driver, &dev->driver->p->klist_devices);', lk: 'device_links_driver_bound(dev);', del: 'driver_deferred_probe_del(dev);', trig: 'driver_deferred_probe_trigger();', ue: 'kobject_uevent(&dev->kobj, KOBJ_BIND);' } })
.p('順序是：掛進 driver 的裝置清單（從此 <code>device_is_bound()</code> 為真）、更新 device link 狀態、把自己移出 deferred 清單、叫所有 deferred 裝置重試、送 <code>KOBJ_BIND</code>。')
.p('<code>driver_bound</code> 在 <code>really_probe()</code> 的最後，而 <code>device_add_groups(dev, drv-&gt;dev_groups)</code> 在它之前。所以使用者空間收到 <code>bind</code> 事件時，driver 的屬性檔已經存在。')
.conclude('<b>手法：狀態改變的那一方負責叫醒等待者</b>。',
  { proof: '實驗 <code>order</code>：<code>ch15 sup probe</code> 之後立刻出現 <code>ch15 con probe enter</code>，沒有任何人手動重試。' })

.section('移除時先拆消費者再拆自己', {
  goal: '解除綁定時，用 device link 登記過相依的消費者先停下來，你才拆硬體。',
  problem: '供應者被拔掉時，消費者還在用它（例如用它的 GPIO 或時鐘）。直接拆會讓消費者存取到沒有的東西。' })
.code({ file: DD, fn: 'static void __device_release_driver(struct device *dev, struct device *parent)', title: '__device_release_driver()（節錄）', from: 'while (device_links_busy(dev)) {', to: 'device_links_driver_cleanup(dev);', skip: [['if (dev->driver != drv) {', 'return;']], focus: {
  busy: 'while (device_links_busy(dev)) {', unb: 'device_links_unbind_consumers(dev);', sys: 'driver_sysfs_remove(dev);', rm: 'device_remove(dev);', cl: 'device_unbind_cleanup(dev);' } })
.p('<b>不是所有依賴你的裝置都會被解除</b>。<code>device_links_unbind_consumers()</code> 只處理 device link，而且要兩個條件：link 受管理（<code>DL_FLAG_MANAGED</code>），且不是 <code>SYNC_STATE_ONLY</code>。其餘跳過。', { cite: [CORE, 'if (!device_link_test(link, DL_FLAG_MANAGED) ||', 1660] })
.p('反例：<code>gpio-keys</code> 用 <code>pl061</code> 的 GPIO。實測 unbind <code>pl061</code> 後，<code>gpio-keys</code> 仍然 bound（<code>apps/ch15-lab/output-proxy-b1.txt</code>）。它們之間原本只有 <code>fw_devlink</code> 的代理 link，<code>gpio-keys</code> 綁好後就刪了（第 5 回）。要讓消費者連帶解除，driver 呼叫 <code>device_link_add(consumer, supplier, flags)</code>，不要帶 <code>DL_FLAG_STATELESS</code>。', { cite: [CORE, 'if (!(flags & DL_FLAG_STATELESS))', 826] })
.p('拆消費者要先放掉自己的鎖，因為消費者的解除會拿別的裝置鎖。重新上鎖後要檢查 <code>dev-&gt;driver</code> 是否已經被別的 thread 換掉。')
.p('以 <code>tutor-sup</code>（供應者）和 <code>tutor-con</code>（消費者）為例。看兩把鎖各在什麼時候被拿著，以及誰先被拆。link 的狀態第 5 回才細講，這裡只看它是不是 active：')
.fig({ type: 'anim', id: 'unb', title: '拆供應者之前，先把消費者拆掉', alt: '解除 sup 時先放開 sup 的鎖，把消費者 con 解除並倒著還三項資源，再拿回鎖、重新檢查，才拆 sup',
  width: 390, height: 262, legend: '依實驗 order，con 有三筆 devm。灰色是已經還掉或已經解除。程式碼只列拆 sup 的這一層（註解是教材加的），省略電源管理、sysfs、DMA 和通知。',
  code: { cite: 'drivers/base/dd.c', lines: ['drv = dev->driver; // dev 是 sup', 'while (device_links_busy(dev)) {', '   __device_driver_unlock(dev, parent);', '   device_links_unbind_consumers(dev);', '   __device_driver_lock(dev, parent);', '   if (dev->driver != drv) {', '       return;', '   }', '}', 'device_remove(dev);', 'device_unbind_cleanup(dev);', 'device_links_driver_cleanup(dev);'], src: ['drv = dev->driver;', null, null, null, null, null, null, null, null, null, null, null] },
  items: { st: T(195, 20, 'link：active'), con: B(84, 88, 150, 60, 'con（消費者）', { sub: '已綁 driver', tone: 'ok' }), sup: B(306, 88, 150, 60, 'sup（供應者）', { sub: '已綁 driver', tone: 'ok' }),
    lc: T(84, 140, '鎖：開'), ls: T(306, 140, '鎖：解除者拿著', { tone: 'warn' }), h: T(84, 184, 'con 的 devm'), r1: B(38, 222, 40, 36, '1'), r2: B(84, 222, 40, 36, '2'), r3: B(130, 222, 40, 36, '3') },
  edges: { ln: { from: 'con', to: 'sup', label: '依賴' } },
  steps: [
    { say: '解除者拿著 sup 的鎖，要拆 sup。link 是 active：con 還在用它，不能直接拆。', line: 1, set: {}, hot: ['ln', 'st'] },
    { say: '先放開 sup 的鎖。等一下要拿 con 的鎖，拿著一把去等另一把，可能互相卡住。', line: 2, set: { ls: { label: '鎖：開', tone: 'plain' } }, hot: ['ls'] },
    { say: '把 link 標成「供應者解除中」。con 等一下被解除後，就不能馬上再綁回來。', line: 3, set: { st: { label: 'link：supplier unbind', tone: 'red' } }, hot: ['st'] },
    { say: '同一個函式接著解除 con：拿 con 的鎖，呼叫 con 的 remove()。sup 還沒拆，con 收尾時仍可以用它。', line: 3, set: { lc: { label: '鎖：解除者拿著', tone: 'warn' }, con: { sub: 'remove()', tone: 'warn' } }, hot: ['con', 'lc'] },
    { say: '還在同一個函式裡：con 的 devm 倒著還，3、2、1。con 拆完，放開它的鎖。', line: 3, set: { lc: { label: '鎖：開', tone: 'plain' }, con: { sub: '沒有 driver', tone: 'mute' }, r1: { tone: 'mute' }, r2: { tone: 'mute' }, r3: { tone: 'mute' } }, hot: ['r1', 'r2', 'r3', 'con', 'lc'] },
    { say: '拿回 sup 的鎖。放開的期間可能有別人拆過 sup，所以下一行要再看一次 driver，換了就返回。', line: 4, set: { ls: { label: '鎖：解除者拿著', tone: 'warn' } }, hot: ['ls'] },
    { say: 'driver 沒換，也沒有人在用 sup 了。現在才呼叫 sup 的 remove()。', line: 9, set: { sup: { sub: 'remove()', tone: 'warn' } }, hot: ['sup'] },
    { say: 'sup 的 driver 也清掉後，link 回到 dormant：兩邊都沒有 driver。link 還在，下次綁定照樣有用。', line: 11, set: { sup: { sub: '沒有 driver', tone: 'mute' }, st: { label: 'link：dormant', tone: 'plain' } }, hot: ['st', 'sup'] } ] })
.p('第 6 步之後，迴圈會再問一次 <code>device_links_busy()</code>，沒有人在用了才往下走。下面實驗 <code>order</code> 的輸出，就是第 4、5、7 步依序印出來的。')
.p('<code>device_remove()</code> 先移除 sysfs 屬性（會等正在執行的 show），再呼叫 <code>bus-&gt;remove</code>，沒有才呼叫 <code>drv-&gt;remove</code>。之後 <code>device_unbind_cleanup()</code> 倒序釋放 devm。platform driver 的 <code>remove</code> 回傳型別是 <code>void</code>：<b>移除不能失敗</b>。', { cite: [['drivers/base/dd.c', 'device_remove_groups(dev, dev->driver->dev_groups);'], ['include/linux/platform_device.h', 'void (*remove)(struct platform_device *);']] })
.p('實驗 <code>order</code> 只對供應者下 unbind：')
.p('<pre>$ echo tutor-sup &gt; .../tutor-sup/unbind\nch15 con remove\nch15 con release step 3\nch15 con release step 2\nch15 con release step 1\nch15 sup remove</pre>')
.aside('<p>關機不走 <code>remove</code>。<code>device_shutdown()</code> 呼叫的是 <code>shutdown</code>，不解除綁定，也不執行 devm 釋放。關機時要停硬體的 driver，得另外提供 <code>shutdown</code>。</p>', { kind: 'note' })
.conclude('<b>手法：依受管理的 device link 反向拆除，且移除路徑不回傳錯誤</b>。',
  { proof: '上面的 log：消費者的 <code>remove</code> 和三項釋放都在 <code>ch15 sup remove</code> 之前（<code>apps/ch15-lab/output-order-b1.txt</code>）。' })

.verify('<p>總目標是「失敗回到原狀」。實驗 <code>fail</code> 之後裝置沒有 <code>driver</code>、devm 清空、可以再試。重跑：</p><pre>tools/module.sh apps/ch15-lab b1\ntools/vm.sh apps/ch15-lab/lab.sh fail\ntools/vm.sh apps/ch15-lab/lab.sh order\nverify/run.sh ch15-devres-b1</pre>')
.next('上面一直出現 <code>-EPROBE_DEFER</code> 和「供應者」。下回看相依關係從哪來、誰負責重試。')
.emit();
