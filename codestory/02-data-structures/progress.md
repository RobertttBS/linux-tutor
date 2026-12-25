# Ch2 進度

- [x] 第 1 回 intrusive list。實測：`verify/ch02-list-b1`、`apps/ch02-poison`（B1）。
- [x] 第 2 回 hlist。實測：`verify/ch02-hlist-b1`、`apps/ch02-lab`。
- [x] 第 3 回 rbtree。實測：`apps/ch02-lab`。
- [x] 第 4 回 XArray。實測：`verify/ch02-xarray-b1`、`apps/ch02-lab`。
- [x] 第 5 回 maple tree。實測：`apps/ch02-lab`。
- [x] codeviz：`intro`、`overview`、`augmented-insert`（detail 1 個）。
- [x] lab：`apps/ch02-lab`，2026-12-25 跑過 `n=1024 stride=1` 和 `stride=4096`。

## 未確認
- page cache 查找在併發下的重試次數：可在 `filemap_get_entry` 的 `goto repeat` 下 kprobe 計數。
- per-VMA lock 的命中率：開 `CONFIG_PER_VMA_LOCK_STATS`，讀 `/proc/vmstat` 的 `vma_lock_*`。

## 剩下
- chapter-review（由主 agent 派）。

2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖（Ch2）

共同事項
- 原始碼 v7.4，build B1。圖寬 390。
- 七張圖有草稿：`/private/tmp/claude-501/s/454076585182/scratchpad/plan/02-figs.js`（`module.exports` 的鍵就是圖 id）。已通過 `shot.js fig` 的檢查，可直接拿來改。
- 指標指向「框裡的小格」時不要加外框：箭頭會被外框截斷，看不出指到哪一格。
- 取代舊圖時，舊 id 的 `refs`、`r()`、`state:` 都要改掉，否則 `emit()` 失敗。
- 不要重做 `codeviz/02-data-structures/augmented-insert.html`（插入與旋轉時摘要怎麼變）。

### 第 1 回 節點住在物件裡
- 最難懂的一點：一個物件怎麼同時在兩條串列上；箭頭接的是節點，不是物件。
#### 圖 1：two（tree，新增）
- 看完會懂：`tasks` 串起所有 process；`children` 是頭，接到子行程的 `sibling`。兩條串列經過同一個物件的不同欄位，成員也不同。
- 位置：第 4 節，「注意 children 和 sibling 的分工……」那一段的前半（到「一個當節點」）之後、`copy_process()` 程式碼之前。那一段要拆成兩個 `.p()`。
- 內容：四列，每列一個 `task_struct`：`init_task（PID 0）`、`PID 1`、`PID 2 kthreadd`、`kthreadd 的子行程`。欄是 `tasks`、`sibling`、`children`，沒用到的格子不畫。
  - `tasks` 欄由上往下三個箭頭。
  - `init_task.children` → PID 1 的 `sibling` → PID 2 的 `sibling`，到此為止。
  - `kthreadd.children` → 最後一列的 `sibling`。最後一列在 `tasks` 串列上，但不在 `init_task` 的 `children` 串列上。這是重點，寫在圖後一句。
- 說明：實測（`verify/ch02-list-b1`）只涵蓋 `init_task.tasks` → PID 1 → PID 2 和 `init_task.children` → PID 1。最後一列依原始碼推得，所以不標 PID。它在 `tasks` 上接在 PID 2 後面，是因為 `list_add_tail_rcu()` 照建立順序排。
- 要讀的原始碼：`kernel/fork.c` 的 `copy_process()`（`real_parent` 的設定、兩個 `list_add_tail`）；`init/main.c` 的 `rest_init()`；`kernel/kthread.c` 的 `create_kthread()`。
#### 圖 2：ins（anim，新增）
- 看完會懂：插入只是四次指標寫入，往前走的人要到最後一次寫入才看得到新節點。
- 位置：第 2 節，`__list_add()` 程式碼之後、「四行指派接好四個指標」那一段之前。
- 步驟（A 是 `prev`，B 是 `next`）：
  1. A、B 相鄰。新節點還沒人指到，自己的指標也還沒填。
  2. `next->prev = new`：B 的 prev 改指新節點。往前走的人仍由 A 直接到 B。
  3. `new->next = next`：新節點的 next 指向 B。
  4. `new->prev = prev`：新節點的 prev 指向 A。
  5. `prev->next = new`：A 的 next 改指新節點，往前走的人才會經過它。
- 注意：第 2 步之後往回走的人已經會碰到新節點，而它的 `prev` 還沒填。所以只能說「往前走」。不要寫成「不拿鎖也安全」，正文的 aside 已說明還需要 barrier。
- 要讀的原始碼：`include/linux/list.h` 的 `__list_add()`。
#### 不改的舊圖
- ring：只教「頭也在環上，沒有 NULL」，夠清楚。
- obj：一眼看出減掉偏移就到物件開頭。
- ts：查欄位用途，程式碼的 `refs` 指向它。

### 第 2 回 hash table 的串列只放一個頭指標
- 最難懂的一點：`pprev` 是指標的指標，指的是「一格」，不是「一個節點」。
#### 圖 1：unlink（anim，取代 chain）
- 看完會懂：`pprev` 指向存著自己位址的那一格，所以刪第一個節點和刪其他節點是同一段程式。
- 為什麼取代：舊圖把節點排成連續的一條，`pprev` 只指到「節點 A」的左緣，看不出它指的是 A 的 `next` 那一格。
- 位置：第 2 節，原本 `chain` 的位置。
- 步驟：
  1. `head.first` 指向 A，A 的 `next` 指向 B。A 的 `pprev` 指向 `head.first`；B 的 `pprev` 指向 A 的 `next` 那一格。
  2. `*pprev = next`：順著 A 的 `pprev` 找到 `head.first`，改成指向 B。
  3. `next->pprev = pprev`：B 的 `pprev` 接手 A 原本的值，指向 `head.first`。
  4. A 變成虛線並拿掉它的箭頭。全程沒問「A 是不是第一個」。這一步沒有對應的程式碼行。
- 注意：`__hlist_del()` 不清 A 的指標；清成 poison 或 NULL 的是 `hlist_del()`、`hlist_del_init()`（第 4 節）。第 4 步拿掉箭頭是為了畫面，`legend` 補一句。
- 引用要改：`ch02-hlist.js:39` 的 `refs: ['c-h']` → `unlink-hf`，並刪掉 `state:`；同一行 `c-pb` → `unlink-Bp`。第 42 行的 `c-pb`、`c-pa` → `unlink-Bp`、`unlink-Ap`。第 42 行之後那一段的兩個 `r()` 同樣改。
- 要讀的原始碼：`include/linux/list.h` 的 `__hlist_del()`、`hlist_del()`。
#### 不改的舊圖
- sizes、lost、del：都是比較屬性或查值，表格合適。

### 第 3 回 要排序時換成紅黑樹
- 最難懂的一點：旋轉（已有 `rot`），以及子樹摘要為什麼能跳過整棵子樹。本回不再加 anim。
#### 圖 1：prune（tree，取代 prune）
- 看完會懂：左子樹的摘要不合格，就不用看裡面任何一個節點。
- 為什麼取代：舊圖是把 `while` 迴圈寫成方塊，而且漏了「目前節點合格就選它」。
- 位置：第 4 節，原本 `prune` 的位置。
- 內容：7 個節點，每個寫 `D`（deadline，排序鍵）、`v`（自己的 vruntime）、`min`（子樹最小 v）。權重相同，平均是 50，所以 v ≤ 50 合格。
  - 根 D40 v55 min10；左 D20 v75 min65；右 D60 v45 min10。
  - 葉：D10 v70、D30 v65、D50 v30、D70 v10，min 等於自己的 v。
- 走法：左子樹 min 65 > 50，跳過三個節點 → 根 v55 不合格，往右 → D60 的左子樹 min 30 ≤ 50，往左 → D50 沒有子節點，自己合格，選它。
- 圖後一句：D70 也合格，但 deadline 較晚，所以不選。
- 簡化要寫進 `legend`：數字是編的。`pick_eevdf()` 進迴圈前會先看最左節點，這裡 D10 不合格；`curr` 也不在圖中。
- 要讀的原始碼：`kernel/sched/fair.c` 的 `pick_eevdf()`、`vruntime_eligible()`。
#### 圖 2：word（memory，取代 word）
- 看完會懂：parent 位址和顏色擠在同一個 64-bit 欄位，顏色佔最低的 bit。
- 位置：第 2 節，原本 `word` 的位置。
- 內容：一條三格，由左到右 `w-ptr`「bit 63…2／parent 的位址」（w 8、info）、`w-x`「bit 1／沒用」（w 2、dim）、`w-c`「bit 0／0 紅、1 黑」（w 2、hot）。id 沿用，`conclude` 的 `r('w-c')` 不用改。
- `caption` 寫「左邊是高位元，寬度不按比例」：`memory` 圖平常左邊是低位址，這裡相反。
- 要讀的原始碼：`include/linux/rbtree_augmented.h` 的 `RB_RED`、`RB_BLACK`、`__rb_parent()`；`include/linux/rbtree_types.h` 的 `struct rb_node`。
#### 不改的舊圖
- rot：試點，已完成。
- node：查欄位，`n-pc` 有程式碼引用。
- var：比較三種根，表格合適。

### 第 4 回 用整數當索引找物件
- 最難懂的一點：索引的 bit 怎麼變成路線；樹為什麼是從上面長高。
#### 圖 1：walk（tree，取代 idx）
- 看完會懂：索引每 6 bit 選一層的一格，三段 bit 走三層就到物件。
- 為什麼取代：舊圖用 4096，三段是 1、0、0，看不出每段各選一格，也沒有畫出節點。
- 位置：第 1 節，原本 `idx` 的位置。
- 內容：索引 4230 = 1 × 4096 + 2 × 64 + 6。上方三格 bit 17…12 = 1、bit 11…6 = 2、bit 5…0 = 6。下方三個節點，shift 12、6、0，分別亮第 1、2、6 格，箭頭接到下一層，最後到物件。同一段 bit 和它選的格子用同一個顏色。
- 引用要改：`ch04-xarray.js:16` 的 `x-root`、`x-leaf` → `walk-t1`、`walk-t2`（節點旁的 shift 標籤）。
- 要讀的原始碼：`lib/xarray.c` 的 `get_offset()`、`xas_descend()`、`xas_load()`。
#### 圖 2：grow（anim，取代 grow）
- 看完會懂：長高是在頂端加節點，填好才換 `xa_head`，舊節點和物件不搬。
- 位置：第 2 節，原本 `grow` 的位置（「新節點填好之後……」那一段之後）。
- 步驟（依序放索引 0、5、70）：
  1. 只有索引 0：`xa_head` 直接指向物件 0，沒有節點。
  2. 要放 5：配一個 shift 0 的節點，第 0 格接住物件 0。`xa_head` 還沒變。
  3. `xa_head` 換成新節點。
  4. 物件 5 放進第 5 格。這個節點管 0 到 63。
  5. 要放 70，超過 63：在上面配 shift 6 的節點，第 0 格接住舊節點。
  6. `xa_head` 換成新的上層節點，樹變兩層。
  7. 70 = 1 × 64 + 6：上層第 1 格是空的，配一個新的 shift 0 節點接上。
  8. 物件 70 放進第 6 格。
- 程式碼行來自三個函式，`legend` 要註明：第 2、3、5、6 步是 `xas_expand()`，第 7 步是 `xas_create()`，第 4、8 步是 `xas_store()`。
- 省略寫進 `legend`：第 5、6 步之間還會把舊節點的 `parent` 指向新節點；節點指標低位 OR 2。
- 要讀的原始碼：`lib/xarray.c` 的 `xas_expand()`、`max_index()`、`xas_create()`、`xas_store()`。
#### 不改的舊圖
- steps：呼叫順序，夠用。「為什麼要再讀一次」的重疊圖建議放 Ch13 第 1 回（見回報）。
- who：三個名字指到同一個結構，夠清楚。

### 第 5 回 用區間找物件
- 最難懂的一點：`pivot[i]` 是第 i 段的「最後一個」位址，而且空洞也佔一格。
#### 圖 1：mn（tree，取代 mn）
- 看完會懂：由左往右找第一個大於等於目標的 pivot，同一格的 slot 就是答案；空洞的答案是 NULL。
- 為什麼取代：舊圖把 pivot 和 slot 畫成前後兩大塊，看不出第 i 格互相對應。
- 位置：第 1 節，原本 `mn` 的位置。
- 內容：三排上下對齊。
  - 位址：空洞、VMA A、空洞、VMA B。
  - pivot：0x0fff、0x1fff、0x3fff、0x4fff。
  - slot：NULL、VMA A、NULL、VMA B。
  - 上方標「找 0x1800」，第 1 格三排都強調：0x0fff 不夠大，0x1fff 是第一個 ≥ 0x1800 的。
- 圖後一句：VMA A 是 [0x1000, 0x2000)，存進樹時最後一個位址是 `vm_end - 1`，所以 pivot 是 0x1fff。
- 舊 `caption` 的「空洞也佔一格」保留。
- 引用要改：`ch05-maple-tree.js:17` 的 `m-p` → `mn-p1`，`m-s` → `mn-s1`。
- 要讀的原始碼：`lib/maple_tree.c` 的 `mtree_lookup_walk()`、`mas_safe_min()`；`include/linux/maple_tree.h` 的 `struct maple_range_64`；`mm/vma.h` 的 `vma_iter_store_overwrite()`。
#### 不改的舊圖
- cmp、pick：比較與查值，表格合適。
- flt：呼叫順序，夠用；細節在 Ch12 第 2 回。
- gap：一眼看出 `find_vma()` 回傳的是後面那段。

#### 補圖結果（2026-12-25）
- 完成：two、ins、unlink、prune、word、rot、walk、grow、mn。取代的舊圖：chain、prune（flow）、word（table）、idx、grow（flow）、mn（memory）。
- 事實審查和新手審查都沒有 P1。P2 已處理；手機上長程式碼行仍要橫向捲動（原文照抄，不縮短）。
