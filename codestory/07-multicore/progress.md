# Ch7 多核排程：進度

## 完成
- 第 1–6 回（series.json、ch01–ch06、index.html）。
- CW：`codeviz/07-multicore/` intro（7 步）與 overview（14 步）。
- lab：`apps/ch07-lab/lab.sh`。

## 已跑的量測
- `verify/ch07-{rq,ttwu,select,pelt,lb,numa}-b1`
- `apps/ch07-lab/lab.sh`：TTWU_QUEUE 開關、ftrace、duty 25/50/100、spread。

## 未確認
- 第 1 回：lockdep（build B2）未跑。
- 第 2 回：ttwu_runnable 次數（inline）、futex 的 wake_q 用法未量。
- 第 3 回：EAS 路徑未量。
- 第 5 回：pelt tracepoint 更新時機、removed load 前後值未量。
- 第 6 回：should_we_balance 的 ftrace 未量。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch07-*.expected`、`codeviz/07-multicore/` 的兩個產生器。
`codeviz/07-multicore/overview.html` 已經逐步演過「一個 task、目標閒著、走 wakelist」的完整喚醒。本章的圖不重演那條主線。
新圖的 ref 寫法是 `圖id-物件id`。每張圖下面列出要改的舊 ref。寬度一律 390。每回最多 1 個 `anim`。
圖中的情境數字都是舉例，要在 `legend` 寫明；標「實測」的才是量到的。座標是建議值；只有 `layers` 的巢狀外框試畫過，其他草稿沒有試畫。
避開：Ch4 r5 `oncpu`（on_cpu 等待與 stack）、Ch9 r2（SB 屏障）、Ch6 r5 `when`（full／lazy 搶佔時機）。

### 第 1 回 每顆 CPU 一條隊伍
- 最難懂的一點：讀出「task 在哪條隊伍」以後、拿到那把鎖之前，答案可能已經變了。

#### 圖 1：life（timeline，新增）
- 看完會懂：`on_rq`（在不在隊伍上）和 `on_cpu`（有沒有 CPU 正在用它）不是同時變的；睡下去時有一小段是「已出隊，但 CPU 還在用」。
- 位置：第 3 節「讓 task 記住自己在哪顆 CPU」，`onrq` 表之後、「`on_rq` 和 `on_cpu` 是兩回事」那一段之前。
- 內容草稿：
  - 橫軸是時間，分五段，段名用上方 `text`：排隊、執行、正要睡、睡著、又排隊。建議 x = 12 起，每段約 73。
  - 第 1 列名稱 `text`「on_rq」：一條 bar 跨「排隊＋執行」標 1（`ok`）；一條跨「正要睡＋睡著」標 0（`plain`）；一條「又排隊」標 1（`ok`）。
  - 第 2 列名稱 `text`「on_cpu」：「排隊」標 0（`plain`）；一條跨「執行＋正要睡」標 1（`accent`）；一條跨「睡著＋又排隊」標 0（`plain`）。
  - 「正要睡」那一段兩側各一條 `vline`，下方 `text`「出隊了，CPU 還在用它」。hot：這一段的兩條 bar。
  - legend：「示意，不按比例。省略搬移中（on_rq = 2），以及睡了仍留在隊伍上的延後出隊（第 6 章第 4 回）。」
- 圖後接回正文原有那一段；最後說第 2 回要處理的就是中間這一段。不要解釋 stack，那是 Ch4 第 5 回 `oncpu`。
- 要讀的原始碼：`kernel/sched/core.c` 的 `activate_task()`、`prepare_task()`、`finish_task()`，以及檔頭註解 `p->on_rq <- {…}`、`p->on_cpu <- {…}`（646–668 行附近）；`kernel/sched/sched.h` 的 `__block_task()`。

#### 圖 2：again（anim，新增）
- 看完會懂：鎖到的可能是舊隊伍，所以拿到鎖以後要再比一次；不對就放掉重來。
- 位置：第 4 節「讓別的 CPU 能安全地改你的隊伍」，「鎖到以後重讀一次 `task_rq(p)`」那一段之後。
- 物件：兩個無 label 外框「rq1（CPU1 的隊伍）」「rq2（CPU2 的隊伍）」，各有一個小 box 顯示鎖「鎖：沒人／CPU0／CPU2」；box p（帶 sub 顯示 `on_rq`）；上方 box「CPU0：想改 p」，sub 顯示「我讀到 rq1／rq2」；box「CPU2：來拉 p」。
- 步驟草稿：
  0. p 在 rq1。CPU2 已經拿著 rq1 的鎖，準備把 p 拉走。
  1. CPU0 讀 `task_rq(p)`，得到 rq1。code：`rq = task_rq(p);`
  2. CPU0 去拿 rq1 的鎖，拿不到，原地等。code：`raw_spin_rq_lock(rq);`
  3. CPU2 把 p 移出 rq1：`on_rq` 變成「搬移中」，p 記的 CPU 改成 2。p 畫在兩框中間。
  4. CPU2 放掉 rq1 的鎖，CPU0 拿到了。可是 p 已經不在這裡。
  5. CPU0 再比一次：手上是 rq1，現在讀到 rq2，不相等，放掉。code：`if (likely(rq == task_rq(p) && !task_on_rq_migrating(p))) {`，接著 `raw_spin_rq_unlock(rq);`
  6. CPU2 拿 rq2 的鎖，把 p 放進去，`on_rq` 變回 1。這之前 CPU0 都在等。code：`while (unlikely(task_on_rq_migrating(p)))`
  7. CPU0 重來：讀到 rq2，鎖 rq2，再比一次，相等，可以改 p。code：`return rq;`
  - 一共 8 步，已到上限。`code.cite` 用 `kernel/sched/core.c`，照抄 `___task_rq_lock()`。
  - legend：「情境是舉例。CPU0 已經拿著 p 的 pi_lock：它擋得住喚醒，擋不住只拿 rq 鎖的 load balance。」
- 和第 6 回 `mig` 的分工：這裡是「想改 p 的人」的角度；`mig` 是「搬 p 的人」的角度，只看兩把鎖的時段。
- 要讀的原始碼：`kernel/sched/core.c` 的 `___task_rq_lock()`、`_task_rq_lock()` 裡的順序註解（801–817 行）、`deactivate_task()`（先寫 MIGRATING 再出隊）、`set_task_cpu()`；`kernel/sched/fair.c` 的 `detach_task()`；`kernel/sched/sched.h` 的 `attach_task()`。

#### 不改的舊圖
- lines：三段 cache line 加上實測偏移，本來就是記憶體配置，形狀清楚。
- rqs：欄位卡，一把鎖保護下面全部，清楚。
- onrq：查「值是什麼意思」用，保留；`life` 補時間上的先後。
- order：三層鎖的先後，一眼看完。兩顆 CPU 互鎖的死結是作業系統課內容，不另外畫。
- 第 1、5 節不加圖：per-CPU 各一份、donor 和 curr 是同一格，文字已經夠。

### 第 2 回 喚醒一個可能還沒睡著的 task
- 最難懂的一點：喚醒落在「睡下去」的哪一刻，決定走哪條路。

#### 圖 1：miss（timeline，新增）
- 看完會懂：先檢查再宣告，喚醒掉進中間就白叫；先宣告再檢查，同一個時機的喚醒會把狀態改回來。
- 位置：第 1 節「只叫醒真的在等那件事的人」，「先宣告『我要睡了』，再檢查條件」那一段之後。原本的警告框（錯誤寫法）保留。
- 內容草稿（上下兩組，同一條橫軸；一條 `vline` 貫穿兩組，線頂 `text`「條件成立，來叫醒」）：
  - 上組標題 `text`「先檢查，再宣告」：bar「檢查：還沒好」（`plain`）｜ vline ｜ bar「宣告要睡」（`warn`）｜ bar「一直睡」（`red`）。線旁 `text`「它還沒說要睡，不用叫」。
  - 下組標題 `text`「先宣告，再檢查」：bar「宣告要睡」（`accent`）、bar「檢查：還沒好」（`plain`）｜ vline ｜ bar「狀態改回可執行，不會睡著」（`ok`）。
  - 最後一條可拆成兩列字，避免 14px 放不下。
  - legend：「不按比例。這裡只看程式順序；CPU 自己重排讀寫的問題要靠 memory barrier，見第 9 章第 2 回。」
- 圖後一句：下組的喚醒如果來得更早，落在宣告和檢查之間，檢查就會看到條件成立，也不會睡。
- 要讀的原始碼：`kernel/sched/core.c` 的 `ttwu_runnable()` 上方註解（等待迴圈範式）、`try_to_wake_up()` 的 `ttwu_state_match()`（對不上就離開）；`include/linux/sched.h` 的 `set_current_state()` 註解。

#### 圖 2：when（timeline，取代 tl）
- 看完會懂：把睡下去的過程切成三段，喚醒落在哪一段，就有哪一種做法。
- 位置：第 3 節「不讓 task 同時在兩顆 CPU 上執行」，現在 `tl` 的位置（`ord` 表之後）。舊圖是一條方塊列，把狀態和動作混在一起，看不出和 `on_rq`、`on_cpu` 的關係。
- 內容草稿：
  - 三段等寬，每段約 122，兩條 `vline` 隔開，線頂 `text`：「出隊」、「CPU 放手」。第一段從「宣告要睡」開始。
  - 列 1 `on_rq`：第 1 段 1；第 2、3 段 0。列 2 `on_cpu`：第 1、2 段 1；第 3 段 0。顏色和第 1 回 `life` 一致。
  - 列 3 標題 `text`「喚醒在這時到，就…」：三條 bar，各佔一段：「只改狀態」（`ok`）、「請舊 CPU 收，或等」（`warn`）、「挑 CPU 再入隊」（`accent`）。
  - hot：第 2 段的 bar。
  - legend：「不按比例。第 2 段先試著把 task 交回舊 CPU，條件不合才原地等。延後出隊的 task 睡了 on_rq 仍是 1，也走第 1 段的做法。」
- 圖後一句：後兩段都先把狀態改成 `TASK_WAKING`，所以別的喚醒者不會插手。
- 要改的 ref（都在第 3 節）：`s3`、`s4` → `when-<第 2 段的 bar>`；`s2` 移除，或同樣指 `when-<第 2 段的 bar>`。`focus` 的 `refs` 和正文的 `r()` 都要改。
- 和 Ch4 r5 `oncpu` 的分工：那張解釋為什麼第 2 段不能直接接手（stack）；這張只分三條路。圖前引用一句「第 4 章第 5 回」。
- 要讀的原始碼：`kernel/sched/core.c` 的 `try_to_wake_up()`（4425–4510 行：`ttwu_runnable`、`TASK_WAKING`、`smp_load_acquire(&p->on_cpu)`、`smp_cond_load_acquire`、`select_task_rq`）、`ttwu_queue_cond()`。

#### 不改的舊圖
- two：只講「rq 鎖決定誰先」，是 `when` 第 1、2 段交界的那一刻，內容不同。節點少，字也少。
- ord：逐對查 barrier 的配對，表格合適。
- 第 4、5 節不加圖：入隊的三步順序在程式碼裡很清楚；wake_q 是「鎖內記名單、鎖外叫人」，一句話就懂。

### 第 3 回 挑一顆 CPU
- 最難懂的一點：不是找全機最閒的 CPU，而是先選一邊，只在那一邊找；另一邊有閒的也不會看到。

#### 圖 1：pick（anim，取代 cands）
- 看完會懂：先在兩顆 CPU 之間選一邊，再依序試那一邊的幾顆，碰到第一顆閒的就停。
- 位置：第 3 節「在同一個 LLC 裡找一顆閒 CPU」，現在 `cands` 的位置。舊圖是四個直排方塊，看不到「範圍縮小到一個 LLC」；手機要左右捲。
- 物件：上下兩個無 label 外框，名稱「共用一塊 cache：CPU 0–3」「共用一塊 cache：CPU 4–7」，每框四個 box（寬約 80），sub 寫「忙」或「閒」。一個 `text` 顯示目前這一步在做什麼。
- 步驟草稿：
  0. task 上次在 CPU5 跑，現在 CPU0 要叫醒它。只有 CPU2 和 CPU7 是閒的。CPU0、CPU5 用 `accent`。
  1. 先選一邊：CPU0 和 CPU5 都忙，比負載，這次 CPU5 勝出，起點是 CPU5。上框四顆變 `mute`。code：`new_cpu = wake_affine(tmp, p, cpu, prev_cpu, sync);`
  2. 試起點 CPU5：忙。code：`if (choose_idle_cpu(target, p) &&`
  3. 試最近用過的 CPU4：忙。code：`choose_idle_cpu(recent_used_cpu, p) &&`
  4. 開始掃描，從起點的下一顆 CPU6 看起：忙。code：`for_each_cpu_wrap(cpu, cpus, target + 1) {`
  5. 看 CPU7：閒，選它（`ok`）。code：`return target;` 或不標行。
  6. CPU2 其實也閒，但它在另一塊 cache，整個過程沒有看它。hot：CPU2。
  - `code.cite` 用 `kernel/sched/fair.c`。`for_each_cpu_wrap(...)` 在檔案裡有兩處相似的行，照抄 `cpus` 那一行。
  - legend：「情境是舉例。假設沒有 SMT、task 可以去任何 CPU。省略上次的 CPU（這次就是起點）和 per-CPU kthread 特例；掃描顆數另有上限，見下一節。」
- 圖後一句：如果 CPU7 也忙，就回傳起點 CPU5，忙也認了，之後交給 load balance。（舊圖第四格的內容）
- 要改的 ref（都在第 3 節）：`c1` → `pick-<CPU5>`；`c2` → `pick-<CPU4>`，正文的「prev」那個 `r()` 改指 `pick-<CPU5>`；`c3` → `pick-<下框名稱>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `select_task_rq_fair()`、`wake_affine()`、`wake_affine_idle()`（兩顆都忙且不是 sync 時沒有結論，才比負載）、`select_idle_sibling()`、`select_idle_cpu()`。

#### 圖 2：bias（timeline，新增）
- 看完會懂：百分比乘在對手那一邊，所以喚醒者這顆稍微重一點也會贏；它是偏袒，不是門檻。
- 位置：第 2 節「在喚醒者和原位之間選一邊」，「想成：搬過來後…」那一段之後。
- 內容草稿（長度按比例，兩組同一個比例尺，從 0 開始畫看不出 5% 的差，所以改成只畫 80 以後的部分）：
  - 上組標題「實際負載」：喚醒者這顆 105，上次那顆 100。喚醒者的 bar 較長。
  - 下組標題「乘上偏壓後」：喚醒者這顆 105 × 100% = 105，上次那顆 100 × 108% = 108。喚醒者的 bar 變成較短的那條，用 `ok`，旁標「較小，選它」。
  - 比例尺建議 1 單位 = 8px，左端是 80，左端畫 `text`「80」。
  - legend：「數字是舉例，橫軸從 80 開始。喚醒者的負載已加上這個 task，上次那顆已扣掉它。假設兩顆 capacity 相同。」
- 圖後一句：反過來，喚醒者這顆到 110 就輸了，task 留在原位附近。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `wake_affine_weight()`（`WA_BIAS`：`this` 乘 100，`prev` 乘 `100 + (imbalance_pct - 100) / 2`；117 時是 108）；`kernel/sched/features.h` 確認 `WA_BIAS` 預設開。

#### 不加圖的節
- 第 1 節的 fallback 順序、第 4 節的掃描預算、第 5 節的快慢路徑：各是一條規則，文字和程式碼已經夠。

### 第 4 回 把 task 交給另一顆 CPU
- 最難懂的一點：同一次喚醒，「入隊」這件工作可以由兩邊任一顆 CPU 做，IPI 的種類跟著變。

#### 圖 1：inbox（anim，取代 wl）
- 看完會懂：很多人可以往同一個收件匣丟，只有第一個人要敲門；目標一次收完整批。
- 位置：第 2 節「用一條無鎖串列把 task 交過去」，現在 `wl` 的位置。舊圖只有「空」和「一個」兩個狀態，看不到「第二個人不發中斷」。
- 物件：左邊 box「CPU0」「CPU2」；中間無 label 外框「CPU1 的收件匣（call_single_queue）」；右邊無 label 外框「CPU1 的 rq」；小 box「ttwu_pending：0」；box「CPU1」，sub 寫「睡著／處理中斷」；task box T0、T2；`text`「IPI 次數：0」。
- 步驟草稿：
  0. CPU1 閒著，收件匣是空的。
  1. CPU0 先插旗：`ttwu_pending` 變 1，別人不再當 CPU1 是閒的。code：`WRITE_ONCE(rq->ttwu_pending, 1);`（在 core.c）
  2. CPU0 把 T0 放進收件匣。原本是空的。code：`if (llist_add(node, &per_cpu(call_single_queue, cpu)))`
  3. 所以由 CPU0 送 IPI。IPI 次數 1。code：`send_call_function_single_ipi(cpu);`
  4. CPU2 也放進 T2。收件匣原本就有東西，不再送 IPI，次數仍是 1。
  5. CPU1 進中斷，一次把整串取走，收件匣變空。code：`entry = llist_del_all(head);`
  6. CPU1 拿自己的 rq 鎖，把 T0、T2 都放進自己的隊伍。
  7. 最後才把 `ttwu_pending` 清成 0。
  - `code.cite` 只能是一個檔案：用 `kernel/smp.c`，第 2–5 步有行可標；第 1、6、7 步在 `core.c`，`line` 留空，由正文既有的程式碼區塊對照。
  - legend：「情境是舉例：T0、T2 都只准在 CPU1 跑。省略 T2 前面再寫一次 ttwu_pending。取走之後才來的人會看到空的收件匣，再送一次 IPI。」
- 要改的 ref（第 2 節）：`q-pend` → `inbox-<ttwu_pending>`；`q-list` → `inbox-<收件匣名稱>`。
- 和 `overview.html` 的分工：那頁只有一個 task；這張只教多人合併通知。
- 要讀的原始碼：`kernel/sched/core.c` 的 `__ttwu_queue_wakelist()`、`sched_ttwu_pending()`；`kernel/smp.c` 的 `__smp_call_single_queue()`、`__flush_smp_call_function_queue()`（`llist_del_all`、反轉順序、第三批處理 TTWU）。

#### 圖 2：who（timeline，取代 path）
- 看完會懂：兩種做法的步驟一樣多，差別是「拿 CPU1 的鎖入隊」由誰做；自己做就只需要叫對方換人，交給對方做就要叫它來收。
- 位置：第 5 節「讓睡著的 CPU 醒來後真的換人」，現在 `path` 的位置。舊圖和 `overview.html` 重複，也只畫了其中一種。
- 內容草稿（上下兩組，每組兩列 CPU0、CPU1，同一條橫軸；IPI 用 `vline`，只畫在自己那組）：
  - 上組標題「自己放（NO_TTWU_QUEUE）」：
    - CPU0：bar「拿 rq1 的鎖，入隊，立旗標」（`accent`，長）。
    - CPU1：bar「睡著」（`mute`）到 IPI 線；接著短 bar「中斷」；再接「換人」（`ok`）。
    - IPI 線標「reschedule」。
  - 下組標題「交給對方（預設）」：
    - CPU0：bar「掛收件匣」（`accent`，短），之後就去做別的事。
    - CPU1：bar「睡著」到 IPI 線；接著 bar「中斷：拿自己的鎖，入隊，立旗標」（`accent`，長）；再接「換人」（`ok`）。
    - IPI 線標「function call」。
  - legend：「示意，不按比例，也不表示哪一種比較快。假設 CPU1 閒著、和 CPU0 共用 cache。」
- 圖後一句接驗收：`sched_wakeup` 在入隊時印出，所以上組印在 `[000]`、下組印在 `[001]`；200 次喚醒的 IPI 也換了種類（+199 reschedule 對 +205 function call，實測）。
- 要改的 ref：無（`path` 沒有被引用）。
- 要讀的原始碼：`kernel/sched/core.c` 的 `ttwu_queue()`、`ttwu_queue_cond()`、`ttwu_do_activate()`、`__resched_curr()`（本地分支與遠端分支）；`kernel/sched/idle.c` 的 `do_idle()`；`apps/ch07-lab/run.sh`。

#### 不改的舊圖
- cond：四種情況查做法，表格合適。
- 第 4 節不加圖：立即旗標和 lazy 旗標的時間差已分給 Ch6 第 5 回 `when`，正文引用即可。

### 第 5 回 用歷史估計負載
- 最難懂的一點：task 搬走時，舊 CPU 的總和不會馬上變小，因為喚醒的人沒有舊 CPU 的鎖。

#### 圖 1：half（timeline，新增）
- 看完會懂：一直跑，數字往 1024 靠近，但每 32 ms 只走完剩下的一半；睡著，每 32 ms 掉一半。
- 位置：第 2 節「讓舊紀錄自己變淡」，「PELT 把時間切成 1024 µs 的 period」那一段之後、`decay_load()` 程式碼之前。
- 內容草稿（橫條圖，每列一條 bar，長度 = `util_avg`，建議 1024 = 250px，左邊留 100px 給列名，數字放 bar 右邊）：
  - 「跑 32 ms」512、「跑 64 ms」768、「跑 96 ms」896、「跑 128 ms」960（`ok`）。
  - 「再睡 32 ms」480、「再睡 64 ms」240（`plain`）。
  - 一條 `vline` 在 1024，線頂 `text`「上限 1024」。
  - legend：「由 y³² = 0.5 算出的理想值，從 0 開始，不是量測。精確的 period 是 1024 µs，這裡寫成 1 ms。」
- 圖後一句：不用保存這段歷史，每一列都只由上一列的一個數字算出來。
- 要讀的原始碼：`kernel/sched/pelt.c` 的 `decay_load()` 和 `___update_load_sum()` 上方註解（y^32 ≈ 0.5）；`kernel/sched/sched-pelt.h`。

#### 圖 2：seg（timeline，取代 seg，沿用同一個 id）
- 看完會懂：補算的這段時間會被格線切成三截，越早的一截打的折越多，目前這格不打折。
- 位置：第 3 節「只在有事發生時補算」，現在 `seg` 的位置。舊圖把三截擠在一格文字裡，看不到格線，也看不到為什麼是三截。
- 內容草稿：
  - 橫軸是時間，四個格子（每格 1024），格線用 `vline`。每格約 88px，左邊留 12px。
  - 上次更新在第 1 格的 600 處，現在在第 4 格的 300 處；兩處各有一條較長的 `vline`，標「上次更新」「現在」。
  - bar 四段：「舊總和」（`mute`，第 1 格 0→600，並向左表示更早）、「d1」424（`warn`）、「完整格」兩格 2048（`accent`）、「d3」300（`ok`）。
  - bar 下方一列 `text` 寫折扣：舊總和「× y³」、d1「× y³」、完整格「× y²、× y」、d3「不打折」。
  - legend：「數字是舉例：經過 424 + 2048 + 300 = 2772。跨過 3 條格線，所以 p = 3。這次更新後 period_contrib 從 600 變成 300。」
- 要改的 ref（第 3 節，注意別動到第 2 回同名的 s1、s2）：`s1` → `seg-<舊總和>`；`s2` → `seg-<d1 或完整格>`。
- 要讀的原始碼：`kernel/sched/pelt.c` 的 `accumulate_sum()` 與上方的 d1／d2／d3 註解、`__accumulate_pelt_segments()`。

#### 圖 3：mv（anim，取代 mv，沿用同一個 id）
- 看完會懂：喚醒的人只留一張「請扣掉」的字條；新 CPU 入隊時加上，舊 CPU 下次更新時才扣掉，中間有一段時間兩邊都算了它。
- 位置：第 5 節「搬家時把自己的份量帶走」，現在 `mv` 的位置。舊圖是四個靜態方塊，看不到數字何時變，也看不到兩邊重複計算的那段。
- 物件：左邊外框「CPU0 的 cfs_rq」，內有 box「總和 600」和 box「待扣 0」；右邊外框「CPU1 的 cfs_rq」，內有 box「總和 100」；中間 box T，sub「份量 200」；`text`「更新時間：有／0」。
- 步驟草稿：
  0. T 睡著了，上次在 CPU0。CPU0 的總和 600，裡面有 T 的 200。
  1. 喚醒的人決定把 T 放到 CPU1。它沒有 CPU0 的 rq 鎖，只在待扣區記下 200。CPU0 的總和仍是 600。code：`cfs_rq->removed.util_avg	+= se->avg.util_avg;`
  2. 把 T 的更新時間設成 0，這是給新 CPU 看的記號。code：`se->avg.last_update_time = 0;`
  3. CPU1 讓 T 入隊，看到 0，就把 200 加進來：100 → 300。code：`attach_entity_load_avg(cfs_rq, se);`
  4. 這時 CPU0 還是 600，T 被兩邊都算了一次。hot：兩個總和。
  5. CPU0 下次更新時取出待扣的 200，總和變 400，待扣歸零。code：`__update_sa(sa, util, -r, -r*divider);`
  - `code.cite` 用 `kernel/sched/fair.c`，`removed.util_avg` 那行有 tab，要照抄。
  - legend：「數字是舉例，只畫 util_avg，並忽略這段時間的衰減。第 3 步和第 5 步誰先發生不一定。拿著舊 rq 鎖搬移時當場扣掉，不走這條路。」
- 要改的 ref（第 5 節）：`m1` → `mv-<待扣>`；`m2` → `mv-<CPU0 總和>`；`m3` → `mv-<T 或更新時間>`。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `migrate_task_rq_fair()`、`remove_entity_load_avg()`、`update_cfs_rq_load_avg()`、`update_load_avg()`（`DO_ATTACH`、`DO_DETACH`）、`dequeue_entity()`。

#### 不改的舊圖
- three：三個平均的差別，查值用，表格合適。
- dec：只有兩格（商用右移、餘數查表），一句話能讀完；重點由 `half` 教。

### 第 6 回 照硬體拓撲分層搬移
- 最難懂的一點：domain 是「一層包一層的範圍」，平衡發生在同一層的幾個小組之間；文字和表格都沒有畫出這個形狀。

#### 圖 1：layers（tree，新增）
- 看完會懂：從一顆 CPU 往外看，範圍一圈一圈變大；每一圈裡比的是「小組」，不是單顆 CPU；越外圈檢查得越少（「越不願意搬」由圖後正文說明）。
- 位置：第 1 節「把硬體拓撲變成幾層平衡範圍」，`sd_init()` 之後那段講門檻的 `.p()` 之後、「沒有作用的層會被刪掉」之前。
- 內容草稿（示意機器：2 個 NUMA node，每個 2 顆核心，每核心 2 個 thread，共 8 顆 CPU）：
  - 最下面一排 8 個小 box：CPU 0–7（寬約 38）。CPU0 用 `accent`。
  - 三個巢狀的無 label 外框，都包含 CPU0：SMT 包 0–1、MC 包 0–3、NUMA 包 0–7。每框左上角一個 `text`：「SMT」「MC」「NUMA」。
  - 右半邊補同樣大小的淡色外框，讓讀者看到小組：MC 層的兩個小組是 {0,1} 和 {2,3}；NUMA 層的兩個小組是 {0–3} 和 {4–7}。
  - 圖下方三行 `text`：「SMT：每 2 ms，試 0 次就肯搬熱的」、「MC：每 4 ms，1 次」、「NUMA：每 8 ms，2 次」。文字要短；放不下就只留間隔，次數移到圖後正文。
  - legend：「示意機器，不是實測的 QEMU 配置。間隔是閒的時候的起始值，忙的時候乘 16。」
- 圖後一句：失敗次數超過這個數字，才搬 cache 還熱的 task（第 4 節）。
- 巢狀外框要由外到內排在 `items` 前面；三層巢狀外框加 8 顆 CPU 已試畫，寬 390 放得下，建置檢查沒有擋；小組的淡色外框還沒試。
- 要讀的原始碼：`kernel/sched/topology.c` 的 `sd_init()`（`balance_interval = sd_weight`、`busy_factor = 16`、`cache_nice_tries` 0／1／2）、`default_topology[]`、`build_sched_groups()`；`kernel/sched/fair.c` 的 `get_sd_balance_interval()`、`can_migrate_task()`。

#### 圖 2：mig（timeline，取代 mig，沿用同一個 id）
- 看完會懂：兩把鎖的時段不重疊；中間那段 task 不在任何隊伍上，靠「搬移中」的標記讓別人等。
- 位置：第 5 節「拉過來，拉不動就請對方推」，現在 `mig` 的位置。舊圖三個方塊看不出「不同時持兩把鎖」。
- 內容草稿（三列，同一條橫軸，五段時間）：
  - 列 1「拉的人拿著的鎖」：bar「來源 rq 的鎖」（`accent`）、空一段、bar「目標 rq 的鎖」（`ok`）。
  - 列 2「task 的 on_rq」：bar「1」、bar「搬移中」（`warn`）、bar「1」。「搬移中」從第一把鎖的中間開始，跨過空檔，到第二把鎖的中間結束。
  - 列 3「想改這個 task 的人」：bar「等」（`mute`），和「搬移中」等長。
  - hot：「搬移中」和空檔。空檔上方 `text`「一把鎖都沒拿」。
  - legend：「示意，不按比例。只畫一個 task；實際上先把一批都摘下，再換鎖一起掛上。」
- 圖後引用一句「第 1 回」：等的人拿到鎖後會再比一次。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `sched_balance_rq()`、`detach_task()`、`detach_tasks()`、`attach_tasks()`、`__attach_tasks()`；`kernel/sched/core.c` 的 `deactivate_task()`、`activate_task()`；`kernel/sched/sched.h` 的 `attach_task()`。

#### 圖 3：active（anim，新增）
- 看完會懂：正在跑的 task 別人拉不走；要請那顆 CPU 自己先停下它，它變成「在排隊」就搬得動了。
- 位置：第 5 節，講 stopper thread 的那一段和程式碼之後、警告框之前。
- 物件：左外框「CPU0（忙）」，右外框「CPU1（閒）」；每框上半是「正在跑」的位置，下半是「排隊」的位置；box T、P、stopper；`text`「失敗次數：0」。
- 步驟草稿：
  0. CPU0 正在跑 T，P 在排隊，但 P 只准在 CPU0 跑。CPU1 閒著。
  1. CPU1 來拉。P 的 affinity 不允許，T 正在跑，兩個都拿不走。失敗次數加一。code：`if (task_on_cpu(env->src_rq, p) ||`
  2. 連續失敗，次數到 4，超過門檻。code：`(sd->nr_balance_failed > sd->cache_nice_tries+2))`
  3. CPU1 改請 CPU0 幫忙：記下「推到 CPU1」，排一個 stopper 工作。code：`busiest->push_cpu = this_cpu;`
  4. stopper 的優先權最高，馬上佔用 CPU0。T 停下來，移到排隊的位置。
  5. stopper 把 T 從 CPU0 摘下。code：`p = detach_one_task(&env);`
  6. 放掉 CPU0 的鎖，再把 T 掛到 CPU1。code：`attach_one_task(target_rq, p);`
  7. stopper 結束。CPU0 跑 P，CPU1 跑 T。
  - `code.cite` 用 `kernel/sched/fair.c`。
  - legend：「情境是舉例，MC 層的門檻是 1 + 2，所以第 4 次失敗才觸發。剛要變閒時的那種平衡失敗不計次數。另有幾種情況不必等失敗，例如 CPU 能力不足。」
- 要讀的原始碼：`kernel/sched/fair.c` 的 `can_migrate_task()`、`imbalanced_active_balance()`、`need_active_balance()`、`sched_balance_rq()`（`busiest->active_balance = 1` 前後）、`__active_load_balance_cpu_stop()`、`calculate_imbalance()`（確認這個情境是 `migrate_task`）。

#### 不改的舊圖
- topo：四種 QEMU 參數的實測對照，查值用；`layers` 補形狀。
- 第 2 節（三種時機）、第 3 節（選代表）、第 4 節（能不能搬）、第 6 節（同 LLC 聚集）不加圖：都是條件規則，正文已逐條列出，畫成方塊不會更好懂。

#### 補圖結果（2026-12-25）
- 完成 14 張：life、again（動畫）、miss、when、pick（動畫）、bias、inbox（動畫）、who、half、seg、mv（動畫）、layers、mig、active（動畫）。
- 事實審查、新手審查：圖都沒有 P1。正文有 1 個 P1（「同時最多一把 rq 鎖」只對 fair task 成立），已修。P2 已處理。
- 正文修正：set_task_cpu() 的帳記到舊 cfs_rq；this_cpu 閒的捷徑只限共享 cache；need_active_balance() 的條件；polling 架構的 IPI 說法。
- 未驗證：各圖的競爭情境照原始碼推得，沒有在 VM 重現。
