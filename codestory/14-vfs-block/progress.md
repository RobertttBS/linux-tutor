# Ch14 進度

## 完成
- series.json（5 回、lab、map）
- 回 1 到回 5（build 0 fail 0 warn，各約 13 分鐘）
- apps/ch14-lab（lab.sh 1 和 4 都跑過，輸出在 output-b1.txt、output-4q-b1.txt）
- verify/ch14-vfs-b1、ch14-bio-b1（ok）

## 收尾
- (完成) codeviz/14-vfs-block：intro、overview、walk（detail）
- (完成) 截圖檢查

## 未確認
- 回 3：I/O 錯誤路徑沒有注入實測
- 回 4：「只通知上層一次」沒實測。改用 function tracer 追 iomap_dio_bio_end_io（block_bio_complete 在 request 完成路徑看不到）
- 回 5：完成時是否換 CPU 沒量
2026-12-25：審查 7 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–5 回全部、`series.json`、`progress.md`、`verify/ch14-*`、`apps/ch14-lab/output-b1.txt`、`codeviz/14-vfs-block/` 的產生器。
`codeviz/14-vfs-block/walk.html` 已逐步演過 RCU-walk 的冷、暖、改名三輪；`overview.html` 演過主線。這裡不重做。
18 張草稿都在主 agent 暫存目錄的 `plan/14-figs.js`，全部通過 `shot.js fig` 的檢查，並看過淺色截圖（寬 390；`hot`、`inv` 另看過深色、寬 358）。還沒放進頁面看。
全章現在沒有任何 `r()`、`data-ref`、`refs`，所以沒有舊 ref 要改。新圖的 ref 寫法是 `圖id-物件id`，要加時只能指同一節的圖。
舊的 `flow`、`memory`、`queue` 在手機上要左右捲，這是多張圖被取代的共同理由。
避開：Ch13 第 1 回 `again`（加引用後再讀）和 `win`（預讀記號）；Ch12 第 2 回 `door`（加計數後再比號碼）；Ch5 第 5 回 `ov`（seqcount 重疊）；Ch1 第 4 回 `hop`（字元裝置換函式表）；Ch7 第 2 回 `miss`。

### 第 1 回 一個 read 接上所有檔案系統
- 最難懂的一點：為什麼要拆成 file、dentry、inode 三個物件，誰和誰共用。

#### 圖 1：share（tree，取代 chain）
- 看完會懂：`dup` 共用一個 file 和讀寫位置；再 open 一次有自己的位置；hard link 是另一個名字；三條路最後都到同一個 inode。
- 位置：第 2 節，現在 `chain` 的位置。舊圖只有一條鏈，「兩個指向一個」只寫在 caption。
- 內容草稿：`share`。fd 3、4 → 同一個 file；fd 5 → 第二個 file；fd 6 → 第三個 file。前兩個 file → dentry「data」，第三個 → dentry「link」。兩個 dentry → 一個 inode → `super_block`、`address_space`。
- 圖後一句：箭頭依序是 `f_path`、`d_inode`、`i_sb`、`i_mapping`（保留舊圖的欄位名）。
- 要讀的原始碼：`fs/open.c` 的 `do_dentry_open()`；`include/linux/fs.h` 的 `struct file`、`struct inode`；`include/linux/dcache.h` 的 `struct dentry`。

#### 圖 2：life（timeline，新增）
- 看完會懂：刪掉名字後，開著的 fd 照樣能讀；最後一個引用放掉，內容才釋放。
- 位置：第 2 節，`share` 之後、aside 之前。它畫的就是這一節的結論「各有自己的生命週期」。
- 內容草稿：`life`。三條線 open、unlink、close；三列「名字」「開啟」「內容」的長度不同。
- 要讀的原始碼：`fs/namei.c` 的 `vfs_unlink()`、`filename_unlinkat()`；`fs/dcache.c` 的 `d_delete()`（還有別人用時走 `__d_drop()`）；`fs/inode.c` 的 `iput_final()`。

#### 不改的舊圖
- t-ops：四張函式表的查值表。
- c-open：`do_dentry_open()` 的順序，和程式碼相連。
- disp：只有兩條路的分流。手機要捲，但 `vfs_read()` 的程式碼已經清楚，不另畫。
- ino：看 ext4 填哪三張表，查值用。
- 不加「open 時抄函式表」的動畫：`codeviz/01-overview` 和 Ch1 第 4 回 `hop` 已有。

### 第 2 回 把路徑字串變成 dentry
- 最難懂的一點：查找只是讀，為什麼多核會塞住；RCU-walk 少寫了什麼。
- 不加 `anim`：逐步過程已在 `walk.html`。

#### 圖 1：ht（tree，取代 ht，沿用 id）
- 看完會懂：每次用（父目錄, 名字）查一次，查到的 dentry 就是下一次的父目錄。所以鍵不必是整條路徑。
- 位置：第 1 節，現在 `ht` 的位置。舊圖把 dentry 串成一列，看不出「結果變成下一個鍵」。
- 內容草稿：`ht`。三列：根目錄＋a → dentry a；dentry a＋b → dentry b；dentry b＋c → dentry c。虛線從結果指回下一列的父目錄。
- 要讀的原始碼：`fs/dcache.c` 的 `__d_lookup()`、`d_hash()`；`fs/namei.c` 的 `walk_component()`、`step_into()`。

#### 圖 2：hot（tree，新增）
- 看完會懂：ref-walk 時每顆 CPU 都寫同樣幾個目錄；RCU-walk 時共用的目錄只讀，各自只寫自己的終點。
- 位置：第 3 節，「這叫 RCU-walk」那一段之後、`t2` 之前。
- 內容草稿：`hot`。左右各一棵 `/ → usr → lib → f0–f3`。左邊三層「4 顆 CPU 都寫」，右邊「4 顆 CPU 只讀」。
- 圖後一句：寫的是 `d_lockref`（鎖和計數）。終點那次寫入是 `complete_walk()` 叫 `try_to_unlazy()` 做的，對應實驗 warm 段最後一行。
- 圖後再加一句引用：讀到一半被改會怎樣，看 Ch5 第 5 回 `ov` 的 seqcount 圖。
- 要讀的原始碼：`fs/namei.c` 的 `set_root()`、`step_into_slowpath()`（`dput()` 上一層）、`complete_walk()`、`try_to_unlazy()`；`fs/dcache.c` 的 `__d_lookup()`、`__d_lookup_rcu()`。

#### 圖 3：fb（tree，取代 fb，沿用 id）
- 看完會懂：換軌成功就從目前位置接著走；失敗才從頭重走。
- 位置：第 4 節，現在 `fb` 的位置。舊圖是函式分支，看不到路徑走到哪裡。
- 內容草稿：`fb`。三列路徑 `/ mnt a b c`：走到 a 沒中；成功時只剩 a、b、c 用 ref-walk；失敗時五個全部重走。
- 圖後一句：「先拿 reference，再比序號」的理由和 Ch12 第 2 回 `door` 相同。
- 要讀的原始碼：`fs/namei.c` 的 `lookup_fast()`、`try_to_unlazy()`、`__legitimize_path()`、`do_file_open()`。

#### 圖 4：par（timeline，取代 slow）
- 看完會懂：第一個查的人先佔位再去讀磁碟；後到的人看到佔位就睡，最後用同一個 dentry。
- 位置：第 5 節，現在 `slow` 的位置。舊圖是呼叫鏈，和上面兩段程式碼重複，看不到兩個 task。
- 內容草稿：`par`。三列「先來的」「後到的」「dentry」。
- 圖後一句：兩個 task 都持有目錄 `i_rwsem` 的共享模式，所以可以同時在裡面。
- 要讀的原始碼：`fs/namei.c` 的 `lookup_slow()`、`__lookup_slow()`；`fs/dcache.c` 的 `__d_alloc_parallel()`、`__d_lookup_unhash_wake()`。

#### 不改的舊圖
- neg：兩種狀態只差一個欄位，已經最短。
- t2：兩種走法的屬性對照。`hot` 只畫其中「寫共享資料」那一列。

### 第 3 回 從 openat 到 page cache
- 最難懂的一點：頁已經在快取裡，內容卻還沒到，大家怎麼等、怎麼知道到了。

#### 圖 1：ra（tree，取代 ra，沿用 id）
- 看完會懂：程式讀 256 次，磁碟只收到 4 個越來越大的資料請求。
- 位置：第 3 節，現在 `ra` 的位置。舊圖寬度不按比例，手機要捲。
- 內容草稿：`ra`。四條階梯狀的長條，按比例。大小是實測。「讀到第 0、1、4、20 頁時送出」由公式推得：4 頁 → 16 頁 → 64 頁，結尾 84 往下對齊到 80，變成 60 頁 → 240 頁，碰到檔尾剩 176 頁。
- 圖後一句：記號怎麼觸發下一批，看 Ch13 第 1 回 `win`。
- 要讀的原始碼：`mm/readahead.c` 的 `page_cache_sync_ra()`、`page_cache_async_ra()`、`get_init_ra_size()`、`get_next_ra_size()`、`page_cache_ra_order()`。

#### 圖 2：blk（tree，新增）
- 看完會懂：檔案裡相鄰的頁，磁碟上隔開了，就要拆成兩個 bio。
- 位置：第 4 節，`ext4_mpage_readpages()` 程式碼之後、「四件事寫在 bio 裡」之前。
- 內容草稿：`blk`。5 頁 → bio 1（2050 起 24 個）、bio 2（6402 起 16 個）→ 磁碟上兩段。號碼是例子。
- 圖後一句：實驗的檔案在磁碟上整段連續，那 4 個 bio 是 4 輪預讀，不是磁碟斷開。依據：`output-b1.txt` 的 2050 + 32、2082 + 128、2210 + 480、2690 + 1408 首尾相接。
- 要讀的原始碼：`fs/ext4/readpage.c` 的 `ext4_mpage_readpages()`；`fs/ext4/inode.c` 的 `ext4_map_blocks()`。

#### 圖 3：wait（anim，取代 done）
- 看完會懂：頁上的鎖就是「內容還沒到」。後到的讀者不會再送一次讀取，只要等同一個鎖；完成者解鎖，全部醒來。
- 位置：第 5 節，現在 `done` 的位置。舊圖只有一個讀者，看不到狀態變化和「醒來要重查」。
- 步驟草稿（完整資料在 `14-figs.js` 的 `wait`）：
  1. A 要第 0 頁，快取沒有（`filemap_get_pages()`）。
  2. A 配一頁，鎖住，放進快取，送出讀取（`page_cache_ra_order()`、`filemap_add_folio()`）。
  3. A 再查，找到但內容沒到，拿不到鎖，睡著（`filemap_update_page()`、`folio_put_wait_locked()`）。
  4. B 也要這一頁，不再送讀取，一起睡（同上）。
  5. 磁碟讀完，中斷（`__read_end_io()`）。
  6. 一次原子操作標成可用並解鎖（`folio_end_read()`、`folio_xor_flags_has_waiters()`）。
  7. 叫醒所有等的人（`folio_wake_bit()`）。
  8. 兩人重查快取，命中（`AOP_TRUNCATED_PAGE` → `filemap_get_pages()` 的 `retry`）。
- 圖後一句：讀取失敗時只解鎖、不標可用，讀者醒來會看到內容不可用。

#### 圖 4：inv（timeline，取代 lk）
- 看完會懂：丟快取和釋放區塊之間若能插進一次載入，舊內容會留在快取。所以兩步要包在獨占鎖裡。
- 位置：第 6 節，現在 `lk` 的位置。舊表只列誰拿什麼模式，沒說少了它會出什麼事。
- 內容草稿：`inv`。上下兩組，「沒有鎖」和「有鎖」。
- 圖後一句：共享的一方是 read、缺頁、預讀；獨占的一方是 truncate 和打洞（把舊表的內容寫成一句）。
- 要讀的原始碼：`mm/filemap.c` 的 `filemap_create_folio()`（註解就是這個競爭）、`filemap_update_page()`；`mm/readahead.c` 的 `page_cache_ra_order()`；`fs/ext4/extents.c` 的 `ext4_fallocate()`；`fs/ext4/inode.c` 的 `ext4_punch_hole()`。

#### 不改的舊圖
- oc：開檔的呼叫順序，最後一格就是重點。
- pc：命中和沒命中的兩條路，`wait` 接著演沒命中那條。
- b：一個 bio 的實際欄位值。

### 第 4 回 bio：一段 I/O 的描述
- 最難懂的一點：一個 bio 被切開又分頭完成，上層怎麼只收到一次通知。

#### 圖 1：rec（tree，新增）
- 看完會懂：下一層的 bio 先記進清單就返回，由外層迴圈再送，所以疊幾層 stack 都一樣深。
- 位置：第 2 節，`__submit_bio_noacct_mq()` 程式碼之後、「沒有自己 submit_bio 的裝置」之前。
- 內容草稿：`rec`。左邊四格一路往下長；右邊固定三格，加一個清單。
- 要讀的原始碼：`block/blk-core.c` 的 `submit_bio_noacct_nocheck()`、`__submit_bio_noacct()`、`__submit_bio_noacct_mq()`。虛擬裝置走 `__submit_bio_noacct()`。

#### 圖 2：sp（tree，取代 sp，沿用 id）
- 看完會懂：切割不搬資料，也不複製片段清單，只是兩個 bio 各有自己的游標。
- 位置：第 3 節，現在 `sp` 的位置。舊圖只畫 sector 分兩半，沒畫共用的片段清單。
- 內容草稿：`sp`。上面 8 格片段；下面「切之前」一條，「切之後」兩條，和上面的格子對齊。
- 要讀的原始碼：`block/bio.c` 的 `bio_split()`、`bio_alloc_clone()`、`__bio_clone()`（`bi_io_vec` 直接指向同一份）；`block/blk-merge.c` 的 `bio_submit_split_bioset()`。

#### 圖 3：plug（anim，取代 q）
- 看完會懂：bio 先留在自己手上，相鄰的接到同一個請求後面，最後磁碟只收到一個。
- 位置：第 4 節，現在 `q` 的位置。舊圖是五個格子，看不出它們會變成一個。
- 步驟草稿（完整資料在 `14-figs.js` 的 `plug`）：
  1. 掛上 plug，第一個 bio 來了（`blk_start_plug()`）。
  2. 沒得接，做成請求留在 plug（`blk_mq_submit_bio()`、`blk_add_rq_to_plug()`）。
  3. 第二個 bio 正好接在尾端（`blk_mq_attempt_bio_merge()` → `blk_attempt_plug_merge()`）。
  4. 請求變長，沒有新請求（`bio_attempt_back_merge()`）。
  5. 其餘 30 個接上去。
  6. plug 清空，磁碟收到一個請求（`blk_finish_plug()` → `blk_mq_flush_plug_list()`）。
- 圖後一句：如果送出者中途要睡，排程器會替它清空，見下一節。

#### 圖 4：end（timeline，取代 end，沿用 id）
- 看完會懂：哪一半先完成都沒關係，計數歸零的那一次才通知上層。
- 位置：第 6 節，現在 `end` 的位置。舊圖沒有順序，看不出「提早完成的那一半」發生什麼。
- 內容草稿：`end`。上下兩組，計數都是 2 → 1 → 0。
- 要讀的原始碼：`block/bio.c` 的 `bio_chain()`、`bio_endio()`、`bio_remaining_done()`、`__bio_chain_endio()`；`include/linux/bio.h` 的 `bio_inc_remaining()`。

#### 不改的舊圖
- bio：磁碟連續、記憶體分散，一眼看得出形狀。手機要捲，但只有三列。
- fl：三個清空時機匯到同一個函式，關係簡單。

### 第 5 回 blk-mq：多佇列的送出與完成
- 最難懂的一點：tag 同時管「還有沒有位置」和「這是哪個請求」。

#### 圖 1：map（tree，取代 map，沿用 id）
- 看完會懂：軟體佇列數跟著 CPU，硬體佇列數看裝置；裝置只有一條時，四顆 CPU 匯到同一條。
- 位置：第 1 節，現在表格 `map` 的位置。舊表格其實在描述形狀。
- 內容草稿：`map`。上組四對一，下組一對一。
- 圖後一句：四對一時，鎖能不能分開要看有沒有 scheduler（接原來的下一段）。
- 要讀的原始碼：`block/blk-mq.c` 的 `blk_mq_map_swqueue()`；`block/blk-mq.h` 的 `struct blk_mq_ctx`。

#### 圖 2：tag（anim，新增）
- 看完會懂：領到號碼才能送，領不到就等；磁碟只回報號碼，用號碼就查到是哪個請求，歸還後別人才能領。
- 位置：第 2 節，`__blk_mq_free_request()` 程式碼之後、「有兩種 tag」之前。
- 步驟草稿（完整資料在 `14-figs.js` 的 `tag`）：
  1. 四個號碼只剩 3 號。
  2. D 領到 3 號（`blk_mq_get_tag()`）。
  3. 記下「3 號是 D」，交給磁碟（`blk_mq_start_request()` 寫 `tags->rqs[]`，由 driver 呼叫）。
  4. E 領不到，睡著（`blk_mq_get_tag()` 的 `io_schedule()`）。
  5. 磁碟回報 2 號，查到 C（`blk_mq_tag_to_rq()`）。
  6. C 收尾，2 號歸還，叫醒 E（`__blk_mq_free_request()`、`blk_mq_put_tag()`、`sbitmap_queue_clear()`）。
  7. E 再領，拿到 2 號（`blk_mq_get_tag()` 的迴圈）。
- 圖後一句：virtio 是例外，它從 virtqueue 直接拿回請求的指標（`virtblk_done()`），tag 仍然用來限制數量。

#### 圖 3：bat（timeline，新增）
- 看完會懂：寫過期不會插隊；讀連選兩批後，寫才輪到。
- 位置：第 3 節，`__dd_dispatch_request()` 程式碼之後、`dl` 之前。
- 內容草稿：`bat`。順序是讀、讀、寫、讀、讀、寫，「寫過期」落在第一批讀的中間。
- 要讀的原始碼：`block/mq-deadline.c` 的 `__dd_dispatch_request()`、`deadline_check_fifo()`。

#### 圖 4：stop（timeline，新增）
- 看完會懂：重啟如果插在「發現環滿」和「停佇列」中間，佇列會停住沒人啟動；同一把鎖讓重啟一定在停之後。
- 位置：第 4 節，「blk_mq_start_request() 啟動逾時計時」那一段之後、`ct` 之前。
- 內容草稿：`stop`。上下兩組，「沒有同一把鎖」和「兩邊拿同一把鎖」。
- 要讀的原始碼：`drivers/block/virtio_blk.c` 的 `virtio_queue_rq()`、`virtblk_done()`。

#### 不改的舊圖
- sched：有沒有 scheduler 的逐項比較。
- tags：兩種號碼的對照，`tag` 只演硬體那一種。
- dl：參數查值表。
- ct：寫 driver 時查的規則表。
- cc：完成路徑的呼叫鏈，和程式碼相連。
- 不加「完成回到哪顆 CPU」的圖：三種結果用一句話就清楚，而且這一段沒有實測。

### 跨章分工（新增的主題）
- file／dentry／inode 誰共用誰：Ch14 第 1 回 `share`。刪名字後內容還在：第 1 回 `life`。
- 共用目錄的計數誰在寫：第 2 回 `hot`。同名查找只做一次：第 2 回 `par`。
- 等一頁的內容：第 3 回 `wait`。丟快取和釋放區塊的競爭：第 3 回 `inv`。
- plug 合併：第 4 回 `plug`。切割共用片段清單：第 4 回 `sp`。
- tag：第 5 回 `tag`。停佇列和重啟：第 5 回 `stop`（Ch24 的 virtio 可引用）。

### 正文修正（主 agent 決定）
用詞：
- `ch01-four-objects.js:97`「回 3 會走到這裡」→「第 3 回會走到這裡」。
- `ch03-open-read.js:8`「回 1 看到」→「第 1 回看到」。
- `ch03-open-read.js:58`「回 4 再看」→「第 4 回再看」。
- `ch05-blk-mq.js:90`「接回回 3 的」→「接回第 3 回的」。
- `codeviz/14-vfs-block/gen-overview.js:6`「回 3 到回 5」→「第 3 回到第 5 回」（改後要重建）。
- `ch03-open-read.js:30`（介紹 page cache 的那一段）加一句回指：「page cache 怎麼找頁、怎麼預讀，Ch13 第 1 回講過。」

內容：
- P2 `ch03-open-read.js:72`「所以檔案的資料 bio 會在區塊邊界斷開」：這是緩衝讀取的段落，但實驗的緩衝讀取沒有斷。`apps/ch14-lab/output-b1.txt` 是 `RA 2050 + 32`，跨過第 12 個區塊（2050 + 24）。只有 direct 讀的第一個 bio 停在 `2050 + 24`。建議改成：「direct 讀的 trace 裡，第一個 bio 停在第 12 個區塊（`2050 + 24`）；緩衝讀取沒有斷開。」
- P2 `ch03-open-read.js:50`「之後每次視窗加倍（或乘 4），直到上限」：同頁的數字 64 → 240 對不上。`page_cache_async_ra()` 會把結尾往下對齊（`round_down(end, align)`）。建議改成：「之後每次大約乘 4 或加倍，結尾會往下對齊，上限是 `ra_pages`。」
- P2 `ch05-blk-mq.js:89`「同一顆 CPU，或共享快取且算力相同時，就地處理」：`blk_mq_complete_request_remote()` 在不需要 IPI 時，若 `nr_hw_queues == 1` 會改走 softirq。本章單佇列的實驗正是這種。建議改成：「……時不送 IPI：多佇列就地處理，單佇列改到 softirq。」

### 主 agent 定案（2026-12-25）
- 做 17 張：第 1 回 share、life；第 2 回 ht、hot、fb、par；第 3 回 ra、wait（動畫）、inv；第 4 回 rec、sp、plug（動畫）、end；第 5 回 map、tag（動畫）、bat、stop。
- 不做 `blk`：本章實驗的檔案在磁碟上連續，沒有斷開的實例，圖反而要再加一句「實驗不是這樣」。
- `tag` 的程式碼節錄混了「領」和「還」兩個函式：還的那幾行要加註「// 歸還的人」，讓人照字面讀不會讀反。`wait`、`plug` 若也混了多個函式，同樣處理。
- legend 用「灰色」不用「虛線」指灰色格子。
- 正文修正全部採用（用詞、`ch03:72`、`ch03:50`、`ch05:89`），由該回製作者改；`gen-overview.js:6` 由 codeviz 檢查者改。

#### 補圖結果（2026-12-25）
- 完成 17 張：share、life、ht、hot、fb、par、ra、wait（動畫）、inv（取代表格 lk）、rec、sp、plug（動畫）、end、map（取代表格）、tag（動畫）、bat、stop。`blk` 不做：實驗檔案在磁碟上是連續的。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：預讀視窗大小、bio 斷開的位置、讀取出錯會自己再讀一次、完成時不送 IPI 的條件。第 4 回的 sector 號碼統一用單佇列的 `output-b1.txt`。
- 未驗證：`hot`、`par` 的多核競爭；`life` 沒有實測；`ra` 的送出時機由公式推得；`inv`、`stop`、`bat` 依原始碼；98310 + 2 沒有和相鄰的請求合併，原因未確認。
