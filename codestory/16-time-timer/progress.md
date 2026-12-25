# Ch16 進度

完成：回 1–6、lab（apps/ch16-lab）、codeviz/16-time-timer（intro、overview、wheel）。

量測：verify/ch16-clock-b1、ch16-hrtimer-b1；apps/ch16-lab/output-*-b1.txt（default、nohz=off、highres=off、trace、observe）。

未確認：
- 回 2：ktime_get_mono_fast_ns 可能倒退的幅度。
- 回 3：實際到期比格的到期點多 0–1 jiffy 的原因。
- 回 4：A 與 B 分開執行那一次沒有 trace，成因是依原始碼推論。
- 回 5：NO_HZ_FULL 未實測（B1 未開）；do_idle 的中斷時窗未實測。

剩餘：審查。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch16-*`、`apps/ch16-lab` 的 trace 與 default 輸出、`codeviz/16-time-timer/` 的產生器。
`codeviz/16-time-timer/wheel.html` 已逐步演過「選格、掛上、取消、整格摘下、執行」，`overview.html` 演過主線。這裡不重做，所以第 3 回沒有動畫。
18 張草稿都在主 agent 暫存目錄的 `plan/16-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（`plan/16-shots/`）。`ex`、`pull`、`fwd`、`win`、`next`、`turn` 看過寬 358，`duty` 看過寬 358 深色，其餘是寬 390 淺色。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
ref：全章只有 `ch01-clock-hardware.js:14` 的 `r('cs', …)`，指向保留的 `two`。**沒有任何 ref 要改**，也沒有 `refs:` 或 `data-state`。

引用不重畫：
- 讀寫重疊、序號不同就重讀：Ch5 第 5 回 `ov`。第 2 回第 3 節第 50 行「這是 seqcount……」那段後面加一句「讀寫重疊的時間軸見 Ch5 第 5 回」。
- softirq 執行：Ch8 第 3 回。workqueue：Ch8 第 5 回。鎖住後再比一次：Ch7 第 1 回 `again`。lockdep 的環：Ch9 第 5 回 `ring`。

### 第 1 回 兩個硬體動作
- 最難懂的一點：中斷訊號是一直拉著的，所以要先遮住、寫好新的比較值、再打開。

#### 圖 1：bits（tree，取代 conv）
- 看完會懂：週期數和 `mult` 共用 64 位元。要撐越久，`mult` 能用的位元越少，精度就越有限。
- 位置：第 2 節，現在 `conv` 的位置（`clocks_calc_mult_shift()` 之後）。舊圖只有兩個方塊和一條公式。
- 內容草稿：兩組長條。
  - shift 24：36 + 29 = 65 位元，放不下。
  - shift 23：36 + 28 = 64 位元，採用。
- 計算依據：arch timer 的 mask 超過 32 位元，`maxsec` 夾到 600。600 秒 × 62.5 MHz = 3.75×10¹⁰，要 36 位元。`>> 32` 後是 8，右移 4 次變 0，`sftacc` = 32 − 4 = 28。`mult` = 16 × 2^shift：shift 24 是 2²⁸（29 位元），shift 23 是 2²⁷（28 位元），等於實測的 134217728。
- 圖前一句：迴圈從 shift 32 往下試，第一個放得下的就用。
- 圖後一句，保留舊 caption 的內容：這台機器是 × 134217728 >> 23，也就是 ×16；clockevent 走反方向，× 8388608 >> 27，也就是 ×0.0625。
- 要讀的原始碼：`kernel/time/clocksource.c` 的 `clocks_calc_mult_shift()`、`__clocksource_update_freq_scale()`。

#### 圖 2：clamp（timeline，取代 line）
- 看完會懂：要求的時間太近，硬體排最短時間；太遠，先排在最長時間，醒來發現還沒到，再排一次。
- 位置：第 3 節，「時間已經過了又沒要求 force……」那段（第 48 行）之後，不是舊 `line` 的位置。舊 `line` 移除。
- 內容草稿：四列。已經過了、太近、範圍內、太遠。圓點是要求，方塊是硬體實際排的。
- 舊 `line` 的「CVAL ＝ 現在 ＋ evt」由下面 `lvl` 的第 6 步接手。舊 caption「計數到達 CVAL 後，CTRL 的 ISTATUS 位元成立，中斷訊號送到 GIC」改成 `set_next_event()` 程式碼之後的一句正文。
- 要讀的原始碼：`kernel/time/clockevents.c` 的 `clockevents_program_event()`。

#### 圖 3：lvl（anim，新增）
- 看完會懂：條件成立期間訊號一直拉著。先遮，再寫新的比較值讓條件不成立，最後才打開，中斷就不會重複進來。
- 位置：第 4 節，第 64 行「先遮住中斷，再呼叫 handler……」那段之後。
- 步驟草稿：
  1. 計數 100，比較值 130，條件不成立。
  2. 計數到 130，條件成立，訊號送到 CPU。
  3. 計數 131，條件仍成立，訊號一直拉著。
  4. 遮住。條件還成立，訊號到不了 CPU。`timer_handler()`
  5. 呼叫 `event_handler`，決定 60 個週期後再來。`timer_handler()`
  6. 寫 CVAL = 140 + 60 = 200，條件變回不成立。`set_next_event()`
  7. 寫 CTRL 解除遮罩，這時沒有訊號。`set_next_event()`
- 第 6、7 步的順序照 `set_next_event()`：先寫 CVAL，再寫 CTRL。程式碼框的 `if` 那行要保留。
- 圖中「遮罩」對應 CTRL 的 IMASK，「到了嗎？」對應 ISTATUS。圖後用一句說明。
- 要讀的原始碼：`drivers/clocksource/arm_arch_timer.c` 的 `timer_handler()`、`set_next_event()`。

#### 不改的舊圖
- two：兩個結構並排比欄位，和正文的 ref 相連。
- irq：呼叫層次，標出函式指標在哪一層。`lvl` 演的是訊號，不是呼叫。
- ov、sys：查值表。

### 第 2 回 讀時間
- 最難懂的一點：NMI 打斷寫者時，為什麼兩份資料就不會卡死。

#### 圖 1：catch（timeline，取代 upd）
- 看完會懂：睡過五個 tick，數中斷只會加一；問時鐘就一次加五。
- 位置：第 1 節，第 15 行「超過一個週期時……」那段之後。舊 `upd` 移除：它把三個動作放進方塊，程式碼和正文已經說清楚，「拿到鎖再檢查一次」的道理 Ch7 第 1 回 `again` 畫過，第 24 行後可加一句引用。
- 內容草稿：時間 0–8，第 2 格後睡著，7.4 格醒來。「數中斷」得 3，`jiffies` 得 7。
- 計算依據：下一格本來是 3，`delta` = 4.4 格，`ticks` = 1 + 4 = 5，2 + 5 = 7。
- 要讀的原始碼：`kernel/time/tick-sched.c` 的 `tick_do_update_jiffies64()`。

#### 圖 2：turn（tree，新增）
- 看完會懂：繞回之後數字變小，直接比大小會反過來。相減再當成有號數看，得到的是「隔幾格」，不受繞回影響。
- 位置：第 2 節，第 34 行「先做無號減法……」那段之後、`INITIAL_JIFFIES` 之前。
- 內容草稿：8 位元，期限 254，現在 2。直接比 2 > 254 不成立；254 − 2 = 252，當成有號數是 −4，期限過了 4 格。相減的方向照 `time_after(a, b)` 的 `(b) - (a)`，a 是現在，b 是期限。
- 要讀的原始碼：`include/linux/jiffies.h` 的 `time_after()`。

#### 圖 3：latch（anim，取代 latch，沿用 id）
- 看完會懂：寫者先讓序號變奇數，把讀者帶去另一份，才動手改。NMI 任何時候打斷，都有一份完整的可讀。
- 位置：第 5 節，現在 `latch` 的位置。舊圖只有兩個狀態，看不出「先改序號、再改資料」的順序，也沒有 NMI。
- 步驟草稿：
  1. 序號 4，讀者看第 0 份。`__ktime_get_fast_ns()`
  2. 序號變 5，還沒動資料，讀者改看第 1 份。`update_fast_timekeeper()`
  3. 寫者開始改第 0 份。
  4. NMI 打斷寫者，讀第 1 份，讀完序號沒變，直接回去。`__ktime_get_fast_ns()`
  5. 寫者改完第 0 份。
  6. 序號變 6，讀者回到第 0 份，看到新值。
  7. 改第 1 份，這時的 NMI 讀第 0 份。
- 圖後一句：讀者如果在別顆 CPU，讀到一半序號變了，還是會重讀；但不會一直等奇數變偶數。
- 要讀的原始碼：`kernel/time/timekeeping.c` 的 `update_fast_timekeeper()`、`__ktime_get_fast_ns()`；`include/linux/seqlock.h` 的 `raw_write_seqcount_latch()`。

#### 不改的舊圖
- wrap：三種寫法可不可以用，查值。`turn` 解釋原因。
- trb：欄位說明。
- shadow：三份資料誰抄給誰，只有三個方塊。讀寫重疊由 Ch5 `ov` 教。
- pick、ms：查值表。

### 第 3 回 timer wheel
- 最難懂的一點：不搬動 timer，為什麼還知道這一刻該看哪幾層。
- 動畫：不加，`wheel.html` 已逐步演過。

#### 圖 1：cell（tree，取代 tl）
- 看完會懂：越遠的層，格子越寬。timer 要到格子的右邊界才到期，所以越遠可能晚越多。
- 位置：第 2 節，現在 `tl` 的位置。舊圖只有一支 timer 的三個時間點，看不到「格子變寬」。
- 內容草稿：第 1 層 100 → 104，晚 4；第 2 層 1000 → 1024，晚 24；第 3 層 4100 → 4608，晚 508。
- 計算依據：`((expires >> 3n) + 1) << 3n`。和下一節實測表的到期點相同。
- 圖後一句，保留舊圖的第三格：實測在 4609 執行，比格的到期點再晚 1；這是執行上的差，和分層無關，成因未確認。
- 要讀的原始碼：`kernel/time/timer.c` 的 `calc_index()`、`calc_wheel_index()`。

#### 圖 2：cl（tree，取代 cl，沿用 id）
- 看完會懂：把 `clk` 寫成八進位，從右邊數，遇到第一個不是 0 的就停。右邊有幾個 0，就多看幾層。
- 位置：第 3 節，現在 `cl` 的位置。舊圖直接給答案「看第 0–4 層」，沒有說明怎麼看出來。
- 內容草稿：4097 = 10001（1 層）、4104 = 10010（2 層）、4160 = 10100（3 層）、4096 = 10000（5 層）。
- 圖前一句：每層用 3 個 bit，剛好是一個八進位數字。
- 要讀的原始碼：`kernel/time/timer.c` 的 `collect_expired_timers()`。

#### 圖 3：gone（timeline，新增）
- 看完會懂：`timer_delete()` 只管串列，callback 可能還在別顆 CPU 上用物件。`timer_shutdown_sync()` 等它跑完才回來。
- 位置：第 6 節，第 95 行「`timer_delete_sync()` 重複呼叫它……」那段之後、`del` 表之前。
- 內容草稿：上下兩組，每組 CPU 1 跑 callback、CPU 0 拆除。上：delete → kfree，callback 還在用。下：sync 等 callback 結束 → kfree。
- 圖後一句：`timer_delete_sync()` 也會等，差在它不擋之後的重新排入。
- 要讀的原始碼：`kernel/time/timer.c` 的 `__timer_delete()`、`__try_to_del_timer_sync()`、`__timer_delete_sync()`、`expire_timers()`。

#### 要改的正文（跨章審查）
- `ch03-timer-wheel.js:85`：「要睡就改用 `delayed_work`（Ch8）。」後面就地加一句「`delayed_work` 是 timer 到期後才排進 workqueue 的 work。」

#### 不改的舊圖
- fl：位元欄位，查值。
- lv：各層範圍，查值。
- me：實測數字。`cell` 用其中三列。
- api、del：函式行為對照。
- 不畫：第 6 節 aside「無關的鎖也會出事」。三方互等的成因和 Ch8 第 3 回 `dead` 相近，aside 補一句引用即可。

### 第 4 回 hrtimer
- 最難懂的一點：A 明明可以跑，為什麼沒有被 B 的中斷帶到。

#### 圖 1：ex（anim，取代 ex，沿用 id）
- 看完會懂：迴圈照最晚期限走，碰到第一支還沒到的就停。A 沒搭上 B 的中斷，但會搭上擋路那支的中斷，所以沒有多一次中斷。
- 位置：第 3 節，現在 `ex` 的位置。舊圖第二個狀態只說「A 要等」，沒說等到何時。照原始碼，14 ms 的中斷跑完 tick 就會看到 A 並執行。
- 步驟草稿（B = 12，tick = 14，A = 10–15）：
  1. 依最晚期限排成 B、tick、A。
  2. 12 ms 中斷，執行 B。
  3. 下一支 tick 還沒到，`break`。
  4. 14 ms 中斷，執行 tick，它排到 18，換到 A 後面。`__run_hrtimer()`、`tick_nohz_handler()`
  5. 下一支是 A，10 ≤ 14，執行。
  6. 下一支是 18 的 tick，`break`。共兩次中斷。
- 第 4 步的前提是 callback 回來時已經重新排入，見 `__run_hrtimer()` 的 `enqueue_hrtimer()`。
- 圖後兩句：中間沒有別人時，12 ms 的中斷就會連 A 一起跑（舊圖第一個狀態）。如果 tick 在 12 ms 之後因為 idle 停掉，A 就等到自己的 15 ms。
- 要讀的原始碼：`kernel/time/hrtimer.c` 的 `__hrtimer_run_queues()`、`__run_hrtimer()`；`kernel/time/tick-sched.c` 的 `tick_nohz_handler()`。

#### 圖 2：tq（tree，取代 tq，沿用 id）
- 看完會懂：樹決定插在哪裡，串列回答下一個是誰。新節點的前後鄰居從父節點就能推出來，不必在樹上走。
- 位置：第 2 節，現在 `tq` 的位置。舊圖樹邊和 next 疊在同三個方塊上，也沒畫插入。
- 內容草稿：樹 14、12、20，新節點 13 掛在 12 右邊。下面串列 12 → 13 → 14 → 20。
- 圖後一句：13 的 `prev` 是父節點 12，`next` 是 12 原本的 `next`，也就是 14。
- 圖前文字第 28 行只舉「掛左邊」，圖是「掛右邊」，在圖後那句補齊即可。
- 要讀的原始碼：`include/linux/rbtree.h` 的 `rb_link_linked_node()`。

#### 圖 3：fwd（timeline，新增）
- 看完會懂：從現在起算，每次的延遲會累積。從舊期限起算，期限一直在格線上。
- 位置：第 5 節，第 79 行「基準是舊的到期時間……」那段之後。
- 內容草稿：週期 4，每次晚 1 才執行。上：期限 4、9、14。下：期限 4、8、12。
- 圖後一句：如果晚了超過一個週期，`hrtimer_forward()` 直接跳過整數個週期，期限仍在格線上。第 5 回重開 tick 也用這個性質。
- 要讀的原始碼：`kernel/time/hrtimer.c` 的 `hrtimer_forward()`。

#### 不改的舊圖
- bases、mode、cxl、dly：查值表。
- obs：實測數字。最後一列的說明見「正文修正」。
- rp：一個是非判斷，三個結果，方塊圖就夠。
- ns：呼叫層次，標出 slack 加在哪一層。
- 取消不另外畫：和第 3 回 `gone` 同一個道理，第 92 行後加一句引用。

### 第 5 回 tickless
- 最難懂的一點：負責推進 jiffies 的 CPU 睡了，誰接手；全部睡著又怎麼補。

#### 圖 1：duty（anim，取代 gap）
- 看完會懂：負責人睡前把工作放下，下一顆跑到 tick 的 CPU 接手。全部睡著時 jiffies 停住，第一個醒來的照時鐘一次補齊。
- 位置：第 4 節，第 58 行「放棄職責後設成 NONE……」那段之後。舊 `gap`（一條三段的長條）移除。
- 步驟草稿：
  1. 兩顆都忙，CPU 0 負責。
  2. CPU 0 停 tick，負責人變「無」。`tick_nohz_stop_tick()`
  3. CPU 1 的 tick 看到「無」，接手，jiffies 101。`tick_sched_do_timer()`
  4. CPU 1 也停，負責人「無」。`tick_nohz_stop_tick()`
  5. 過 50 個 tick，jiffies 仍是 101，時鐘算出 151。
  6. 中斷叫醒 CPU 1，進中斷時一次補 50。`tick_nohz_irq_enter()` → `tick_nohz_update_jiffies()`
  7. CPU 1 離開 idle，重開 tick，下一個 tick 又接手。`tick_nohz_restart_sched_tick()`、`tick_sched_do_timer()`
- 第 6、7 步屬於第 5 節。圖後說一句「最後兩步的程式在下一節」。
- 要讀的原始碼：`kernel/time/tick-sched.c` 的上列函式。

#### 圖 2：next（timeline，取代 why）
- 看完會懂：每個來源各給一個「最多睡到這裡」，取最早的一個。
- 位置：第 2 節，現在 `why` 的位置。舊圖三個箭頭指向同一個方塊，沒有說怎麼合成一個數字。
- 內容草稿：RCU、irq_work 或未跑的 timer softirq（4 ms，這次沒有）；timer wheel 下一支（32 ms）；最後負責 jiffies 的 CPU 才有的上限（約 14.7 分鐘）；結果 32 ms。
- 圖後一句：`need_resched` 不在這裡比，`can_stop_idle_tick()` 先擋掉了。如果結果在一個 tick 以內，而且 tick 還沒停，就不停。
- 要讀的原始碼：`kernel/time/tick-sched.c` 的 `tick_nohz_next_event()`、`can_stop_idle_tick()`；`kernel/time/timekeeping.c` 的 `timekeeping_max_deferment()`。

#### 圖 3：win（timeline，取代 idl）
- 看完會懂：開著中斷，中斷可以在「算好」和「睡下」之間排一支更早的 timer，CPU 照舊睡過頭。關著中斷，它只能先等著，`wfi` 馬上醒，再算一次。
- 位置：第 3 節，現在 `idl` 的位置。舊圖只有正確流程的一圈，看不出換順序會怎樣。
- 內容草稿：上下兩組，中斷到達的時刻相同。上：算 100 → 中斷排 20 → 睡到 100。下：算 100 → `wfi` 立刻醒 → 中斷排 20 → 再算 20。
- 上面那組是假想的寫法。圖前要說「如果沒關中斷會怎樣」。
- 要讀的原始碼：`kernel/sched/idle.c` 的 `do_idle()` 和迴圈裡的註解。

#### 不改的舊圖
- tick：呼叫層次，標出哪個函式只有負責人做。
- nohz、see：查值表。

### 第 6 回 timer 代跑
- 最難懂的一點：CPU 1 睡著，它的 timer 怎麼會在 CPU 0 上執行；CPU 0 也睡了又怎麼辦。

#### 圖 1：hier（tree，取代 hier，沿用 id）
- 看完會懂：每組只往上報最早的一支。值班的人沿自己這條路往上看，就知道全系統有沒有到期的。
- 位置：第 2 節，現在 `hier` 的位置。舊圖沒有任何到期時間，看不出「只報最早」。
- 內容草稿：CPU 0 醒著值班；CPU 1 登記 200；CPU 8 是 300，CPU 9 是 100，第 1 組往上報 100。CPU 0 看第 0 組（200）和上層（100）。
- 圖後一句：第 0 組有人醒著，所以不往上報，由自己組裡值班的人處理。
- 要讀的原始碼：`kernel/time/timer_migration.c` 開頭的註解、`tmigr_update_events()`、`tmigr_requires_handle_remote_up()`。

#### 圖 2：seq（timeline，新增）
- 看完會懂：上層的內容前後一樣，CPU 0 看不出中間有人動過。多一個序號，過期的更新就換不掉，會重讀再算。
- 位置：第 2 節，第 34 行「原始碼開頭的長註解……」那段之後。
- 內容草稿：CPU 0 讀到 7 號；CPU 1 醒來更新上層成 8 號，內容不變；CPU 0 拿 7 號去換，失敗，重讀子群組發現有人醒，就不改成「沒人醒」。
- 和 Ch5 `ov` 的差別：那邊是讀者驗證資料，這邊是寫者用 `cmpxchg` 驗證自己沒過期。
- 要讀的原始碼：`kernel/time/timer_migration.c` 開頭註解的「Protection of the tmigr group state information」、`tmigr_inactive_up()`、`tmigr_active_up()`。

#### 圖 3：pull（anim，取代 rem）
- 看完會懂：睡前登記最早的一支，醒著的人到時代跑，再登記下一支。最後一個睡的人把自己的硬體排到全系統最早的時間。
- 位置：第 4 節，現在 `rem` 的位置。舊圖只有四個函式名稱。
- 步驟草稿：
  1. CPU 1 有 100、300 兩支可搬的 timer，準備睡。
  2. 登記 100。有人值班，不用自己排硬體。`tmigr_cpu_deactivate()`
  3. 時間 100，CPU 0 的 tick 看群組，發現到期。`tmigr_requires_handle_remote()`
  4. CPU 0 在 softirq 代跑。`tmigr_handle_remote_cpu()` → `timer_expire_remote()`
  5. 登記下一支 300。`fetch_next_timer_interrupt_remote()`、`tmigr_new_timer_up()`
  6. CPU 0 是最後一個睡的，拿到 300，硬體排到 300。`tmigr_cpu_deactivate()`、`timer_use_tmigr()`
  7. 時間 300，CPU 0 醒來代跑。`tmigr_requires_handle_remote()` 比較 `wakeup`
- 圖後一句：第 2、6 步是上一節的「睡前登記」，第 3 步的判斷在第 6 節。
- 圖後補回舊圖的函式名：`run_timer_softirq()` → `tmigr_handle_remote()` → `tmigr_handle_remote_cpu()` → `timer_expire_remote()`。
- 實驗（`test=remote`）只驗證了第 1–4 步的情形；第 6、7 步依原始碼，沒有實測。
- 要讀的原始碼：`kernel/time/timer_migration.c` 的上列函式；`kernel/time/timer.c` 的 `timer_use_tmigr()`。

#### 不改的舊圖
- base、case、rules：查值表。`case` 含「LOCAL 比較早就不登記」，`pull` 沒演。
- lazy：只改一個旗標，兩個狀態就夠。
- req：先問自己、再問別人的判斷順序，`pull` 第 3 步只演第二個判斷。

### 跨章分工（新增的主題）
- `mult`／`shift` 分 64 位元：Ch16 第 1 回 `bits`。中斷訊號一直拉著、先遮再改：第 1 回 `lvl`。
- 計數器繞回用相減比較：第 2 回 `turn`。兩份資料輪流改（latch）：第 2 回 `latch`。
- timer wheel 的格寬：第 3 回 `cell`。拆 timer 要等 callback：第 3 回 `gone`（Ch4、Ch17、Ch26 需要時引用）。
- 週期不漂移：第 4 回 `fwd`。hrtimer 合併中斷：第 4 回 `ex`。
- 負責人放下與接手：第 5 回 `duty`。關中斷決定再睡：第 5 回 `win`。
- 代跑 timer：第 6 回 `pull`。`cmpxchg` 加序號擋掉過期更新：第 6 回 `seq`。

### 正文修正（主 agent 決定，都是 P2）
- `ch04-hrtimer.js:52`「A 與 B，A 等到自己的期限」是推論，不能只用「tick 夾在中間」解釋。照 `__hrtimer_run_queues()`，夾在中間的 tick 執行時會帶到 A。15339 µs 比較可能是 tick 因 idle 停掉，或 tick 正好在 15 ms 附近。建議把第 53 行 caption 的最後一句改成「最後一列沒有抓 trace。可能是 tick 停掉後 A 等到自己的期限，也可能是搭上 15 ms 附近的 tick，未確認」。
- `ch05-tickless.js:69`「發現本 CPU 正在 idle，先更新 jiffies」→「發現本 CPU 的 tick 停著，先更新 jiffies」。`tick_nohz_irq_enter()` 檢查的是 `TS_FLAG_STOPPED`；idle 但 tick 沒停時直接返回。

### 主 agent 定案（2026-12-25）
- 做 18 張：第 1 回 bits、clamp、lvl（動畫）；第 2 回 catch、turn、latch（動畫）；第 3 回 cell、cl、gone；第 4 回 ex（動畫）、tq、fwd；第 5 回 duty（動畫）、next、win；第 6 回 hier、seq、pull（動畫）。移除 `line`、`upd`、`gap`。
- 動畫節錄混了多個函式或多個角色時，在該段第一行尾端加短註（例如 `// 歸還的人`）。程式碼行在 390 寬不能換行或超出框，`duty`、`pull` 過長的那一行要縮短。
- legend 用「灰色」不用「虛線」指灰色格子。假想的錯誤寫法要在圖內標明「假設」。
- 正文修正全部採用：`ch03:85`、`ch04:52-53`、`ch05:69`，由該回製作者改。

#### 補圖結果（2026-12-25）
- 完成 18 張：bits、clamp、lvl（動畫）、catch、turn、latch（動畫）、cell、cl、gone、ex（動畫）、tq、fwd、duty（動畫）、next、win、hier、seq、pull（動畫）。移除 `line`、`upd`、`gap`。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：`delayed_work` 的說明；A 等到 15339 µs 的成因改標未確認；「tick 停著」；hrtimer 過期時改排最短時間；代跑後重新登記要原 CPU 還在睡、而且那支比不能搬的 timer 早。
- 未驗證：第 4 回 `obs` 表的 16289、15339 µs 和 conclude 的 trace 數字，原始輸出沒有存檔，也沒有重跑；`ex`、`duty`、`win`、`seq`、`pull` 的情境只依原始碼；15339 µs 的成因。
