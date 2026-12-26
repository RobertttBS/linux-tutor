'use strict';
const { P, r, series } = require('./common');
const OFP = 'drivers/of/platform.c', OFD = 'drivers/of/device.c';

P.chapter({ series, n: 2 })
.recall('上回說到，每個裝置物件都嵌著一個 <code>kobject</code>，它負責引用計數和 sysfs 目錄。但物件要先有人建。這回看開機時誰建了它們。')

.section('讓 kernel 拿到一份硬體清單', {
  goal: '開機一開始，kernel 手上有一棵描述板子上硬體的樹。',
  problem: 'PCI 和 USB 可以掃描匯流排，問裝置「你是誰」。SoC 上接在記憶體匯流排的 UART、GPIO 做不到。它在哪個位址、用哪條中斷線，只能由外部告訴 kernel。把這些寫死在 C 裡，換一塊板子就要改 kernel。' })
.p('arm64 的解法是 <b>device tree</b>：一份跟 kernel 分開的硬體描述，開機時由韌體交給 kernel（這裡是 QEMU 產生的）。用 <code>dtc</code> 把 <code>virt</code> 板的描述反編譯，PL061 GPIO 和接在它上面的按鍵長這樣：')
.p('<pre>apb-pclk {\n    phandle = &lt;0x8000&gt;;\n    compatible = "fixed-clock";  ...\n};\npl061@9030000 {\n    phandle = &lt;0x8005&gt;;\n    compatible = "arm,pl061", "arm,primecell";\n    reg = &lt;0x00 0x9030000 0x00 0x1000&gt;;\n    interrupts = &lt;0x00 0x07 0x04&gt;;\n    clocks = &lt;0x8000&gt;;\n    gpio-controller;\n};\ngpio-keys {\n    compatible = "gpio-keys";\n    poweroff { gpios = &lt;0x8005 0x03 0x00&gt;; linux,code = &lt;0x74&gt;; };\n};</pre>')
.p('節點名是位置，屬性是事實。<code>compatible</code> 是一串型號字串，從最特定排到最通用，用來找 driver。<code>reg</code> 是位址範圍。<code>phandle</code> 是節點的編號，<code>gpios = &lt;0x8005 …&gt;</code> 就是「我用編號 0x8005 那個節點的第 3 支腳」。kernel 後面會用這種指向推斷相依關係。')
.p('開機早期，arm64 的 <code>setup_arch()</code> 把這份二進位資料展開成 <code>struct device_node</code> 組成的樹：')
.code({ file: 'include/linux/of.h', fn: 'struct device_node {', focus: { n: 'const char *name;', ph: 'phandle phandle;', pr: { has: 'struct	property *properties;', refs: ['dt-gp'] }, tree: 'struct	device_node *parent;' } })
.p('看兩種箭頭的方向：實線照樹的上下層，虛線照屬性裡的編號。')
.fig({ type: 'tree', id: 'dt', title: '樹說位置，屬性說誰需要誰', alt: '根節點下有時鐘、GPIO 控制器和按鍵三個節點，按鍵的子節點 poweroff 用 gpios 指向 GPIO 控制器，GPIO 控制器用 clocks 指向時鐘',
  width: 390, height: 256, legend: '實線是上下層。虛線箭頭從需要的一方指向被需要的一方，寫在屬性裡（phandle）。除了根，只畫四個節點。',
  items: { root: { shape: 'box', x: 196, y: 26, w: 80, h: 36, label: '/' },
    ck: { shape: 'box', x: 48, y: 116, w: 88, h: 48, label: 'apb-pclk', sub: '時鐘' }, pl: { shape: 'box', x: 200, y: 116, w: 84, h: 48, label: 'pl061', sub: 'GPIO', tone: 'accent' }, keys: { shape: 'box', x: 338, y: 116, w: 96, h: 48, label: 'gpio-keys', sub: '按鍵' },
    pw: { shape: 'box', x: 338, y: 226, w: 96, h: 48, label: 'poweroff', sub: '電源鍵' } },
  edges: { r1: { from: 'root', to: 'ck' }, r2: { from: 'root', to: 'pl' }, r3: { from: 'root', to: 'keys' }, r4: { from: 'keys', to: 'pw' }, cl: { from: 'pl', to: 'ck', label: 'clocks', dashed: true }, gp: { from: 'pw', to: 'pl', label: 'gpios', dashed: true } }, hot: ['cl', 'gp'] })
.p('每個節點都帶著一串屬性（名字 → 位元組），虛線就寫在裡面。第 5 回會看到，kernel 讀這種屬性來推斷誰依賴誰。')
.p('這棵樹<b>只是資料</b>。此時還沒有任何 <code>struct device</code>，也沒有 driver 被呼叫。', { cite: ['arch/arm64/kernel/setup.c', 'unflatten_device_tree();'] })
.conclude('<b>手法：把「板子長怎樣」從程式碼移到資料</b>。同一個 kernel 映像能跑在不同板子上。',
  { proof: '用 <code>qemu-system-aarch64 -M virt,dumpdtb=v.dtb</code> 匯出再 <code>dtc -I dtb -O dts</code>，能讀到上面的節點。', cite: ['include/linux/of.h', 'struct device_node {'] })

.section('決定哪些節點要變成裝置', {
  goal: '只替「接在簡單匯流排上、有型號字串」的節點建立裝置。',
  problem: '樹裡有很多節點不是獨立裝置：<code>memory</code>、<code>chosen</code>、<code>aliases</code>。有些子節點屬於它的父裝置，例如按鍵的 <code>poweroff</code>，或 I2C 控制器下的感測器。全部建成裝置是錯的。' })
.p('建立動作是一個 <code>arch_initcall_sync</code> 等級的 initcall。順序是固定的：保留記憶體、<code>/firmware</code>、<code>simple-framebuffer</code>，最後才是整棵樹的其他部分。')
.code({ file: OFP, fn: 'static int __init of_platform_default_populate_init(void)', title: 'of_platform_default_populate_init()（節錄）', from: 'node = of_find_node_by_path("/firmware");', to: 'of_platform_default_populate(NULL, NULL, NULL);', toNear: 600, skip: [['node = of_get_compatible_child(of_chosen, "simple-framebuffer");', 'of_node_put(node);', 577, 591]], focus: { all: 'of_platform_default_populate(NULL, NULL, NULL);' } })
.p('<code>of_platform_default_populate()</code> 帶一張「這些是簡單匯流排」的表。只有匹配這張表的節點，它的子節點才會被繼續走訪：')
.code({ file: OFP, fn: 'int of_platform_default_populate(struct device_node *root', from: 'static const struct of_device_id match_table[] = {', to: 'return of_platform_populate(root, match_table, lookup, parent);', focus: { sb: '{ .compatible = "simple-bus", },', mfd: '{ .compatible = "simple-mfd", },' } })
.p('真正的遞迴在 <code>of_platform_bus_create()</code>。看它在幾個地方提早回傳：')
.code({ file: OFP, fn: 'static int of_platform_bus_create(', title: 'of_platform_bus_create()（節錄）', from: 'if (strict && (!of_property_present(bus, "compatible"))) {', to: 'of_node_set_flag(bus, OF_POPULATED_BUS);', skip: [['auxdata = of_dev_lookup(lookup, bus);', 'platform_data = auxdata->platform_data;']], focus: {
  c: { has: 'if (strict && (!of_property_present(bus, "compatible"))) {', refs: ['fate-mem'], near: 339 }, sk: 'if (unlikely(of_match_node(of_skipped_node_table, bus))) {', done: 'if (of_node_check_flag(bus, OF_POPULATED_BUS)) {',
  amba: { has: 'of_amba_device_create(bus, bus_id, platform_data, parent);', refs: ['fate-pl'] }, pdev: { has: 'dev = of_platform_device_create_pdata(bus, bus_id, platform_data, parent);', refs: ['fate-keys'] }, rec: { has: 'if (!dev || !of_match_node(matches, bus))', refs: ['fate-bus'] } } })
.p('PL011、PL061、PL031 的 <code>compatible</code> 含 <code>arm,primecell</code>，所以建的是 <b>amba</b> 裝置，掛在 amba bus 上，不是 platform device。')
.p('把四個真實的節點代進去。每個節點先問有沒有 <code>compatible</code>，再問是不是簡單匯流排。看各自建了什麼、有沒有往下走：')
.fig({ type: 'tree', id: 'fate', title: '走到的節點都問同樣的問題，結果各不相同', alt: 'memory 沒有 compatible 不建裝置，pl061 建 amba 裝置，gpio-keys 建 platform 裝置但不往下走，platform-bus 建裝置並往下走',
  width: 390, height: 350, legend: '灰色是 kernel 在這一輪不建裝置的節點。虛線箭頭表示沒有往下走。',
  items: { root: { shape: 'box', x: 195, y: 20, w: 80, h: 34, label: '/' },
    mem: { shape: 'box', x: 42, y: 126, w: 76, h: 46, label: 'memory', sub: '沒有型號', tone: 'mute' }, pl: { shape: 'box', x: 124, y: 126, w: 80, h: 46, label: 'pl061', sub: 'primecell', tone: 'accent' }, keys: { shape: 'box', x: 216, y: 126, w: 92, h: 46, label: 'gpio-keys', sub: '有型號', tone: 'ok' }, bus: { shape: 'box', x: 326, y: 126, w: 120, h: 46, label: 'platform-bus', sub: 'simple-bus', tone: 'ok' },
    a1: { shape: 'text', x: 42, y: 164, label: '不建', size: 14 }, a2: { shape: 'text', x: 124, y: 164, label: 'amba 裝置', size: 14 }, a3: { shape: 'text', x: 216, y: 164, label: '建裝置', size: 14 }, a4: { shape: 'text', x: 326, y: 164, label: '建裝置', size: 14 },
    b2: { shape: 'text', x: 124, y: 186, label: '不往下走', size: 14 }, b3: { shape: 'text', x: 216, y: 186, label: '不往下走', size: 14 }, b4: { shape: 'text', x: 326, y: 186, label: '往下走', size: 14 },
    pw: { shape: 'box', x: 216, y: 256, w: 96, h: 52, label: 'poweroff', sub: '留給 driver', tone: 'mute' }, kid: { shape: 'box', x: 326, y: 256, w: 104, h: 52, label: '子節點', sub: '再問一次' },
    t1: { shape: 'text', x: 6, y: 308, label: 'poweroff 不是獨立裝置，', size: 14, anchor: 'start' }, t2: { shape: 'text', x: 6, y: 332, label: '只是 gpio-keys 的 driver 要讀的設定。', size: 14, anchor: 'start' } },
  edges: { r1: { from: 'root', to: 'mem' }, r2: { from: 'root', to: 'pl' }, r3: { from: 'root', to: 'keys' }, r4: { from: 'root', to: 'bus' }, k1: { from: 'b3', to: 'pw', dashed: true }, k2: { from: 'b4', to: 'kid' } }, hot: ['k2'] })
.p('所以有型號才建裝置，是簡單匯流排才往下走。圖裡 <code>platform-bus</code> 的「子節點」是示意，<code>virt</code> 的這個節點預設沒有子節點。沒畫的提早回傳還有三種：表列要略過的型號、已經展開過的匯流排、裝置沒建成。')
.p('子節點沒被展開，不代表沒有裝置。I2C 和 SPI 的子裝置由<b>控制器的 driver</b> 在註冊 adapter 或 controller 時建立。<code>gpio-keys</code> 不是簡單匯流排，所以 core 不會替它的 <code>poweroff</code> 子節點建裝置，那只是 <code>gpio-keys</code> driver 讀的設定。', { cite: [['drivers/i2c/i2c-core-base.c', 'of_i2c_register_devices(adap);'], ['drivers/spi/spi.c', 'of_register_spi_devices(ctlr);']] })
.conclude('<b>手法：列舉責任分層</b>。core 只列舉它能安全理解的節點，其餘交給擁有那條匯流排的 driver。',
  { proof: 'GDB 在 <code>of_platform_device_create_pdata</code> 設斷點：第一輪看到 42 個節點（32 個 <code>virtio_mmio</code> 加 10 個其他）。PL011 等三個不在其中。', cite: [OFP, 'if (of_device_is_compatible(bus, "arm,primecell")) {'] })

.section('把節點轉成裝置物件', {
  goal: '節點的位址、名字和指向節點的指標，都搬進一個 <code>platform_device</code>。',
  problem: 'driver 只想用 <code>platform_get_resource()</code> 拿位址、用 <code>platform_get_irq()</code> 拿中斷號，不想自己解析 device tree。而且同一種 driver 有時由 device tree 建裝置，有時由 ACPI 建。建立裝置的人要先把資料轉成統一格式。' })
.code({ file: OFP, fn: 'static struct platform_device *of_platform_device_create_pdata(', from: 'if (!of_device_is_available(np) ||', to: 'return dev;', toNear: 186, focus: {
  av: 'if (!of_device_is_available(np) ||', flag: 'of_node_test_and_set_flag(np, OF_POPULATED))', alloc: { has: 'dev = of_device_alloc(np, bus_id, parent);', refs: ['conv-res', 'conv-of'] }, bus: 'dev->dev.bus = &platform_bus_type;', add: 'if (of_device_add(dev) != 0) {' } })
.p('<code>status = "disabled"</code> 的節點在第一行就被擋掉。')
.code({ file: OFP, fn: 'struct platform_device *of_device_alloc(struct device_node *np', from: 'num_reg = of_address_count(np);', to: 'return dev;', focus: {
  cnt: 'num_reg = of_address_count(np);', res: { has: 'rc = of_address_to_resource(np, i, res);', refs: ['conv-res'] }, node: { has: 'platform_device_set_of_node(dev, np);', refs: ['conv-of'] }, name: { has: 'of_device_make_bus_id(&dev->dev);', refs: ['conv-name'] } } })
.p('<code>reg</code> 被轉成 <code>struct resource</code> 陣列，位址已經經過父節點 <code>ranges</code> 換算成 CPU 看得到的實體位址。名字由節點位址組成：')
.code({ file: OFD, fn: 'void of_device_make_bus_id(struct device *dev)', title: 'of_device_make_bus_id()（節錄）', from: 'while (node->parent) {', to: 'node = node->parent;', focus: { tr: 'if (reg && (addr = of_translate_address(node, reg)) != OF_BAD_ADDR) {', fmt: { has: 'dev_set_name(dev, dev_name(dev) ? "%llx.%pOFn:%s" : "%llx.%pOFn",', refs: ['conv-name'] } } })
.p('所以 <code>virtio_mmio@a000000</code> 的裝置名是 <code>a000000.virtio_mmio</code>。沒有 <code>reg</code> 的節點用節點名；不在根下時會一路加上父節點名，直到遇到能換算位址的祖先或根。所以 <code>gpio-keys</code> 的裝置名就是 <code>gpio-keys</code>。')
.p('把節點和裝置並排，看哪幾項在建立時就換好，哪幾項還留在節點：')
.fig({ type: 'tree', id: 'conv', title: '位址和名字先換好，其餘留在節點，要用再查', alt: 'reg 轉成 resource，節點名和位址組成裝置名，compatible 和 interrupts 留在節點，裝置用 of_node 指回去查',
  width: 390, height: 326, legend: '以 virtio_mmio@a000000 為例，只畫四項。of_node 指向整個節點，虛線畫到要用時才查的兩項。',
  items: { f1: { shape: 'box', x: 88, y: 172, w: 168, h: 288 }, f2: { shape: 'box', x: 302, y: 172, w: 168, h: 288 }, h1: { shape: 'text', x: 88, y: 14, label: '節點（描述）', size: 14 }, h2: { shape: 'text', x: 302, y: 14, label: 'platform_device', size: 14 },
    nn: { shape: 'box', x: 88, y: 62, w: 148, h: 48, label: 'virtio_mmio', sub: '節點名' }, reg: { shape: 'box', x: 88, y: 132, w: 148, h: 48, label: 'reg', sub: '0xa000000 起' }, cp: { shape: 'box', x: 88, y: 214, w: 148, h: 48, label: 'compatible', sub: '找 driver 時查' }, irq: { shape: 'box', x: 88, y: 284, w: 148, h: 48, label: 'interrupts', sub: 'driver 要時才查' },
    name: { shape: 'box', x: 302, y: 62, w: 156, h: 48, label: '裝置名', sub: 'a000000.virtio_mmio', tone: 'ok' }, res: { shape: 'box', x: 302, y: 132, w: 148, h: 48, label: 'resource[]', sub: 'CPU 看到的位址', tone: 'ok' }, of: { shape: 'box', x: 302, y: 249, w: 148, h: 48, label: 'of_node', sub: '指回節點', tone: 'accent' } },
  edges: { a: { from: 'nn', to: 'name' }, b: { from: 'reg', to: 'res' }, b2: { from: 'reg', to: 'name' }, c: { from: 'of', to: 'cp', dashed: true }, d: { from: 'of', to: 'irq', dashed: true } }, hot: ['c', 'd'] })
.p('位址和名字已經在裝置裡。型號和中斷要用時，才順著 <code>of_node</code> 回節點查。')
.p('<code>of_device_add()</code> 最後呼叫 <code>device_add()</code>，就回到上一回的流程。')
.aside('<p>中斷號不在建立時算。<code>platform_get_irq()</code> 在 driver 呼叫時才從 <code>of_node</code> 轉換，所以中斷控制器還沒好時可以回 <code>-EPROBE_DEFER</code>（第 5 回）。</p>', { kind: 'deep' })
.conclude('<b>手法：邊界上一次把外部格式轉成 kernel 物件</b>，下游只看統一的 <code>resource</code> 和 <code>of_node</code>。',
  { proof: '量測 <code>ch15-probe-b1</code> 中 virtio 裝置名依序是 <code>a000000.virtio_mmio</code> 到 <code>a003e00.virtio_mmio</code>。', cite: [OFD, 'void of_device_make_bus_id(struct device *dev)'] })

.section('讓同一個節點只建一次裝置', {
  goal: '多條路徑都走訪同一棵樹時，不會建出兩個裝置。',
  problem: '走訪樹的不只開機 initcall。某些 driver 也會呼叫 <code>of_platform_populate()</code> 展開子節點。module 重載、overlay 更新也可能重走。需要一個記號。' })
.p('<code>device_node._flags</code> 裡有兩個記號。<code>OF_POPULATED</code> 表示這個節點不用再建裝置：通常是已經建過，也可能是開機早期就初始化好的中斷控制器或時鐘。<code>OF_POPULATED_BUS</code> 表示子節點已經展開過。')
.p('前面程式的 <code>of_node_test_and_set_flag(np, OF_POPULATED)</code> 一步完成「檢查加設定」。建立失敗要清掉記號，之後才能重試：')
.code({ file: OFP, fn: 'static struct platform_device *of_platform_device_create_pdata(', from: 'err_clear_flag:', to: 'return NULL;', toNear: 190, focus: { clr: 'of_node_clear_flag(np, OF_POPULATED);' } })
.p('這個記號在 <code>virt</code> 上真的派上用場。GDB 看到進過建立函式的節點，除了 <code>platform-bus@c000000</code> 以外都<b>進了兩次</b>。第二次的呼叫端是 flash 的分割區解析：')
.p('<pre>#1  of_platform_bus_create\n#2  of_platform_populate\n#3  mtd_part_of_parse\n#4  parse_mtd_partitions ...\n#6  physmap_flash_probe</pre>')
.p('flash 節點沒有 <code>partitions</code> 子節點，<code>of_get_child_by_name()</code> 回 <code>NULL</code>。<code>of_platform_populate(NULL, …)</code> 把 <code>NULL</code> 當根節點，於是整棵樹又走一次。<code>OF_POPULATED</code> 讓第二次全部直接回傳。', { cite: [['drivers/mtd/mtdpart.c', 'np = of_get_child_by_name(np, "partitions");'], [OFP, 'root = root ? of_node_get(root) : of_find_node_by_path("/");', 450]] })
.aside('<p>這條路徑是上面引用的兩處程式碼加 GDB backtrace 推出來的行為。<code>NULL</code> 傳入是否是刻意的，原始碼沒有註解，未確認。要確認可查 <code>drivers/mtd/mtdpart.c</code> 的 git 歷史。</p>', { kind: 'deep' })
.conclude('<b>手法：讓「建立」可重入，用節點上的旗標做冪等判斷</b>，失敗時把旗標還回去。',
  { proof: 'GDB 計到 83 次呼叫：第一輪 42 次，第二輪 41 次（<code>platform-bus</code> 因 <code>OF_POPULATED_BUS</code> 在更早處回傳）。', cite: [OFP, 'of_node_test_and_set_flag(np, OF_POPULATED))'] })

.section('替實驗板加兩個假裝置', {
  goal: '不改 kernel、不改板子，就能讓 <code>virt</code> 多出一對有相依關係的裝置。',
  problem: '後面幾回要觀察「誰依賴誰」。真實的 GPIO 和按鍵在開機時一下就跑完了，沒辦法停下來看。需要自己能控制載入時機的裝置。' })
.p('把 <code>virt</code> 的 device tree 匯出成文字，接上這一段再編回去，開機時用 <code>-dtb</code> 指定（<code>apps/ch15-lab/mkdtb.sh</code>）：')
.p('<pre>/ {\n    tutor_sup: tutor-sup {\n        compatible = "tutor,sup";\n        #reset-cells = &lt;0&gt;;\n    };\n    tutor-con {\n        compatible = "tutor,con";\n        resets = &lt;&amp;tutor_sup&gt;;\n    };\n};</pre>')
.p('兩個節點直接在根下、有 <code>compatible</code>，所以開機就會建出 <code>tutor-sup</code> 和 <code>tutor-con</code> 兩個 platform device。此時 kernel 裡<b>沒有任何 driver</b>認得它們。<code>resets</code> 這個屬性名只是借用：它是 kernel 認得的供應者屬性之一，<code>fw_devlink</code> 會據此建立相依（第 5 回）。', { cite: ['drivers/of/property.c', 'DEFINE_SIMPLE_PROP(resets, "resets", "#reset-cells")'] })
.conclude('改 device tree 就能新增裝置，driver 之後再用 module 載入。',
  { proof: '開機後 <code>ls /sys/bus/platform/devices/</code> 下有 <code>tutor-sup</code>、<code>tutor-con</code>；<code>readlink</code> 指向 <code>/sys/devices/platform/…</code>（實驗 <code>tree</code>）。' })

.verify('<p>對照總目標，跑兩個指令：</p><pre>verify/run.sh ch15-probe-b1\ntools/module.sh apps/ch15-lab b1\ntools/vm.sh apps/ch15-lab/lab.sh tree</pre><p>第一個印出開機時哪些節點進了建立函式（含 <code>psci</code>、<code>gpio-keys</code>、32 個 <code>virtio_mmio</code>，不含 <code>memory</code>）。第二個證明自己加的兩個節點也成了裝置。</p>')
.next('裝置有了，但都沒有 driver。下一個問題是：core 怎麼知道哪個 driver 可以服務哪個裝置。')
.emit();
