# Ch8 中斷與延遲執行：進度

## 完成
- 回 1–5（中斷入口、genirq、softirq、threaded IRQ、workqueue）、整章 lab。
- codeviz/08-interrupts：intro、overview、oneshot（detail）。
- build.js／check.js：code-story 0 fail 0 warn；code-walkthrough build ok。

## 跑過的實測（B1 除非另註）
- `verify/run.sh ch08-timer-b1 ch08-softirq-b1 ch08-eoimode-b1`：全部 ok。
- module（`tools/module.sh apps/ch08-lab b1`，QEMU 加 `-M virt,gic-version=3`，用 `-append` 的 `ch08=` 選實驗）：
  hard、thread（oneshot 1/0）、softirq、bh、wq（門檻 1000000 與 10000）、bhwq。
- 同上加 `threadirqs`：`ch08=hard`。
- B2（module 要用 `tools/module.sh apps/ch08-lab b2` 重編）：`ch08=atomic,hard,softirq`。
  之後已用 b1 重編，apps/ch08-lab/lab.ko（gitignore）是 B1 版。

## 未確認
- 中斷風暴時 `nobody cared` 的實際訊息（第 2 回）：level SPI 加 handler 回 IRQ_NONE。
- 拆除順序錯誤的 KASAN 報告（第 5 回）：B2 寫一個先 kfree 後取消的 module。
- PREEMPT_RT 的行為只讀原始碼，沒有 RT build（第 4 回已註明）。

## 剩下
- 主 agent：verify、chapter-review、commit、README。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–5 回全部、`series.json`、`progress.md`、`apps/ch08-lab/lab.c`、`codeviz/08-interrupts/` 的產生器。
`codeviz/08-interrupts/oneshot.html` 已經逐步演過「edge、ONESHOT、thread 忙的時候再觸發一次」，每一步都有 pending／active／mask 的值。本章的圖不重演。
新圖的 ref 寫法是 `圖id-物件id`。每張取代的圖下面列出要改的舊 ref。寬度一律 390。每回最多 1 個 `anim`。
情境是舉例的要在 `legend` 寫明，標「實測」的才是量到的。座標是建議值，草稿都沒有試畫。
避開：Ch4 r4 `swap`、`jump`（stack 溢出與 guard）、Ch5 r1 `vec`（向量表）、Ch6 r5 `pc`、`when`（need_resched、搶佔時機）、Ch7 r2 `miss`（先宣告再檢查）。

### 第 1 回 中斷借用 CPU 一下
- 最難懂的一點：一次中斷用到兩塊 stack，`sp` 來回換了好幾次；什麼時候換、什麼時候不換。

#### 圖 1：stk（anim，取代 st）
- 看完會懂：從 task stack 進來才換到 IRQ stack；已經在 IRQ stack 上又來一次中斷，就直接往下疊。
- 位置：第 3 節「換到專用的 stack 再跑 handler」，現在 `st` 的位置。舊圖只有兩塊靜止的方塊，看不到 `sp` 移動，也看不到巢狀中斷。
- 物件：左右兩個無 label 外框，名稱 `text`「task 的 stack」（x 約 100）、「這顆 CPU 的 IRQ stack」（x 約 290）；上面是高位址，內容由上往下長。左框 box：「task 的呼叫鏈」「第 1 次的現場」（sub `pt_regs`）。右框 box：「handler」「softirq」「第 2 次的現場」「第 2 次的 handler」。一個小 box「sp」（w 約 40，`accent`），永遠貼在目前最底下那塊的下面。
- 步驟草稿：
  0. task 在自己的 stack 上跑。IRQ stack 是空的。
  1. 中斷來了。現場存在 task 自己的 stack 上，還沒有換 stack。
  2. 現在還在 task stack 上，所以換過去：`sp` 跳到 IRQ stack 頂端，handler 在那裡跑。code：`call_on_irq_stack(regs, handler);`
  3. handler 返回，`sp` 回到 task stack。「handler」消失。
  4. 有欠著的 softirq，再換過去一次。這次開著中斷跑。（不標行；函式是 `do_softirq_own_stack()`）
  5. 又來一個中斷。已經在 IRQ stack 上，現場和 handler 都直接往下疊，不換。code：`handler(regs);`
  6. 第 2 次中斷結束，回到 softirq。它不是最外層，所以不會再開一層 softirq。
  7. softirq 做完，`sp` 回 task stack，還原現場，task 繼續跑。
- `code.cite` 用 `arch/arm64/kernel/entry-common.c`，照抄 `do_interrupt_handler()` 的四行：`if (on_thread_stack())`、`call_on_irq_stack(regs, handler);`、`else`、`handler(regs);`。
- legend：「大小不按比例，省略 `call_on_irq_stack` 在 task stack 上留的一小塊連結。情境是舉例：打斷的是 kernel 裡的 task，而且它沒有關 BH。」
- 圖前用一句話說「第 4 步是 softirq，第 3 回會細講，這裡只看 stack」。圖後接「現場留在 task stack，只有呼叫鏈在 IRQ stack」。
- 要改的 ref（都在第 3 節）：`st-task` → `stk-<左框的現場>`；`st-irq` → `stk-<右框的 handler>`。
- 要讀的原始碼：`arch/arm64/kernel/entry-common.c` 的 `__el1_irq()`、`do_interrupt_handler()`；`arch/arm64/kernel/entry.S` 的 `call_on_irq_stack`、`kernel_entry`；`arch/arm64/kernel/irq.c` 的 `do_softirq_own_stack()`；`kernel/softirq.c` 的 `__irq_exit_rcu()`、`invoke_softirq()`。

#### 圖 2：pc（tree，取代 pc，沿用同一個 id）
- 看完會懂：把 `preempt_count` 印成十六進位，每一段數字就是一種脈絡；看哪一段不是 0，就知道現在在哪裡。
- 位置：第 2 節「讓中斷前後各記一筆帳」，現在 `pc` 的位置。舊圖把低位畫在左邊，和十六進位的寫法相反，讀者沒辦法直接對著 `0x1000001` 看；手機還要左右捲。
- 內容草稿：
  - 最上面一列欄標題，由左到右從高位到低位：「NMI」「hardirq」「硬中斷關閉」「softirq」「preempt」。第二列小字是 bit：28–31、24–27、16–23、8–15、0–7。位數依序是 1、1、2、2、2 個十六進位數字。
  - 下面三列是本章量到的值，每列一個標題 `text` 加五個相連的 box，box 裡只放數字，不是 0 的用 `accent`：
    - 「handler 裡 0x01000001」：0｜1｜00｜00｜01
    - 「softirq 裡 0x00000101」：0｜0｜00｜01｜01
    - 「只是關掉 BH 0x00000200」：0｜0｜00｜02｜00
  - hot：第一列的 hardirq 那格。
  - legend：「三個值都是本章實測。欄寬照十六進位的位數。前兩列最右邊的 1 是被打斷的 idle 原本就有的。」
- 圖後一句：同一欄，正在處理 softirq 加 1，只是關掉 BH 加 2，第 3 回會用到。
- 和 Ch6 第 5 回 `pc` 的分工：那張講另外 32 個 bit 的 need_resched 為什麼反著存；這張只讀計數的分欄。
- 要改的 ref（第 2 節）：`pc-soft`、`pc-hdis`、`pc-hard` 改指新圖的三個欄標題。欄標題沿用 `soft`、`hdis`、`hard` 這三個物件 id，ref 就不用改。
- 要讀的原始碼：`include/linux/preempt.h` 的檔頭註解與 `NMI_BITS`、`HARDIRQ_SHIFT`；arm64 選了 `HAS_SEPARATE_PREEMPT_RESCHED_BITS`，所以 NMI 是 4 個 bit。

#### 圖 3：eoi（timeline，取代 gs）
- 看完會懂：「降優先權」和「解除 active」是兩件事；EOImode 1 只是把前一件提早做，同一條中斷仍然被 active 擋到最後。
- 位置：第 4 節「向中斷控制器問號碼、回報完成」，現在 `gs` 的位置。舊表在描述過程（時間點 × 模式），所以取代，不並存。
- 內容草稿（同一條橫軸，三條 `vline`，線頂 `text`：「讀 IAR」「handler 開始」「handler 結束」；建議 x = 60、140、300）：
  - 最上面一條共用 bar「CPU 自己關著中斷」（`plain`），從左端蓋過三條線。
  - 上組標題「EOImode 0：一次寫完」。bar「優先權升高」從 IAR 到 handler 結束（`warn`）；bar「active」同樣長（`accent`）。右端 `text`「寫 EOIR」。
  - 下組標題「EOImode 1：分兩次寫」。bar「優先權」只從 IAR 到 handler 開始（`warn`），右邊接 `text`「先寫 EOIR」；bar「active」到 handler 結束（`accent`），右端 `text`「再寫 DIR」。
  - hot：下組的兩條 bar。
  - legend：「不按比例。優先權升高時，GIC 不送同級或更低的中斷；active 時，GIC 不送同一條。畫的是 SPI，沒有開 pseudo-NMI。」
- 圖後必須講清楚：handler 執行時 CPU 本身關著中斷，所以在 host 上，提早降優先權不會讓一般中斷插進 handler。分兩步的主要用處是讓 hypervisor 把「解除 active」交給 guest。原文第 95 行的說法要一起改（見「正文錯誤」1）。
- 要改的 ref（都在第 4 節）：`gs-iar` → 「讀 IAR」那條線；`gs-ack` → 下組「先寫 EOIR」；`gs-flow` → 「handler 開始」那條線；正文 `r('gs-ack', …)` 同樣改。
- 要讀的原始碼：`drivers/irqchip/irq-gic-v3.c` 的 `gic_complete_ack()`（含上面的長註解）、`gic_eoi_irq()`、`gic_eoimode1_eoi_irq()`、`gic_init_bases()`；`arch/arm64/kernel/entry-common.c` 的 `el1_interrupt()`（寫 `DAIF_PROCCTX_NOIRQ`）。

#### 不改的舊圖
- path：六站的路線圖，一眼看完，是本回的目錄。
- x：兩個關卡的先後，節點少；條件在前後文的程式碼裡。
- ctx：全章查值用的總表，保留。

### 第 2 回 從硬體號碼找到你的 handler
- 最難懂的一點：呼叫 handler 時已經放掉鎖，靠一個旗標擋住另一顆 CPU；被擋掉的那一次由誰補做。

#### 圖 1：inp（timeline，取代 ip）
- 看完會懂：CPU1 看到「處理中」就記一筆然後離開，不等；CPU0 做完看到那一筆，請 GIC 再送一次，所以事件沒有掉。
- 位置：第 4 節「跑完這條線上的所有 handler」，現在 `ip` 的位置。舊圖三個方塊只有一顆 CPU，看不到「擋住誰」。
- 內容草稿（橫軸時間）：
  - 列 1「CPU0」：bar「設旗標」（持鎖，`warn`，短）｜ bar「handler（不持鎖）」（`accent`，長）｜ bar「清旗標、補送」（持鎖，`warn`）。
  - 列 2「處理中 INPROGRESS」：一條 bar「1」，從第一段末到第三段前半（`accent`），其餘不畫。
  - 列 3「CPU1」：中段一條短 bar「記一筆就走」（`warn`），落在 CPU0 的 handler 期間；右端一條 bar「handler」（`ok`），在 CPU0 補送之後才開始。
  - 列 4「記著一次 PENDING」：bar「1」，從 CPU1 記下到 CPU0 補送（`warn`）。
  - 兩條 `vline`：「第二次中斷到 CPU1」、「補送」。
  - hot：CPU1 的短 bar 和 PENDING 的 bar。
  - legend：「不按比例。情境是 MSI 中斷（LPI）剛被改派到 CPU1：LPI 沒有 active 狀態，所以第一次還沒做完，第二次就能送到別顆 CPU。一般 SPI 在 GIC 上仍是 active，不會走到這裡。」
- 圖前引用正文的「硬體號碼 8192 起是 LPI」。圖後接「鎖只用來改狀態」那句手法。
- 要改的 ref（第 4 節）：`ip-on` → 「設旗標」；`ip-run` → CPU0 的 handler；`ip-off` → 「清旗標、補送」。
- 要讀的原始碼：`kernel/irq/handle.c` 的 `handle_irq_event()`；`kernel/irq/chip.c` 的 `handle_fasteoi_irq()`、`irq_can_handle_pm()`；`kernel/irq/resend.c` 的 `check_irq_resend()`、`try_retrigger()`；`drivers/irqchip/irq-gic-v3-its.c` 的 `its_irq_domain_alloc()`（設 `IRQD_RESEND_WHEN_IN_PROGRESS`）。

#### 圖 2：dom（tree，取代 dom，沿用同一個 id）
- 看完會懂：兩顆控制器都有 27 號，所以硬體號碼會撞；每顆控制器各有一張翻譯表，翻出來的 virq 全機不重複。
- 位置：第 2 節「把硬體號碼翻成 kernel 號碼」，現在 `dom` 的位置。舊圖只有一顆控制器，看不出為什麼需要兩套號碼。
- 內容草稿：
  - 左邊上下兩個無 label 外框。上框名稱「GIC 的 domain」，內有 box「27」「232」（sub「hwirq」）。下框名稱「GPIO 控制器的 domain」，內有 box「27」。
  - 右邊一欄三個 box：「virq 11」（sub arch_timer）、「virq 22」（sub ch08）、「virq 30」（sub 某個按鍵）。
  - 三個箭頭由左到右，不交叉。兩個「27」用 `accent`，hot。
  - legend：「27→11、232→22 是本章實測。GPIO 那一組是舉例。」
- 圖後補一句舊圖的資訊：每張翻譯表裡，小號碼用陣列，大號碼用 radix tree，程式碼就是上面那兩支。
- 要改的 ref（第 2 節）：`d-lin`、`d-tree` 移除；`d-desc` → `dom-<virq 22>`。
- 要讀的原始碼：`kernel/irq/irqdomain.c` 的 `__irq_resolve_mapping()`；`include/linux/irqdomain.h` 的 `struct irq_domain`；數字見 `verify/ch08-timer-b1.expected` 和本回 verify。

#### 不改的舊圖
- desc：欄位卡，三種角色各一格，清楚。
- t：依 INTID 範圍查值，表格合適。
- ff：流程的四站，和程式碼逐行對應，清楚。
- sp：判斷門檻只有三格。中斷風暴的樣子在第 4 回 `storm` 畫。
- `disable_irq()` 先記著不碰硬體：一句話就懂，不加圖。

### 第 3 回 回去之前把剩下的做完
- 最難懂的一點：為什麼一定要先把待辦清成 0，才開中斷。

#### 圖 1：take（anim，取代 hs）
- 看完會懂：先拿走整份待辦再清空，之後新登記的不會被自己清掉；做完再看一次就補得到。
- 位置：第 2 節「開著中斷把待辦做完」，現在 `hs` 的位置（講巢狀那段之後）。
- 物件：外框「待辦 pending（每顆 CPU 一份）」內兩個小 box「TIMER」「NET_RX」，有登記是 `warn`，沒有是 `mute`；外框「這一輪要做的」內同樣兩個 box；box「硬中斷：關著／開著」；box「正在跑：…」。
- 步驟草稿：
  0. handler 登記了 NET_RX。中斷快結束，硬中斷還關著。
  1. 把整份待辦抄到「這一輪」。code：`pending = local_softirq_pending();`
  2. 待辦清成空的。code：`set_softirq_pending(0);`
  3. 現在才開中斷。code：`local_irq_enable();`
  4. 照「這一輪」跑 `net_rx_action`。code：`h->action();`
  5. 跑到一半又來一個中斷，它再登記一次 NET_RX。待辦是乾淨的，記得住。它不是最外層，登記完就走。
  6. 這一輪做完，關中斷，再看一次待辦：不是空的。code：`local_irq_disable();`
  7. 回到開頭再做一輪。code：`goto restart;`
- `code.cite` 用 `kernel/softirq.c`，照抄 `handle_softirqs()` 的這幾行，照原始碼的先後排列。
- legend：「只畫 10 個向量中的兩個。省略預算檢查，見下一節。」
- 圖後一句反例：如果做完才清，第 5 步登記的那一次會被一起清掉，封包就停在佇列裡等下一次。
- 要改的 ref（第 2 節）：`hs-take` → `take-<待辦外框裡的 NET_RX>`；`hs-run` → `take-<正在跑>`。
- 要讀的原始碼：`kernel/softirq.c` 的 `handle_softirqs()`、`softirq_handle_begin()`、`__irq_exit_rcu()`、`__raise_softirq_irqoff()`。

#### 圖 2：bg（timeline，取代 bg，沿用同一個 id）
- 看完會懂：前 10 輪卡著被打斷的 A；預算用完以後，剩下的由 `ksoftirqd` 做，A 可以和它輪流。
- 位置：第 3 節「超過預算就交給普通的 thread」，現在 `bg` 的位置。舊圖只說「交給誰」，看不到 A 的處境。
- 內容草稿（同一顆 CPU，三列）：
  - 列 1「task A」：bar「A」（`ok`）｜空｜ bar「A」｜空｜ bar「A」。
  - 列 2「中斷尾端」：第一段空白處一條 bar「第 1–10 輪」（`warn`）。
  - 列 3「ksoftirqd」：後面的空白處兩條 bar「再做幾輪」（`accent`）。
  - 兩條 `vline`：「中斷」、「預算用完」。
  - hot：「第 1–10 輪」。
  - legend：「不按比例，同一時刻只有一列在跑。假設 softirq 每輪都又把自己排進去，之後沒有新的中斷。超過 2 ms 或有人要排程時，不到 10 輪就會停。」
- 圖後接正文原有的實測（1..10 在 `swapper/1`、11..30 在 `ksoftirqd/1`），說明實測裡的 A 是 idle。
- 要改的 ref（第 3 節）：`bg-chk`、`bg-again` → 「第 1–10 輪」那條 bar；`bg-ks` → 第一條 ksoftirqd 的 bar。
- 要讀的原始碼：`kernel/softirq.c` 的 `handle_softirqs()` 尾端、`run_ksoftirqd()`、`wakeup_softirqd()`。

#### 圖 3：dead（timeline，新增）
- 看完會懂：同一顆 CPU 上，softirq 等的那把鎖在被它打斷的人手上，所以永遠等不到；`_bh` 版讓 softirq 延到放鎖之後才跑。
- 位置：第 4 節「用關掉 BH 保護共用資料」，「答案是持鎖期間禁止本 CPU 跑 softirq」那一段之前。
- 內容草稿（上下兩組，一條 `vline` 貫穿，線頂 `text`「中斷，登記 softirq」）：
  - 上組標題「spin_lock()」：bar「A 拿著鎖」（`accent`）｜ vline ｜ bar「softirq 原地等這把鎖，永遠等不到」（`red`）到右端。
  - 下組標題「spin_lock_bh()」：bar「A 拿著鎖」（`accent`）｜ vline ｜ bar「A 做完」（`accent`）｜ bar「softirq 拿到鎖」（`ok`）｜ bar「A」。
  - 下組在 A 和 softirq 之間加 `text`「放鎖、打開 BH」。
  - hot：上組的紅色 bar。
  - legend：「不按比例，兩組都是同一顆 CPU。省略 handler 本身的時間。softirq 在別顆 CPU 上跑時只是等一下，不會死鎖。」
- 要讀的原始碼：`include/linux/spinlock_api_smp.h` 的 `__raw_spin_lock_bh()`、`__raw_spin_unlock_bh()`；`kernel/softirq.c` 的 `__local_bh_enable_ip()`（非 RT 版）、`__irq_exit_rcu()`。

#### 不改的舊圖
- v：10 個向量查值用。
- lk：鎖的選法查值用；`dead` 補「為什麼」。

### 第 4 回 讓 handler 可以睡覺
- 最難懂的一點：level 中斷的來源要到 thread 裡才清得掉，所以線必須一路遮到 thread 做完。

#### 圖 1：storm（timeline，取代 os）
- 看完會懂：不遮的話，線一直拉著，CPU 反覆進中斷，thread 輪不到；遮住以後 thread 才有機會去清來源。
- 位置：第 3 節「做完之前遮住這條線」，現在 `os` 的位置。舊圖只畫有 ONESHOT 的順序，看不到「沒有會怎樣」；本章的實測又是 edge 觸發，讀者沒看過 level 的情況。
- 內容草稿（上下兩組，同一條橫軸）：
  - 上組標題「沒有 ONESHOT」。列「裝置的線」：一條 bar「拉著」到右端（`warn`）。列「CPU」：六到七條短 bar 連著排（`red`），不寫字，列尾 `text`「一直進中斷」。列「thread」：一條 bar「輪不到」（`mute`）。
  - 下組標題「有 ONESHOT」。列「裝置的線」：bar「拉著」，到 thread 清掉來源為止（`warn`）。列「GIC 遮住」：bar 從硬中斷開始到 thread 做完（`accent`）。列「CPU」：短 bar「硬中斷」（放不下就把字放旁邊）｜ bar「thread：清掉來源」（`ok`）。
  - `vline` 一條在下組右側：「解開」，位置在「裝置的線」結束之後。
  - hot：上組的短 bar、下組的「GIC 遮住」。
  - legend：「不按比例。假設 thread 和中斷在同一顆 CPU，來源只能在 thread 裡清掉。上組是推論，本章沒有實際製造。」
- 圖後引用 codeviz 的逐步頁看每一步的狀態值，再接正文的實測表 `ex`，並說明實測用 edge。
- 要改的 ref（第 3 節）：`os-hard` → 「硬中斷」；`os-wait` → 下組「thread：清掉來源」；`os-thr` → 「解開」那條線。
- 要讀的原始碼：`kernel/irq/chip.c` 的 `handle_fasteoi_irq()`、`cond_unmask_eoi_irq()`、`unmask_threaded_irq()`；`kernel/irq/manage.c` 的 `irq_finalize_oneshot()`、`irq_thread_fn()`、`__setup_irq()` 拒絕 `handler=NULL` 的註解。

#### 圖 2：merge（timeline，新增）
- 看完會懂：旗標只有一格，thread 忙的時候來三次中斷，之後只多跑一次。
- 位置：第 2 節「叫醒 thread 而且不漏掉」，「注意 `IRQTF_RUNTHREAD` 是一個 bit 不是計數器」那一段之後。
- 內容草稿：
  - 列 1「中斷」：四條很短的 bar，標 1、2、3、4（`warn`）。第 1 條在左端；2、3、4 都落在第一次 thread_fn 期間。
  - 列 2「RUNTHREAD」：一條很短的 bar「1」（第 1 次中斷到 thread 取走）；一條 bar「1」從第 2 次中斷到第一次 thread_fn 結束（`accent`）。
  - 列 3「thread」：bar「第一次 thread_fn」（`ok`）｜ bar「第二次 thread_fn」（`ok`）｜ bar「睡」（`mute`）。
  - hot：第二條 RUNTHREAD。
  - legend：「不按比例。情境是舉例：edge 中斷、沒有 ONESHOT，中斷和 thread 在不同 CPU。加了 ONESHOT 時，2、3、4 會停在 GIC，也是合併成一次。」
- 圖後接正文原有結論：thread_fn 要把裝置裡積著的事件全部處理完。第 5 回的 `PENDING` 是同一個手法，可以引用這張圖。
- 要讀的原始碼：`kernel/irq/handle.c` 的 `__irq_wake_thread()`；`kernel/irq/manage.c` 的 `irq_wait_for_interrupt()`、`irq_thread()`。

#### 不改的舊圖
- pr：三種執行者的先後，查值用。
- wk：三個狀態各管什麼，欄位卡合適。
- ex：實測數字。
- fc、rg：給寫 driver 的人查，表格合適。
- 不做 `anim`：逐步的狀態變化已經在 codeviz 的 oneshot 頁。

### 第 5 回 交給共用的 worker
- 最難懂的一點：pool 怎麼知道「該再叫一個 worker」：一個計數器，睡著減 1，醒來加 1，減到 0 而且還有工作才叫人。

#### 圖 1：arch（tree，取代 arch，沿用同一個 id）
- 看完會懂：workqueue 沒有自己的 thread；兩個 workqueue 的工作會進同一個 pool，在哪顆 CPU 上排，就進哪顆 CPU 的 pool。
- 位置：第 1 節「用共用的 thread 池執行任意函式」，現在 `arch` 的位置。舊圖一條直線，每種只有一個，看不出「共用」。
- 內容草稿：
  - 上排兩個 box：「workqueue 甲」（sub「檔案系統的」）、「workqueue 乙」（sub「某個 driver 的」）。
  - 中排兩個 box：「CPU0 的 pool」「CPU1 的 pool」（sub「待辦清單」，`accent`）。
  - 下排每個 pool 下兩個 box「kworker」（`ok`），共四個。
  - 箭頭：甲、乙各指向兩個 pool（四條，中間會交叉，但不能穿過 box）；每個 pool 指向自己的兩個 kworker。
  - hot：兩個 pool。
  - legend：「只畫一般優先權、綁 CPU 的 pool。每顆 CPU 另有一個 highpri 的，unbound 和 BH 的 pool 也省略。kworker 的數量會變。」
- 沒有舊 ref 要改。
- 要讀的原始碼：`kernel/workqueue.c` 的 `cpu_worker_pools`、`NR_STD_WORKER_POOLS`、`__queue_work()`（`per_cpu_ptr(wq->cpu_pwq, cpu)` → `pwq->pool`）。

#### 圖 2：cm（anim，取代 cm，沿用同一個 id）
- 看完會懂：有人在跑就不叫人；在跑的人睡著，計數變 0，才叫下一個；人太多時，先做完的那個自己去休息。
- 位置：第 3 節「只在沒人在跑的時候多叫一個」，現在 `cm` 的位置。舊圖只有一次減 1，沒有「醒來變 2、再收回 1」。
- 物件：外框「CPU1 的待辦清單」內三個小 box「甲」「乙」「丙」；box「K1」「K2」（sub 寫「閒／跑甲／等磁碟」）；box「正在跑的：0」（顯示 `nr_running`）。
- 步驟草稿：
  0. 清單有甲、乙、丙。K1 和 K2 都閒著，K1 剛被叫醒。
  1. K1 拿走甲開始跑，計數變 1。還有乙和丙，但有人在跑，不叫人。code：`return !list_empty(&pool->worklist) && !pool->nr_running;`
  2. 甲要等磁碟，K1 睡著。排程器通知 pool，計數變 0。code：`pool->nr_running--;`
  3. 清單還有東西、沒有人在跑，所以叫醒 K2。code：`if (kick_pool(pool))`
  4. K2 拿走乙，計數變 1。CPU 沒有閒著。
  5. 磁碟好了，K1 醒來接著跑甲，計數變 2。暫時多一個人。code：`worker->pool->nr_running++;`
  6. K1 做完甲。清單還有丙，但計數是 2，K1 不拿，回去閒著，計數變 1。code：`return !list_empty(&pool->worklist) && (pool->nr_running <= 1);`
  7. K2 做完乙，計數是 1，接著拿丙。
- `code.cite` 用 `kernel/workqueue.c`。五行分屬 `need_more_worker()`、`wq_worker_sleeping()`、`wq_worker_running()`、`keep_working()`，每行縮排照抄。
- legend：「情境是舉例，程式碼取自四個函式。省略叫醒之後等 CPU 的時間。沒有閒著的 worker 時會先建一個新的，這裡沒畫。」
- 圖後接「反面：worker 一直忙算、不睡」那段：停在第 1 步，計數一直是 1，乙和丙就排隊。
- 要改的 ref（第 3 節）：`cm-sleep` → `cm-<計數 box>`；`cm-kick` → `cm-<K2>`。
- 要讀的原始碼：`kernel/workqueue.c` 的 `need_more_worker()`、`keep_working()`、`worker_thread()`、`wq_worker_sleeping()`、`wq_worker_running()`、`worker_set_flags()`、`kick_pool()`。

#### 圖 3：devm（timeline，新增）
- 看完會懂：`remove()` 返回之後才 `free_irq()`，所以「已經釋放資料」和「中斷真的停了」之間有一段危險時間。
- 位置：第 5 節「收尾時保證沒有人還在用」，「`devm_request_irq()` 的陷阱」那一段之後。
- 內容草稿（上下兩組，同一條橫軸）：
  - 上組標題「交給 devm 自己收」。列「driver」：bar「取消 work」（`plain`）｜ bar「釋放資料」（`plain`）｜ bar「remove() 返回後 free_irq」（`accent`，太長就把字放下方）。列「中斷會不會來」：bar「還會進來」從左端到 free_irq（`warn`），其中「釋放資料」之後那一段另畫成 `red`，標「讀到已釋放的記憶體」。
  - 下組標題「先停中斷」。列「driver」：bar「devm_free_irq」（`accent`）｜ bar「取消 work」｜ bar「釋放資料」。列「中斷會不會來」：bar「還會進來」只到 `devm_free_irq` 為止（`warn`），之後 bar「不會了」（`ok`）。
  - hot：上組的紅色段。
  - legend：「不按比例。假設資料是 remove() 自己 kfree 的，裝置端也沒有先關中斷。本章沒有重現這個錯誤。」
- 圖後一句：取消 work 之後，中斷還可能再排一次 work，那也會碰到已釋放的資料。
- 要讀的原始碼：`drivers/base/dd.c` 的 `__device_release_driver()`、`device_remove()`、`device_unbind_cleanup()`（裡面的 `devres_release_all()`）；`kernel/irq/devres.c` 的 `devm_free_irq()`；`kernel/irq/manage.c` 的 `__free_irq()`；`kernel/workqueue.c` 的 `cancel_work_sync()`。

#### 不改的舊圖
- pd：三格講清楚 PENDING 何時設、何時清。「合併成一次」的時間圖在第 4 回 `merge`，這裡引用就好。
- m：實測數字。
- td、sel：查順序、查選擇用；`devm` 只補「順序錯了會怎樣」。
- 第 4 節不加圖：BH workqueue 的脈絡和 softirq 相同，一句話就懂。

### 正文錯誤（製作者不要自己改，除非主 agent 授權）
1. `ch01-irq-entry.js:95`「優先權先降回來，別的中斷可以進來」：handler 執行時 CPU 本身關著中斷。`el1_interrupt()` 寫 `DAIF_PROCCTX_NOIRQ`，要到 `handle_softirqs()` 的 `local_irq_enable()` 才開。建議改成「GIC 端不再擋別的中斷，但 CPU 仍關著中斷，所以 host 上看不出差別；主要用處是讓 hypervisor 把『解除 active』交給 guest」。畫 `eoi` 時必須一起改。
2. `ch04-threaded-irq.js:65`「無限重入」：不是重入，是返回後立刻再中斷一次。同一條中斷在 eoi 之前不會再送。建議改成「一直重複中斷」。
3. `ch02-genirq.js:74`「等 `enable_irq()` 時補送」：只有 edge 這樣。`check_irq_resend()` 對 level 直接清掉 `IRQS_PENDING` 並返回，由硬體自己再送。建議加「（edge；level 的線還拉著，硬體會自己再送）」。
4. `ch02-genirq.js:61` LPI 的 flow handler 寫「依上層 domain 設定」：`gic_irq_domain_map()` 的 `LPI_RANGE` 分支直接設 `handle_fasteoi_irq`。建議改成 `handle_fasteoi_irq`。`irq-gic-its-msi-parent.c`、`irq-msi-lib.c`、`drivers/pci/msi/irqdomain.c` 裡搜尋不到改寫 handler 的地方；沒有在執行中的 MSI 中斷上看過。

製作時的修正（2026-12-25）：第 3 回 `take` 的例子由 NET_RX 改成 TASKLET。`net_rx_action()` 執行期間，`____napi_schedule()` 只掛進 `poll_list`，不會再登記 NET_RX；`__tasklet_schedule_common()` 每次都登記。

#### 補圖結果（2026-12-25）
- 完成 13 張：stk（動畫）、pc、eoi、inp、dom、take（動畫）、bg、dead、storm、merge、arch、cm（動畫）、devm。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：handler 執行時 CPU 關著中斷；LPI 的 flow handler；level 中斷由硬體再送；「無限重入」改成返回後再中斷；GICv3 的 domain 全走 radix tree；softirq 是做滿 10 輪。
- 未驗證：storm 上組、dead、devm 的情境照原始碼推得，沒有在 VM 重現。
