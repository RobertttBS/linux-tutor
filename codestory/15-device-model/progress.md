# Ch15 進度

## 完成
- code-story 6 回（kobject、dt-to-device、match-bind、probe、deferred、resources），build 與 check 通過。
- codeviz/15-device-model：intro、overview（CW 候選不是詳細級，不做 detail 頁）。
- lab：apps/ch15-lab；verify：ch15-probe-b1、ch15-devres-b1。

## 量測
- `tools/module.sh apps/ch15-lab b1|b2`（換 build 要重編，跑完刪 .ko）。
- `tools/vm.sh apps/ch15-lab/lab.sh <tree|match|order|fail|off|timeout|sysfs|life|proxy|uaf|uaf-fixed> [b1|b2]`。
- 輸出存在 apps/ch15-lab/output-*.txt。uaf 與 uaf-fixed 用 b2。

## 未確認
- remove sysfs 屬性時持鎖造成的死結，沒有在 B2 重現（第 1 回）。
- 兩個 driver 配同一裝置且第一個 probe 失敗，沒有實測（第 3 回）。
- devm_add_action_or_reset 的失敗路徑沒有做 fault injection（第 6 回）。
- mtd 對 of_platform_populate 傳 NULL 是否刻意（第 2 回）。

## 剩下
- 審查意見（P1 四項、P2、device link 對照表）已修，待複審。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch15-*`、`apps/ch15-lab/` 的程式和輸出、`codeviz/15-device-model/` 的產生器。
`codeviz/15-device-model/overview.html` 已經逐步演過「節點變裝置 → con 先載入 → 延後 → sup 綁好 → 重試」，用的是 `fw_devlink=off` 和單一個等待者。這裡不重做。
18 張草稿都在主 agent 暫存目錄的 `plan/15-figs.js`，全部通過 `validate()`，並看過截圖（淺色，寬 390；`fate`、`proxy` 另看過深色、寬 358）。還沒放進頁面看。
新圖的 ref 寫法是 `圖id-物件id`。寬度一律 390。
避開：Ch8 第 5 回 `devm`（中斷太晚釋放）、Ch7 第 2 回 `miss`（先檢查再宣告）、Ch1 第 3 回（module init）、Ch10（寬限期）。

### 第 1 回 kobject
- 最難懂的一點：「從系統移除」和「釋放記憶體」是兩個時刻，中間那段物件還活著。

#### 圖 1：rdy（timeline，取代 add）
- 看完會懂：裝置掛上 bus 之後別人就掃得到，但還沒開放 probe。剛好在這時載入的 driver 會被擋下，而且不會漏掉。
- 位置：第 2 節，現在 `add` 的位置。舊圖是六個函式排成一列，前一段文字已經講過同樣的順序，也看不出 `ready_to_probe` 擋住誰。
- 內容草稿：`rdy`。
  - 列「device_add()」：掛上 bus → 通知、建 link → 開放 → 掃到 driver。
  - 列「載入 driver」：登記 → 掃裝置，發生在「開放」之前，所以不配。
  - 結論：driver 已經在清單上，`device_add()` 開放後自己會掃到它。
- 圖後一句：被擋下的那次回 `-EPROBE_DEFER`，但不進延後清單，因為 `can_match` 還沒設。保留舊 caption 的意思。
- 要改的 ref：沒有。
- 要讀的原始碼：`drivers/base/core.c` 的 `device_add()`；`drivers/base/bus.c` 的 `bus_add_device()`、`bus_add_driver()`；`drivers/base/dd.c` 的 `__driver_probe_device()`、`driver_deferred_probe_add()`。

#### 圖 2：alive（timeline，新增）
- 看完會懂：計數就是還有幾個人拿著。unregister 讓系統找不到裝置，記憶體要等最後一個人放手。
- 位置：第 3 節，實驗 `life` 的輸出（第 71 行）之後、「unregister 之後物件已經不在系統裡」那段（第 72 行）之前。
- 內容草稿：`alive`。四條線：add、get、unregister、你 put。列：系統找得到、建立者引用、你的引用、計數（1、2、1、0）、記憶體。計數等於上面「拿著」的條數。
- 要讀的原始碼：`drivers/base/core.c` 的 `device_initialize()`、`device_unregister()`、`device_del()`、`put_device()`；`lib/kobject.c` 的 `kobject_put()`、`kobject_cleanup()`；`apps/ch15-lab/life.c`。

#### 圖 3：drain（timeline，新增）
- 看完會懂：移除者先讓計數變負，新讀者就進不來。再睡著等，等到只剩那個負數，才繼續做 `remove()`。
- 位置：第 5 節，「停用的方式是給計數加一個很大的負偏移」那段（第 96 行）之後。
- 內容草稿：`drain`。列：正在讀、active（0 → 1 → 負很多 + 1 → 負很多）、移除者（擋新的 → 睡著等 → remove()）、新讀者（直接失敗）。
- 圖後接實驗 `sysfs`：睡 2 秒的 `slow_show` 就是第一列。
- 要讀的原始碼：`fs/kernfs/dir.c` 的 `kernfs_get_active()`、`kernfs_put_active()`、`__kernfs_remove()`、`kernfs_drain()`；`drivers/base/dd.c` 的 `device_remove()`（先移除屬性，再呼叫 `remove`）。

#### 不改的舊圖
- dev：欄位查值，和程式碼行相連（`f-name`、`f-parent`、`f-sd`、`f-kref`）。
- 不加圖：`device.parent` 和 `kobject.parent` 的差別，一句話就夠。

### 第 2 回 device tree
- 最難懂的一點：同一棵樹上，為什麼有的節點變成裝置，有的不會。

#### 圖 1：dt（tree，取代 tree）
- 看完會懂：樹的上下層只說節點放在哪。誰需要誰，寫在屬性裡，方向和樹無關。
- 位置：第 1 節，現在 `tree` 的位置。舊圖用欄位卡片列節點，看不出樹，也看不到 phandle 指向誰。
- 內容草稿：`dt`。根 → apb-pclk、pl061、gpio-keys；gpio-keys → poweroff。虛線箭頭：poweroff 的 `gpios` → pl061，pl061 的 `clocks` → apb-pclk。都對得到前面那段 dts。
- 圖後一句：每個節點還帶著屬性串列（名字 → 位元組）。這兩條虛線到第 5 回會變成相依關係。
- 要改的 ref（第 15 行）：`n-prop` → `dt-gp`。
- 要讀的原始碼：`include/linux/of.h` 的 `struct device_node`；`drivers/of/property.c` 的 `of_supplier_bindings[]`。

#### 圖 2：fate（tree，取代 gate）
- 看完會懂：核心對每個節點問同樣的問題。沒有型號就不建；primecell 建 amba 裝置；只有 simple-bus 這類才往下走。
- 位置：第 2 節，現在 `gate` 的位置。舊圖是抽象的判斷流程，讀者要自己把節點代進去；判斷順序旁邊的程式碼已經有了。
- 內容草稿：`fate`。memory 不建；pl061 建 amba 裝置，不往下走；gpio-keys 建裝置，不往下走，poweroff 留給 driver；platform-bus 建裝置，往下走。
- 「子節點」是示意：`virt` 的 `platform-bus@c000000` 預設沒有子節點，圖後要說。舊 caption 的「另外兩個提早回傳沒畫」移到圖後正文。
- 要改的 ref：第 35 行 `g-compat` → `fate-mem`；第 36 行 `g-amba` → `fate-pl`、`g-pdev` → `fate-keys`、`g-bus` → `fate-bus`。
- 要讀的原始碼：`drivers/of/platform.c` 的 `of_platform_bus_create()`、`of_platform_populate()`、`of_platform_default_populate()`。

#### 圖 3：conv（tree，取代 pdev）
- 看完會懂：位址和名字在建立時就換好，放進裝置。型號和中斷留在節點，裝置靠 `of_node` 指回去，要用時才查。
- 位置：第 3 節，現在 `pdev` 的位置。舊圖只列結果欄位，看不出每一項從哪裡來。
- 內容草稿：`conv`。左邊是節點（節點名、reg、compatible、interrupts），右邊是 `platform_device`（裝置名、resource[]、of_node）。節點名和 reg 合成裝置名；reg → resource[]；of_node 用虛線指回 compatible 和 interrupts。
- 要改的 ref：第 53 行 `p-res` → `conv-res`、`p-of` → `conv-of`，`p-bus` 移除 refs；第 56 行 `p-res` → `conv-res`、`p-of` → `conv-of`、`p-name` → `conv-name`；第 58 行 `p-name` → `conv-name`。
- 要讀的原始碼：`drivers/of/platform.c` 的 `of_device_alloc()`；`drivers/of/device.c` 的 `of_device_make_bus_id()`；`drivers/base/platform.c` 的 `platform_get_irq()`、`platform_match()`。

#### 移除的舊圖
- two：只有兩個方塊和一個箭頭，前面的 dts 片段和文字已經說完。沒有 ref 指向它。

第 4 節不加圖：難點是「有人又走了一次樹」，GDB 的 backtrace 和次數比圖直接。

### 第 3 回 配對
- 最難懂的一點：兩邊同時來時，為什麼不會都漏掉對方。

#### 圖 1：lists（tree，取代 rel）
- 看完會懂：bus 手上有兩條清單。配上了，裝置才有箭頭指向 driver。一個 driver 可以管很多個裝置。
- 位置：第 1 節，現在 `rel` 的位置。舊圖是三張欄位卡片，「誰指向誰」寫在備註裡。
- 內容草稿：`lists`。上方是 platform bus 的規則；左框三個裝置（兩個 virtio_mmio 指向同一個 driver，tutor-con 是 NULL）；右框三個 driver。
- 圖後保留舊 caption：清單實際放在 `subsys_private`。
- 要改的 ref：第 12 行 `b-probe` → `lists-bus`；第 14 行 `b-match`、`b-probe` → `lists-bus`。
- 要讀的原始碼：`include/linux/device/bus.h` 的 `struct bus_type`；`drivers/base/base.h` 的 `struct subsys_private`；`drivers/base/bus.c` 的 `bus_add_device()`。

#### 圖 2：cross（timeline，取代 both）
- 看完會懂：兩邊都先把自己掛上清單再掃，至少有一邊看得到對方。先掃再掛，兩邊可能都看到「沒人」，之後也不會再掃。
- 位置：第 3 節，「先掛上 bus 清單，再掃裝置」那段（第 46 行）之後。舊圖 `both` 只畫兩路匯合，三欄在手機上字很小，也沒回答為什麼要先登記。
- 內容草稿：`cross`。上下兩組。上組：登記、登記、掃到 driver、掃到裝置。下組：掃：沒人、掃：沒人、登記、登記。
- 舊圖的「匯到同一個 probe」用一句話留在圖後：兩條路最後都呼叫 `driver_probe_device()`。
- 可引用 Ch7 第 2 回 `miss`：同一類錯誤。
- 要改的 ref：沒有。
- 要讀的原始碼：`drivers/base/bus.c` 的 `bus_add_driver()`、`bus_add_device()`；`drivers/base/dd.c` 的 `__device_attach()`、`__driver_attach()`、`__driver_probe_device()`（後到的看到 `dev->driver` 就回 `-EBUSY`）。

#### 圖 3：alias（tree，取代 alias，沿用 id）
- 看完會懂：裝置和 `.ko` 用同樣三欄描述自己。`*` 什麼都符合，所以實際在比的是型號。
- 位置：第 5 節，現在 `alias` 的位置。舊圖畫的是「裝置 → udev → .ko → 註冊」，旁邊文字已經說了；讀者真正看不懂的是那兩行字串怎麼對上。
- 內容草稿：`alias`。左欄 tutor-con、(null)、tutor,con；右欄 `*`、`*`、tutor,con。字串來自 `output-match-b1.txt`。
- 要改的 ref：沒有。
- 要讀的原始碼：`drivers/of/module.c` 產生 `of:N…T…C…` 的那幾行；`scripts/mod/file2alias.c` 的 `do_of_entry()`。

#### 不改的舊圖
- rv：回傳值查表，五種情況逐一比對。

第 4 節不加圖，但正文有 P1 錯誤要先改（分數只在同一張表裡比，見回報）。

### 第 4 回 probe
- 最難懂的一點：失敗時從哪一格開始退；拆供應者時為什麼要先放開自己的鎖。

#### 圖 1：ladder（tree，取代 left）
- 看完會懂：左邊由上往下做，右邊由下往上退。做到哪一步失敗，就從右邊對應的那一格進去，一路退到頂。
- 位置：第 4 節，`really_probe()` 退路的程式碼（第 58 行）之後。原本在第 63 行的 `left` 移除：三個欄位的結果已經寫在第 59 行。
- 內容草稿：`ladder`。
  - 做：1 設 dev->driver、2 切接腳、3 設定 DMA、4 建 sysfs 連結、5 開電源域、6 呼叫 probe、7 建 driver 屬性檔。
  - 退：叫 remove()（先移除屬性檔）→ 拆 sysfs 連結 → 清 DMA → 還 devm、driver = NULL。
  - 失敗接點：7 → remove()；6、5 → 拆 sysfs；4 → 清 DMA；3、2 → 還 devm。第 1 步不會失敗。
- 圖後一句：probe 自己失敗時不會叫 `remove()`；屬性檔建立失敗時會，因為那時 probe 已經成功。
- 要改的 ref（第 60 行）：`r1` → `ladder-u4`。
- 要讀的原始碼：`drivers/base/dd.c` 的 `really_probe()`、`device_remove()`、`device_unbind_cleanup()`。

#### 圖 2：unb（anim，新增）
- 看完會懂：解除 sup 時，先放開 sup 的鎖，把 con 完整拆掉，再拿回鎖重新檢查，最後才拆 sup。
- 位置：第 6 節，「拆消費者要先放掉自己的鎖」那段（第 84 行）之後。
- 步驟草稿（完整資料在 `unb`，8 步）：
  1. 拿 sup 的鎖，看到 link 是 active，不能直接拆。`device_links_busy()`。
  2. 放開 sup 的鎖。`__device_driver_unlock()`。
  3. link 標成 supplier unbind，con 不能再綁上來。`device_links_unbind_consumers()`。
  4. 拿 con 的鎖，呼叫 con 的 `remove()`，sup 還完好。`device_release_driver_internal()`。
  5. con 的 devm 倒著還 3、2、1，放開 con 的鎖。`devres_release_all()`。
  6. 拿回 sup 的鎖，重新檢查 `dev->driver`；被換掉就直接返回。
  7. 呼叫 sup 的 `remove()`。`device_remove()`。
  8. 還 sup 的 devm、清 driver，link 回到 dormant。`device_links_driver_cleanup()`。
- 第 2 步「不能拿著一把去等另一把」是由鎖的順序推得，原始碼沒有逐字註解。
- 迴圈會再問一次 `device_links_busy()`，沒人用了才往下走，圖後正文補一句。
- 圖後直接接實驗 `order` 的輸出：第 4、5、7 步對應 `con remove`、`release step 3、2、1`、`sup remove`。
- 要讀的原始碼：`drivers/base/dd.c` 的 `__device_release_driver()`、`device_release_driver_internal()`；`drivers/base/core.c` 的 `device_links_busy()`、`device_links_unbind_consumers()`、`__device_links_no_driver()`、`device_links_driver_cleanup()`。

#### 不改的舊圖
- chk：三道檢查和各自的錯誤碼。單欄，手機上不用捲。
- steps：和程式碼行逐一相連（`s1`–`s6`），還說明每一步在做什麼。單欄，手機上不用捲。`ladder` 在另一節講退路。
- bp：查值用。

### 第 5 回 延後重試
- 最難懂的一點：核心不知道誰在等誰，為什麼最後全部都起得來。

#### 圖 1：race（timeline，新增）
- 看完會懂：A 還沒進清單時 B 已經觸發過，A 就錯過了。比一下計數就知道錯過，自己補觸發一次。
- 位置：第 1 節，「`trigger_count` 處理一個 race」那段（第 17 行）之後。
- 內容草稿：`race`。列：A（B 沒好 → 進清單 → 比計數 → 再觸發）、B（綁好 → 觸發）、清單（空的 → A 在等 → 重試）、計數（5 → 6）。
- 要讀的原始碼：`drivers/base/dd.c` 的 `driver_probe_device()`、`driver_deferred_probe_trigger()` 和它上面的註解。

#### 圖 2：q（anim，取代 q，沿用 id）
- 看完會懂：每次有人成功就整批重試，所以一串相依會一個接一個自己解開。代價是有些重試是白做工。
- 位置：第 2 節，現在 `q` 的位置。舊圖三欄，手機上要左右捲，也看不出多個裝置互相等待時會怎樣。
- 和 codeviz 的分工：`overview.html` 只有一個等待者，成功一次就結束。這張圖是三個裝置連成一串，教第二次觸發。
- 步驟草稿（完整資料在 `q`，7 步）：
  1. pending 有甲（缺乙）、乙（缺丙）。
  2. 丙綁好。
  3. 整串搬到 active。`list_splice_tail_init()`。
  4. 甲先試，乙還沒好，回到 pending。`bus_probe_device_deferred()`。
  5. 乙試，丙在了，綁好。
  6. 乙成功又觸發，甲再搬到 active。
  7. 甲綁好。
- 圖後一句：第 6 步的觸發發生在背景工作裡。它只搬清單，迴圈接著就會拿到甲。
- 要改的 ref（第 26 行）：`q-p` → `q-fp`；`q-a` → `q-fa`（兩處）。
- 要讀的原始碼：`drivers/base/dd.c` 的 `driver_deferred_probe_trigger()`、`deferred_probe_work_func()`、`driver_bound()`、`driver_deferred_probe_add()`。

#### 圖 3：state（timeline，取代 dl）
- 看完會懂：link 的狀態由兩邊 driver 走到哪裡決定。變成 available，con 才過得了檢查。
- 位置：第 4 節，現在 `dl` 的位置。舊圖把四個狀態擠在一格備註裡，看不出是誰造成的。
- 內容草稿：`state`。列 sup：沒綁 → probe → 已綁定。列 con：被擋下 → 等重試 → probe → 已綁定。列 link：dormant → available → consumer_probe（圖上縮成「…_probe」）→ active。
- 圖後一句：`struct device_link` 記下 supplier、consumer、status，還有 flags；flags 決定這條 link 擋不擋 probe（下一節）。
- 要改的 ref：沒有。
- 要讀的原始碼：`include/linux/device.h` 的 `enum device_link_state`；`drivers/base/core.c` 的 `device_links_check_suppliers()`、`device_links_driver_bound()`。

#### 圖 4：proxy（tree，新增）
- 看完會懂：屬性寫在自己的節點上，link 會擋 probe。寫在沒有裝置的子節點上，核心只能替父裝置建一條代理 link，它不擋。
- 位置：第 5 節，「但不是每條 link 都擋 probe」那段（第 76 行）之後、`fw_devlink_create_devlink()` 程式碼之前。
- 內容草稿：`proxy`。左：節點 tutor-con（resets）→ 裝置 tutor-con → 一般 link → 裝置 tutor-sup。右：節點 gpio-keys → 子節點 poweroff（gpios，沒有自己的裝置）；裝置 gpio-keys → 代理 link → 裝置 pl061。
- 要讀的原始碼：`drivers/base/core.c` 的 `__fw_devlink_link_to_consumers()`、`__fw_devlink_link_to_suppliers()`、`fw_devlink_create_devlink()`、`device_links_check_suppliers()`。

#### 不改的舊圖
- to、cmp：實驗結果對照。
- kinds：四種 link 的查值表。`proxy` 只講其中兩種的成因。

### 第 6 回 資源
- 最難懂的一點：devm、`__free`、引用計數各管多長的時間。

#### 圖 1：gk（tree，取代 gk，沿用 id）
- 看完會懂：後登記的會用到先登記的，所以從最新的開始還，每還一筆，就少一個會用到下面東西的人。
- 位置：第 2 節，現在 `gk` 的位置。舊表只有編號，要自己把「登記第 5、倒數第 3」換算成順序，也看不出為什麼。
- 內容草稿：`gk`。由新到舊排：7 輸入裝置上架、6 中斷、5 timer 和 work、4 GPIO 接腳、3 輸入裝置物件、0–2 記憶體。右欄是還完之後的狀態。箭頭：中斷 → timer（會排它）、timer → 接腳（會讀它）。
- 圖後補 release 函式名（舊表的內容）。順序顛倒會怎樣，引用 Ch8 第 5 回，不重畫。
- 要改的 ref：沒有。
- 要讀的原始碼：`drivers/input/keyboard/gpio_keys.c` 的 `gpio_keys_setup_key()`、`gpio_keys_gpio_isr()`、`gpio_keys_debounce_event()`、`gpio_keys_quiesce_key()`；`drivers/base/devres.c` 的 `release_nodes()`；`verify/ch15-devres-b1.expected`。

#### 圖 2：span（timeline，新增）
- 看完會懂：`__free` 管到函式結束，devm 管到解除綁定，引用計數管到最後一個人放手。別人還會拿著的東西不能交給 devm。
- 位置：第 4 節，`cleanup.h` 程式碼和 `return_ptr` 說明（第 48 行）之後。這正是本回「完成」標準的第一句，目前沒有圖。
- 內容草稿：`span`。上方三段：probe、運作中、解除之後。三列：`np`（在 probe 呼叫的函式裡）、`priv`（到解除為止）、`struct device`（超過解除）。
- `__free` 其實管到變數的範圍結束，圖用最常見的「函式」，圖後補一句。
- 要讀的原始碼：`include/linux/cleanup.h` 的 `__free()`；`drivers/base/devres.c` 的 `devres_release_all()`；`drivers/base/core.c` 的 `put_device()`；`apps/ch15-lab/con.c` 的 `con_get_supplier()`。

#### 圖 3：uaf（timeline，取代 uaf，沿用 id）
- 看完會懂：devm 放掉記憶體時，timer 還掛著，時間到就寫進已釋放的記憶體。登記取消動作後，會先取消才釋放。
- 位置：第 5 節，現在 `uaf` 的位置。舊圖三個方塊由上往下，看不到「記憶體已釋放」和「timer 還掛著」是重疊的。
- 內容草稿：`uaf`。上下兩組，fixed=0 和 fixed=1，各有 priv 和 timer 兩列，中間是 unbind。
- 要改的 ref：沒有。
- 要讀的原始碼：`apps/ch15-lab/uaf.c`；`include/linux/devm-helpers.h` 的 `devm_delayed_work_autocancel()`；`drivers/base/devres.c` 的 `release_nodes()`。

#### 不改的舊圖
- dl：四格就說明「新的加在尾端」，手機上不用捲，和程式碼行相連（`q0`）。
- rules：檢查清單，查值用。

### 主 agent 定案（2026-12-25）
- 做 18 張：第 1 回 rdy、alive、drain；第 2 回 dt、fate、conv；第 3 回 lists、cross、alias；第 4 回 ladder、unb（動畫）；第 5 回 race、q（動畫）、state、proxy；第 6 回 gk、span、uaf。移除 `two`、`left`。
- `cross`、`race` 圖後各引用一次 Ch7 第 2 回 `miss`，不重講。
- 動畫節錄混了多個函式時，每段加註是誰執行。legend 用「灰色」不用「虛線」指灰色格子。
- P1 第 3 回第 67 行：分數只在同一個 driver 的表裡比（`__of_match_node()`）；`platform_match()` 只回配或不配；兩個 driver 都配得上時先掃到的先試，probe 成功就停（`__device_attach_driver()`）。改正文與第 69 行結論，由第 3 回製作者改；`series.json:152` 由主 agent 改。
- P2 第 4 回第 83 行：gpio-keys 綁好時代理 link 已經刪掉。由第 4 回製作者改。

#### 補圖結果（2026-12-25）
- 完成 18 張：rdy、alive、drain、dt、fate、conv、lists、cross、alias、ladder（取代 left）、unb（動畫）、race、q（動畫）、state、proxy、gk（取代表格）、span、uaf。舊圖 two 移除。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：比對分數只在同一張表裡比（P1）；代理 link 綁好後就刪除；計數仍是 1 的理由；`fw_devlink` 的一般 link 會讓核心把等待的裝置排進重試清單。
- `lists` 的綁定結果是實測：`apps/ch15-lab/output-bind-b1.txt`。
- 未驗證：`rdy`、`cross`、`race`、`q` 的時序由原始碼推得，沒有實驗重現；`unb` 第 2 步「可能互相卡住」是推論；兩個 driver 都配得上時先掃到的先試，只有原始碼依據。
