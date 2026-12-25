# Ch11 進度

## 完成
- 6 回（ch01–ch06）、series.json（map、整章 lab）、CW 三頁（codeviz/11-page-alloc：intro、overview、buddy 細節頁）。
- lab：apps/ch11-lab（mm11.c、run.sh、slub.sh、debug.sh、hog.c）。verify：ch11-zone-b1、ch11-slub-b1。

## 跑過的量測
- B1：run.sh 全部模式、nopcp=1 的 reserve、slub.sh（有無 slab_debug=FZ）、hog（-m 256M 觸發 OOM）、兩個 GDB verify。
- B2：debug.sh（atomic sleep、fs_reclaim lockdep、KASAN use-after-free）。
- tools/module.sh 不分 build 輸出同一個 mm11.ko：跑 B1 前要用 b1 重編。

## 未確認
- bad page state 未觸發（回 1）。
- highatomic 保留區未觸發、extfrag 次數未量（回 2）。
- reclaim 重試次數未量（回 4）。
- barn 命中率、__slab_free 各分支次數，需要 CONFIG_SLUB_STATS（回 5）。
- mempool 耗盡，需要 CONFIG_FAULT_INJECTION（回 6）。

## 剩下
- 章節審查（chapter-review）、README 連結、commit（主 agent）。
2026-12-25：審查 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch11-*.expected`、`codeviz/11-page-alloc/` 的產生器。
`codeviz/11-page-alloc/buddy.html` 已經逐步演過切分與合併，第 2 回不放 `anim`。
草稿在主 agent 暫存目錄的 `plan/11-figs.js`，18 張都已試畫並看過截圖（桌機、淺色）。手機寬度和深色未看，由製作者驗收。
新圖的 ref 寫法是 `圖id-物件id`。寬度一律 390。沒寫「要改的 ref」就是沒有。
引用不重畫：Ch8 第 3 回 `dead`（等自己手上的鎖）、Ch9 第 5 回 `ring`（鎖順序成環）。

### 第 1 回 實體記憶體先要有戶口
- 最難懂的一點：同一個 `struct page` 為什麼有好幾種讀法，folio 又多了什麼。

#### 圖 1：sp（tree，取代 sp，沿用 id）
- 看完會懂：直著看是同一段位元組。frame 換了工作，同一格就換意思，所以 64 位元組夠用。
- 位置：第 2 節，現在 `sp` 的位置。舊圖一次只列一種欄位，看不出「疊在一起」。
- 內容草稿：三欄是位元組 8–23、24–31、40–47。三列是檔案頁（lru、mapping、private）、空閒塊（buddy_list、沒用到、order）、尾頁（開頭在哪、略、沒用到）。
- 圖後補一句：空閒塊只有開頭那一頁記 order。放在 CPU 快取時，第一格改叫 `pcp_list`。`flags` 在最前面 8 位元組，不和別人疊。
- 要改的 ref（第 37、38 行）：`f-list` → `sp-b1`；`f-priv` → `sp-b3`。
- 要讀的原始碼：`include/linux/mm_types.h` 的 `struct page`；`include/linux/page-flags.h` 的 `set_compound_head()`；`mm/page_alloc.c` 的 `set_buddy_order()`。

#### 圖 2：fol（tree，取代 fol，沿用 id）
- 看完會懂：`struct page *` 可能指到中間，要先跟著尾頁走回開頭。`struct folio *` 一定指在開頭。
- 位置：第 3 節，現在 `fol` 的位置。舊圖沒有畫「指回開頭」的箭頭，手機上要左右捲。
- 內容草稿：上面是 page[0]，下面是 page[1]–[3]，三個尾頁各一條箭頭指回開頭。「folio 指標」指 page[0]，「page 指標」指 page[2]。
- 圖後保留舊 caption 的意思：大塊需要的額外欄位（例如 `_large_mapcount`）借用後面尾頁的位置，所以 `struct folio` 鋪在 4 個 `struct page` 上。
- 尾頁在 B1 存的是開頭的指標。開 `CONFIG_VMEMMAP_OPTIMIZATION` 時改存遮罩，B1 沒開，不用畫。
- 要讀的原始碼：`mm/internal.h` 的 `prep_compound_tail()`；`include/linux/page-flags.h` 的 `_compound_head()`；`include/linux/mm_types.h` 的 `struct folio`。

#### 圖 3：wm（tree，取代 wm，沿用 id）
- 看完會懂：空閒頁越少，反應越重。low 到 high 之間，kswapd 做什麼要看它原本是醒的還是睡的。
- 位置：第 6 節，現在 `wm` 的位置。舊表格描述的是高低位置，而且漏了 low 到 high 這一段。
- 內容草稿：由上到下四段「充足、偏低、不足、保留量」，段和段之間標 high 8448、low 7040、min 5632，右邊寫反應。
- 圖後一句：「不足」那一段，快速路徑會失敗，但是慢路徑把水位放寬到 min，所以還拿得到（第 4 回）。
- 要讀的原始碼：`mm/page_alloc.c` 的 `get_page_from_freelist()`、`__alloc_pages_slowpath()`；`mm/vmscan.c` 的 `wakeup_kswapd()`、`pgdat_balanced()`。

#### 不改的舊圖
- tree：B1 實際的 node 和 zone，附實測數字，形狀單純。
- ac：一個輸入翻成三個參數，一眼看完。
- ref：流程夠清楚，但 `ck` 那一格的內容有錯，見「正文錯誤」第 1 項，由主 agent 決定改法。

### 第 2 回 二的次方：切開和併回去
- 最難懂的一點：總空閒量很多，為什麼一頁搬不走的記憶體就毀掉一整塊，分區又怎麼擋住它。

#### 圖 1：bud（tree，取代 ex）
- 看完會懂：0x10 和 0x20 相鄰，卻不能併，因為它們不是同一個大塊切出來的。每一層只有一個人能跟我併。
- 位置：第 3 節，現在 `ex` 的位置（`buddy_pfn & pfn` 那一段之後）。舊表格描述的是併塊過程，也沒提到「相鄰但不能併」。
- 內容草稿：三層。16 頁：0x00、0x10、0x20、0x30；32 頁：0x00、0x20；64 頁：0x00。每格第二行寫它的 buddy。每對兩條箭頭併到下一層。
- 圖後一句：用 0x10 驗算 `0x10 ^ 0x10 = 0x00`、`0x10 & 0x00 = 0x00`。任一層的 buddy 不是空的，就停在那一層。
- 逐步過程交給後面已有的 codeviz 連結。
- 要讀的原始碼：`mm/page_alloc.h` 的 `__find_buddy_pfn()`、`page_is_buddy()`；`mm/page_alloc.c` 的 `__free_one_page()`。

#### 圖 2：frag（tree，新增）
- 看完會懂：同樣兩頁搬不走的記憶體，散開放會毀掉兩塊，集中放只毀掉一塊。
- 位置：第 4 節，`enum migratetype` 那段程式之前，接在「Linux 把記憶體按 pageblock 分區」之後。
- 內容草稿：上列「不分區」，左右兩塊各有一格「固定」，標「兩塊都不完整」。下列「分區」，兩格「固定」都在左塊，右塊全空，標「這塊完整，可以給 2 MiB」。
- 要讀的原始碼：`mm/page_alloc.c` 的 `should_try_claim_block()` 註解；`include/linux/mmzone.h` 的 `enum migratetype`。

#### 圖 3：fb（tree，取代 fb，沿用 id）
- 看完會懂：claim 改掉整塊的類型，剩下的空頁也歸自己，下次不用再借。steal 只拿走要的，區塊類型不變，可搬區裡從此混了一頁搬不走的。
- 位置：第 4 節，現在 `fb` 的位置。舊圖只有三個名稱排成一列，看不出兩種借法對區塊做了什麼。
- 內容草稿：左右各一塊「可搬區」。左邊四格空三格，claim 後變成「不可搬區」：給、空、空、用。右邊四格空一格，steal 後仍是「可搬區」：給、用、用、用。
- 圖前一句：不可搬的請求自己的串列沒貨，要向可搬區借。先試左邊，不成才用右邊。
- 圖後保留舊 caption 的 `ALLOC_NOFRAGMENT` 那句。
- 要讀的原始碼：`mm/page_alloc.c` 的 `__rmqueue()`、`__rmqueue_claim()`、`try_to_claim_block()`、`__rmqueue_steal()`、`page_del_and_expand()`。

#### 不改的舊圖
- fa：order 對大小的查值表。
- split：切之前和切完兩個狀態很清楚，正文和程式碼都指向它，codeviz 有逐步版。
- ha：保留區的進出只有一條線。B1 沒有觸發過，不加細節。

### 第 3 回 每顆 CPU 自己的小倉庫
- 最難懂的一點：不關中斷，為什麼中斷裡再來配置也不會死鎖。

#### 圖 1：re（timeline，新增）
- 看完會懂：中斷打斷了拿著 pcp 鎖的 task。它試一次失敗就改走 buddy，做完就返回，task 才有機會放鎖。
- 位置：第 2 節，`rmqueue()` 那段程式之後、`two` 之前。
- 內容草稿：同一顆 CPU 的四列。task：「拿到 pcp 鎖」→ 中斷期間空白 →「放鎖」。中斷：「試鎖：失敗」→「進 buddy」。pcp 鎖：「task 拿著」橫跨整段中斷。zone 鎖：「中斷拿著」只在進 buddy 時。
- 圖前一句：如果中斷是「等」而不是「試」，就會變成Ch8 第 3 回的死鎖。
- 圖後一句：zone 鎖用 `spin_lock_irqsave`，拿著它的時候同一顆 CPU 不會進中斷，所以這條備用路可以放心等。
- 要讀的原始碼：`mm/page_alloc.c` 的 `pcp_spin_trylock()`、`rmqueue_pcplist()`、`rmqueue()`、`rmqueue_buddy()`。`ALLOC_NOLOCK` 時 zone 鎖也只試不等，圖中不畫。

#### 圖 2：seq（timeline，取代 seq，沿用 id）
- 看完會懂：同樣搬 945 頁，加倍進貨只拿 4 次鎖，固定每次 63 頁要拿 15 次。
- 位置：第 3 節，現在 `seq` 的位置。舊表格要讀者自己從 count 推出進貨量。
- 內容草稿：上列四段 63、126、252、504，長度按比例。下列 15 段等長。63+126+252+504 = 945 = 63×15。
- 舊 caption 移到圖後正文：四次進貨發生在第 187、250、376、628 次配置；進貨量是 count 的增加量加 1。
- 要讀的原始碼：`mm/page_alloc.c` 的 `nr_pcp_alloc()`、`rmqueue_bulk()`；加倍的上限是 `CONFIG_PCP_BATCH_SCALE_MAX`。

#### 圖 3：res（tree，取代 res，沿用 id）
- 看完會懂：每一條的右端就是那種人最低能把空閒頁用到哪裡。
- 位置：第 5 節，現在 `res` 的位置。舊圖一段標一個人，容易誤讀成「這一段只屬於他」，手機上要左右捲。
- 內容草稿：越往右剩越少。一般配置停在 5632；OOM 受害者到 2816（1/2）；GFP_ATOMIC 到 2112（3/8）；回收中的行程到 0。
- 圖後一句：3/8 是先砍一半，再砍剩下的四分之一。
- 要讀的原始碼：`mm/page_alloc.c` 的 `__zone_watermark_ok()`、`alloc_flags_slowpath()`、`__gfp_pfmemalloc_flags()`。

#### 不改的舊圖
- pcp：欄位對照，和程式碼的 refs 相連。
- two：看「哪種請求走哪條路」。`re` 看時間，兩張問題不同。
- gp：一個迴圈加一個判斷，已經夠清楚。

### 第 4 回 記憶體不夠時的升級順序
- 最難懂的一點：總空閒量夠卻拿不到大塊時，搬頁怎麼變出連續空間。

#### 圖 1：k（timeline，取代 k，沿用 id）
- 看完會懂：呼叫端叫醒 kswapd 後立刻再試，不等它。回收在旁邊同時進行。
- 位置：第 1 節，現在 `k` 的位置。舊圖標題寫「兩條時間線」，畫的卻是方塊和箭頭。
- 內容草稿：呼叫端「快速路徑失敗」→「用 min 再試」→「拿到，繼續做事」。kswapd「睡」→「在背景回收」→「睡」。虛線標「叫醒」，kswapd 收完處標「回到 high」。
- 要讀的原始碼：`mm/page_alloc.c` 的 `__alloc_pages_slowpath()` 的 `retry:`；`mm/vmscan.c` 的 `wakeup_kswapd()`。

#### 圖 2：cp（anim，取代 cp，沿用 id）
- 看完會懂：搬頁不會多出空頁，只是把空頁集中到一邊。
- 位置：第 3 節，現在 `cp` 的位置。舊圖只有前後兩個狀態，看不到兩支掃描怎麼合作。
- 步驟草稿（完整資料在 `11-figs.js` 的 `cp`）：
  0. 要連續 4 頁。空頁有 4 頁，但是分散。
  1. 第一支從左邊找可搬的頁，找到 A。`isolate_migratepages()`
  2. 第二支從右邊找空位。`isolate_freepages()`
  3. A 複製到右邊，page table 改指新位置。`migrate_pages()`
  4. 兩支往中間走，找到 B 和下一個空位。
  5. B 也搬過去，左邊四格連成一塊。
  6. 夠大的塊出現，不用等兩支相遇就停。`compact_finished()`
- 圖後一句保留舊 caption：搬不走的 U 只能留在原地，這就是第 2 回要分區的理由。一直沒有夠大的塊，才會掃到兩支相遇。
- 要讀的原始碼：`mm/compaction.c` 的 `compact_zone()`、`isolate_migratepages()`、`isolate_freepages()`、`compaction_alloc_noprof()`、`__compact_finished()`。

#### 圖 3：g（tree，取代 g，沿用 id）
- 看完會懂：越往下越貴。不能睡的人在第一層退出，大 order 和 NORETRY 在第二層退出，剩下的才可能走到 OOM killer。
- 位置：第 4 節，現在 `g` 的位置。舊圖手機上要左右捲，而且把「重試」畫回到回收，實際是回到最上面（`goto retry` 會再叫一次 kswapd、再試一次）。
- 內容草稿：左上「叫醒 kswapd」→ 右上「回 NULL：不能睡」；→ 右中「回收、搬頁」→ 右下「回 NULL：大 order、NORETRY」；→ 左中「值得重試？」，是 → 回左上，否 → 左下「OOM killer」。
- 第 83 行說明箭頭的那一段可以沿用，但有一處要改，見「正文錯誤」第 2 項。
- 要讀的原始碼：`mm/page_alloc.c` 的 `__alloc_pages_slowpath()`、`should_reclaim_retry()`、`__alloc_pages_may_oom()`。

#### 不改的舊圖
- who：五類呼叫端逐項比較，查值用。
- ob：計分的四個成分，查值用。
- rd：看到訊息時查。

### 第 5 回 小物件：兩個指標陣列
- 最難懂的一點：物件在 slab、sheaf、barn 之間怎麼流動，每一層換的是什麼。

#### 圖 1：slabmem（tree，取代 slabmem，沿用 id）
- 看完會懂：空格裡面存著下一個空格的位址，所以不需要額外的串列節點。
- 位置：第 1 節，現在 `slabmem` 的位置。舊圖只有 freelist 指到第一格，格子之間沒有箭頭，看不出是一條串列。
- 內容草稿：五格「使用、空、空、空、使用」。freelist → 第一個空格 → 第二個 → 第三個（NULL）。
- 圖後一句：配置就是拿走第一個空格，把 freelist 改成它裡面記的位址。實際指標放在格子中間，不在開頭。
- 要讀的原始碼：`mm/slub.c` 的 `set_freepointer()`、`get_freepointer()`、`calculate_sizes()` 的 `s->offset`。

#### 圖 2：pcsfig（tree，取代 pcsfig，沿用 id）
- 看完會懂：陣列裡放的是位址，物件還留在各自的 slab 裡。所以取放時不用讀物件。
- 位置：第 2 節，現在 `pcsfig` 的位置。舊圖是兩個空方塊，讀者容易以為物件被搬進陣列。
- 內容草稿：上面 main 有三個「指標」和一個「空」。下面兩個 slab。三條箭頭各指到一格「可拿」。最右邊的指標標「下次拿這個」。
- 圖後一句：對 slab 來說，這些「可拿」的格子已經算是發出去了，不在它的 freelist 上。
- 要改的 ref（第 28 行）：`ps-m` → `pcsfig-M`；`ps-s` → `barnf-ls`。
- 要讀的原始碼：`mm/slub.c` 的 `alloc_from_pcs()`、`free_to_pcs()`、`__refill_objects_node()`。

#### 圖 3：barnf（anim，取代 barnf，沿用 id）
- 看完會懂：main 空了先和 spare 對調，再和 barn 換一整個，都沒有才從 slab 補一整批。每往外一層，鎖越貴，但是次數越少。
- 位置：第 3 節，現在 `barnf` 的位置。舊圖只有四層的名稱，看不到「換整個陣列」。
- 步驟草稿（完整資料在 `11-figs.js` 的 `barnf`，陣列容量畫成 4）：
  0. main 剩 1 個，spare 滿，barn 有一個滿的。
  1. 配置一個，main 空了。`alloc_from_pcs()`
  2. 又要一個。main 和 spare 對調，不碰共用的鎖。
  3. 再配置 4 個，兩個都空了。
  4. 拿一次 barn 的鎖，用空的換滿的。`barn_replace_empty_sheaf()`
  5. 又用完，barn 也沒有滿的。
  6. 拿出 spare，從半滿的 slab 收集空格，填滿一批。`refill_sheaf()`
  7. 填好的裝成 main，空的改當 spare。
- 圖後一句：半滿的 slab 也不夠時，才向 buddy 要新的頁，也就是第 4 節。
- 要讀的原始碼：`mm/slub.c` 的 `__pcs_replace_empty_main()`、`barn_replace_empty_sheaf()`、`refill_sheaf()`、`refill_objects()`。

#### 不改的舊圖
- orders、dbg：實測數字，查值用。
- st：四種轉換對要不要拿鎖，查值用。正文「換身分才拿鎖」已經說清楚。

### 第 6 回 告訴配置器你能忍受什麼
- 最難懂的一點：庫存量固定，為什麼能保證每個人最後都拿得到。

#### 圖 1：scope（timeline，取代 scope，沿用 id）
- 看完會懂：標記開著的期間，每個人都還是寫 GFP_KERNEL，配置器自己拿掉檔案系統那一項。
- 位置：第 2 節，現在 `scope` 的位置。舊圖看不出「範圍」有起點和終點，也沒有範圍外的對照。
- 內容草稿：第一列「NOFS 標記」只在中段開著。第二列四次配置都寫 GFP_KERNEL。第三列實際用的旗標：不變、拿掉 FS、拿掉 FS、不變。兩條虛線是 save 和 restore。
- 圖後一句：左邊的虛線是 `memalloc_nofs_save()`，右邊是 `memalloc_nofs_restore()`。
- 要讀的原始碼：`include/linux/sched/mm.h` 的 `current_gfp_context()`、`memalloc_flags_save()`；`mm/page_alloc.c` 的 `__alloc_frozen_pages_noprof()`。

#### 圖 2：mp（anim，取代 mp，沿用 id）
- 看完會懂：一份庫存輪流用。用的人做完會歸還並叫醒下一個，所以隊伍一直前進。
- 位置：第 4 節，現在 `mp` 的位置。舊圖只有三個步驟的名稱，看不到歸還，而「歸還」正是保證的來源。
- 步驟草稿（完整資料在 `11-figs.js` 的 `mp`）：
  0. 記憶體用光。甲和乙都要寫出髒頁，寫之前要先有請求結構。庫存有 1 份。
  1. 甲走一般配置，失敗。`pool->alloc()`
  2. 甲拿走庫存。`mempool_alloc_from_pool()`
  3. 甲把髒頁送去磁碟。
  4. 乙也要。一般配置失敗，庫存也空，乙睡著等。`io_schedule_timeout()`
  5. 甲寫完，那一頁可以回收，請求結構放回庫存。`mempool_free_bulk()`
  6. 放回時叫醒乙。
  7. 乙拿到同一份，輪到它寫。
- 圖後補兩句：乙睡著前其實試了兩輪，第一輪旗標很弱，第二輪才允許回收。睡著的人最多每 5 秒也會自己醒來重試一次。
- 要讀的原始碼：`mm/mempool.c` 的 `mempool_alloc_noprof()`、`mempool_alloc_from_pool()`、`mempool_free_bulk()`、`mempool_adjust_gfp()`。

#### 圖 3：dd（tree，取代 dd，沿用 id）
- 看完會懂：配置的人在等回收，回收的人在等配置的人手上的鎖。把「正在回收」當成一把鎖，環就看得見。
- 位置：第 6 節，現在 `dd` 的位置。舊圖手機上要左右捲，箭頭有的表示「拿著」有的表示「等」，沒有標明。
- 內容草稿：四個角。my_mutex →「在它手上」→ 路徑 A →「要等」→ fs_reclaim →「在它手上」→ 路徑 B →「要等」→ my_mutex。
- 和 Ch9 第 5 回 `ring` 的分工：`ring` 教 lockdep 怎麼記邊和找環，這裡只教「回收也可以當成一把鎖」。圖後引用 Ch9 第 5 回。
- 要讀的原始碼：`include/linux/sched/mm.h` 的 `might_alloc()`；`mm/page_alloc.c` 的 `fs_reclaim_acquire()`、`__need_reclaim()`；`apps/ch11-lab/mm11.c` 的 `reclaim_loop()`。

#### 不改的舊圖
- flags、api、pair：選用時查的表。
- 第 5 節（只靠位址找到歸屬）不加圖：三步直線換算，正文和程式碼已經逐行對上。

### 正文錯誤（製作者不改，主 agent 決定）
1. P1：`ch01-describe-memory.js:92–102`。原文「還回配置器前，再檢查一次狀態」「任何一項不符就視為壞頁」「故意不放回空閒串列」，`ref` 圖也把檢查畫成必經。實際上這項檢查包在 `is_check_pages_enabled()` 裡，見 `mm/page_alloc.c` 的 `__free_pages_prepare()`（約 1405 行）。它的預設值是 `CONFIG_DEBUG_VM`（`mm/mm_init.c:2507`），B1 和 B2 都沒開。建議寫明「開了 `CONFIG_DEBUG_VM`，或開機參數 `check_pages=1` 時才檢查」。
2. P2：`ch04-slowpath.js:83` 和 `:84`。原文「帶 `__GFP_NORETRY`……試過一輪就回 NULL」。order 大於 3 又帶 `__GFP_NORETRY`（沒帶 `__GFP_THISNODE`）時，`__alloc_pages_slowpath()` 開頭就拿掉 `__GFP_DIRECT_RECLAIM`，連一輪回收都不做。
3. P2：`ch02-buddy.js:80`。原文「claim 成功與否看比例」。找到的空塊本身已達 pageblock 大小時，`try_to_claim_block()` 直接改型別，不看比例。
4. P2：`ch06-gfp-and-api.js:53`。原文「`kvmalloc` 先試 kmalloc，失敗才 vmalloc」。大小不超過一頁時不會改用 vmalloc，見 `mm/slub.c` 的 `__kvmalloc_node_noprof()` 的 `size <= PAGE_SIZE`。

### 主 agent 定案（2026-12-25）
- 18 張全部採用。`wm` 只畫水位高低和各段反應；low 到 high 之間的遲滯由 Ch13 第 3 回 `wm` 教，圖後引用它。`k` 只教「叫醒後不等」。`dd` 引用 Ch9 第 5 回。
- 正文修正交給各回製作者（例外授權）：
  - r1：頁狀態檢查預設不做。開了 `CONFIG_DEBUG_VM`、開機參數 `check_pages=1`，或開了 `init_on_alloc`、`init_on_free`、page poisoning、debug_pagealloc 時才檢查（`mm/mm_init.c` 的 `mem_debugging_and_hardening_init()`）。B1、B2、B3 都沒開。`ref` 圖的檢查那格也要標明「有開才查」。
  - r2：空塊已達 pageblock 大小時直接改型別，不看比例。
  - r4：order 大於 3 又帶 `__GFP_NORETRY`（沒帶 `__GFP_THISNODE`）時，連一輪回收都不做。
  - r6：大小不超過一頁時，kmalloc 失敗就回 NULL，不改用 vmalloc。
- 用詞（跨章審查）：「回 N」改「第 N 回」（ch01:76,85,87,118、ch03:83、ch04:16,44,52,59、ch06:88）；「搶占」改「搶佔」（ch03:44、ch05:33）；「死鎖」改「死結」（ch03:29、ch04:29、ch06:13,30,33,101,106,112）。行號會移動，用文字找。`series.json:150` 由主 agent 改。

#### 補圖結果（2026-12-25）
- 完成 18 張：sp、fol、wm、bud、frag、fb、re、seq、res、k、cp（動畫）、g、slabmem、pcsfig、barnf（動畫）、scope、mp（動畫）、dd。`ref` 由 flow 改成 tree，並標明檢查預設沒開。
- 事實審查：沒有 P1。新手審查：1 個 P1（`mp` 的程式碼節錄讀起來像「拿到了才睡」），已把睡的那一行移進 `if` 裡並註明所屬函式。P2 已處理。
- 正文修正：頁狀態檢查預設不做；大 order 加 NORETRY 連一輪回收都不做；停止回收重試的條件；`kvmalloc` 不超過一頁不改用 vmalloc；換 spare 不碰的是「共用的鎖」。
- 未驗證：觸發 Bad page state 的實驗做法；claim 與 steal；mempool 耗盡。
