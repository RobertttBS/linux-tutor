# Ch24 進度

## 已完成
- 可行性：QEMU TCG `-M virt,virtualization=on,gic-version=3` 有 /dev/kvm。cortex-a57 走 nVHE，-cpu max 走 VHE。兩者都能跑 guest。
- series.json（6 回）、ch01–ch06 正文。
- codeviz/24-kvm-virtio：intro、overview、vq（detail）。anchor 已逐步核對。
- lab：apps/ch24-lab/（build.sh、run.sh、kvmlab.c、vblk.c、guest.sh）。
- 量測：verify/ch24-{exit,world,nvhe,s2,huge,irq,vq}-b3（先跑 apps/ch24-lab/build.sh）。
- 截圖檢查與 shot.js audit。

## 未確認
- mmu notifier 競態、dirty logging、slot 外指令抓取的注入、kick 時序、vhost 路徑：只讀原始碼。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch24-*` 的 expected、`apps/ch24-lab/kvmlab.c`（部分）、`codeviz/24-kvm-virtio/` 的產生器，以及 `arch/arm64/kvm/`、`virt/kvm/`、`drivers/virtio/`、`drivers/vhost/` 相關原始碼。
codeviz 已逐步演過，這裡不重做：`vq.html` 演一個 4 KiB 讀要求走一趟 virtqueue（填格子、發布、敲門、裝置處理、收回、再查一次），`overview.html` 演 driver 到裝置再回來。所以第 6 回不加動畫。
18 張草稿在主 agent 暫存目錄的 `plan/24-figs.js`，全部通過 `validate()` 和程式碼行比對（`node plan/24-check.js`）。每張都看過寬 390 淺色和寬 358 深色（`plan/24-shots/`）。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
ref：全章只有一處 `r()`：`ch01-kvm-api.js:51` 的 `r('k-user', …)`，要改成 `r('proto-who', …)`。沒有 `data-state`。
行號是各 `chNN-*.js` 補圖前的行號。

引用不重畫（加一句「見 ChN 第 M 回」）：
- 寫回前改唯讀，下次寫就缺頁：Ch13 第 2 回 `mk`。加在第 4 回 :93（dirty logging 用同一招）。
- 鎖住以後要再比一次：Ch7 第 1 回 `again`。加在第 5 回 :38。
- 兩邊各寫一個再讀另一個：Ch9 第 2 回 `sb`。加在第 3 回 :102 和第 6 回 :73。
- 漏掉再輪一次：Ch18 第 3 回 `who`。加在第 6 回 :113，表 `lost` 留著，不另畫圖。
- 佇列滿了要停、再重啟：Ch14 第 5 回 `stop`；tag：Ch14 第 5 回 `tag`。選做，加在第 6 回 :76 後面。
- ring 的索引一直加、相減：Ch20 第 4 回 `idx`。加在第 6 回 :72。

### 第 1 回 一個行程就是一台機器
- 最難懂的一點：guest 讀一次裝置，退出時那條指令還沒做完，要第二次 `KVM_RUN` 才做完。

#### 圖 1：fds（tree，取代 flow `fds`）
- 看完會懂：vCPU 只是一份狀態，由呼叫 `KVM_RUN` 的 thread 推著跑。
- 位置：第 1 節，舊 `fds` 的位置（:14–19）。
- 內容草稿：`/dev/kvm` → VM fd → 兩個 vCPU fd；下面兩個 thread 各指向自己的 vCPU。
- 舊圖的 `struct kvm_run` 不畫了：第 3 節（:49）有完整說明。
- 要讀的原始碼：`kvm_vcpu_ioctl()`。

#### 圖 2：slot（tree，取代 memory `slot`）
- 看完會懂：guest 的實體記憶體就是行程 `mmap` 的一段；沒有 slot 的位址會退出。
- 位置：第 2 節，舊 `slot` 的位置（:33–38）。
- 內容草稿：左 guest 實體位址，右行程虛擬位址，slot 0 用箭頭接到 `mem`；0x09000000 是虛線框。
- 舊 caption 的「沒有任何 slot 涵蓋，存取就退出」已寫在圖內。舊圖的「guest PC 起點」改用圖後一句：guest 從 0x40000000 開始執行。
- 要讀的原始碼：`kvm_set_memory_region()`。

#### 圖 3：proto（anim，取代 flow `proto`）
- 看完會懂：退出時 w2 是舊值、PC 沒動；user 填好 data、再呼叫一次 `KVM_RUN`，指令才做完。
- 位置：第 3 節，舊 `proto` 的位置（:52–57）。
- 步驟草稿：
  1. guest 執行讀取，沒有 slot，退出。
  2. KVM 把位址、長度、方向寫進共享頁。`io_mem_abort()`
  3. `KVM_RUN` 回到 user；w2 和 PC 都沒變。`io_mem_abort()` 回 0
  4. user 把值填進 data。
  5. 第二次 `KVM_RUN`，核心把 data 搬進 w2。`kvm_handle_mmio_return()`
  6. 記下 PC 要往前一條。`kvm_incr_pc()`
  7. 進 guest，從下一條繼續。`__kvm_adjust_pc()`
- 注意：第 6 步只是設旗標，PC 在第 7 步進 guest 前才真的改。圖把 PC 框提早改成「下一條」，製作者可把這個變化移到第 7 步。
- 要讀的原始碼：上面的函式。

#### 不改的舊圖
- ids：欄位拆解。tools：查值表。

### 第 2 回 在 EL2 換人上場
- 最難懂的一點：`__guest_enter()` 是一個很久以後才回傳的函式，中間 CPU 換了一個人。

#### 圖 1：el（tree，取代 flow `el`）
- 看完會懂：VHE 的 host 住在 EL2；nVHE 的 host 和 guest 輪流用 EL1，換人要經過 EL2。
- 位置：第 1 節，舊 `el` 的位置（:18–23）。
- 內容草稿：三列 EL2、EL1、EL0，左欄 VHE，右欄 nVHE。
- 要讀的原始碼：`kvm_call_hyp_ret` 巨集、`is_kernel_in_hyp_mode()`。

#### 圖 2：layer（timeline，新增）
- 看完會懂：VHE 把貴的切換留在 load 和 put；nVHE 每次進出都做。
- 位置：第 3 節，`cost` 表（:48）之前。表 `cost` 保留，用來查「哪個狀態在什麼時候換」。
- 內容草稿：上排 load、guest ×3、put；下排「換、guest、換」三輪。
- 要讀的原始碼：`kvm_vcpu_load_vhe()`、`__kvm_vcpu_run_vhe()`、nVHE 的 `__kvm_vcpu_run()`。

#### 圖 3：rt（anim，取代 flow `rt`）
- 看完會懂：進去時先存 host 再載 guest，出來時反過來，最後 `ret` 回到呼叫的下一行。
- 位置：第 5 節，舊 `rt` 的位置（:77–82）。
- 步驟草稿：
  1. C 程式呼叫 `__guest_enter()`，CPU 裡是 host 的暫存器。
  2. host 的暫存器存進記憶體，含返回位址。`__guest_enter`
  3. 載入 guest 的暫存器。`__guest_enter`
  4. `eret`，CPU 到 EL1 跑 guest。`__guest_enter`
  5. guest 觸發 trap，CPU 跳到 EL2 的向量。`el1_sync`、`el1_trap`
  6. 存 guest 的暫存器。`__guest_exit`
  7. 載回 host 的暫存器。`__guest_exit`
  8. `ret` 回到呼叫的下一行，回傳原因。`__guest_exit`
- 圖後一句，補回舊圖的真名：VHE 的呼叫者是 `__kvm_vcpu_run_vhe()`，向量是 `el1_sync` 和 `el1_irq`。
- 要讀的原始碼：`arch/arm64/kvm/hyp/entry.S`、`hyp-entry.S`。

#### 不改的舊圖
- cost：查值表。order：呼叫順序，四行就看完。

### 第 3 回 能在核心收掉就不要回 user space
- 最難懂的一點：要求落在「檢查完、還沒進去」的縫裡，為什麼不會漏掉。
- 不加動畫：三個難點都是「走到哪一層」或「時間重疊」，靜態圖一眼就能比較。

#### 圖 1：layers（tree，新增）
- 看完會懂：退出有三種深度，在哪一層處理完，就從那一層回 guest。
- 位置：第 1 節，`handle_exit()` 說明（:22）之後。表 `ret` 保留。
- 內容草稿：第一次用浮點 → EL2 端收掉；沒接的頁 → KVM 收掉（回 1）；沒人認領的裝置寫入 → 填 `kvm_run`（回 0）→ user。
- 要讀的原始碼：`fixup_guest_exit()`、`handle_exit()`、`io_mem_abort()`。

#### 圖 2：ioe（timeline，取代 flow `ioe`）
- 看完會懂：兩種都退出一次；有 ioeventfd 時，vCPU 在核心加一就回 guest，不等裝置。
- 位置：第 5 節，舊 `ioe` 的位置（:74–79）。
- 內容草稿：上半沒有 ioeventfd，vCPU 的 thread 自己回 user 處理；下半有，另一個 thread 處理。
- 圖後一句，保留舊圖的分岔：`KVM_MMIO_BUS` 上有人認領就走下半，沒有就是 `KVM_EXIT_MMIO`。
- 要讀的原始碼：`ioeventfd_write()`。

#### 圖 3：kick（timeline，新增）
- 看完會懂：旗標先寫，對方才知道要送 IPI；中斷關著時 IPI 會等，一進去就把 vCPU 拉出來。
- 位置：第 7 節，:102 之後。
- 內容草稿：三列。另一顆 CPU：設要求、看到旗標送 IPI。vCPU 的 CPU：寫旗標、檢查沒有、準備進去、拉出、看到了。它的中斷：關著、IPI 生效。
- 要讀的原始碼：`kvm_arch_vcpu_ioctl_run()`、`__kvm_vcpu_kick()`、`kvm_request_needs_ipi()`、`__guest_enter`（`isr_el1` 檢查）。

#### 不改的舊圖
- ret、pc：查值表。

### 第 4 回 guest 的記憶體碰到才給
- 最難懂的一點：拿頁時沒有鎖，怎麼知道手上的頁已經過期。

#### 圖 1：two（tree，取代 flow `two`）
- 看完會懂：guest 只改得到 stage-1；連續的 IPA 可以落在不連續的實體頁；沒接的 IPA 碰到就退出。
- 位置：第 1 節，舊 `two` 的位置（:15–21）。
- 內容草稿：三欄（guest 虛擬、IPA、真正的實體），IPA 第 2 頁是虛線框。
- 圖後一句，保留舊圖資訊：stage-1 的表由 guest 的 TTBR 指著，stage-2 的表由 `VTTBR_EL2` 指著。
- 要讀的原始碼：`__load_stage2()`。

#### 圖 2：race（anim，取代 table `race`）
- 看完會懂：序號變了就不寫，放掉舊頁，讓 guest 再缺頁一次。
- 位置：第 5 節，舊 `race` 的位置（:71–77）。
- 步驟草稿：
  1. 記下序號 5。`kvm_s2_fault_get_vma_info()`
  2. 拿到頁 A，沒有拿 `mmu_lock`。`kvm_s2_fault_pin_pfn()`
  3. host 開始換頁，進行中 +1。`kvm_mmu_invalidate_start()`
  4. host 頁表改指向 B（例子是 COW）。
  5. 序號 +1，進行中 −1。`kvm_mmu_invalidate_end()`
  6. 上鎖比對，5 和 6 不同，放掉 A。`mmu_invalidate_retry()`、`kvm_s2_fault_map()`
  7. guest 重做指令，記下 6，拿到 B。
  8. 序號沒變，寫進 stage-2。`kvm_s2_fault_map()`
- 圖後一句：持鎖時如果進行中不是 0，也同樣放棄重來。舊表的「拆 stage-2」也寫在這句：這一格本來就是空的，已接上的格子會在 start 時拆掉。

#### 圖 3：align（tree，新增）
- 看完會懂：IPA 和 host 位址在 2 MiB 內的偏移不同時，一塊會跨兩張大頁，只能用 4K。
- 位置：第 7 節，:107 之後、`sz` 表之前。
- 內容草稿：上半對齊，一塊接一張大頁；下半錯開，第 1 塊指到大頁 X 和 Y。
- 要讀的原始碼：`fault_supports_stage2_huge_mapping()`（註解有 ASCII 圖）。

#### 不改的舊圖
- outside、inv、sz：查值表，sz 是實測。第 3 節不加圖，表已夠。第 6 節引用 Ch13 `mk`。

### 第 5 回 把中斷送進 guest
- 最難懂的一點：LR 只有幾格，又只有 vCPU 自己那顆 CPU 能寫，中斷怎麼分批進去。

#### 圖 1：post（timeline，新增）
- 看完會懂：送的人只記在記憶體再踢一下；LR 由 vCPU 退出後自己填。
- 位置：第 3 節，:39 之後。
- 內容草稿：兩列。送中斷的 CPU：記在記憶體、踢它。跑 guest 的 CPU：guest、退出、填 LR、guest 收下。
- 要讀的原始碼：`vgic_queue_irq_unlock()`、`kvm_vgic_flush_hwstate()`。

#### 圖 2：lr（anim，新增）
- 看完會懂：裝不下的留在串列；guest 收下和結束都不退出，格子快空時才退出一次對帳再裝。
- 位置：第 4 節，:49 之後。
- 步驟草稿：
  1. A、B、C 在串列，LR 兩格。
  2. 排好優先權，填 A、B。`vgic_flush_lr_state()`
  3. C 留著，設好維護中斷，進 guest。`vgic_v3_configure_hcr()`
  4. guest 收下 A，不退出。
  5. guest 結束 A，第一格空了。
  6. 只剩一格在用，維護中斷讓 CPU 退出。
  7. 讀回 LR，A 從串列移走，B 留著。`vgic_fold_state()`、`vgic_prune_ap_list()`
  8. 再裝 B、C。`vgic_flush_lr_state()`
- 前提：EOImode 0。維護中斷的條件是 GICv3 的 UIE（只剩 0 或 1 格有效），這是架構規則，依據是 `vgic.c` 的長註解，未實測。
- 要讀的原始碼：上面的函式，加 `vgic_v3_fold_lr()`、`irqs_outside_lrs()`。

#### 圖 3：bg（timeline，新增）
- 看完會懂：vCPU 睡著時硬體 timer 已經關掉，由 host 的 hrtimer 用同一個期限代班並叫醒它。
- 位置：第 7 節，`kvm_timer_blocking()` 程式碼（:89）之後。
- 內容草稿：三列。thread：guest、睡著、醒、guest。硬體 timer：計時中、存回記憶體、裝回。hrtimer：代班、叫醒它。
- 要讀的原始碼：`kvm_timer_vcpu_put()`、`kvm_timer_blocking()`、`kvm_bg_timer_expire()`、`kvm_timer_vcpu_load_gic()`。

#### 不改的舊圖
- split、timers：查值表。

### 第 6 回 用一塊共享記憶體做 I/O
- 最難懂的一點：什麼時候可以不敲門。
- 不加動畫：`vq.html` 已逐步演過整趟。

#### 圖 1：chain（tree，取代 struct `chain`）
- 看完會懂：環裡只佔一格，經過間接表接到三段記憶體；標頭給裝置讀，其餘由裝置寫。
- 位置：第 3 節，舊 `chain` 的位置（:48–52）。
- 內容草稿：head 格 → 間接表三格 → 標頭 16、資料 4096、狀態 1。
- 圖後一句，保留舊圖的數值：head 的 `flags=4`；三格的 flags 是 1、3、2。
- 要讀的原始碼：`virtqueue_add_split()`。

#### 圖 2：need（tree，新增）
- 看完會懂：對方等的那一筆在這次新放的範圍內才敲；門檻還停在舊的，表示它還在掃。
- 位置：第 5 節，:72 之後。
- 內容草稿：兩排編號 3–7，新放的是 5、6、7。上排門檻 5 要敲，下排門檻 3 不敲。
- 要讀的原始碼：`vring_need_event()`、`virtqueue_kick_prepare_split()`。

#### 圖 3：where（tree，取代 flow `where`）
- 看完會懂：QEMU 要在 user 讀環再用 system call 回核心；vhost 在核心讀環，直接送。
- 位置：第 6 節，舊 `where` 的位置（:84–89）。
- 內容草稿：guest → KVM → 左 QEMU、右 vhost → host 的網路堆疊。
- 要讀的原始碼：`handle_tx()`、`handle_tx_copy()`。

#### 不改的舊圖
- three：查「誰寫、誰讀」的表。status：四行順序。lost：先後關係兩欄就看懂，同類的圖在 Ch18 `who`。

### 跨章分工（新增的主題）
- KVM 與 virtio：讀一次裝置要兩次 `KVM_RUN` Ch24 第 1 回 `proto`；存 host、載 guest、像函式一樣回傳 Ch24 第 2 回 `rt`；檢查後才到的要求靠 IPI 拉出 Ch24 第 3 回 `kick`；兩段位址轉換 Ch24 第 4 回 `two`；拿頁不上鎖、寫入前比序號 Ch24 第 4 回 `race`；LR 分批裝填 Ch24 第 5 回 `lr`；vCPU 睡著由 hrtimer 代班 Ch24 第 5 回 `bg`；門檻落在新放的範圍才通知 Ch24 第 6 回 `need`。

### 正文修正
- P2 `ch04-stage2.js:74`：「改動 host 頁表、釋放舊頁」。這時 KVM 手上還有一份引用（`hva_to_pfn_slow()` 用 `get_user_pages_unlocked()`），舊頁不會馬上釋放。表被 `race` 取代，圖中已改成「改指向新頁」。:64 的「不會拿到已經釋放的頁」建議改成「不會接上 host 已經換掉的頁」。
- P2 `ch05-irq-timer.js:47`：「依優先權把 `ap_list` 填進 LR」。`vgic_flush_lr_state()` 只在 `irqs_outside_lrs()` 成立時才排序。改成「把 `ap_list` 填進 LR，裝不下時先依優先權排序」。
- P2 `ch05-irq-timer.js:90`：「有待處理的 timer」。arm64 的 `kvm_cpu_has_pending_timer()` 只看 WFIT 的期限；一般 timer 到期是在 `vcpu_load` 時注入，走「有待辦的虛擬中斷」那一條。改成「`WFIT` 的期限到了」。
- 用詞：CROSS-REVIEW 列的「描述子」「映射」已改完。「搶占」「死鎖」「對映」0 處，沒有用「回 N」指別回的地方。

### 主 agent 定案（2026-12-25）
- 做 18 張：第 1 回 fds、slot、proto（動畫）；第 2 回 el、layer、rt（動畫）；第 3 回 layers、ioe、kick；第 4 回 two、race（動畫）、align；第 5 回 post、lr（動畫）、bg；第 6 回 chain、need、where。
- `proto` 的 PC 改成在第 7 步才變成「下一條」。
- 正文修正三處都採用，由該回製作者改；`series.json` 由主 agent 改。
- 行號以引文重新定位：全書用詞統一會改到正文。

### 審查紀錄（補圖）
- 事實審查：0 P1、5 P2，全部已改（VTTBR 的 cite、load／put 的時機、COW 取代 swap 的例子、大頁要在同一個 slot、看旗標會順手改旗標）。
- 新手審查：2 P1 已修。race 的重點行改成比對序號，「放掉 A」另開一步；lr 分開「等空格」和「等 guest 收」，第 7 步只講移出串列。P2 已改。
- 未驗證：race、kick、bg、lr 的時序只依原始碼；lr 的通知條件依 `vgic_v3_get_misr()`；where 的 QEMU 路徑沒讀 QEMU 原始碼；vhost 沒實測。

