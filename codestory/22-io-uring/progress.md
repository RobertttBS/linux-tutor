# Ch22 進度

- 完成：第 1～6 回、index、series.json、apps/ch22-lab、codeviz/22-io-uring（intro、overview、detail）。
- 審查意見（P1 三項、P2）已修。
- 量測：apps/ch22-lab/run.sh 的各項目；verify/ch22-{rings,miss,defer,overflow,sqpoll}-b3。
- 未確認：uring_cmd（未跑）、zcrx（需網卡 header split）、效能、overflow 配置失敗的丟棄路徑。
- 剩下：審查。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch22-*`、`apps/ch22-lab/uring.c`、`codeviz/22-io-uring/` 的產生器，以及 `io_uring/` 相關原始碼。
codeviz 已逐步演過，這裡不重做：`detail.html` 演同一個 READ 的命中與未命中（到寫 CQE），`overview.html` 演一個請求全程和 ring 的 head、tail。
17 張草稿在主 agent 暫存目錄的 `plan/22-figs.js`，全部通過 `validate()` 和程式碼行比對（`node plan/22-check.js`）。每張都看過寬 390 淺色和寬 358 深色（`plan/22-shots/`）。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory`、`queue` 在手機上要左右捲，這是多張圖被取代的共同理由。
ref：全章沒有 `r()`、`refs:`、`data-state`，**沒有任何 ref 要改**。
行號是各 `chNN-*.js` 補圖前的行號。

引用不重畫：
- 內容先寫、tail 後寫：Ch10 第 1 回 `pub`。加在第 1 回第 3 節講 release、acquire 的那段後面。
- 先宣告、再檢查：Ch7 第 2 回 `miss`。加在第 3 回 :50「掛上後再 trylock」後面。
- 兩邊各寫一個再讀另一個：Ch9 第 2 回 `sb`。加在第 5 回 :36。

### 第 1 回 共用的圈
- 最難懂的一點：兩邊沒有鎖。靠的是每個 index 只有一個人寫；index 一直加，取格子時才 mask。
- 不加動畫：一個請求走一圈的過程，`overview.html` 已演過。

#### 圖 1：mem（tree，取代 memory `mem`）
- 看完會懂：核心配兩塊記憶體，應用程式和核心看的是同一份。
- 位置：第 2 節，舊 `mem` 的位置（:35）。
- 內容草稿：左 mmap、中間記憶體、右核心指標。第 1 塊是表頭（位移 0）、CQE 16 格（位移 64，每格 16）、索引 8 格（位移 320，每格 4）；第 2 塊是 SQE 8 格（每格 64）。
- 圖後一句，保留舊圖的資訊：兩次 mmap 的偏移是 0 和 `IORING_OFF_SQES`。
- 要讀的原始碼：`io_allocate_scq_urings()`、`rings_size()`。

#### 圖 2：wrap（tree，新增）
- 看完會懂：head 和 tail 都對到第 0 格時，相減是 8 就全滿，是 0 就全空。所以 index 不能先 mask 再存。
- 位置：第 3 節，`struct io_rings` 程式碼（:52）之後、`own` 表之前。
- 內容草稿：上排 head 0、tail 8；下排 head 8、tail 8。
- 要讀的原始碼：`__io_sqring_entries()`、`io_get_sqe()`。

#### 圖 3：q（tree，取代 queue `q`）
- 看完會懂：索引圈決定提交順序，SQE 陣列照填的人方便。還在填的格子不擋路。
- 位置：第 4 節，舊 `q` 的位置（:75）。
- 內容草稿：索引圈放 2、0，各指向 SQE 第 2、第 0 格；第 1 格還在填。
- 要讀的原始碼：`io_get_sqe()`。

#### 不改的舊圖
- old、own、bug：查值表。

### 第 2 回 提交
- 最難懂的一點：請求在 enter 裡就做完了，結果卻整批才公開。

#### 圖 1：enter（tree，取代 flow `enter`）
- 看完會懂：交得不夠數，enter 就不等，直接回傳已交的數量。
- 位置：第 1 節，舊 `enter` 的位置（:21）。
- 內容草稿：左邊 8 個都交，等 8 個，回傳 8。右邊第 6 格有錯就停，回傳 6，不等；第 7、8 格還在 SQ。
- 注意：有錯的那格也算交了，因為 `io_submit_sqes()` 先 `left--` 才 break。前提是沒有 SQPOLL、沒有 SUBMIT_ALL。
- 要讀的原始碼：`io_uring_enter`、`io_submit_sqes()`。

#### 圖 2：fetch（timeline，新增）
- 看完會懂：共享記憶體隨時會被改，所以核心抄一次，之後只檢查和使用副本。
- 位置：第 2 節，`io_init_req()` 程式碼（:38–40）之後。
- 內容草稿：上半「假設」每次重讀，檢查時是 22，使用時是 200。下半是實際，抄一次。
- 要讀的原始碼：`io_init_req()`。

#### 圖 3：batch（anim，取代 memory `batch`）
- 看完會懂：做完、寫進格子、公開是三件事，最後只推一次 tail。
- 位置：第 5 節，舊 `batch` 的位置（:84）。
- 步驟草稿：
  1. SQ 有 A、B、C，核心還沒開始。
  2. A 當場做完，先串在核心裡。`io_req_complete_defer()`
  3. B、C 也一樣，應用程式還看不到。`io_req_complete_defer()`
  4. 整批交完，三個結果寫進 CQ 格子，tail 沒動。`__io_submit_flush_completions()`
  5. 推 cq.tail，三個一起公開；串著的請求收回。`io_commit_cqring()`
  6. 推 sq.head，SQ 格子可以重用。`io_commit_sqring()`
- 圖後一句：保留舊圖量到的 8 個 NOP 數字。

#### 不改的舊圖
- def：查值表。第 4 節不加圖，`detail.html` 已演過。

### 第 3 回 做不完的請求
- 最難懂的一點：做不完時是誰在等，核心怎麼選路。

#### 圖 1：pick（tree，取代 chain `three`）
- 看完會懂：有人能通知，就不佔 thread；都沒有，才交給 worker。
- 位置：第 1 節，舊 `three` 的位置（:19）。
- 內容草稿：先做一次 → buffered 讀要等磁碟就掛在那一頁 → 檔案能 poll 就掛 poll → 都不行交 io-wq。
- 圖後一句：補回舊圖的函式真名。圖例說明沒畫直接 I/O。
- 要讀的原始碼：`io_queue_async()`、`io_rw_should_retry()`、`io_arm_poll_handler()`。

#### 圖 2：own（anim，新增）
- 看完會懂：喚醒和取消同時到，把計數從 0 加上去的人才能動請求，另一個只留記號。
- 位置：第 2 節，:38 之後。
- 步驟草稿：
  1. 請求掛著等，計數 0。
  2. 喚醒把計數 0 加到 1，拿到請求。`io_poll_get_ownership()`
  3. 排進提交者的待辦。`__io_poll_execute()`
  4. 取消來了，先留記號。`io_poll_mark_cancelled()`
  5. 取消把計數加到 2，沒拿到，離開。`io_poll_get_ownership()`
  6. 待辦執行，看到記號。`io_poll_check_events()`
  7. 只寫一個 `-ECANCELED`。`io_poll_check_events()`
- 圖後一句：取消請求自己的 `res` 是 0。
- 要讀的原始碼：`io_uring/poll.c`，另加 `io_poll_wake()`、`io_poll_cancel_req()`。

#### 圖 3：lane（timeline，新增）
- 看完會懂：同一個檔案的寫入一次只跑一筆，另一個 worker 才有空做別的檔案。
- 位置：第 4 節，講 hash 的那段（:78）之後。
- 內容草稿：上半「假設」不排隊，worker 2 睡著等 A 的鎖。下半是實際。
- 要讀的原始碼：`io_prep_async_work()`、`io_wq_hash_work()`、`io_get_next_work()`。

#### 不改的舊圖
- miss：GDB 量到的呼叫順序，逐步在 `detail.html`。
- acct：查值表。

### 第 4 回 完成
- 最難懂的一點：誰、什麼時候把結果寫進 CQ；CQ 滿了怎麼保住順序。

#### 圖 1：lazy（timeline，新增）
- 看完會懂：應用程式要等 3 個，DEFER_TASKRUN 只在第 3 個到時叫醒它一次。
- 位置：第 2 節，:34 之後、`mode` 表之前。
- 內容草稿：上半預設模式醒三次；下半「還缺」3、2、1、0，到 0 才叫醒。
- 圖後一句：不允許延後的工作（沒帶 lazy 旗標）會立即叫醒。
- 要讀的原始碼：`io_req_local_work_add()`、`io_cq_wait_arm()`、`io_cqring_wait()`。

#### 圖 2：ovf（anim，取代 memory `ovf`）
- 看完會懂：CQ 有空格了，後來的結果也不能插隊，要等前面排隊的先補進去。
- 位置：第 4 節，舊 `ovf` 的位置（:70）。
- 步驟草稿：
  1. CQ 四格都還沒收。
  2. 第 5 個做完，排進核心清單，舉旗標。`io_cqring_add_overflow()`
  3. 應用程式收走 1、2，沒有進核心。
  4. 第 6 個做完，有空格也排在 5 後面。`io_cqe_cache_refill()`
  5. 帶 GETEVENTS 進核心，5、6 依序補進去。`__io_cqring_overflow_flush()`
  6. 清單空了，旗標放下。`__io_cqring_overflow_flush()`
- 圖後一句，保留舊圖實測：CQ 8 格、交 20 個，先看到 1–8，收完補 9–16，最後 17–20。

#### 圖 3：free（timeline，新增）
- 看完會懂：取消回 `-ENOENT` 時讀取可能還在跑，要等讀取自己的 CQE 才能釋放緩衝區。
- 位置：第 5 節，:89 之後、`paths` 表之前。
- 內容草稿：上半「假設」提早釋放，資料寫進別人的緩衝區。下半等到 CQE 才釋放。
- 依據：`run.sh cancel` 的現有輸出，取消是 -2，讀取之後是 4096。
- 要讀的原始碼：`io_try_cancel()`。

#### 不改的舊圖
- mode、cres、paths：查值表。

### 第 5 回 省成本
- 最難懂的一點：SQ thread 睡著後，只寫 tail 沒有人看到；multishot 什麼時候結束。

#### 圖 1：idle（timeline，新增）
- 看完會懂：thread 醒著時寫 tail 就夠；睡著時要看旗標，再用 enter 叫醒。
- 位置：第 2 節，:36 之前（`dekker` 表之前）。
- 內容草稿：三次動作。醒著寫 tail，有做；睡著寫 tail，一直沒有；enter，醒來做。
- 要讀的原始碼：`io_sq_thread()`。

#### 圖 2：lnk（tree，取代 table `lnk`）
- 看完會懂：短讀也算失敗，IO_LINK 後面整串取消，HARDLINK 照做。
- 位置：第 4 節，舊 `lnk` 的位置（:64）。
- 圖後一句，保留舊 caption：結果不等於要求的長度就標記失敗。
- 要讀的原始碼：`__io_complete_rw_common()`、`io_disarm_next()`。

#### 圖 3：br（anim，取代 queue `br`）
- 看完會懂：交一次可以收很多次，訊息到了才挑緩衝區；用完就結束，要補緩衝區再交。
- 位置：第 5 節，舊 `br` 的位置（:84）。
- 步驟草稿：
  1. 交一個 recv，放兩個空緩衝區。
  2. 第 1 則到，挑 0 號。`io_ring_buffer_select()`
  3. head 前進，寫 CQE「還有」。`io_kbuf_commit()`
  4. 第 2 則用 1 號。`io_kbuf_commit()`
  5. 想再收，head 追上 tail。`io_ring_buffer_select()`
  6. 以 `-ENOBUFS` 結束，沒有「還有」。`io_recv_finish()`
  7. 應用程式放回緩衝區，tail 變 4。
  8. 重新交 recv。
- 圖後一句：量測用 4 個緩衝區，第 4 次送出時同時多一個 -105。
- 要讀的原始碼：上面三個函式，加 `io_recv()`。

#### 不改的舊圖
- dekker、diag：查值表。登記資源和 IOPOLL 不加圖。

### 第 6 回 邊界
- 最難懂的一點：seccomp 看不到 SQE；zero-copy 的請求做完，不等於緩衝區可以改。
- 不加動畫：兩件事都用一張靜態圖就能看完。

#### 圖 1：gate（tree，新增）
- 看完會懂：seccomp 只看到 enter，要擋 OPENAT 得用 io_uring 自己的限制。
- 位置：第 2 節，:34 之後。
- 內容草稿：openat() 被擋，EPERM。enter() 放行，到 io_uring 的限制才看到 OPENAT：設了回 EACCES，沒設就拿到 fd。
- 要讀的原始碼：`io_init_req()`、`io_check_restriction()`。

#### 圖 2：zc（timeline，取代 table `zc`）
- 看完會懂：第 1 個 CQE 時封包還指著緩衝區；引用數到 0、第 2 個 CQE 來了才能重用。
- 位置：第 4 節，舊 `zc` 的位置（:63）。
- 內容草稿：引用數 3、2、1、0，假設切成兩個封包。
- 圖後一句，保留舊表的 res：第 1 個是位元組數，第 2 個是 0 或 `IORING_NOTIF_USAGE_ZC_COPIED`。
- 要讀的原始碼：`io_send_zc_prep()`、`io_link_skb()`、`io_notif_flush()`、`io_tx_ubuf_complete()`。

#### 選做：ctx（table，新增，沒有草稿）
- 位置：第 5 節開頭的 problem 之後。
- 內容：issue 的三種執行環境。提交時：提交者（SQPOLL 時是 `iou-sqp`），持 uring_lock，不能睡。task_work：提交者，持 uring_lock，不能睡。io-wq：`iou-wrk`，沒持鎖，可以睡。
- 例外：可 poll 的檔案加 `IOSQE_ASYNC` 時，io-wq 會先不睡地試。
- 要讀的原始碼：`io_queue_sqe()`、`io_req_task_submit()`、`io_wq_submit_work()`。

#### 不改的舊圖
- dis、sc、add、inv：查值表。sc 留作 `gate` 的實測。

### 正文修正
- P2 `ch04-complete.js:50`：「這是 Ch9 的『先掛號，再看條件』」。Ch9 沒有這句。改成「這是 Ch7 第 2 回的『先宣告，再檢查』，屏障見 Ch9 第 2 回」。依據：`codestory/07-multicore/ch02-wakeup-protocol.js` 的 `miss`、`codestory/09-synchronization/ch02-barriers.js` 的 `sb`。
- P2 `ch06-boundary.js:66`：「沒有 F_MORE 就不會有 F_NOTIF，例如 prep 就被拒絕的請求」。規則對，例子不精確。`io_send_zc_prep()` 配好通知後才失敗的，`io_sendrecv_fail()` 仍加 F_MORE，cleanup 時會送通知。例子改成「配通知之前就被拒絕的請求」。
- 用詞：「搶占」「死鎖」「對映」0 處；沒有用「回 N」指別回的地方。

### 主 agent 定案（2026-12-25）
- 做 17 張：第 1 回 mem、wrap、q；第 2 回 enter、fetch、batch（動畫）；第 3 回 pick、own（動畫）、lane；第 4 回 lazy、ovf（動畫）、free；第 5 回 idle、lnk、br（動畫）；第 6 回 gate、zc。選做的 `ctx` 表不做：第 2、3 回正文已分別講過三種環境。
- 第 1 回 `wrap` 和 Ch20 第 4 回 `idx` 都講「相減分滿和空」。保留 `wrap`（這裡的重點是不能先 mask 再存），圖後加一句引用 Ch20 第 4 回。
- 正文修正兩處採用，由該回製作者改。

### 補圖結果（2026-12-25）
- 17 張圖：動畫 batch、own、ovf、br；其餘是靜態圖。取代 `mem`、`q`、`enter`、`batch`、`three`、`ovf`、`lnk`、`br`、`zc`。沒有刪掉新圖。
- 事實審查：新圖 0 個 P1；舊表 `paths`、`cres` 有 1 個 P1 已修（取消 futex、waitid 成功時 `res` 是 1，不是 0）；5 個 P2 已處理。
- 新手審查：0 個 P1，7 個 P2；沒改的是 `br` 第 5 步把第 2 則訊息合成一步（前三步已拆開演過，受 8 步上限）。
- 和計畫不同：`pick` 先問能不能 poll、再問 buffered 讀；fsync 直接交 io-wq，不會先試。
- 未驗證：futex、waitid 取消回 1、`own` 的競爭、`enter` 回 6、`lazy` 醒三次、`zc` 引用數 3→0，都是讀碼結論。
- 未驗證（2026-12-25 加）：第 5 回 §5.5，TCP 的 multishot recv 用完最後一個緩衝區時不會馬上回 `-ENOBUFS`，讀碼結論。
