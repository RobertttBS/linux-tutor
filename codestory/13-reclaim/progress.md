# Ch13 進度

完成：
- 第 1–6 回（build.js / check.js 0 fail 0 warn，每回 12–15 分鐘）
- codeviz/13-reclaim：intro、overview、folio（detail）
- apps/ch13-lab：b1 全部 mode、b3 journey/lru/refault 跑過；fault 另加「msync 後再寫」並重跑 b1
- verify/ch13-pagecache-b1、ch13-reclaim-b1：ok

未確認（頁面上已標）：
- fraction 的執行期值；inactive_is_low 判斷當下讀到的統計值
- fork 共用 swap 槽的次數變化；reclaim_retry 逐輪記錄
- oom_reaper 實際收記憶體的路徑；overcommit 三種模式的行為

剩下：另派 subagent 審查（主 agent）。

審查修正（已改、建置通過）：2.1 改貼 mark_buffer_dirty 並加三條路的表（lab mode wpath）；oom_score 與 cgroup 分母（mode oomadj100）；MADV_RANDOM 熱快取一列；其餘 P2。
oom 測試有時連殺兩個，成因未確認。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch13-*.expected`、`codeviz/13-reclaim/` 的產生器。
`codeviz/13-reclaim/folio.html` 已經逐步演過單一 folio 的旗標（讀、升、降、回收、refault），`overview.html` 演過主線。這裡不重做。
14 張草稿都在主 agent 暫存目錄的 `plan/13-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（淺色，寬 390；`mk`、`rd` 另看過深色、寬 358）。還沒放進頁面看。
新圖的 ref 寫法是 `圖id-物件id`。寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
避開：Ch9 第 2 回 `sb`（兩邊都讀到舊值）、Ch7 第 2 回 `miss`（先檢查再宣告）、Ch2 第 4 回 `walk`（索引怎麼走樹）、Ch11 第 4 回（配置慢路徑）、Ch12 第 5 回（反向映射怎麼找到 PTE）。

### 第 1 回 page cache
- 最難懂的一點：引用已經加成功了，為什麼還要再讀一次格子。

#### 圖 1：again（timeline，取代 fe）
- 看完會懂：加到引用只保證頁框不會被釋放，不保證它還是原來那一頁。再讀一次格子才知道。
- 位置：第 2 節，現在 `fe` 的位置。舊圖只列三個動作，沒有畫出中間發生什麼，看不出第三步的必要。
- 內容草稿：`13-figs.js` 的 `again`。
  - 列「讀者」：讀到「P」→（空檔）→ 引用 +1 → 再讀格子。
  - 列「格子」：指向 P → shadow，P 已移出。
  - 列「頁框 P」：這個檔案的內容 → 配給別人，裝別的東西。切換都在讀者的空檔裡。
  - 兩句結論：引用 +1 會成功，因為 P 有了新主人；再讀格子不是 P，放掉引用，重新查。
- 圖後一句：如果 P 當時還沒配出去，計數是 0，`folio_try_get()` 直接失敗，也是重來。
- 要改的 ref（第 44、46、47 行）：`fe-1` → `again-a`；`fe-2` → `again-b`；`fe-3` → `again-c`。
- 要讀的原始碼：`mm/filemap.c` 的 `filemap_get_entry()`；`mm/vmscan.c` 的 `__remove_mapping()`。

#### 圖 2：win（anim，新增）
- 看完會懂：預讀在某一頁留記號。讀者踩到記號時，手上還有存貨，核心就先去讀下一批，所以順序讀幾乎不用等。
- 位置：第 4 節，`get_init_ra_size()` 程式碼之後、`ra` 表之前。
- 步驟草稿（完整資料在 `13-figs.js` 的 `win`）：
  1. 讀第 0 頁，快取是空的。
  2. 一次讀 4 頁（0–3），記號放第 1 頁。依據：`get_init_ra_size(1, 32)` = 4，`async_size` = 4 − 1 = 3，記號 = 0 + 4 − 3 = 1。
  3. 讀到第 1 頁，命中，踩到記號。
  4. 立刻讀 4–11（8 頁），新記號放第 4 頁。依據：`get_next_ra_size()` 由 4 變 8，`async_size` = `size`。
  5. 讀第 2、3 頁，命中，第二批同時在路上。
  6. 第二批讀好。讀到第 4 頁，命中，又踩到記號。
- 圖停在這裡，不畫第三批：`page_cache_async_ra()` 會把結尾往下對齊（`aligned_end`），大小不是單純加倍。
- 圖後一句：同步那次讀者要等，之後的非同步都搶在讀者前面。第 2 步的 4 頁就是實驗的 `cache=4`。
- 要讀的原始碼：`mm/filemap.c` 的 `filemap_get_pages()`；`mm/readahead.c` 的 `page_cache_sync_ra()`、`page_cache_async_ra()`、`get_init_ra_size()`、`get_next_ra_size()`、`page_cache_ra_order()`。

#### 不改的舊圖
- as：欄位逐一對應程式碼行，右邊的四格列出三種內容，夠清楚。
- ra：三種情況的查值表，`win` 只演第一列。
- ft：四種情境的實測數字。

### 第 2 回 writeback
- 最難懂的一點：mmap 寫入不進核心，核心怎麼知道那頁又髒了。

#### 圖 1：dirty（tree，取代 dirty，沿用 id）
- 看完會懂：找髒頁是從上往下走。乾淨的檔案不在串列上，乾淨的子樹沒有 mark，都不用看。
- 位置：第 1 節，現在 `dirty` 的位置。舊圖三個方塊排成一列，看不出「跳過」。
- 內容草稿：`13-figs.js` 的 `dirty`。串列 → 檔案 A → 樹的上層節點 → 第 0–63 頁 → 第 3、5 頁。旁邊的檔案 B 和第 64–127 頁是虛線。
- 要改的 ref（第 23、24、25、37、43 行）：`d-flag` → `dirty-p3`；`d-mark` → `dirty-n0`；`d-inode` → `dirty-list`。
- 要讀的原始碼：`fs/buffer.c` 的 `mark_buffer_dirty()`；`mm/page-writeback.c` 的 `__folio_mark_dirty()`；`lib/xarray.c` 的 `xas_set_mark()`（mark 往上傳）；`fs/fs-writeback.c` 的 `__mark_inode_dirty()`。

#### 圖 2：mk（anim，取代 mk，沿用 id）
- 看完會懂：核心在寫回前收走寫入權限，所以下一次寫一定缺頁，等於收到通知。
- 位置：第 2 節，現在 `mk` 的位置。舊圖是函式的循環，沒畫 PTE 權限和頁的內容怎麼變。
- 步驟草稿（完整資料在 `13-figs.js` 的 `mk`）：
  1. 頁和磁碟都是 v1，PTE 唯讀。
  2. 行程寫 v2，缺頁，核心知道了。
  3. 核心先標髒，再把 PTE 改可寫（`do_page_mkwrite()` 在 `finish_mkwrite_fault()` 之前）。
  4. 寫入重做，再寫 v3，不缺頁。
  5. 寫回前 `folio_mkclean()` 把 PTE 改回唯讀。
  6. 清掉髒的記號。
  7. v3 送到磁碟。
  8. 行程寫 v4，又缺頁。
- 圖後一句：第 2、4、8 步對應實驗的有缺頁、`faults=0`、`faults=1`。
- 要改的 ref（第 53、55 行）：`mk-2` → `mk-pte`；`mk-3` → `mk-pg`。
- 要讀的原始碼：`mm/memory.c` 的 `wp_page_shared()`、`do_page_mkwrite()`、`finish_mkwrite_fault()`；`mm/page-writeback.c` 的 `folio_clear_dirty_for_io()`；`mm/rmap.c` 的 `folio_mkclean()`、`page_mkclean_one()`。

#### 圖 3：mark（timeline，新增）
- 看完會懂：「髒」和「寫出中」不是二選一。寫出途中又被改，兩個記號同時存在，所以新資料不會漏掉。
- 位置：第 5 節，「任何時刻，一個資料還沒寫完的 folio 至少帶一個 mark」那一段（第 117 行）之後。
- 內容草稿：`13-figs.js` 的 `mark`。四條線：弄髒、送出、又弄髒、再送出。列「髒」兩段，列「寫出中」兩段，第二段「髒」和第一段「寫出中」重疊。
- 兩列畫的是 XArray 的 mark，不是 folio 旗標。folio 的 dirty 旗標在 `folio_clear_dirty_for_io()` 就清掉，比 mark 早一點，這時 folio 上鎖。
- 第 5 節後半的「先清旗標、屏障、再重查」不另畫。建議把「Ch9 的 store buffering」寫成「Ch9 第 2 回」，讓產生器變成連結。
- 要讀的原始碼：`mm/page-writeback.c` 的 `__folio_start_writeback()`、`__folio_end_writeback()`、`folio_wait_stable()`。

#### 圖 4：th（tree，取代 th，沿用 id）
- 看完會懂：准許的寫入速度隨髒頁數一路降到 0，不是到上限才突然擋住。
- 位置：第 6 節，現在 `th` 的位置。舊圖只標出三個區間，看不到「斜坡」。
- 內容草稿：`13-figs.js` 的 `th`。五根柱子：1536 → 2 倍，1664 → 1.1 倍，1792 → 1 倍，1920 → 0.9 倍，2048 → 0。
- 倍數由 `pos_ratio_polynom()` 算出：1 + ((setpoint − dirty) / (limit − setpoint))³，精確值是 2、1.125、1、0.875、0。不是實測。
- 背景門檻 1024 沒進圖。圖前補一句：背景寫回從 1024 就開始，1536 以下不管寫入者。
- 要讀的原始碼：`mm/page-writeback.c` 的 `pos_ratio_polynom()`、`wb_position_ratio()`、`balance_dirty_pages()`。

#### 不改的舊圖
- wpath：三條呼叫路徑的對照，查值用。
- why：三種理由的查值表。
- bg：同一組實驗數字代進兩個條件，表格最清楚，和程式碼行相連。

### 第 3 回 回收的觸發
- 最難懂的一點：先看引用再看髒，為什麼順序反過來會丟資料。

#### 圖 1：doors（tree，取代 doors，沿用 id）
- 看完會懂：三個入口用同一套程式，差在誰去收、原本的行程要不要停下來。
- 位置：第 1 節，現在 `doors` 的位置。舊圖把「誰收」寫在箭頭上，沒說誰要停。
- 內容草稿：`13-figs.js` 的 `doors`。上排三個條件，中排三個執行者，下面是 `shrink_node()`。
- 要讀的原始碼：`mm/vmscan.c` 的 `wakeup_kswapd()`、`try_to_free_pages()`、`try_to_free_mem_cgroup_pages()`、`shrink_node()`；`mm/memcontrol.c` 的 `try_charge_memcg()`。

#### 圖 2：wm（timeline，取代 wm，沿用 id）
- 看完會懂：空頁在 low 和 high 之間時，kswapd 可能在收，也可能在睡，要看它是從哪一邊過來的。這就是遲滯。
- 位置：第 2 節，現在 `wm` 的位置。舊圖是一條靜態的尺，看不到「掉到 low 才醒、回到 high 才睡」。
- 內容草稿：`13-figs.js` 的 `wm`。三條水平線 high、low、min，一條空頁折線，下面兩列是 kswapd 的睡／收／睡和一直在跑的配置者。
- 圖後一句：圈起來的三個點空頁數一樣，只有中間那次 kswapd 在工作。配置更快、連 min 都過不了時，配置者才要自己收。
- 要讀的原始碼：`mm/vmscan.c` 的 `wakeup_kswapd()`、`balance_pgdat()`、`pgdat_balanced()`、`kswapd_try_to_sleep()`。

#### 圖 3：fz（timeline，取代 fz，沿用 id）
- 看完會懂：先看髒，再看引用，別人可以在兩次檢查中間寫完並放手，兩項都通過，資料就丟了。先看引用就擋得住。
- 位置：第 6 節，現在 `fz` 的位置（第 101 行那段之後）。舊圖只有正確順序的三步，看不出反過來會怎樣。
- 內容草稿：`13-figs.js` 的 `fz`。上下兩組，「別人」的時間線完全一樣（拿著引用、寫入、放手），只有回收的檢查順序不同。
- 圖後一句：引用凍到 0、又確認沒有髒，才把格子換成 shadow（保留舊圖第三格）。
- 這個競爭是原始碼註解寫的。同一段註解也說：都用 `folio_mark_dirty()` 弄髒時，靠 `i_pages` 的鎖就夠了。
- 要改的 ref（第 99 行）：`fz-1` → `fz-c1`；`fz-2` → `fz-r2`。
- 要讀的原始碼：`mm/vmscan.c` 的 `__remove_mapping()` 和它開頭的註解。

#### 不改的舊圖
- gate：九道關卡和各自的結果，查「為什麼收不掉」用。

### 第 4 回 LRU
- 最難懂的一點：refault distance 為什麼能回答「再多幾頁就留得住」。

#### 圖 1：lists（tree，取代 two）
- 看完會懂：頁在兩條串列之間怎麼搬。回收只從 inactive 的尾端拿。
- 位置：第 1 節，現在 `two` 的位置。舊圖沒畫頭和尾，而「誰會排到尾端」正是這一回的問題。
- 內容草稿：`13-figs.js` 的 `lists`。新頁進 inactive 頭；再次被用搬到 active 頭；inactive 太短時 active 尾端搬回 inactive 頭；回收拿 inactive 尾端。
- 圖後一句：移出時在 XArray 原位留下 shadow（保留舊圖「留下 shadow」）。
- 要讀的原始碼：`mm/workingset.c` 開頭的註解；`mm/folio.c` 的 `folio_add_lru()`、`folio_mark_accessed()`；`mm/vmscan.c` 的 `shrink_active_list()`、`inactive_is_low()`。

#### 圖 2：rd（anim，取代 rd，沿用 id）
- 看完會懂：兩次計數相減，就是這一頁被擠出去幾格。active 讓得出這幾格，就值得直接升。
- 位置：第 4 節，現在 `rd` 的位置。舊圖把 E、R 標在一條帶子上，看不出距離是怎麼累積的。
- 和 `folio.html` 的分工：那一頁只有一個 folio 和數字變化。這張圖畫的是「數字為什麼等於格數」。
- 步驟草稿（完整資料在 `13-figs.js` 的 `rd`）：
  1. inactive 有 C、B、A，計數 10。
  2. 讀進 D，A 出去，紙條記 10，計數 11（先讀計數，再加一）。
  3. 讀進 E，B 出去，計數 12。
  4. 讀進 F，C 出去，計數 13。
  5. 又要讀 A：13 − 10 = 3，正好是 A 被擠出去的格數。
  6. 3 不超過 active 的 4 頁。
  7. A 直接進 active，計數 14（`workingset_refault()` 也會加一）。
- 兩行程式碼超過手機寬度，可用 `code.src` 縮短。
- 圖後一句保留舊 caption 的公式：R − E 不超過 active 的大小，就直接升。
- 要讀的原始碼：`mm/workingset.c` 開頭的註解、`workingset_eviction()`、`workingset_test_recent()`、`workingset_refault()`。

#### 不改的舊圖
- ref：實測旗標，和程式碼行相連。
- lr、rf：實驗數字。
- mg：兩套做法逐項比較。

### 第 5 回 swap
- 最難懂的一點：PTE、swap table 的格子、頁框、裝置四個地方誰先改，才不會有一刻找不到內容。

#### 圖 1：swp（anim，取代 life）
- 看完會懂：先讓格子指向頁框，才改 PTE；寫完，才放掉頁框。換回來時反過來走。任何時候從 PTE 出發都找得到內容。
- 位置：第 3 節，現在 `life` 的位置。舊圖是四個步驟名稱，看不到誰指向誰。
- 步驟草稿（完整資料在 `13-figs.js` 的 `swp`）：
  1. PTE 指向頁框 P。
  2. 分槽：格子 512 指向 P，次數 0。
  3. unmap：PTE 改成槽 512，次數 1。
  4. 寫到裝置。
  5. 格子換成 shadow，P 釋放。
  6. 行程再讀，配新頁框 Q，格子先指向 Q。
  7. 從裝置讀進 Q。
  8. PTE 改指 Q，次數回到 0，槽可以先留著。
- 第 6–8 步屬於第 4 節。圖後說一句「最後三步的程式在下一節」。第 5 節講次數時可以在正文提到這張圖。
- 第 8 步是讀缺頁、非同步型裝置、swap 沒有快滿的情形，依 `should_try_to_free_swap()`。
- 要改的 ref：沒有。
- 要讀的原始碼：`mm/vmscan.c` 的 `shrink_folio_list()`、`pageout()`、`__remove_mapping()`；`mm/swapfile.c` 的 `folio_alloc_swap()`；`mm/rmap.c` 的 `ttu_anon_swapbacked_folio()`；`mm/swap_state.c` 的 `__swap_cache_alloc()`、`__swap_cache_do_add_folio()`、`__swap_cache_do_del_folio()`；`mm/memory.c` 的 `do_swap_page()`。

#### 不改的舊圖
- bal：依順序檢查的特例，查值用。
- swt：四種格子內容的查值表，和正文相連。`swp` 演的是其中三種怎麼輪流出現。

### 第 6 回 OOM
- 最難懂的一點：`oom_score` 比較高的行程為什麼沒被殺。

#### 圖 1：score（tree，取代 two）
- 看完會懂：adj 的加分等於分母乘上比例。分母從全機換成 cgroup，加分縮小，排名就反過來。
- 位置：第 3 節，現在表格 `two` 的位置。舊表格要讀者自己比四個數字。
- 內容草稿：`13-figs.js` 的 `score`。兩組長條用同一把尺：big 7900；small 2200 加 24500，或 2200 加 1600。
- 舊表格的 688、738 已經在下一段正文，不必搬。
- 要讀的原始碼：`mm/oom_kill.c` 的 `oom_badness()`；`fs/proc/base.c` 的 `proc_oom_score()`。

#### 圖 2：reap（timeline，新增）
- 看完會懂：受害者通常自己退完。2 秒還沒退完，reaper 才出手。在那之前，同範圍的下一次 OOM 不會再殺人。
- 位置：第 4 節，`oom_evaluate_task()` 程式碼之後。
- 內容草稿：`13-figs.js` 的 `reap`。兩組：「平常」和「卡住」。兩條線：被殺、2 秒。每組都有「再 OOM」那一列，從「先不殺」換成「可以選別人」。
- 換色的那一刻就是設 `MMF_OOM_SKIP`：平常由 `exit_mmap()` 設，卡住時由 `oom_reap_task()` 設。圖後寫一句。
- 圖後再補：受害者卡住的鎖如果正好讓 reaper 拿不到 `mmap_lock`，reaper 每 0.1 秒重試，最多 10 次，然後放棄，一樣設 `MMF_OOM_SKIP`。
- 要讀的原始碼：`mm/oom_kill.c` 的 `__oom_kill_process()`、`queue_oom_reaper()`、`wake_oom_reaper()`、`oom_reap_task()`、`oom_evaluate_task()`；`mm/mmap.c` 的 `exit_mmap()`。

#### 不改的舊圖
- sc：分數的組成，和程式碼行相連。它用 adj 900，`score` 用 adj 100，是兩個實驗。
- oc：三種政策的查值表。
- log：看 log 時逐欄查。

### 跨章分工（新增的主題）
- 加引用後再讀一次格子：Ch13 第 1 回 `again`。預讀記號：第 1 回 `win`。
- 寫回前改唯讀：第 2 回 `mk`。「髒」和「寫出中」重疊：第 2 回 `mark`。寫入者節流：第 2 回 `th`。
- low／high 遲滯：第 3 回 `wm`。移出快取的檢查順序：第 3 回 `fz`。
- refault distance：第 4 回 `rd`。換出換入：第 5 回 `swp`。OOM 分母：第 6 回 `score`。oom_reaper：第 6 回 `reap`。

### 正文修正（主 agent 決定）
- `ch01-page-cache.js:96`「視窗會逐步放大」→「視窗大致會越來越大，上限是 `ra_pages`」。`page_cache_async_ra()` 會把結尾往下對齊，單次可能變小。依公式推算，ext4 開大 folio 時前幾批是 4、8、4、8、8、16，沒有實測。
- `ch06-oom.js:62`「接著它排一個 2 秒後的計時器」→「接著 `__oom_kill_process()` 呼叫 `queue_oom_reaper()`，排一個 2 秒後的計時器」。`mark_oom_victim()` 本身不排計時器。

#### 補圖結果（2026-12-25）
- 完成 14 張：again、win（動畫）、dirty、mk（動畫）、mark、th、doors、wm、fz、lists、rd（動畫）、swp（動畫）、score、reap。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：預讀視窗不保證每次變大；2 秒計時器由 `__oom_kill_process()` 排；swap 用掉一半以上就算快滿；寫完後要等回收再掃到，格子才換成 shadow。
- 未驗證：本章實驗讀回時會放掉槽（由公式推得）；reaper 實際出手；`fz` 的競爭；預讀各批大小。
