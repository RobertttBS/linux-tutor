# Ch19 TCP/IP 與 socket：進度

## 完成
- 回1 socket 與查找、回2 socket lock、回3 收包、回4 送出、回5 擁塞控制、回6 記憶體壓力。
- codeviz/19-tcp-socket：intro、overview、backlog（細節頁）。
- apps/ch19-lab、verify/ch19-{lookup,lock,rxtx,cc,mem}-b3。

## 實測
- `build.js codestory/19-tcp-socket`：check 6 pages 0 fail 0 warn。
- `build.js codeviz/19-tcp-socket`：ok。
- `verify/run.sh ch19-*`：5 個 ok。
- `apps/ch19-lab/lab.sh`：跑過 3 次。

## 未確認
- BPF 版擁塞控制沒有實際載入（VM 沒有 clang）。查法：回5 第 6 節。
- 子 cgroup 的 socket 記帳沒有實測。查法：回6 第 5 節。
- 小 tcp_mem 時 mem 超過上限，超出部分來自哪條路徑。查法：回6 第 4 節。
- TCPBacklogDrop 沒有重現。

## 剩下
- 由主 agent 派審查。

## 注意
- verify/ch19-*.gdb 依賴 apps/ch19-lab/boot.py（自己開 QEMU），兩者要一起 commit。
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch19-*`、`codeviz/19-tcp-socket/` 的產生器。
`codeviz/19-tcp-socket/backlog.html` 已逐步演過「recv() 持有時新 segment 進 backlog、合併、延後 ACK」，`overview.html` 演過 write() 到 recv() 的主線。這裡不重做。
18 張草稿在主 agent 暫存目錄的 `plan/19-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（`plan/19-shots/`）。`hs`、`pred`、`two`、`seq`、`drain`、`tiers` 另看過寬 358 深色。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
每張圖前用一句 `.p()` 說要看什麼，圖後一句接結論。

引用不重畫：
- 加計數後再比一次：Ch12 第 2 回 `door`、Ch13 第 1 回 `again`。第 1 回第 50 行「拿到 reference 時它可能已經是別條連線」後面加引用。
- 整串摘下、放鎖處理、再看一次：Ch8 第 3 回 `take` 是同一個手法。第 2 回 `drain` 圖後加引用。
- 兩個門檻的遲滯：Ch13 第 3 回 `wm`。第 6 回第 56 行加引用。
- 停佇列後要再看一次條件：Ch14 第 5 回 `stop`。第 4 回第 68 行後加引用（`tcp_small_queue_check()` 設 `TSQ_THROTTLED` 後再比一次）。
- skb 的 clone 和 frags：Ch18。softirq：Ch8 第 3 回。hrtimer：Ch16 第 4 回。

### 第 1 回 一個 fd 和一個封包怎麼找到同一條連線
- 最難懂的一點：讀者沒拿鎖，腳下的節點可能被重用、掛到別的串列，怎麼知道自己走錯。

#### 圖 1：meet（tree，取代 layers）
- 看完會懂：從 fd 和從封包，兩條路走到同一個 `tcp_sock`；socket 層和協定層各有一張函式表。
- 位置：第 1 節，現在 `layers` 的位置。
- 內容草稿：上排 fd → file → `struct socket`。socket 用 `ops` 指向 `inet_stream_ops`，用 `sk` 指向 `tcp_sock`。`tcp_sock` 指向 `tcp_prot`。下排 封包 → ehash → `tcp_sock`。
- 舊圖右邊四層欄位的說明移到圖 2。舊 caption「一層包一層」也由圖 2 說明。
- 要改的 ref（第 10、11 行）：`f-file` → `meet-file_so`，`f-sk` → `meet-so_sk`，`f-ops` → `meet-so_ops`。
- 要讀的原始碼：`include/linux/net.h` 的 `struct socket`；`net/ipv4/af_inet.c` 的 `inet_sendmsg()`；`net/ipv4/tcp_ipv4.c` 的 `tcp_v4_rcv()`。

#### 圖 2：nest（tree，取代 nest，沿用 id）
- 看完會懂：四種型別的指標是同一個位址，通用程式只看開頭那一段。
- 位置：第 2 節，現在 `nest` 的位置。沒有 ref 指到它。
- 內容草稿：直的四格，左邊位移 0、776、1024、1408、2432；每格寫加了什麼欄位。
- 要讀的原始碼：`include/net/inet_sock.h`、`include/net/inet_connection_sock.h`、`include/linux/tcp.h` 各結構的第一個欄位。數字來自 `verify/ch19-lookup-b3.expected`。

#### 圖 3：nulls（anim，新增）
- 看完會懂：走訪時節點被重用、搬到別的串列，讀者會跟過去；尾端記的號碼不是出發的那個，就從頭查。
- 位置：第 3 節，第 50 行「重用記憶體的兩個風險……」那段之後、`look` 之前。
- 步驟草稿：
  1. 讀者在 3 號串列找 C，站在 B。`__inet_lookup_established()`
  2. 別顆 CPU 把 B 拿下，B 的 next 還在。
  3. 同一塊記憶體配給新連線 B′，掛到 7 號最前面，next 改指 D。`__sk_nulls_add_node_rcu()`
  4. 讀者照 next 走到 D，沒有察覺。
  5. 走到尾端，號碼是 7 不是 3。`get_nulls_value()`
  6. 回 `begin` 從頭查。
  7. 走到 C，找到。
- 要讀的原始碼：`net/ipv4/inet_hashtables.c` 的 `__inet_lookup_established()`、`inet_ehash_insert()`；`include/net/sock.h` 的 `__sk_nulls_add_node_rcu()`；`include/linux/rculist_nulls.h`。

#### 圖 4：hs（timeline，取代 hs，沿用 id）
- 看完會懂：對方每多證明一步，kernel 才多配一種物件；accept() 只是領走已經能用的連線。
- 位置：第 5 節，現在 `hs` 的位置（第 88 行之後）。沒有 ref 指到它。
- 內容草稿：三條直線是 SYN、ACK、accept()。`request_sock` 320 bytes 從 SYN 開始，在 ehash 到 ACK，之後當作 accept queue 的節點到 accept()。`tcp_sock` 2432 bytes 從 ACK 開始。socket、file 從 accept() 開始。
- `request_sock` 在 ACK 之後還在：`inet_csk_reqsk_queue_add()` 用 `req->sk = child` 把它串進 accept queue，`inet_csk_accept()` 才放掉。圖後用一句說明。
- 要讀的原始碼：`net/ipv4/inet_connection_sock.c` 的上列兩個函式、`inet_csk_complete_hashdance()`；`net/ipv4/tcp_minisocks.c` 的 `tcp_check_req()`。

#### 不改的舊圖
- look：查到候選之後的兩道檢查和結果，`nulls` 不演這兩道。
- order：查詢順序和鍵，查值表。

### 第 2 回 softirq 不能睡，使用者不能被打斷
- 最難懂的一點：「持有 socket」不是持有 spinlock；放鎖時處理欠帳，順序為什麼不會亂。

#### 圖 1：two（timeline，取代 two，沿用 id）
- 看完會懂：owned 可以拿很久而且能睡，slock 每次只拿一下。softirq 從來不等 owned，被持有就掛上 backlog 走人。
- 位置：第 1 節，現在 `two` 的位置。舊圖是 7 個方塊，看不出兩種鎖拿多久。
- 內容草稿：五列。thread 甲（owned）、slock、softirq、backlog、thread 乙（睡在 wq）。封包 1 在持有前到，直接處理；封包 2 在持有中到，進 backlog。
- 要改的 ref：第 13 行 `k-owned` → `two-own`、`k-slock` → `two-s2`、`k-wq` → `two-wq`；第 16 行 `k-owned` → `two-own`；第 20 行 `k-slock` → `two-s2`、`k-run` → `two-run`、`k-back` → `two-back`。
- 要讀的原始碼：`net/core/sock.c` 的 `lock_sock_nested()`、`__lock_sock()`、`release_sock()`；`net/ipv4/tcp_ipv4.c` 的 `tcp_v4_rcv()`。

#### 圖 2：drain（anim，取代 rel）
- 看完會懂：處理時放開 slock，新封包進得來但不能插隊；長度到最後才歸零，迴圈才一定會結束。
- 位置：第 3 節，現在 `rel` 的位置（第 53 行之後）。
- 和 `backlog.html` 的差別：那一頁沒有「處理期間又有封包到」，也沒有演長度為什麼不能先歸零。
- 步驟草稿：
  1. 要放手，backlog 有 1、2。`release_sock()` → `__release_sock()`
  2. 整串摘下，長度不變。
  3. 放開 slock。
  4. 封包 3 到，owned 還是 1，掛進 backlog。`tcp_add_backlog()`
  5. 處理完 1、2。`sk_backlog_rcv()`
  6. 拿回 slock 再看，還有 3，同樣處理。
  7. backlog 空了，長度歸零。
  8. 補做延後的工作後 owned = 0。`release_sock()`
- 要改的 ref（第 50 行）：`r-bl` → `drain-k1`，`r-own` → `drain-own`，`r-cb` 移除（focus 只留字串）。
- 圖後一句：補做延後的工作是 `tcp_release_cb()`，見下一節。
- 要讀的原始碼：`net/core/sock.c` 的 `__release_sock()`、`release_sock()`。

#### 不改的舊圖
- bl：只說尾端合併，一眼看完。
- def：五個 bit 的對照，查值表。

### 第 3 回 從 segment 到 read()
- 最難懂的一點：有好幾個洞時，補上一個會接回多少；ACK 和 SACK 各說了什麼。

#### 圖 1：pred（tree，取代 pred，沿用 id）
- 看完會懂：長度、旗標、視窗疊成一個 32 位元值，比一次就等於比三件事。先把它設成 0，就能關掉整條快速路徑。
- 位置：第 1 節，現在 `pred` 的位置。舊圖三個方塊看不出「一個值裝三件事」。
- 內容草稿：第一列是預先算好的值（長度、旗標、視窗在同一個外框，另外是序號、ACK 範圍）。下面三列：正常、多了 FIN、序號跳號。
- 要改的 ref（第 14、15 行）：`p-word` → `pred-wd`，`p-seq` → `pred-p3`，`p-ack` → `pred-p4`。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_rcv_established()`；`include/net/tcp.h` 的 `__tcp_fast_path_on()`、`tcp_fast_path_check()`；`TCP_HP_BITS`。

#### 圖 2：seq（tree，取代 seq，沿用 id）
- 看完會懂：app 讀到哪、ACK 到哪，是兩個各自前進的位置。
- 位置：第 2 節，現在 `seq` 的位置。沒有 ref 指到它。
- 取代理由：舊圖寫 receive queue「已 ACK」，和第 4 節的 delayed ACK 矛盾（見「正文修正」）。
- 內容草稿：上列 已讀走／receive queue／還可以收，下列 已經 ACK／還沒。標出 `copied_seq`、`rcv_wup`、`rcv_nxt`、`rcv_wup + rcv_wnd`。
- 圖後一句：`rcv_nxt - rcv_wup` 就是第 4 節用來決定要不要馬上 ACK 的量。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_queue_rcv()`、`__tcp_ack_snd_check()`；`include/net/tcp.h` 的 `tcp_receive_window()`。

#### 圖 3：ofo（anim，取代 ofo，沿用 id）
- 看完會懂：補上一個洞，只會接到下一個洞為止；ACK 說「連續收到哪」，SACK 說「後面還有哪些」。
- 位置：第 3 節，現在 `ofo` 的位置。舊圖只有一個洞，看不到迴圈在哪裡停。
- 步驟草稿：
  1. 1 到了，依序。`tcp_queue_rcv()`
  2. 3 先到，進亂序樹，SACK 3。`tcp_data_queue_ofo()`
  3. 4 接在 `ooo_last_skb` 後面，不用走樹。
  4. 6 先到，兩個洞。
  5. 2 補上，rcv_nxt 到 3。`tcp_data_queue()`
  6. 3、4 搬回去，rcv_nxt 到 5。`tcp_ofo_queue()`
  7. 6 接不上，停。
  8. ACK 到 5 之前，SACK 6。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_data_queue()`、`tcp_data_queue_ofo()`、`tcp_ofo_queue()`、`tcp_sack_new_ofo_skb()`、`tcp_sack_remove()`。

#### 不改的舊圖
- ack：四種情況的對照，查值表。
- rc：呼叫層次。

### 第 4 回 write() 之後，誰決定封包能不能走
- 最難懂的一點：「送出」「在途」「確認」各改變什麼，SACK 為什麼能多送卻不能釋放。

#### 圖 1：move（anim，新增）
- 看完會懂：上網路的是分身，本尊搬到重傳樹。SACK 只減少在途數，累積 ACK 才釋放本尊。
- 位置：第 2 節，第 32 行程式碼之後、`snd` 之前。
- 步驟草稿（cwnd = 3）：
  1. 四個封包都在寫入佇列。
  2. 送 1，本尊搬家。`__tcp_transmit_skb()`、`tcp_event_new_data_sent()`
  3. 送 2、3，在途等於 cwnd，停。`tcp_cwnd_test()`
  4. SACK 2，在途減 1，本尊留著。`tcp_packets_in_flight()`
  5. 有空位，送 4。
  6. 累積 ACK 到 3，釋放三個本尊。`tcp_clean_rtx_queue()`
- 圖後一句：在途數的公式在下一節。沒有演 lost 和 retrans 兩項。
- 要讀的原始碼：`net/ipv4/tcp_output.c`、`net/ipv4/tcp_input.c`、`include/net/tcp.h` 的上列函式。

#### 圖 2：gates（tree，取代 gates，沿用 id）
- 看完會懂：停在哪一關，就由哪一種事件叫它再試；沒有輪詢。
- 位置：第 3 節，現在 `gates` 的位置。舊圖四個方塊橫排，只有名稱。
- 內容草稿：左邊由上到下四關（還沒到時間、網路上太多、對端收不下、下層積太多），右邊是事件（計時器到期、ACK 進來、ACK 帶來更大的視窗、下層送完）。
- 要改的 ref（第 47 行）：`g-pace` → `gates-pace`，`g-cwnd` → `gates-cwnd`，`g-rwnd` → `gates-rwnd`。
- 圖後一句：對端視窗是 0、又沒有在途資料時，另由 PROBE0 計時器探測（第 5 節）。
- 要讀的原始碼：`net/ipv4/tcp_output.c` 的 `tcp_write_xmit()`、`tcp_pacing_check()`、`tcp_pace_kick()`、`tcp_wfree()`、`tcp_tsq_handler()`；`net/ipv4/tcp_input.c` 的 `tcp_data_snd_check()`。

#### 圖 3：tail（timeline，新增）
- 看完會懂：最後幾個封包掉了，沒有後續封包能逼出 SACK。先送一個探測，比等逾時早很多，cwnd 也不用縮到 1。
- 位置：第 5 節，`tmr` 表之後。
- 內容草稿：RTT 20 ms，送 1–4，3、4 掉了。有 TLP：62 ms 重送 4，82 ms 收到 SACK、重送 3，102 ms 補齊。沒有 TLP：240 ms 逾時。
- 計算依據：TLP 是 2 × RTT + 2 ms（`TCP_TIMEOUT_MIN_US`），從 20 ms 的 ACK 起算。RTO 是 RTT + 200 ms，同樣從 20 ms 起算。在途不是 1 個，所以不加 `tcp_rto_min_us()`。沒有考慮 jiffies 進位。
- 要讀的原始碼：`net/ipv4/tcp_output.c` 的 `tcp_schedule_loss_probe()`、`tcp_send_loss_probe()`；`net/ipv4/tcp_recovery.c` 的 `tcp_rack_detect_loss()`；`net/ipv4/tcp_input.c` 的 `tcp_enter_loss()`。

#### 不改的舊圖
- tx1：兩個出口，方塊圖就夠。
- snd：序號軸和 `snd_una`、`snd_nxt`，下一節的 rwnd 要用。
- tsq：`gates` 最後一關的細節，標出經過哪些函式。
- tmr：四種事件的對照，查值表。

### 第 5 回 擁塞控制是一張可抽換的函式表
- 最難懂的一點：同一個 cwnd，什麼時候由核心改、什麼時候由模組改。
- 動畫：不加。這一回難在「誰」和「先後」，靜態圖一眼就能比。

#### 圖 1：who（timeline，取代 disp）
- 看完會懂：傳統模組在丟包恢復時把 cwnd 交給核心；BBR 不交，只有逾時那一刻例外。
- 位置：第 2 節，現在 `disp` 的位置。舊圖是每個 ACK 的三個分支，程式碼已經寫清楚。沒有 ref 指到它。
- 內容草稿：五段時間（長窗、丟包恢復、長窗、逾時、長窗），兩列（CUBIC／Reno、BBR），每格寫「模組」或「核心」。
- 圖後一句：進入恢復時，兩種都會被問一次 `ssthresh`。例外清單見第 4 節的表。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_cong_control()`、`tcp_enter_loss()`；`include/net/tcp.h` 的 `tcp_in_cwnd_reduction()`。

#### 圖 2：prr（timeline，新增）
- 看完會懂：PRR 不是一次砍到目標，而是每來 10 個只放 7 個，所以送出不會突然停住。
- 位置：第 2 節，圖 1 之後。前面一句：「丟包恢復時，核心怎麼把 cwnd 從 20 降到 14？」
- 內容草稿：橫軸是第 1–16 個 ACK，圓點是換到一次送出。假設一次砍：第 2–6 個都不能送。PRR：空檔在第 4、7、10、14、15 個。
- 計算依據：照 `tcp_cwnd_reduction()` 模擬，`prior_cwnd` 20、`ssthresh` 14、掉 1 個。模擬程式在主 agent 暫存目錄的 `plan/19-prr.js`。上面那列是假想寫法，圖內已標「假設」。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_cwnd_reduction()`。

#### 圖 3：early（tree，新增）
- 看完會懂：主動連線時，`cong_control` 在 `init` 之前就會被叫一次，當時私有區全是 0。
- 位置：第 5 節，第 80 行「有一個寫模組的人容易踩的順序……」那段之後。
- 內容草稿：左邊由上到下四件事（建立 socket、收到 SYN-ACK、連線建立、之後的 ACK），右邊是私有區的狀態。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_rcv_synsent_state_process()`、`tcp_finish_connect()`、`tcp_init_transfer()`；`net/ipv4/tcp_cong.c` 的 `tcp_assign_congestion_control()`。實測依據是 `verify/ch19-cc-b3` 的 `pacing_status` 0 → 1。

#### 移除的舊圖
- priv：只有一格，沒有形狀可看。caption 改成第 76 行後面一句：「cubic 的 `bictcp` 用 60 bytes，dctcp 用 36，BBR 剛好用滿 104。」沒有 ref 指到它。

#### 不改的舊圖
- ops、skip：查值表。`ops` 和第 14、18 行的 ref 相連。
- cubic：曲線形狀，手機會自動縮小，不用捲。

### 第 6 回 十萬條連線搶同一塊記憶體
- 最難懂的一點：每個封包都要記帳，為什麼全域計數器很少被碰到；到頂之後誰先被拒絕。

#### 圖 1：tiers（anim，取代 tiers，沿用 id）
- 看完會懂：不夠才領一整頁，平常只扣自己的額度；CPU 的零頭滿 256 頁才併進全域。
- 位置：第 2 節，現在 `tiers` 的位置。沒有 ref 指到它。
- 步驟草稿：
  1. 要 3000，額度 0，不夠。`sk_wmem_schedule()`
  2. 領 1 頁，額度 4096，零頭 255。`__sk_mem_schedule()`
  3. 扣 3000，剩 1096。`sk_mem_charge()`
  4. 再要 1000，直接扣，剩 96。
  5. 又要 3000，再領 1 頁，零頭 256。
  6. 併進全域，5000 → 5256。`proto_memory_pcpu_drain()`
  7. 扣 3000，剩 1192。
  8. 釋放 3000，額度滿一頁就還，零頭 −1。`sk_mem_uncharge()` → `sk_mem_reclaim()`
- 舊 caption 的「sockstat 的 mem 有每 CPU 不到 1 MiB 的誤差」改成圖後一句正文，要保留。
- 圖後補名稱對照：額度是 `sk_forward_alloc`，零頭是 `per_cpu_fw_alloc`，全域是 `tcp_memory_allocated`。
- 要讀的原始碼：`include/net/sock.h`、`net/core/sock.c`、`include/net/proto_memory.h` 的上列函式。

#### 圖 2：pass（tree，新增）
- 看完會懂：用量越高，拿得到的人越少。壓力區照顧用得少的，超過上限連保底都沒有。
- 位置：第 4 節，第 66 行「拒絕時，stream 的送端還有一條特例……」那段之後。
- 內容草稿：左邊四段用量（正常、中間、壓力、超過上限），右邊是這次誰拿得到。最下面一行是「低於平均」的算法。
- 圖後一句舉例：1000 個 socket 時，21780 ÷ 1000，用到 21 頁的還能要，22 頁就不行。
- 要讀的原始碼：`net/core/sock.c` 的 `__sk_mem_raise_allocated()`。

#### 圖 3：drop（tree，新增）
- 看完會懂：能不能丟，看對端手上還有沒有。所以從亂序資料裡序號最大的丟起，receive queue 不能丟。
- 位置：第 6 節，第 102 行「receive queue 裡的資料……」那段之後、`who` 表之前。
- 內容草稿：序號 1–7。1–3 在 receive queue，4 是新來的，5–7 在亂序樹。丟的順序是 7、6、5，最後才是 4。
- 圖後一句：每丟約 `rcvbuf/8` 就看一次夠不夠，夠了就停。
- 要讀的原始碼：`net/ipv4/tcp_input.c` 的 `tcp_prune_ofo_queue()`、`tcp_try_rmem_schedule()`、`tcp_data_queue()`。

#### 不改的舊圖
- auto、cg、who：查值表。
- zones：和第 49 行的三個 ref 相連，標出三個門檻。遲滯的時間變化引用 Ch13 第 3 回 `wm`。
- prune：兩種原因走不同的路，分支順序用方塊就夠。`drop` 演的是丟哪一個，不是走哪條路。

### 跨章分工（新增的主題）
- 節點被重用、跟著走到別的串列（nulls marker）：第 1 回 `nulls`（Ch10 需要時引用）。
- 半開連線到 accept 的物件生命週期：第 1 回 `hs`。
- 可睡的旗標加短 spinlock：第 2 回 `two`。放鎖前清欠帳、長度最後才歸零：第 2 回 `drain`。
- header prediction：第 3 回 `pred`。亂序樹和補洞：第 3 回 `ofo`。
- 分身送出、本尊等確認：第 4 回 `move`（Ch18 的 clone 不重畫這段）。TLP 和 RTO：第 4 回 `tail`。
- PRR：第 5 回 `prr`。callback 比 init 早：第 5 回 `early`（Ch21 需要時引用）。
- 三層記帳：第 6 回 `tiers`。壓力下誰拿得到：第 6 回 `pass`。只能丟對端還有的：第 6 回 `drop`。

### 正文修正
1. 「回 N」改成「第 N 回」，9 處：`ch03-receive-path.js:44`（回 6）、`:57`（回 6）、`:72`（回 2）、`:74`（回 2）、`:87`（回 2）；`ch04-transmit-path.js:68`（回 2）；`ch05-congestion-control.js:69`（回 4）；`series.json:222`（回 6）；`codeviz/19-tcp-socket/gen-backlog.js:99`（回 3）。`progress.md` 的「未確認」段也有，不給讀者看，可不改。
2. `ch03-receive-path.js:38`（P1，由 `seq` 取代解決）：receive queue 標「已 ACK，待讀」。排進佇列只推進 `rcv_nxt`，ACK 可能延後，`rcv_wup` 到 `rcv_nxt` 之間還沒 ACK。
3. `ch06-memory-pressure.js:102`（P2）：「receive queue 裡的資料已經被累積 ACK，對端可能已釋放，不能丟」→「receive queue 裡的資料可能已經被累積 ACK，對端可能已釋放，不能丟」。理由同上。
4. `ch03-receive-path.js:15`（P2）：「任何一項不過就跳回慢速路徑」→「checksum 不對就丟掉封包，其他任何一項不過就跳回慢速路徑」。`tcp_rcv_established()` 的 `tcp_checksum_complete()` 失敗時是 `goto csum_error`。

### 主 agent 定案（2026-12-25）
- 做 18 張：第 1 回 meet、nest、nulls（動畫）、hs；第 2 回 two、drain（動畫）；第 3 回 pred、seq、ofo（動畫）；第 4 回 move（動畫）、gates、tail；第 5 回 who、prr、early；第 6 回 tiers（動畫）、pass、drop。移除 `priv`。
- 「正文修正」全部採用，由該回製作者改；`series.json` 和 codeviz 由主 agent 改。
- 動畫節錄混了多個函式或多個角色時，在該段開頭放一行註解（src 同格放 `[]`）。程式碼行在 390 寬不能折行。一步只變一件事。`if` 有 `goto`、`return` 時要寫出右大括號，照字面讀不能讀反。
- 紅色只用在出錯。假想的錯誤情形要在圖內標「假設」。推算的數字要在 legend 寫明「推算」。legend 最多三句，用「灰色」指灰色格子。

#### 補圖結果（2026-12-25）
- 完成 18 張：meet、nest、nulls（動畫）、hs、two、drain（動畫）、pred、seq、ofo（動畫）、move（動畫）、gates、tail、who、prr、early、tiers（動畫）、pass、drop。移除 `layers`、`rel`、`disp`、`priv`。
- 事實審查：沒有 P1，4 個 P2 已修。新手審查：1 個 P1（`move` 節錄的 `skb` 前後指不同東西）已修，P2 已處理。
- 正文修正：checksum 不對就丟；`pred_flags` 何時設成 0、何時重新打開；TSQ 設旗標後再比一次；BBR 在有資料在途時的有效 ACK 才被叫；滿一頁就還；丟亂序資料的停止條件；receive queue 可能已被累積 ACK。
- 未驗證：`nulls`、`ofo` 的時序只依原始碼；`tail`、`prr` 的數字是照公式推算；`tiers` 的數字是舉例。TCP Fast Open 的 child 在 ACK 之前就進 accept queue，圖沒畫。
