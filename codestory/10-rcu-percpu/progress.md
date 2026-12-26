# Ch10 進度（2026-12-25）

## 已完成
- code-story：6 回全部寫完（01-publish-subscribe 到 06-percpu）與 index.html，每回約 12–13 分鐘（build 估計）。
- codeviz/10-rcu-percpu：intro、overview、detail（13 步：實跑 10、規格模型 3）。
- apps/ch10-lab：rcu10.ko 各 mode、lab.sh [b1|b2]、pcpu.sh。
- verify/ch10-asm-b1、ch10-tree-b1。

## 量測（實跑）
- lab.sh b1、b2 各 mode；pcpu.sh 抓到一次 PCPU GPR 臨界區中斷。

## 未確認
- 第 1 回 §5：get_cred_rcu 讀到 count 0 的路徑沒有實測（用 GDB 停在 get_task_cred() 的重試）。
- 第 3 回 §4：idle CPU 由別人代報 QS 沒有追到事件（rcu:rcu_fqs 的 dti）。
- 第 5 回 §4–6：SRCU 死結、cleanup 防呆、srcu_node 樹升級都沒有實測。
- 第 6 回：PCPU 窗口內真的換 CPU 沒有觀察到；DEBUG_PREEMPT 警告、percpu_counter 誤差沒有實測。
- B1 沒開 CONFIG_SECURITY_YAMA，CW 的 yama 只讀原始碼，串列行為由 port 執行。

## 剩下
- 由沒寫過本章的 agent 審查（chapter-review）。
2026-12-25：審查 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch10-*.expected`、`codeviz/10-rcu-percpu/` 的產生器。
`codeviz/10-rcu-percpu/detail.html` 已經逐步演過「B 換成 B2」。第 1 回不放 `anim`，只畫靜態的形狀和時間重疊。第 2 回的 `anim` 是 `gp`，使用者已確認，不動。
草稿在主 agent 暫存目錄的 `plan/10-figs.js`，已試畫並看過截圖：`lst`、`late`、`up`、`blk`、`flip`、`sum`、`fix`。標「未試畫」的只有內容草稿。
新圖的 ref 寫法是 `圖id-物件id`。寬度一律 390。
避開：Ch2 r1 `ins`（一般插入）、Ch9 r2 `mpf`（release／acquire 各擋一個方向）、Ch9 r1 `llsc`、Ch8 r3 `dead`、Ch9 r5 `ring`。

### 第 1 回 發布與訂閱
- 最難懂的一點：舊節點已經摘下，站在上面的讀者為什麼還走得下去。

#### 圖 1：pub（timeline，取代 mem，未試畫）
- 看完會懂：如果指標先被看到、內容後到，讀者會讀到垃圾。release 保證內容先到。
- 位置：第 2 節，現在 `mem` 的位置。舊圖把三塊不相鄰的記憶體畫成一條，看不到「順序顛倒」這個問題，手機上要左右捲。
- 內容草稿（橫軸是「別的 CPU 看到的順序」）：
  - 上組標題「一般寫入：可能顛倒」。列「gconf」：bar「指向舊的」（`plain`）接 bar「指向新的」（`accent`），較早切換。列「新物件」：bar「內容是垃圾」（`red`）接 bar「val=2」（`ok`），較晚切換。兩次切換之間放 `text`「這時來的讀者讀到垃圾」（`red`）。
  - 下組標題「rcu_assign_pointer」。同樣兩列，但「val=2」先切換，「指向新的」後切換。下方 `text`「看到新指標，內容一定好了」（`ok`）。
  - hot：兩句 `text`。
  - legend：「不按比例。上面是可能發生的順序，不是每次都這樣。」
- 圖後一句：已經拿到舊指標的讀者繼續看舊的，內容也完整（保留舊圖第二個 state 的意思）。
- 要改的 ref：第 28 行 `ptr` → `pub-<下組「指向新的」>`。
- 要讀的原始碼：`include/linux/rcupdate.h` 的 `rcu_assign_pointer()` 和它上面的註解。

#### 圖 2：lst（tree，取代 lst，沿用 id）
- 看完會懂：新讀者走 A、B2、C。舊讀者站在 B，B 的 next 沒動，所以仍走得到 C。
- 位置：第 4 節，現在 `lst` 的位置。舊圖沒畫讀者，手機上要左右捲。
- 內容草稿：`10-figs.js` 的 `lst`。A→B2→C 一列；B 在下面，箭頭到 C 標「沒動」；新讀者指 B2，舊讀者指 B；B 的第二行是「prev 是毒值」。
- 「逐步看」留給第 54 行已有的 codeviz 連結。
- 要改的 ref：`n-a` → `lst-A`；`n-b2` → `lst-B2`；`n-b` → `lst-Bo`；`n-c` → `lst-C`（第 57、62 行）。
- 要讀的原始碼：`include/linux/rculist.h` 的 `list_replace_rcu()`、`list_del_rcu()`。

#### 圖 3：zero（timeline，取代 ref，未試畫）
- 看完會懂：讀者拿到指標以後，count 可能剛好歸零。這時加不上去，要重讀指標拿新的。舊物件的記憶體還在，所以讀它的 count 是安全的。
- 位置：第 5 節，現在 `ref` 的位置。舊表格在描述過程，看不出 0 是怎麼發生的。
- 內容草稿：
  - 列「讀者」：bar「拿到舊 cred」（`plain`）→ bar「是 0，加不上」（`warn`）→ bar「重讀，拿到新的」（`ok`）。外面用一條細 bar 或 `text` 標出「整段都在臨界區裡」。
  - 列「寫者」：bar「換成新 cred」→ bar「放掉舊的」，兩段都在讀者第一段和第二段之間。
  - 列「舊 cred」：bar「count 2」（`plain`）→ bar「count 0，記憶體還在」（`mute`），延伸到讀者離開臨界區之後，尾端 `text`「之後才回收」。
  - 列「新 cred」：bar「count 2」→ 讀者加一後 bar「count 3」（`ok`）。
  - hot：「是 0，加不上」。
  - legend：「不按比例，count 是舉例。假設沒有別人持有舊 cred。」
- 要改的 ref（第 72、73 行）：`q-old` → `zero-<「拿到舊 cred」>`；`q-zero` → `zero-<「是 0，加不上」>`。
- 要讀的原始碼：`kernel/cred.c` 的 `get_task_cred()`、`commit_creds()`（`rcu_assign_pointer(task->real_cred, new)` 之後 `put_cred_many(old, 2)`）、`__put_cred()`（`call_rcu`）；`include/linux/cred.h` 的 `get_cred_rcu()`。

#### 不改的舊圖
- asm：五個指令逐行對照，查值用。第 1 節的成本比較，正文已經說清楚，不加圖。
- deref：兩行程式加一個性質的對照，查值用。

### 第 2 回 寬限期
- 最難懂的一點：呼叫時正在跑的那個寬限期為什麼不算數。

#### 圖 1：each（timeline，新增，未試畫）
- 看完會懂：寫者不必認識讀者。每顆 CPU 在寬限期開始後都經過一次安全點，舊讀者就一定都走了。
- 位置：第 2 節，`qs` 表之前，「這種事件叫 quiescent state」那一段之後。
- 內容草稿：
  - 列「CPU0」：bar「舊讀者」（`warn`，從線左延伸到線右）→ 小 bar「切換」（`accent`）→ bar「新讀者」（`ok`，延伸到圖的右緣）。
  - 列「CPU1」：bar「舊讀者」（`warn`，比 CPU0 長）→ bar「使用者程式」（`accent`）。
  - 列「CPU2」：bar「idle」（`accent`，整段）。
  - 列「寬限期」：bar 從 `vline`「開始」到 CPU1 的安全點之後。
  - 每列用 `text`「過了」標出第一個安全點。hot：最後一個「過了」（CPU1）。
  - legend：「不按比例。讀者被搶佔的情況見第 4 回。省略回報需要的時間。」
- 和 `gp` 的分工：`gp` 看讀者，教「要等誰」；`each` 看 CPU，教「不認識讀者怎麼知道」。
- 圖後一句：CPU0 上的新讀者還在讀，但 CPU0 已經算過了。
- 要讀的原始碼：`kernel/rcu/tree_plugin.h` 的 `rcu_note_context_switch()`、`rcu_flavor_sched_clock_irq()`（PREEMPT_RCU 版）、`rcu_qs()`；`kernel/rcu/tree.c` 的 `rcu_watching_snap_save()`。

#### 圖 2：seg（tree，取代 seg，沿用 id，未試畫）
- 看完會懂：寬限期結束時，callback 沒有被逐個修改，整段換一個名字往前移。
- 位置：第 3 節，現在 `seg` 的位置。舊圖只有一個時刻，看不到「往左併」，手機上要左右捲。
- 內容草稿：上下兩排，每排四格 DONE／WAIT／NEXT_READY／NEXT。
  - 上排標題「第 3 個寬限期進行中」：DONE 空；WAIT「A、B」第二行「等到 12」；NEXT_READY「C」第二行「等到 16」；NEXT「D」第二行「還沒定」。
  - 下排標題「第 3 個結束後」：DONE「A、B」第二行「可以呼叫」（`ok`）；WAIT「C」第二行「等到 16」；NEXT_READY 空；NEXT「D」。
  - 箭頭：上 WAIT → 下 DONE；上 NEXT_READY → 下 WAIT。hot：這兩條。
  - legend：「序號沿用第 4 節的例子。D 稍後才會領到目標序號。」
- 要改的 ref：沒有。四格名稱放在每一欄上方，字太長時 NEXT_READY 用 `size: 13`。
- 要讀的原始碼：`kernel/rcu/rcu_segcblist.c` 的 `rcu_segcblist_advance()`、`rcu_segcblist_advance_compact()`、`rcu_segcblist_accelerate()`；`include/linux/rcu_segcblist.h` 的分段註解。

#### 圖 3：late（timeline，新增）
- 看完會懂：讀者可以在第 3 個寬限期開始後才進場，又比它晚離開。只等第 3 個會漏掉它，所以要等到第 4 個結束。
- 位置：第 4 節，`snap` 表後的「進行中的寬限期開始得比你早」那一段之後。
- 內容草稿：`10-figs.js` 的 `late`。寬限期列：第 3 個（9 到 12）、第 4 個（13 到 16）；讀者 bar 從 9 之後延伸到第 4 個中間；寫者 `vline`「換指標」後 bar「等到 16」。
- 圖後一句：第 3 個寬限期結束只表示「它開始前的讀者」都走了，不包括這個讀者。
- 要讀的原始碼：`kernel/rcu/rcu.h` 的 `rcu_seq_snap()`、`rcu_seq_start()`、`rcu_seq_endval()`。

#### 不改的舊圖
- gp：試點動畫，使用者已確認。
- qs：事件、理由、誰記下，三欄查值。`each` 不取代它。
- snap：公式的兩個輸入和輸出，查值用，和第 91 行的 focus 相連。
- pick：選用時查。

### 第 3 回 Tree RCU
- 最難懂的一點：回報怎麼一層一層往上，誰負責往上走。

#### 圖 1：tree（tree，取代 tree，沿用 id，未試畫）
- 看完會懂：葉節點的一格代表一顆 CPU，root 的一格代表一個葉節點。平常每顆 CPU 只碰自己的資料。
- 位置：第 1 節，現在 `tree` 的位置。舊圖叫「樹」，卻是三張並排的欄位卡片，看不出形狀。
- 內容草稿（外觀和 `up` 相同，讀者到第 3 節能直接認出來）：
  - root 外框，內有兩格「1 左葉」「1 右葉」，旁標 `qsmask = 0x3`。
  - 左葉外框「0 CPU0」「1 CPU1」，旁標 `qsmask = 0x2`、`grpmask = 0x1`。右葉外框「1 CPU2」「1 CPU3」，旁標 `qsmask = 0x3`、`grpmask = 0x2`。
  - 最下排四個小 box，CPU0–3 各自的 `rcu_data`。箭頭：`rcu_data` → 葉（`mynode`），葉 → root 對應的格（`parent`）。箭頭各標一次就好。
  - legend：「4 顆 CPU，葉節點容量改成 2。最低位的 bit 畫在左邊。」
- caption 保留「node[1] 只剩一個 bit」那句，改成「左葉只剩一格」。
- 要改的 ref（第 12、13 行）：`f-qs` → `tree-<root 的 qsmask 標籤>`；`f-gm` → `tree-<左葉的 grpmask 標籤>`；`f-par` → `tree-<左葉到 root 的箭頭>`。
- 要讀的原始碼：`kernel/rcu/tree.h` 的 `struct rcu_node`、`struct rcu_data`（`mynode`、`grpmask`）；數值來自 `verify/ch10-tree-b1.expected`。

#### 圖 2：up（anim，取代 up，沿用 id）
- 看完會懂：每顆 CPU 只清自己的格子。讓節點歸零的那顆才往上走，最後一顆叫醒 kthread。
- 位置：第 3 節，現在 `up` 的位置。舊圖是函式清單，看不到格子怎麼變。
- 步驟草稿（完整資料在 `10-figs.js` 的 `up`，起點是第 1 節量到的狀態）：
  0. CPU0 已經過了，還在等另外三顆。
  1. CPU2 清自己那格。右葉還有 CPU3，停。
  2. CPU1 清自己那格，左葉全是 0。
  3. CPU1 往上走，清 root 裡代表左葉的格。root 還在等右葉，停。
  4. CPU3 清自己那格，右葉全是 0。
  5. CPU3 往上走，清 root 的最後一格。
  6. root 全是 0，CPU3 叫醒 kthread。
- `height` 可以縮到 260，草稿下方留白太多。
- 舊圖第一項「過期的回報直接丟掉」沒有進圖，圖後補一句：序號不對，或自己的 bit 已經清掉，就直接返回。
- 要改的 ref（第 48 行）：`w-stale` 移除；`w-leaf` → `up-c1`；`w-root` → `up-rl`。
- 要讀的原始碼：`kernel/rcu/tree.c` 的 `rcu_report_qs_rnp()`、`rcu_report_qs_rsp()`、`rcu_report_qs_rdp()`。

#### 圖 3：eqs（timeline，取代 eqs，沿用 id，未試畫）
- 看完會懂：kthread 不必叫醒 CPU。此刻在睡就直接算過；計數變過，就表示中間睡過。
- 位置：第 4 節，現在 `eqs` 的位置。舊表格描述的是先後兩次觀察。
- 內容草稿：兩條 `vline`「第一次看」「第二次看」。
  - 列「CPU2」：bar「idle，計數 22」（`mute`）蓋過第一條線。線旁 `text`「在睡，算過了」（`ok`）。
  - 列「CPU3」：第一條線落在 bar「在 kernel，計數 21」（`accent`）；兩線之間有短 bar「idle，22」（`mute`）；第二條線落在 bar「在 kernel，計數 23」（`accent`）。第二條線旁 `text`「21 變 23，中間睡過」（`ok`）。
  - hot：CPU3 的短 idle。
  - legend：「不按比例。計數是舉例，單數表示 RCU 在看這顆 CPU。」
- 圖後一句：第二次看時 CPU3 正在 kernel 裡，也不影響結論。
- 要改的 ref（第 59、64 行）：`e1` → `eqs-<第一條 vline>`；`e2` → `eqs-<「在睡，算過了」>`；`e3` → `eqs-<「21 變 23…」>`。
- 要讀的原始碼：`kernel/rcu/tree.c` 的 `rcu_watching_snap_save()`、`rcu_watching_snap_recheck()`、`rcu_watching_snap_stopped_since()`、`rcu_watching_snap_in_eqs()`；`kernel/context_tracking.c` 的 `ct_kernel_exit_state()`、`ct_kernel_enter_state()`。

#### 不改的舊圖
- sm：四個階段一直線，每格對到一行程式，沒有難懂的分支。
- who：五種情境的查值表。
- stall：逐行解讀輸出，查值用。

### 第 4 回 可搶佔的 RCU
- 最難懂的一點：CPU 已經回報「過了」，寬限期為什麼還沒有漏掉被搶走的讀者。

#### 圖 1：blk（anim，取代 blk，沿用 id）
- 看完會懂：讀者被換走時，等待的對象從 CPU 換成 task。CPU 的格子可以清掉，寬限期改等串列上的人。
- 位置：第 2 節，現在 `blk` 的位置。舊圖是一個時刻的四個方塊，看不出「先登記、再清 CPU」的順序。
- 步驟草稿（完整資料在 `10-figs.js` 的 `blk`）：
  0. 讀者在 CPU1 的臨界區裡，葉節點在等 CPU1。
  1. 高優先權 task 要搶 CPU。先在讀者身上立 `blocked`。
  2. 把讀者掛上葉節點的串列。
  3. CPU1 記下自己過了，換高優先權 task 上來。
  4. CPU1 稍後回報，格子清掉。串列上有人，寬限期不能結束。
  5. 讀者搶回 CPU，繼續讀。
  6. 讀者離開臨界區，看到記號，把自己從串列摘下。
  7. 格子和串列都空了，由讀者替葉節點往上回報。
- 第 6、7 步屬於第 3 節的內容。圖後說一句「最後兩步的程式在下一節」。
- 要改的 ref：第 24 行 `b-t` → `blk-rd`（`mark`）和 `blk-lst`（`q`），`b-n` → `blk-lf`；第 25 行 `b-t` → `blk-rd`，`b-n` → `blk-lf`；第 34、35 行的 `b-g` 見圖 2。
- 要讀的原始碼：`kernel/rcu/tree_plugin.h` 的 `rcu_note_context_switch()`、`rcu_preempt_ctxt_queue()`、`rcu_qs()`、`rcu_preempt_deferred_qs_irqrestore()`；`kernel/rcu/tree.c` 的 `rcu_report_unblock_qs_rnp()`。

#### 圖 2：cut（tree，新增，未試畫）
- 看完會懂：一個指標把串列切成兩群。指標之後的都要等，之前的不用。
- 位置：第 2 節，「`gp_tasks` 指向串列中第一個擋住本次寬限期的 task」那一段之後。
- 內容草稿：
  - 一直排，由上往下：`blkd_tasks`（頭）→「讀者 X」（`mute`，第二行「不用等」）→「讀者 P」（`warn`，第二行「要等」）→「讀者 Q」（`warn`，第二行「要等」）。
  - 左側 box「gp_tasks」箭頭指向 P。
  - 右側兩個虛線箭頭：「新來、不用等」指向頭和 X 之間；「新來、要等」指向 P 和 Q 之間。直線箭頭不能指空隙時，改在空隙右邊放 `text`，不畫箭頭。
  - hot：`gp_tasks` 到 P 的箭頭。
  - legend：「省略 expedited 寬限期。要不要等，看讀者被搶走時那顆 CPU 的格子清了沒。」
- 要改的 ref：第 34、35 行的 `b-g` → `cut-<gp_tasks box>`。
- 要讀的原始碼：`kernel/rcu/tree_plugin.h` 的 `rcu_preempt_ctxt_queue()`。`case 0` 和 `RCU_GP_TASKS` 走 `list_add(…, &rnp->blkd_tasks)`；`RCU_GP_TASKS | RCU_GP_BLKD` 走 `list_add(…, rnp->gp_tasks)`。

#### 不改的舊圖
- two：兩種組態逐項比較，查值用。
- warn：逐行解讀輸出。
- bug：錯法和抓法的查值表。

### 第 5 回 SRCU
- 最難懂的一點：為什麼要兩組計數，而且兩組都要清過一次。

#### 圖 1：flip（anim，取代 ph）
- 看完會懂：換組以後，要等的那組不再進新人，所以等得完。換組前先清另一組，是因為可能有遲到的人在裡面。
- 位置：第 3 節，現在 `ph` 的位置。舊圖只有四個階段名稱，看不到讀者和計數，手機上要左右捲。
- 步驟草稿（完整資料在 `10-figs.js` 的 `flip`）：
  0. 新讀者進第 0 組，A 在裡面。Z 很早拿到舊組號，現在才進第 1 組。
  1. 寫者先看第 1 組。進 1、出 0，不相等，過一會兒再來。
  2. Z 離開，第 1 組清空。
  3. 寫者換組，新讀者改進第 1 組。
  4. 新讀者 N 進第 1 組。
  5. 寫者改等第 0 組。它只需要等 A，不用管 N。
  6. A 離開，第 0 組清空。
  7. 兩組都清過一次，寬限期結束。N 還在讀，但它是後來的。
- 要改的 ref（第 44 行）：`f1` → `flip-g1`；`f2` → `flip-door`；`f3` → `flip-g0`。
- 要讀的原始碼：`kernel/rcu/srcutree.c` 的 `srcu_advance_state()`、`try_check_zero()`、`srcu_flip()`、`__srcu_read_lock()`。

#### 圖 2：sum（timeline，新增）
- 看完會懂：先數進場會漏算後來的人，於是把還在讀的人當成已經走了。先數離場只會多等，不會少等。
- 位置：第 3 節，「加總時的順序也有講究」那一段之後。
- 內容草稿：`10-figs.js` 的 `sum`。讀者 1 一直在讀，讀者 2 在兩次加總之間進又出。錯的順序得到 1 = 1；對的順序得到 0 ≠ 2。
- 要讀的原始碼：`kernel/rcu/srcutree.c` 的 `srcu_readers_active_idx_check()`、`srcu_readers_unlock_idx()`、`srcu_readers_lock_idx()`。

#### 圖 3：dead（tree，取代 dead，沿用 id，未試畫）
- 看完會懂：讀者等 mutex，拿著 mutex 的寫者在等讀者。沿著箭頭走會回到原點。
- 位置：第 4 節，現在 `dead` 的位置。舊圖在手機上要左右捲，而且 mutex 沒有畫成一個東西。
- 內容草稿：四個 box 排成 2×2。左上「讀者」（第二行「在 ss 臨界區裡」）、右上「mutex M」、右下「寫者」（第二行「拿著 M」）、左下「ss 的寬限期」。
  - 箭頭：讀者 → M「等」；M → 寫者「在它手上」；寫者 → 寬限期「等它結束」；寬限期 → 讀者「等它離開」。四條都放進 hot。
  - legend：「依程式碼推演，沒有實際造出這個死結。」
- 要讀的原始碼：`kernel/rcu/srcutree.c` 的 `__synchronize_srcu()`。

#### 不改的舊圖
- api：兩套名稱對照，查值用。
- cnt：實測數字，兩列就看得出「單看一顆 CPU 對不起來」。
- leak：兩列，查值用。
- sz：一直線的狀態名稱，不是難點。

### 第 6 回 per-CPU 變數
- 最難懂的一點：位址算好以後才換 CPU，為什麼不會寫到舊 CPU 的那份。

#### 圖 1：pa（tree，取代 pa，沿用 id，未試畫）
- 看完會懂：變數只有一個位址，加上不同的 offset，就到不同 CPU 的那份。
- 位置：第 1 節，現在 `pa` 的位置。舊表格在描述「誰指到哪裡」。
- 內容草稿：
  - 上方 box「cnt_op 的變數位址」，第二行「…827985d8」。
  - 中間兩個 box：「CPU0 的 offset」第二行「…bd614000」；「CPU1 的 offset」第二行「…bd638000」。
  - 下方兩個 box：「CPU0 那份」第二行「…3fdac5d8」；「CPU1 那份」第二行「…3fdd05d8」。
  - 箭頭由上往下，標籤「加上」。hot：兩個 offset。
  - legend：「位址只列末 8 位，每次開機不同。變數位址是用實測的位址減 offset 算出來的。」
- caption 保留「兩份相差 0x24000 = 147456 位元組」。
- 要改的 ref（第 11 行）：`pa-off` → `pa-<CPU0 的 offset>`。
- 要讀的原始碼：`mm/arch_numa.c` 的 `setup_per_cpu_areas()`；`include/linux/percpu-defs.h` 的 `per_cpu_ptr()`；`arch/arm64/include/asm/percpu.h` 的 `__KERN_ASM_CPU_OFFSET`。

#### 圖 2：fix（anim，取代 fix，沿用 id）
- 看完會懂：被搬走時，手上的位址還指向舊 CPU 那份。返回路徑照紙條重算，所以加一落在新 CPU 那份。
- 位置：第 3 節，現在 `fix` 的位置。舊圖只有修好後的欄位，看不到修之前錯在哪裡。
- 步驟草稿（完整資料在 `10-figs.js` 的 `fix`）：
  0. 先留紙條，寫明哪三個暫存器放 pcp、off、addr。
  1. 讀 CPU0 的 offset，加上變數位址。addr 指向 CPU0 那份。
  2. 還沒加就被搶佔，改在 CPU1 上跑。addr 仍指向 CPU0 那份（紅色）。
  3. 返回路徑看到紙條，把 off 換成 CPU1 的。
  4. 用 pcp 加新的 off 重算 addr，改指 CPU1 那份。
  5. task 做加一，落在 CPU1 那份。
  6. 清掉紙條。
- 圖前一句：紙條就是 `pcpu_gprs`。圖後說明：進入例外時，紙條先存進 `pt_regs` 並清零，返回時再放回去，圖中省略。
- 「換 CPU」沒有實測到，草稿的 legend 已寫明，不能刪。
- 要改的 ref（第 50、54 行）：`x-z` → `fix-nt`；`x-off` → `fix-off`；`x-addr` → `fix-ad`；`x-pcp` → `fix-pcp`。
- 要讀的原始碼：`arch/arm64/kernel/entry-common.c` 的 `irqentry_exit_pcpu_adjust()`、`arm64_exit_to_kernel_mode_preempt()`；`arch/arm64/kernel/entry.S` 的 `pcpu_gprs_entry`、`pcpu_gprs_exit`；`arch/arm64/include/asm/percpu.h` 的 `__PCPU_GPRS_BEGIN`。

#### 不改的舊圖
- ops、use：選用時查。
- res：兩列實測數字。更新遺失的過程和 Ch9 第 1 回 `lost` 相同，不重畫。
- gpr：逐條指令對照，`fix` 需要它在前面。
- pc：兩條路徑各動一個地方，文字已經清楚。

主 agent 定案（2026-12-25）：15 張照做。三處正文問題已由主 agent 修好。

#### 補圖結果（2026-12-25）
- 完成 16 張：pub、lst、zero、each、seg、late、tree、up（動畫）、eqs、blk（動畫）、cut、flip（動畫）、sum、dead、pa、fix（動畫）。試點動畫 gp 保留。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：記下 QS 和往上回報是兩件事；`rcu_seq_snap()` 進位到下一個完整寬限期；SRCU 舊組不再收新讀者（仍可能有少數晚到的）；`gp_tasks` 變空就呼叫回報函式。
- 未驗證：各圖的時序照原始碼推演，沒有在 VM 量測。
