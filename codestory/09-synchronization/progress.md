# Ch9 同步：進度

## 已完成
- code-story 6 回（atomic、barriers、qspinlock、mutex、lockdep、practice）與 index.html。
- codeviz/09-synchronization：intro、overview、qspinlock（detail）。
- 實驗：apps/ch09-sync、apps/ch09-lockdep（含整章 lab）、apps/ch09-litmus。

## 量測
- verify/ch09-lse-a57-b1、ch09-lse-max-b1、ch09-size-b1、ch09-size-b2。
- ch09-sync 在 B1 SMP=4；ch09-lockdep 在 B2，一個情境開機一次。輸出存在各 apps 目錄的 output*.txt。
- litmus：VM 原生 arm64 跑 SB/MP；herd7 7.58 跑四個核心 litmus。

## 未確認
- LSE 的效能理由。確認法：在真實硬體上量測。
- PREEMPT_RT 的執行期行為。確認法：建 CONFIG_PREEMPT_RT=y 的 build 再跑 ch09-lockdep。
- context analysis 的警告。確認法：Clang 23 以上，開 CONFIG_WARN_CONTEXT_ANALYSIS。

## 剩下
- 審查（由主 agent 另派）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`apps/ch09-*` 的程式與輸出、`codeviz/09-synchronization/` 的三個產生器和 `layout.js`。
`qspinlock.html` 已經逐步演過四顆 CPU 的入隊、交接和鎖字的值；`overview.html` 演過三條路。第 3 回不放 `anim`，只畫靜態的形狀和時間重疊。
已試畫的草稿在主 agent 暫存目錄的 `plan/09-figs.js`，有 `llsc`、`sb`、`mpf`、`watch`、`ring`、`nest` 六張，建置檢查都通過；其他圖沒有試畫。
新圖的 ref 寫法是 `圖id-物件id`，下面列出要改的舊 ref。寬度一律 390。每回最多 1 個 `anim`。數字和交錯順序是舉例的，寫進 `legend`。
避開：Ch7 r2 `miss`（先宣告再檢查，只看程式順序）、Ch1 r5 `flip`（開機後改機器碼）、Ch4 r5 `oncpu`、Ch10 r1（發布指標）、Ch10 r2 `gp`、Ch5 r5 `ov`。

### 第 1 回 atomic
- 最難懂的一點：`stxr` 怎麼知道「中間有人寫過」，失敗後為什麼不會少算。

#### 圖 1：llsc（anim，取代 llsc，沿用同一個 id）
- 看完會懂：兩邊都讀到 7 也沒關係。先寫的人讓另一邊的登記失效，後寫的人寫不進去，只能用新值重做。
- 位置：第 2 節，現在 `llsc` 的位置。舊圖只有「成功」的箭頭，失敗重來只寫在 caption，也看不到第二顆 CPU。
- 步驟草稿（完整資料在 `09-figs.js` 的 `llsc`）：
  0. x = 7，兩顆 CPU 都要加一。
  1. CPU0 `ldxr` 讀到 7，登記「盯著 x」。
  2. CPU1 也讀到 7，也登記。到這裡和第 1 節 `lost` 表的第 2 列相同。
  3. 兩邊在暫存器裡加一，手上都是 8，x 還是 7。
  4. CPU0 `stxr` 成功，x = 8。這次寫入讓 CPU1 的登記失效。
  5. CPU1 `stxr` 失敗，x 仍是 8，沒有被蓋掉。
  6. CPU1 由 `cbnz` 跳回 `ldxr`，重讀到 8，重新登記。
  7. CPU1 再加一，寫入成功，x = 9。
- `code.lines` 把 `#asm_op` 換成 `add`，原文放 `code.src`，`legend` 要說明。
- 要改的 ref（第 32–34 行）：`s-ld` → `llsc-g0`；`s-op` → `llsc-c0`；`s-st` → `llsc-m`；`s-br` → `llsc-g1`。
- 要讀的原始碼：`arch/arm64/include/asm/atomic_ll_sc.h` 的 `ATOMIC_OP()`。

#### 圖 2：gap（timeline，取代 cas）
- 看完會懂：檢查和修改之間有空隙。`try_cmpxchg` 會發現值變了，帶著新值回去再檢查一次。
- 位置：第 5 節，現在 `cas` 的位置。舊圖沒畫失敗的回頭線，也沒畫出錯誤寫法錯在哪裡。
- 內容草稿（情境：計數是 1，規則是「0 就不要加」，也就是 `raw_atomic_fetch_add_unless(v, 1, 0)`）：
  - 上下兩組共用一條 `vline`（x 約 150），線頂 `text`「別人減成 0」。每組兩列：「我」和「計數」。
  - 上組標題「先檢查，再加」。我：線左 bar「看到 1」（`plain`），線右 bar「直接加 1」（`red`）。計數：「1」｜「0」｜「1」，最後一段 `red`，旁標「不該加卻加了」。
  - 下組標題「try_cmpxchg 迴圈」。我：線左 bar「看到 1」；線右 bar「不是 1，沒寫」（`warn`）；再接 bar「看到 0，停」（`ok`）。計數：「1」｜「0」，後面一直是 0。
  - hot：下組的「不是 1，沒寫」。
  - legend：「不按比例，數字是舉例。上面是錯誤寫法。」
- 圖後接回「注意兩個細節」那一段。
- 要改的 ref（第 97 行）：`c-rd` → `gap-<下組「看到 1」>`；`c-chk` → `gap-<「看到 0，停」>`；`c-cx` → `gap-<「不是 1，沒寫」>`。
- 要讀的原始碼：`include/linux/atomic/atomic-arch-fallback.h` 的 `raw_atomic_fetch_add_unless()`；`Documentation/atomic_t.txt` 的 `atomic_try_cmpxchg` 說明。

#### 不改的舊圖
- lost：四列就說完「後寫的蓋掉先寫的」，是作業系統課內容；`llsc` 用同樣的 7 和 8 接著講。
- patch：開機前後各一格，形狀清楚。「開機後改機器碼」的過程在 Ch1 r5，正文可以引用。
- ord：四種名稱的順序保證，查值用。

### 第 2 回 memory barrier
- 最難懂的一點：兩邊都照順序寫了程式，為什麼還會同時看到舊值；為什麼 acquire／release 擋不住這一種。

#### 圖 1：mpf（tree，取代 mpf，沿用同一個 id）
- 看完會懂：release 只擋「前面的往後跑」，acquire 只擋「後面的往前跑」。資料剛好都在被擋的那一邊。
- 位置：第 3 節，現在 `mpf` 的位置。舊圖只有三個箭頭，看不到「單向」，手機上要左右捲。
- 內容草稿（完整資料在 `09-figs.js` 的 `mpf`）：
  - 左欄「CPU0：發布」：寫資料 x = 1／不准往下移／release 寫旗子 y = 1／可以往上移／之後的存取。
  - 右欄「CPU1：取用」：之前的存取／可以往下移／acquire 讀到 y = 1／不准往上移／讀資料 x。
  - 箭頭 release → acquire。hot：兩個「不准」。
- 圖後保留舊 caption 的意思：acquire 真的讀到 release 寫的值，保證才成立。「可以」是 kernel 介面的規定，某些 CPU 會擋得更多。
- 要改的 ref：無（舊圖的節點沒有被引用）。
- 要讀的原始碼：`arch/arm64/include/asm/barrier.h` 的 `__smp_store_release()`、`__smp_load_acquire()`；`Documentation/memory-barriers.txt` 的 ACQUIRE／RELEASE operations；`tools/memory-model/litmus-tests/MP+pooncerelease+poacquireonce.litmus`。

#### 圖 2：sb（anim，新增）
- 看完會懂：寫入可以晚一點才被別人看到，後面的讀卻已經做完，所以兩邊都讀到舊值。`smp_mb()` 規定寫入先讓大家看到，才准往下讀。
- 位置：第 4 節，「典型的 SB 就是睡眠和喚醒」那一段之後、aside 之前。
- 步驟草稿（完整資料在 `09-figs.js` 的 `sb`；x 是「我要睡了」，y 是「條件成立」）：
  0. 兩邊都是先寫自己的，再讀對方的。x、y 都是 0。
  1. 等待者寫 x = 1，還沒送到記憶體。
  2. 喚醒者寫 y = 1，也還沒送到。
  3. 兩邊讀對方，都讀到 0。
  4. 寫入這時才送到，太晚了：一邊去睡，另一邊以為不用叫。
  5. 重來，兩邊中間都有 `smp_mb()`。等待者寫 x。
  6. 屏障擋住後面的讀，直到 x = 1 大家都看得到。
  7. 等待者讀得早，仍是 0；喚醒者寫完 y 才讀 x，一定看到 1，會叫它。
- `code.cite` 用 `tools/memory-model/litmus-tests/SB+fencembonceonces.litmus` 的 `P0()`。第 1–4 步的情境沒有 `smp_mb()`，由圖下方的 `text` 標明。
- legend 要說這是簡化模型，真實 CPU 亂序的原因不只一種。
- 圖前引用一句：第 7 章第 2 回的 `miss` 只看程式順序，這裡補上 CPU 的部分。
- 圖後一句：只有一邊加屏障，另一邊仍可能讀到舊值，所以兩邊都要。不要寫「arm64 上 `stlr` 接 `ldar` 也會亂」：硬體會保持這個順序，但 kernel 介面沒有承諾。
- 要讀的原始碼：上面的 litmus 檔；`include/linux/sched.h` 的 `set_current_state()` 和上方註解；`kernel/sched/core.c` 的 `try_to_wake_up()` 裡 `smp_mb__after_spinlock()`（4396 行）。

#### 不改的舊圖
- tests：兩個小測試的程式和壞結果，對照用。
- bars：五種屏障查表。方向的形狀由 `mpf`、`sb` 教。
- wfe：只有四格，順序單純，文字已說明事件從哪裡來。

### 第 3 回 qspinlock
- 最難懂的一點：等的人不是都看同一個地方；隊首身分和鎖是在兩個不同時刻交出去的。

#### 圖 1：enc（tree，取代 w）
- 看完會懂：鎖沒有存指標，但 tail 裡的兩個數字就足夠算出隊尾的節點在哪裡。
- 位置：第 1 節，現在 `w` 的位置。`wv` 表保留在它後面。
- 內容草稿：
  - 上方 `text`「0x0c0101」。第一排三個相連 box，高位在左：「0x000c」sub「tail」、「0x01」sub「pending」、「0x01」sub「locked」。
  - 第二排兩個 box，由 tail 往下各一條箭頭：「3」sub「CPU 編號 + 1」、「0」sub「第幾個節點」。
  - 第三排一個 box「CPU2 的第 0 個節點」（`accent`），由第二排兩個 box 各一條箭頭。
  - pending、locked 下方 `text`「有下一位在等」「有人持有」。
  - legend：「值是本回實測的『開始排隊』那一列。寬度不按 bit 數。加 1 是為了讓 0 代表沒有佇列。」
- 要改的 ref（第 17、27 行）：`q-tail` → `enc-<tail>`；`q-pend` → `enc-<pending>`；`q-lock` → `enc-<locked>`。
- 要讀的原始碼：`include/asm-generic/qspinlock_types.h` 的 `struct qspinlock` 與位移定義；`kernel/locking/qspinlock.h` 的 `encode_tail()`、`decode_tail()`。

#### 圖 2：watch（tree，取代 mcs）
- 看完會懂：佇列第二位以後的人只看自己的節點。隊伍再長，看鎖字的也只有「下一位」和隊首。
- 位置：第 4 節，現在 `mcs` 的位置。舊圖沒有持有者和 pending 那一位，看不出誰在看哪裡。
- 內容草稿（完整資料在 `09-figs.js` 的 `watch`）：
  - 上方外框「鎖字（大家共用）」：tail = CPU3、pending = 1、locked = 1。
  - 中排：CPU2 隊首、CPU1 下一位、CPU0 持有。CPU1 → locked，CPU2 → pending。
  - 下排：CPU3 → 「CPU3 自己的節點」裡的 locked：0。hot 這一組。
- 圖後一句：再來 CPU4、CPU5 也一樣，各看各的節點。
- 要改的 ref（第 71 行）：`n-word` → `watch-tail`（兩處）；`n-next` → `watch-g`；`n-b` → `watch-n3`。
- 要讀的原始碼：`kernel/locking/qspinlock.c` 的 `queued_spin_lock_slowpath()`（219、313、350 行三個等待點）。

#### 圖 3：relay（timeline，新增）
- 看完會懂：隊首一拿到鎖就把「隊首」交出去，放鎖時不用再通知排隊的人。
- 位置：第 5 節，「注意交棒發生在拿到鎖的當下」那一段之後、不變量那一段之前。
- 內容草稿：
  - 兩條 `vline`：A「CPU2 拿到鎖」、B「CPU2 放鎖」。
  - CPU2 列：bar「隊首，看鎖字」（`plain`，到 A）、bar「臨界區」（`ok`，A→B）。
  - CPU2 的節點列：bar「使用中」（`accent`，到 A 後一小段）、bar「已還回去」（`mute`）。
  - CPU3 列：bar「看自己的節點」（`plain`，到 A 後一小段）、bar「隊首，看鎖字」（`accent`，到 B）、bar「臨界區」（`ok`，B 之後）。
  - hot：CPU2 的「臨界區」和 CPU3 的「隊首，看鎖字」。
  - legend：「不按比例。假設沒有新來的 pending，CPU3 是隊尾。」
- 和 `qspinlock.html` 的分工：那裡一次一步；這裡只看兩次交接隔了一整段臨界區。
- 要讀的原始碼：`kernel/locking/qspinlock.c` 350–402 行（`set_locked()`、`arch_mcs_spin_unlock_contended()`、`__this_cpu_dec()`）；`include/asm-generic/qspinlock.h` 的 `queued_spin_release()`。

#### 不改的舊圖
- wv：四種鎖字的值，和實測輸出對照用。
- pair：把鎖對回第 2 回的 release／acquire，四格一眼看完。
- pend：四個時刻的三欄值，查值用；過程在 `qspinlock.html`。
- hand：兩種情況的分支，程式碼的 `refs` 都指向它。
- states、trans：全回總結，圖和表用編號互相對照，要一起看。

### 第 4 回 mutex
- 最難懂的一點：鎖放掉的瞬間，剛被叫醒的人還沒開始跑，所以會一直被插隊；handoff 怎麼擋住。

#### 圖 1：wait（timeline，取代 spin）
- 看完會懂：持有者在跑，原地等很快就輪到；持有者睡了，原地等只是浪費，所以跟著睡。
- 位置：第 2 節，現在 `spin` 的位置。舊圖沒有迴圈的回頭線，也看不出兩種等法差在哪裡。
- 內容草稿（上下兩組，各兩列：持有者、等待者）：
  - 上組標題「持有者在 CPU 上」。持有者：bar「臨界區」（`ok`，短）到 `vline`「放鎖」。等待者：bar「原地等」（`warn`）到同一條線，接 bar「臨界區」（`ok`）。
  - 下組標題「持有者睡著了」。持有者：bar「睡」（`mute`，長）、bar「臨界區」（`ok`）到 `vline`「放鎖」。等待者：bar「看一眼」（`warn`，很短）、bar「睡」（`mute`）、線後 bar「醒來」（`plain`）、bar「臨界區」（`ok`）。
  - legend：「不按比例。省略 need_resched() 也會結束原地等，以及睡醒的人可能再原地等一次。」
- 圖後接回實測 A、B 兩行輸出。
- 要改的 ref（第 37 行）：`sp-loop` → `wait-<原地等>`；`sp-chk` → `wait-<看一眼>`。
- 要讀的原始碼：`kernel/locking/mutex.c` 的 `mutex_spin_on_owner()`、`mutex_can_spin_on_owner()`、`mutex_optimistic_spin()`。

#### 圖 2：ho（anim，取代 ho，沿用同一個 id）
- 看完會懂：第一次放鎖時鎖是空的，會被搶走；掛了 HANDOFF 之後，鎖直接寫上等待者的名字，中間沒有空檔。
- 位置：第 5 節，現在 `ho` 的位置。舊表是在描述過程。實測的 `<pre>` 保留。
- 物件：上方 box「主人：holder」，sub 顯示旗標；左 box「holder」、右 box「waiter」，sub 顯示各自在做什麼；下方一個 `text` 顯示結果。
- 步驟草稿：
  0. holder 拿著鎖，waiter 睡在佇列裡。旗標 WAITERS。
  1. holder 放鎖。主人變成「沒人」，旗標留著。code：`if (atomic_long_try_cmpxchg_release(&lock->owner, &owner, __owner_flags(owner))) {`
  2. holder 叫醒 waiter，但 waiter 還沒開始跑。code：`wake_up_process(next);`
  3. holder 馬上又來拿，鎖是空的，被它拿走。waiter 輸一次。
  4. waiter 醒來，拿不到，掛上 HANDOFF。code：`if (__mutex_trylock_or_handoff(lock, first))`
  5. holder 又放鎖。看到 HANDOFF，不清空，直接寫上 waiter，旗標改成 PICKUP。code：`__mutex_handoff(lock, next);`
  6. holder 再試一次，主人是 waiter，失敗。
  7. waiter 醒來，看到自己的名字，拿掉 PICKUP，進臨界區。code：`flags &= ~MUTEX_FLAG_PICKUP;`
  - `code.cite` 用 `kernel/locking/mutex.c`。五行都要照抄；太長的行用短版加 `code.src`。
  - 第 5、6 步的旗標是 WAITERS + PICKUP（實測 0x5），第 4 步是 WAITERS + HANDOFF（0x3）。
  - legend：「照實驗 module 的順序。省略 waiter 醒來後的原地等，以及 proxy execution。」
- 要改的 ref（第 89、92 行）：`h-c`、`h-d` → `ho-<主人 box>`。
- 要讀的原始碼：`kernel/locking/mutex.c` 的 `__mutex_unlock_slowpath()`、`__mutex_trylock_common()`、`__mutex_handoff()`、`__mutex_lock_common()` 的睡眠迴圈；`apps/ch09-sync/sync.c` 的 mutex 測試。

#### 不改的舊圖
- ms：四個欄位查用途。「指標低位放旗標」和 Ch2 r3 `word` 是同一招，正文可以引用。
- osq：排隊的形狀和第 3 回 `watch` 相同，這張只多了「中途離開」，已畫出來。
- sleep：順序的道理已由 Ch7 r2 `miss` 和本章第 2 回 `sb` 教完；這張只對應 mutex 的三個呼叫。

### 第 5 回 lockdep
- 最難懂的一點：沒有人卡住，只有一個執行緒，憑什麼說會死結。

#### 圖 1：ring（anim，取代 graph）
- 看完會懂：放掉鎖以後，順序仍然記著。第二條路徑想加反方向的線，線繞成一圈，就能回報，不用等兩顆 CPU 真的撞上。
- 位置：第 2 節，現在 `graph` 的位置。舊圖把「成環」寫成一個方塊，圖上沒有環。
- 步驟草稿（完整資料在 `09-figs.js` 的 `ring`）：
  0. 手上沒有鎖，A、B 之間沒有線。
  1. 第一條路徑拿 A。
  2. 拿著 A 又要拿 B。從 B 走不回 A，所以記下「A 之後拿 B」。
  3. 兩把都放掉。手上空了，線留著。
  4. 第二條路徑先拿 B。
  5. 拿著 B 又要拿 A。加線之前先問：從 A 走得回 B 嗎？
  6. 走得到，線繞成一圈，立刻回報。沒有任何人卡住。
  - `anim` 不能同時顯示 A→B 和 B→A，所以想加的線經過一個紅色 box「想加的順序」。
  - `code.cite` 用 `kernel/locking/lockdep.c`，三行照抄 `check_prev_add()`。
- 圖後一句：回報發生在真的去拿 A 之前；回報後程式照樣往下跑。
- 要改的 ref（第 31 行）：`g-back` → `ring-w`。
- 要讀的原始碼：`kernel/locking/lockdep.c` 的 `check_prev_add()`、`check_prevs_add()`、`check_noncircular()`；`apps/ch09-lockdep/ld.c` 的 `path_ab()`、`path_ba()`。

#### 圖 2：self（timeline，新增）
- 看完會懂：只有一把鎖、一顆 CPU 也會死結；先關中斷，handler 就會等到放鎖後才進來。
- 位置：第 3 節開頭，`valid_state()` 那一段 `.p()` 之前。
- 內容草稿（上下兩組，同一顆 CPU，各兩列：process、中斷 handler；一條 `vline` 貫穿，線頂「中斷來了」）：
  - 上組標題「拿鎖時中斷開著」。process：bar「持鎖」（`accent`，到線）、bar「被打斷，放不了鎖」（`red`）。handler：線後 bar「等同一把鎖」（`red`），一直到右邊界。
  - 下組標題「先關中斷再拿鎖」。process：bar「持鎖」（`accent`，跨過線）、放鎖。handler：線後 bar「先擱著」（`mute`）、process 放鎖並開中斷後 bar「拿到鎖」（`ok`）。
  - legend：「不按比例，兩列是同一顆 CPU。下組是 spin_lock_irqsave() 的做法。」
- 圖後一句：lockdep 不用等中斷剛好落在這裡，只要兩種用法各看過一次。接回原段落。
- 要讀的原始碼：`kernel/locking/lockdep.c` 的 `valid_state()`、`mark_lock()`；`include/linux/spinlock_api_smp.h` 的 `__raw_spin_lock_irqsave()`；`apps/ch09-lockdep/output-irq.txt`。

#### 不改的舊圖
- cls：多個實例對一個類別，形狀清楚。
- usage：三種組合的判定，查值用。
- hash：一個分支，兩個結果，已經夠清楚。
- blind：看得到和看不到的對照，查值用。

### 第 6 回 實務選擇
- 最難懂的一點：`spinlock_t` 在 RT 上會睡，所以有些巢狀在一般核心沒事，到 RT 上才壞。

#### 圖 1：rtp（timeline，新增）
- 看完會懂：一般核心要等放鎖才能換人；RT 核心上，持鎖的人可以馬上被高優先權的 task 換下。
- 位置：第 3 節，`rt` 表之前。
- 內容草稿（上下兩組，同一顆 CPU，各兩列：低優先權、高優先權；一條 `vline` 貫穿，線頂「高優先權醒來」）：
  - 上組標題「一般核心」。低：bar「持鎖」（`accent`，跨過線，到放鎖）。高：線後 bar「等」（`red`）、放鎖後 bar「執行」（`ok`）。
  - 下組標題「PREEMPT_RT」。低：bar「持鎖」（`accent`，到線）、bar「被換下，鎖還在手上」（`mute`）、bar「持鎖」（`accent`）。高：線後馬上 bar「執行」（`ok`）。
  - legend：「不按比例，依原始碼推導，本章沒有實測 RT。假設高優先權的 task 不需要這把鎖；上組是可搶佔的核心。」
- 圖後一句：如果它也要這把鎖，就會睡著等，並把優先權借給持有者。
- 要讀的原始碼：`include/linux/spinlock_api_smp.h` 的 `__raw_spin_lock()`、`__raw_spin_unlock()`（`preempt_disable()`、`preempt_enable()`）；`kernel/locking/spinlock_rt.c` 的 `__rt_spin_lock()`、`rt_spin_unlock()`；`Documentation/locking/locktypes.rst`。

#### 圖 2：nest（tree，取代 wt）
- 看完會懂：手上的鎖等級是幾，就只能再拿同級或更小的。往上拿就會被回報。
- 位置：第 4 節，現在 `wt` 的位置。舊表只有等級，看不到方向。
- 內容草稿（完整資料在 `09-figs.js` 的 `nest`）：
  - 左欄「可以」：mutex（4）→ spinlock_t（3）→ raw_spinlock_t（2）。
  - 右欄「會被回報」：raw_spinlock_t（2）→ spinlock_t（3），標「RT 上才會壞」；spinlock_t（3）→ mutex（4），標「一般核心也錯」。
- 圖後補兩件舊表的內容：hard IRQ 情境本身也是 2；`rwlock_t`、`local_lock` 和 `spinlock_t` 同級。右欄兩條對應實驗的 `wait` 和 `sleep`。
- 要改的 ref（第 77 行）：`wt-2` → `nest-r`；`wt-3` → `nest-s`；`wt-4` → `nest-m`。
- 要讀的原始碼：`include/linux/lockdep_types.h` 的 `enum lockdep_wait_type`；`kernel/locking/lockdep.c` 的 `check_wait_context()`、`task_wait_context()`。

#### 不改的舊圖
- gd：三步，對應 guard 的加鎖和解鎖兩行，夠清楚。
- pick、rt、ca：依情況查做法或性質，表格合適。

主 agent 定案（2026-12-25）：第 5 回的 `self` 不做，改在正文引用 Ch8 第 3 回 `dead`。其餘 11 張照做。兩處正文錯誤已由主 agent 修好。

#### 補圖結果（2026-12-25）
- 完成 12 張：llsc（動畫）、gap、mpf、sb（動畫）、enc、watch、relay、wait、ho（動畫）、ring（動畫）、rtp、nest。`self` 刻意取消，改引用 Ch8 第 3 回 `dead`。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：`wake_up()` 沒叫醒人時不保證完整屏障；HANDOFF 在隊首搶輸一次之後才生效；RT 的 `__rt_spin_lock()`；bit spinlock 在 RT 上也忙等。
- 未驗證：RT 核心的執行期行為（本專案沒有 RT build）。
