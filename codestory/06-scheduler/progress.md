# Ch6 進度

- [x] 第 1 回 classes。實測：`verify/ch06-class-b1`、`apps/ch06-lab/starve.c`。
- [x] 第 2 回 virtual-time。實測：`apps/ch06-lab/trio.c`、`apps/ch06-lab/pick.json`。
- [x] 第 3 回 pick-eevdf。實測：`verify/ch06-pick-b1`、`apps/ch06-lab/trace.sh`。
- [x] 第 4 回 sleep-wake。實測：`verify/ch06-place-b1`、`verify/ch06-delay-b1`。
- [x] 第 5 回 preemption。實測：`verify/ch06-preempt-full-b1`、`verify/ch06-preempt-lazy-b1`、`apps/ch06-lab/trace-wake.sh`。
- [x] 第 6 回 group-server。實測：`apps/ch06-lab/group.c`、`starve.c`。
- [x] codeviz：`intro`、`overview`、`eevdf`（detail 1 個，數值來自 `apps/ch06-lab/pick.json`）。
- [x] lab：`apps/ch06-lab/lab.sh`，2026-12-25 跑過；`/trio 0 1 2` 也跑過（41.0、32.8、26.2）。

## 注意
- `trace.sh` 會覆寫 `pick.json`。重跑後圖解頁數值會變，第 2、3 回正文寫死的快照數值要一起改。
  `gen-eevdf.js` 由前後兩次快照推回挑選當下的樹，並檢查 40 次都和 kernel 相同；它寫死了第 16 次是唯一「換人且最左不合格」的例子，資料變了會報錯。
  `pick.json` 是加上「比對最早合格 deadline」那段之前錄的；比對本身另外用同一份資料跑過（40 次全部相同）。

## 未確認
- `sched_ext` 只讀原始碼：`B1` 沒有開 `CONFIG_SCHED_CLASS_EXT`；`B3` 已開，但沒有實際載入過 BPF 排程器。要驗證，在 `B3` 上跑 `tools/sched_ext` 的 `scx_simple`（能不能直接跑也未驗證）。
- 自訂 slice 對喚醒延遲的效果：需要實機 `cyclictest` 或 `perf sched latency`。
- `CONFIG_DEBUG_PREEMPT` 的警告沒有觸發過。
- fair server 開啟時量到 5.2–5.5%，高於 50/1000。查法：ftrace 記 `sched_switch`，量 server 每次實際跑多久。

## 審查修正（2026-12-25）
- P1-1 到 P1-4 和 P2 已修。`starve.c` 加量 `sched_rt_runtime_us=500000`（FIFO 仍 100%）。

## 剩下
- chapter-review（由主 agent 派）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`apps/ch06-lab/pick.json`、`codeviz/06-scheduler/` 的三個產生器。
`eevdf.html` 已經逐步演過連續 7 次挑選（樹、curr、每個 task 的 v 和 d），`overview.html` 演過「tick → 立旗標 → 換人 → 喚醒」。本章的圖不重做這兩條主線。
快照數字的單位是 ms，以第 1 次快照的最小 vruntime 為 0，全部由 `pick.json` 算出。重跑 `trace.sh` 會改掉這些數字。
新圖的 ref 寫法是 `圖id-物件id`。每張圖下面列出要改的舊 ref。寬度一律 390。避開 Ch4 r5 `oncpu`、Ch2 r3 `prune`。

### 第 1 回 先分種類，再分先後
- 最難懂的一點：類別之間完全不比較 task。前面的類別有一個人，後面排再多人都輪不到。

#### 圖 1：ask（tree，新增）
- 看完會懂：每個類別有自己的隊伍；CPU 由上往下問，第一個有人的類別就給答案，下面的不會被問到。
- 位置：第 3 節，`__pick_next_task()` 程式碼之後、`fp` 之前。
- 內容草稿：
  - 一個無 label 的外框，名稱 `text`「一顆 CPU 的 runqueue」。框內左欄由上到下五個 box：stop、dl、rt、fair、idle。
  - 右欄是各自的隊伍：stop「空」、dl「空」（都用 `mute`）；rt 一個 box「R」（`ok`）；fair 三個 box a、b、c（`plain`）；idle 一個 box「idle task」。
  - 左欄的箭頭只畫 stop→dl→rt（標「沒人，問下一個」）。rt→R 的箭頭標「有人，就是它」。rt 之後沒有箭頭，fair、idle 用淡色，旁邊 `text`「這次不會問到」。
  - hot：rt、R。
  - legend：「B1 沒有 ext。只畫逐類詢問的路；全是一般 task 時走捷徑，見下一張圖。隊伍的真正形狀不同：rt 是陣列加串列，fair 是樹。」
- 圖後一句接回正文：三個一般 task 排再久也不影響 R 先跑；下一張圖講什麼時候可以不用逐類問。
- 要讀的原始碼：`kernel/sched/core.c` 的 `__pick_next_task()`（`for_each_active_class` 迴圈，`if (p)` 就 return）；`include/asm-generic/vmlinux.lds.h` 的 `SCHED_DATA`（順序）。

#### 圖 2：rtq（tree，取代 rtq，沿用同一個 id）
- 看完會懂：bitmap 的第幾個 bit 是 1，就代表第幾條串列有人；找到第一個 1，拿那條串列的第一個 task，不必看有幾個 task。
- 位置：第 4 節，現在 `rtq` 的位置。舊圖只有四格文字，看不到 bit 和串列的對應，也沒有 task；手機還要左右捲。
- 內容草稿：
  - 四列，由上到下是索引 0、49、89、98（使用者能設的優先權是 1–99，對應 98–0）。每列三欄：左「bit」小 box（0 或 1）、中「queue[索引]」box、右邊是串列上的 task。
  - 索引 0：bit 0，空。索引 49：bit 1，queue[49] → R1 → R2。索引 89：bit 1，queue[89] → R3。索引 99：bit 0，空。
  - 列與列之間放 `text`「⋮」。bit 0 的列用 `mute`。
  - hot：索引 49 的 bit、queue[49]、R1。R1 旁 `text`「下一個跑」。
  - legend：「只畫 100 條中的 4 條。索引 = 99 − 使用者設的優先權，所以 49 是優先權 50，89 是優先權 10。」
- 圖後一句：SCHED_RR 時間片用完時，R1 移到同一列的尾端，下一個變成 R2；R3 仍然輪不到。
- 要改的 ref：`q-bm` → `rtq-<索引 49 的 bit>`；`q-0`、`q-1`、`q-2` → `rtq-<queue[49]>`；第二段程式碼的 `q-1` → `rtq-<R1>`。
- 要讀的原始碼：`kernel/sched/rt.c` 的 `pick_next_rt_entity()`、`task_tick_rt()`、`requeue_rt_entity()`；`kernel/sched/syscalls.c:26`（`prio = MAX_RT_PRIO - 1 - rt_prio`）；`kernel/sched/sched.h` 的 `struct rt_prio_array`。

#### 不改的舊圖
- cls：查「誰在哪一類」，表格合適。
- sec：六張表相鄰、指標加一就是下一類，形狀清楚。
- fp：捷徑的條件分岔，和 ask 互補。
- s：四步呼叫順序，夠清楚。

### 第 2 回 用虛擬時間記帳
- 最難懂的一點：V 是什麼、lag 的正負代表誰欠誰。全回只有公式和表格，沒有一張圖把三個 task 和 V 放在同一條軸上。

#### 圖 1：vt（timeline，取代 vt，沿用同一個 id）
- 看完會懂：跑一樣久的實際時間，權重大的錶只走一點，權重小的走很多；要讓三支錶齊頭，權重大的就得跑比較久。
- 位置：第 2 節，現在 `vt` 的位置。舊表在描述長度，直接畫長度比較好懂。
- 內容草稿：
  - 上半標題 `text`「實際時間：各跑 2.5 ms」。三條一樣長的 bar：hog-c、hog-a、hog-b。
  - 下半標題 `text`「vruntime 走了多少」。三條 bar 用同一個比例尺：hog-c 0.8、hog-a 2.5、hog-b 7.6。
  - 比例尺建議 34px = 1 ms，左邊留 100px 給名稱和權重；bar 右邊用 `text` 寫數字。hog-b 的 bar 是 258px，數字放 bar 下方或 bar 內。
  - legend：「長度按比例。算式：2.5 × 1024 / 權重。」
- 要改的 ref：`vt-c`、`vt-a`、`vt-b` → 下半三條 bar 的 `vt-<id>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `calc_delta_fair()`、`update_curr()`；`kernel/sched/core.c` 的 `sched_prio_to_weight[]`。

#### 圖 2：lag（timeline，新增）
- 看完會懂：V 是一條公平線。在線左邊的 task 用得比該得的少，kernel 欠它，可以挑；在線右邊的已經多拿，要等線追上來。
- 位置：第 4 節「判斷一個 task 有沒有資格被挑」，定義 lag 和 eligible 的那一段之後、程式碼之前。
- 內容草稿（數字是第 5 次快照）：
  - 橫軸是 vruntime，範圍 1 到 4，建議 x = 80 + (v − 1) × 95。一條 `vline` V = 3.35，貫穿三列，線頂 `text`「V = 3.35（公平線）」。
  - 三列，每列一條從 v 畫到 V 的 bar，bar 就是 lag：
    - hog-b：v = 1.18，bar 在線的左邊，`ok`，`text`「欠它 2.17，合格」。
    - hog-c：v = 3.42，bar 在線的右邊，很短（約 6px），`warn`，`text`「多拿 0.07，不合格」。
    - hog-a：v = 3.86，bar 在線的右邊，`warn`，`text`「多拿 0.51，不合格」。
  - legend：「單位 ms。V 是加權平均，不是三個點的中點：hog-c 權重最大，所以 V 靠近它。」
- 圖後一句：把三個 lag 各乘上自己的權重再相加會是 0（335 × 2.17 − 3121 × 0.07 − 1024 × 0.51，四捨五入後約為 0），多拿的總和等於被欠的總和。
  精確值：2.174、−0.067、−0.507，乘權重後約 728、−209、−519。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `vruntime_eligible()` 和它上方的註解（lag_i ≥ 0 ⇔ V ≥ v_i）、`avg_vruntime()`；`apps/ch06-lab/pick.json` 第 5 筆。

#### 圖 3：vd（timeline，取代 d）
- 看完會懂：合格看 bar 的左端在不在 V 左邊，先後看 bar 的右端誰最早；兩件事看的是不同的端點。
- 位置：第 5 節「給每個 task 一張到期日」，現在 `d` 的位置。
- 內容草稿（和 lag 同一次快照，讀者可以接著看）：
  - 橫軸是 vruntime，範圍 1 到 5.5，建議 x = 80 + (v − 1) × 64。`vline` V = 3.35。
  - 每列一條從 v 到 deadline 的 bar：hog-c 3.42→3.88、hog-b 1.18→5.02、hog-a 3.86→5.26。左端標 v，右端標 d。
  - hog-b 用 `ok`，另外兩條用 `mute`。hog-c 旁 `text`「到期最早，但起點在 V 右邊」；hog-b 旁 `text`「唯一合格，挑它」。
  - legend：「bar 是這次要求還剩下的部分。剛發新到期日時，長度是 slice 1.4 ms × 1024 / 權重：hog-c 0.46、hog-a 1.4、hog-b 4.3。hog-b 已經用掉一點，所以比 4.3 短。」（舊表的三個數字搬到這裡）
- 要改的 ref：`d-c`、`d-a`、`d-b` → `vd-<三條 bar>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `update_deadline()`、`pick_eevdf()` 的兩個條件註解；`pick.json` 第 5 筆。
- 和 lag 的分工：lag 只教合格，不出現 deadline；vd 才加上右端。做的時候兩張的列順序、顏色要一致。

#### 不改的舊圖
- w：權重和量到的比例，查數字用。
- av：累加器欄位的意義，欄位卡合適。

### 第 3 回 合格的人裡面挑最早到期的
- 最難懂的一點：正在跑的 task 不在樹裡，但算 V 和挑人時都要算它。

#### 圖 1：tree（tree，取代 tree，沿用同一個 id）
- 看完會懂：最左邊的人到期最早卻不合格；看一眼左子樹的最小值就能整棵跳過，根合格就停。
- 位置：第 3 節，現在 `tree` 的位置。舊圖是 `flow`，手機要左右捲，節點的三個數字擠在一行。
- 內容草稿（第 5 次快照，當時 curr 不在：前一個 hog-c 已放回樹裡）：
  - 上方 `text`「V = 3.35」。三個 box 排成樹：根 hog-b、左 hog-c、右 hog-a。390 寬放不下三個數字時，box 只放名稱和「到期 5.02」，v 和 min 用旁邊的 `text` 分兩行。
  - hog-b：到期 5.02，v 1.18，子樹最小 1.18，`ok`。hog-c：到期 3.88，v 3.42，子樹最小 3.42，`warn`。hog-a：到期 5.26，v 3.86，子樹最小 3.86，`mute`（沒有走到）。
  - 根→左的邊標「最小 3.42 > V，跳過」。
  - hot：hog-b。
  - legend：「單位 ms。左邊到期早。這一次沒有走到 hog-a。」
- 剪枝的一般原理在 Ch2 第 3 回，圖前引用一句，不要在這裡重講。
- 要改的 ref：`t-c`、`t-b`、`t-a` → `tree-<id>`。圖前那句「V = 3.352」保留。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `pick_eevdf()`（最左檢查、while 迴圈、found）；`pick.json` 第 5 筆。

#### 圖 2：out（tree，新增）
- 看完會懂：樹上只有「在等的人」，正在跑的人站在樹外；只算樹上的人，公平線會算錯。
- 位置：第 4 節「把剛挑中的 task 從樹上拿下來」，「所以讀 cfs_rq 時要分清楚」那一段之後。
- 內容草稿（第 4 次快照）：
  - 左邊無 label 外框，名稱 `text`「樹：在等的人」，裡面根 hog-b（v 1.18）→ 右 hog-a（v 3.86）。
  - 右邊無 label 外框，名稱 `text`「curr：正在跑」，裡面 hog-c（v 2.24），`accent`。
  - 下方兩行 `text`：「只算樹上：V = 3.20（錯）」用 `red`；「樹 + curr：V = 2.53（對）」用 `ok`。
  - 兩個框之間沒有箭頭；legend 說明「挑中時從樹拿下來，換下來時放回去」。legend 也寫「單位 ms；hog-c 的權重最大，漏掉它誤差最大」。
  - 算式：(335 × 1.178 + 1024 × 3.859) / 1359 = 3.198；加上 3121 × 2.244 再除以 4480 = 2.533。
- 不重複 `eevdf.html`：那頁顯示 curr 在樹外，但沒有演「漏算會怎樣」。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `set_next_task_fair()`（`__dequeue_entity`）、`put_prev_task_fair()`（`__enqueue_entity`）、`avg_vruntime()`（另外加 curr）；`pick.json` 第 4 筆。

#### 圖 3：late（timeline，新增）
- 看完會懂：slice 用完的那一刻沒有人發現，要等到下一次檢查；多跑的部分記在帳上，下次少跑。
- 位置：第 6 節「超支的部分記在帳上，下次少跑」（2026-12-25 由第 5 節拆出），講 HRTICK 關閉的那一段之後。
- 內容草稿（第 5 次到第 6 次快照之間，hog-b 的實際時間）：
  - 橫軸是實際時間 0 到 4 ms。一條 bar 0→1.26，`ok`，標「這次要求還剩的份」；接著一條 bar 1.26→3.71，`warn`，標「超支 2.45 ms」。
  - `vline` 在 1.26，標「到期，但沒人檢查」；`vline` 在 3.71，標「檢查時才發現，換人」。
  - 下方一行 `text`：「帳上：v 從 1.18 走到 12.52，V 只到 4.20」，接「所以 hog-b 要等很久」。
  - 算式：剩餘虛擬時間 5.024 − 1.178 = 3.846，換回實際時間 × 335 / 1024 = 1.26 ms；實際跑的時間是兩次快照 `sum` 的差 36.25 − 32.54 = 3.71 ms。
  - legend：「1.26 是由快照算出來的。tick 每 4 ms 一次；發現的那一刻是不是 tick，沒有直接量。」
- 要讀的原始碼：`kernel/sched/fair.c` 的 `update_curr()`、`update_deadline()`、`protect_slice()`；`kernel/sched/features.h:69-73`（HRTICK 的兩種預設）；`pick.json` 第 5、6 筆。

### 第 4 回 睡覺不能賴帳，醒來要能插隊
- 最難懂的一點：要睡覺的 task 為什麼還留在樹上，又是誰、在什麼時候把它拿走。

#### 圖 1：pl（timeline，取代 pl，沿用同一個 id）
- 看完會懂：新來的人會把平均線拉向自己，所以照存下的 lag 擺會縮水；先放遠一點，線移動之後距離才剛好。
- 位置：第 2 節「放回去時讓 lag 真的等於存下的值」，現在 `pl` 的位置。
- 內容草稿（W = w = 1，加入前 V = 10，存下的 lag = 4）：
  - 上下兩組，同一條橫軸（範圍 0 到 11）。
  - 上組標題「直接擺在 V − 4」：task 在 6；舊 V 在 10（虛線或 `mute`），新 V 在 8；bar 從 6 到 8，`warn`，標「lag 只剩 2」。
  - 下組標題「先放大一倍，擺在 V − 8」：task 在 2；舊 V 在 10，新 V 在 6；bar 從 2 到 6，`ok`，標「lag 是 4」。
  - `vline` 高度各自只畫在自己那組。
  - legend：「數字是舉例。放大的倍數是 (W + w) / W，兩邊權重相等時是 2。」
- 要改的 ref：`pl-c` → `pl-<下組的 bar>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `place_entity()`（註解裡的推導、`lag += div64_long(lag * weight, load)`、`se->vruntime = vruntime - lag`）。

#### 圖 2：dq（anim，取代 dq，沿用同一個 id）
- 看完會懂：超支的 task 去睡覺時先留在隊伍裡，別人跑的時候公平線往前追；追上它的那一刻，挑選的人順手把它移走，欠帳剛好清掉。
- 位置：第 3 節「超支的 task 先留在樹上」，現在 `dq` 的位置。
- 步驟草稿（兩個 task，權重相同，所以 V 是兩者的平均。用從 0 開始的長條表示 vruntime，V 是 `vline`）：
  0. T 的 v = 8，O 的 v = 2，V = 5。T 多拿了 3。
  1. T 要睡覺。V 還沒到 8，T 不合格，所以不移出，只標記「延後」（`sched_delayed = 1`）。長條不變，T 換成 `warn` 並出現 `text`「延後」。code：`set_delayed(se);`
  2. O 繼續跑，v 走到 6，V 跟著走到 7。T 沒有跑，v 還是 8，欠帳從 3 變 1。
  3. O 走到 8，V 也到 8。T 合格了，它的到期日又比 O 早，所以挑到 T。code：`se = pick_eevdf(cfs_rq, protect);`
  4. 挑的人看到「延後」標記，不執行 T，把它移出。T 變 `mute`，存下的 lag 是 0。code：`__dequeue_task(rq, task_of(se), DEQUEUE_SLEEP | DEQUEUE_DELAYED);`
  5. 樹上剩 O，重新挑，挑到 O。
  - 到期日用 `text` 標：T 到期 9；O 的 slice 是 3，到期日依序是 5、8、11。第 3 步時 O 的到期日是 11，所以 T 較早。
  - `code.cite` 用 `kernel/sched/fair.c`。
  - legend：「數字是舉例。延後期間 T 仍然算進 V。省略：帶 DEQUEUE_SPECIAL 的睡眠不延後。」
- 圖後補一句舊表第四列的內容：如果第 2 步時就被喚醒，T 直接恢復成一般 task，還欠 1；如果 V 已經超過它才被喚醒，lag 夾成 0。
- 要改的 ref：`dq-d` → `dq-<T 的長條>`；`dq-o` → `dq-<T 的長條或「延後」文字>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `__dequeue_task()`、`set_delayed()`、`pick_next_entity()`、`update_entity_lag()`（`DELAY_ZERO`）、`requeue_delayed_task()`。

#### 不改的舊圖
- wp：依條件查結果，表格合適。caption 有錯，見回報。
- bd：三條覆蓋規則，表格合適。
- w：兩條喚醒路徑的對照，表格合適。

### 第 5 回 決定要換，什麼時候真的換
- 最難懂的一點：旗標立起和真的換人之間隔了多久，full 和 lazy 差在哪一段。

#### 圖 1：when（timeline，新增）
- 看完會懂：full 在中斷結束時就換；lazy 要等回到 user 程式，或等下一個 tick 把旗標升級。
- 位置：第 4 節「讓一般 task 之間少打斷一點」，`sched_tick()` 程式碼之後、`pm` 之前。
- 內容草稿：
  - 情境：一般 task A 在 kernel 裡跑，中斷裡喚醒一般 task B，而且判定 B 該搶。
  - 三列，同一條橫軸。`vline` 兩條：「B 醒來，立旗標」和「下一個 tick」。
  - 第 1 列 full：A 的 bar 到第一條線就停，接著 B 的 bar。
  - 第 2 列 lazy，A 很快回 user：A 的 bar 越過第一條線，在兩條線中間結束，標「回 user 前換」，接著 B。
  - 第 3 列 lazy，A 一直在 kernel：A 的 bar 到第二條線才停，標「tick 升級成立即」，接著 B。
  - A 用 `accent`，B 用 `ok`。
  - legend：「不按比例。假設 A 沒有拿 spinlock、沒有關搶佔；有的話要等它放開。RT 喚醒者在兩種模式都走第 1 列。」
- 要讀的原始碼：`kernel/sched/core.c` 的 `get_lazy_tif_bit()`、`sched_tick()`（5885 行附近）、`wakeup_preempt()`；`kernel/entry/common.c` 的 `irqentry_exit_cond_resched()`、`__exit_to_user_mode_loop()`；`include/linux/thread_info.h` 的 `need_resched()`。

#### 圖 2：pc（tree，取代 pc，沿用同一個 id）
- 看完會懂：need_resched 是反過來存的（0 才是「要換」），所以「可以切」和「要換」同時成立時，整個字剛好是 0。
- 位置：第 3 節「在 kernel 裡也能被搶走」，現在 `pc` 的位置。舊圖只畫兩個欄位，看不到為什麼要反著存；手機要左右捲。
- 內容草稿：
  - 欄標題三個 `text`：「need_resched（高 32 位元）」、「count（低 32 位元）」、「結果」。
  - 四列，每列兩個相連的 box 加一個結果：
    - 1｜0：可以切，但沒人要換 → 繼續跑。
    - 1｜1：不能切，也沒人要換 → 繼續跑。
    - 0｜1：要換，但現在不能切 → 等 count 降到 0。
    - 0｜0：整個字是 0 → 換人（`ok`，hot）。
  - 第 3 列到第 4 列畫一個箭頭，標 `preempt_enable()`。
  - legend：「count 大於 1 時和 1 一樣。只有立即旗標會把高位寫成 0，lazy 不會。」
- 要改的 ref：`pc-n`、`pc-c` → `pc-<第 4 列的兩個 box>`；欄標題也可以當 ref 目標。
- 要讀的原始碼：`arch/arm64/include/asm/preempt.h` 的 `set_preempt_need_resched()`、`should_resched()`、`__preempt_count_dec_and_test()`；`kernel/sched/core.c` 的 `__resched_curr()`（只有 `TIF_NEED_RESCHED` 才呼叫 `set_preempt_need_resched()`）。

#### 不改的舊圖
- fl：兩種旗標的三項差異，表格合適。
- pm：第二列和 when 有交集，但還要比 spinlock 和 PREEMPT_RT，保留。
- rule：給寫程式的人查，表格合適。

### 第 6 回 一群 task、保底時間與外掛排程器
- 最難懂的一點：畫出來是一棵階層樹，執行時卻只有一層 task。

#### 圖 1：g（tree，取代 g，沿用同一個 id）
- 看完會懂：每個 task 沿著自己的路往上，把每一層分到的比例乘起來，得到一個數字；排程器只看最下面這排數字。
- 位置：第 1 節「把群組階層壓平成一個權重」，現在 `g` 的位置。
- 內容草稿：
  - 上半是階層：根 → A（1024）、B（2048）；A → a1；B → b1、b2、b3，每個 task 標 1024。
  - 邊上標比例：a1→A「1024/1024」；b→B「1024/3072」。只在其中一條 b 邊標，避免擁擠。
  - 中間 `text`「壓平」。下半是無 label 外框，名稱「樹上實際比的權重」，裡面四個 box：a1 1024、b1 683、b2 683、b3 683。
  - 寬 390：下半四個 box 各約 80。上半的 b1、b2、b3 和下半對齊同一個 x。
  - 圖後一句：1024 比 683 × 3 是 1:2，所以 a1 拿 33.3%、每個 b 拿 22.2%，和下一節量到的相同。
  - legend：「A、B 的 cpu.weight 都是 100（1024）。B 變成 2048 的原因在下一節。最上層不除以總權重。」
- 要改的 ref：`g-t` → `g-<下半的 b1>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `__calc_prop_weight()`（有 parent 才除以 `cfs_rq->load.weight`，最上層除以 `NICE_0_LOAD`）、`enqueue_hierarchy()`、`task_tick_fair()`、`calc_concur_shares()`；`apps/ch06-lab/group.c`。

#### 圖 2：per（timeline，取代 per，沿用同一個 id）
- 看完會懂：一般 task 自己有跑到，保底就一直往後延、從不出手；完全跑不到，等 950 ms 後才出手一次，約每秒 50 ms。
- 位置：第 4 節「讓保底只在快來不及時出手」，現在 `per` 的位置。
- 內容草稿：
  - 橫軸是「從 server 開始等起」的時間，0 到約 2000 ms。
  - 第 1 列「一般 task 有跑到」：一段一段的一般 task bar（`ok`）和 RT bar 交錯；一般 task 累計滿 50 ms 的地方放小 `text`「額度扣光，重新等」。整列沒有 server。
  - 第 2 列「RT 一直佔著」：RT bar 0→950，保底 bar 950→1000（`accent`），RT bar 1000→1950，保底 bar 1950→2000。
  - 保底 bar 旁 `text`「借一般 task 跑 50 ms」。
  - legend：「第 2 列按比例，第 1 列不按比例。」
  - 不要畫「週期」的格線，也不要寫「週期的最後 50 ms」：見回報的正文錯誤，計時器到期時週期會重新起算。
- 要讀的原始碼：`kernel/sched/deadline.c` 的 `start_dl_timer()`（`deadline - runtime`）、`dl_server_timer()`、`replenish_dl_entity()`、`update_curr_dl_se()`，以及 `dl_server_start()` 上方的狀態圖註解（1580–1780 行）。

#### 不改的舊圖
- cg：四種設定的量測數字，表格合適。
- sv：三種情況的量測數字，表格合適。
- sched_ext 那一節不加圖：只有兩條「跳過誰」的規則，文字已經夠；B1 也沒有編進去，無法量測。

#### 補圖結果（2026-12-25）
- 完成 14 張：ask、rtq、vt、lag、vd、tree、out、late、pl、dq（動畫）、when、pc、g、per。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：RT 優先權 1–99；挑選間隔的範圍；SCHED_IDLE／SCHED_BATCH 喚醒者的規則；保底服務第一次與之後的出手時間（series.json 同步）。
- 未確認：server 量到 5.2–5.5%，高於 5% 的原因。確認方法：在 VM 用 ftrace 記 `sched_switch`。
