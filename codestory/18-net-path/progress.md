# Ch18 進度

## 已完成
- 第 1–6 回（skb 指標、frags/clone、NAPI、GRO、送出、多 CPU 分流）。
- `codeviz/18-net-path/`：intro、overview、packet（detail）。
- `apps/ch18-lab/`：`lab.sh`（skbdemo）、`measure.sh rx|tx|steer`。
- `verify/ch18-skb-b3`、`verify/ch18-dev-b3`。

## 跑過的量測
- 原始輸出在 `measurements.md`。

## 未確認
- RSS 與多佇列：VM 網卡只有 rx-0、tx-0。
- RFS：未做實驗（查法寫在第 6 回）。
- virtio 的 `DRV_XOFF` 停與喚醒：`netif_tx_wake_queue` 0 次，未觀察到。
- ops locked 驅動的 instance lock 路徑：virtio_net 不是，只讀原始碼。
- `skb_attempt_defer_free()` 的效果：未量。

## 剩下
- 由主 agent：審查、commit、README 連結、RECORD。
2026-12-25：審查 7 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`measurements.md`、`verify/ch18-*`、`codeviz/18-net-path/` 的產生器。
`codeviz/18-net-path/packet.html` 已逐步演過「一個封包從中斷到 IP 層，data 怎麼移」，`overview.html` 演過收包主線。這裡不重做，所以第 1 回的動畫只演送出方向。
20 張草稿在主 agent 暫存目錄的 `plan/18-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（`plan/18-shots/`）。`own`、`merge`、`hand`、`cow`、`push` 看過寬 358（程式碼沒有折行），`race` 看過寬 358 深色，其餘是寬 390 淺色。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。

引用不重畫：
- softirq 執行：Ch8 第 3 回。先清空待辦再開中斷：Ch8 第 3 回 `take`。旗標只有一格：Ch8 第 4 回 `merge`。
- barrier 為什麼要兩邊都有：Ch9 第 2 回 `sb`。拿同一把鎖停佇列：Ch14 第 5 回 `stop`。
- virtqueue 的環和通知細節：Ch24 第 6 回。

ref 要改的行（ref 只能指同一節的圖）：
| 檔案:行 | 現在 | 改成 |
|---|---|---|
| ch01:15 | `refs: ['b-head']`、`refs: ['b-data']` | `two-head`、`two-data` |
| ch01:39 | `state: 'tx:tcp'` | `refs: ['push-dl']` |
| ch01:57 | `state: 'rx:ip'` | `refs: ['marks-m']` |
| ch01:63 | `state: 'rx:l4'` | `refs: ['marks-d']` |
| ch02:14 | `s-frags`（兩處）、`s-list` | `nl-frags`、`nl-list` |
不用改：ch02:33、34 的 `c-data`（舊圖 `cl` 保留），ch02:81 的 `ts-ts`、ch03:14、15 的 `np-sched`（新圖沿用同名 id），ch05:14 的 `o-x`。

### 第 1 回 剝 header 只移指標
- 最難懂的一點：header 加在前面、剝掉，位元組都沒搬，動的只有 `data`。

#### 圖 1：two（tree，取代 two，沿用 id）
- 看完會懂：描述和資料是兩塊記憶體。`head`、`end` 框住整塊空間，`data`、`tail` 框住目前有效的資料。
- 位置：第 1 節，舊 `two` 的位置。舊圖沒有畫 `sk_buff`，「誰指向誰」只能靠 caption 說明。
- 內容草稿：左邊 `sk_buff` 四格，右邊直放的緩衝區四段，箭頭指到邊界。
- 要讀的原始碼：`include/linux/skbuff.h` 的 `struct sk_buff`，`net/core/skbuff.c` 的 `__finalize_skb_around()`。

#### 圖 2：push（anim，取代 tx）
- 看完會懂：先留空位，之後每層加 header 只把 `data` 往前移，payload 從頭到尾不動。
- 位置：第 2 節，舊 `tx` 的位置。
- 步驟草稿：
  1. 空緩衝區，`data`、`tail` 都在最前面。
  2. 兩個一起往後退，留出 headroom。`skb_reserve()`
  3. 放進 payload，`tail` 往後，len 1000。`__skb_put()`
  4. TCP：`data` 往前 20，len 1020。`__skb_push()`
  5. IP：再往前 20，len 1040。`__skb_push()`
  6. Ethernet：再往前 14，len 1054。`__skb_push()`
- 圖後一句：`skb_put()`、`skb_push()` 做同樣的加減，多了超出邊界就 panic 的檢查。
- 注意：現在的 TCP 把 payload 放在 frags，不是 `skb_put()`，legend 已寫。第 37 行的正文也要改，見回報 P2。

#### 圖 3：marks（tree，取代 rx）
- 看完會懂：剝掉的 header 還在原地。各層記下的偏移是書籤，所以 `data` 走過去之後仍讀得到 IP header。
- 位置：第 3 節，舊 `rx` 的位置。`data` 逐步後移 `packet.html` 已演過，這裡只留結果。
- 內容草稿：緩衝區一條（0、12、26、46、54），下面 `mac_header` 12、`network_header` 26、`data` 走到 46，各自指向自己的 header。
- 圖前一句：這是交給 UDP 那一刻，數字接著用本回實測的那個封包。
- 要讀的原始碼：`net/ethernet/eth.c` 的 `eth_type_trans()`，`net/ipv4/ip_input.c` 的 `ip_local_deliver_finish()`。

#### 圖 4：stale（tree，新增）
- 看完會懂：`pskb_may_pull()` 可能換緩衝區。先存下的 `iph` 還指著舊的那塊，所以要重取。
- 位置：第 4 節，第 81 行 `__pskb_pull_tail()` 程式碼之後、aside 之前。
- 內容草稿：`iph` → 舊緩衝區（已釋放，或歸別人），`skb->head` → 新緩衝區。
- 要讀的原始碼：`net/core/skbuff.c` 的 `__pskb_pull_tail()`、`pskb_expand_head()`。沒被共用時 `skb_free_head()` 直接釋放舊的，被共用時由別人留著。

#### 不改的舊圖
- alloc：三種建法比四個屬性，是查值表。

### 第 2 回 資料分散在很多塊，還能被很多人共用
- 最難懂的一點：同一塊緩衝區有人共用時，誰能寫 header，要寫的人複製了什麼。

#### 圖 1：nl（tree，取代 nl，沿用 id）
- 看完會懂：`len` 1100 是線性區 100 加 page 裡的 1000。只有前 100 能用指標直接讀。
- 位置：第 1 節，舊 `nl` 的位置。數字用本節 proof 的實驗輸出。
- 內容草稿：`sk_buff` → 線性區；同一塊緩衝區尾端是 `skb_shared_info`，`frags[0]` → 另一個 page，`frag_list` 這次是空的。
- 要讀的原始碼：`include/linux/skbuff.h` 的 `struct skb_shared_info`、`skb_headlen()`。

#### 圖 2：dr（tree，取代 dr，沿用 id）
- 看完會懂：全部引用扣掉「只碰 payload」的，剩 1 就只有我會碰 header，可以寫。
- 位置：第 3 節，舊 `dr` 表格的位置。
- 內容草稿：兩列算式。一般 clone：2 − 0 = 2，不能寫。TCP 先宣告再 clone：2 − 1 = 1，能寫。
- 計算依據：`SKB_DATAREF_SHIFT` 是 30，低 30 位是全部引用，高 2 位是只碰 payload 的引用。
- 要讀的原始碼：`include/linux/skbuff.h` 的 `skb_header_cloned()`、`__skb_header_release()`。

#### 圖 3：cow（anim，新增）
- 看完會懂：clone 只多一個描述塊。要寫時只換線性區，1000 B 的 page 一直共用。
- 位置：第 4 節，第 72 行「舊緩衝區如果被共用……」那段之後。
- 步驟草稿（數字對得上 `lab.sh` 的 `page_ref` 2 → 3、`dataref` 2 → 1）：
  1. 一個 skb：線性區 100 B，page 1000 B。
  2. clone：多一個描述塊，`dataref` 2。`__skb_clone()`
  3. 配一塊新的線性區。`pskb_expand_head()`
  4. 抄線性區和 frags 陣列，新的這塊也指向同一個 page。
  5. page 的引用變 3。`skb_frags_try_ref()`
  6. 放掉舊線性區的一份引用，`dataref` 回到 1。`skb_release_data()`
  7. clone 改指新的線性區。
- 第 4 步的亮行只有線性區的 `memcpy`，frags 陣列是下一個 `memcpy`，沒有列出。圖後要用一句說明。
- 圖後一句：verify 印出的 `page_ref=3` 和 `dataref=0x1` 就是第 7 步的狀態。

#### 圖 4：ts（tree，取代 ts，沿用 id）
- 看完會懂：收到 576 B，這個 skb 卻綁住 1792 B。用 `len` 記帳會少算三分之二。
- 位置：第 5 節，舊 `ts` 的位置。`destructor` 第 87 行已說明，不必進圖。
- 計算依據：1792 = 1216 + 320 + 256，`SKB_TRUESIZE()`；256 是 `sk_buff` 的 224 對齊到 64。1792 是算的，沒有實測。
- 要讀的原始碼：`include/linux/skbuff.h` 的 `SKB_TRUESIZE()`，`net/core/skbuff.c` 的 `__finalize_skb_around()`。

#### 不改的舊圖
- cl：三個方塊，和第 33、34 行的 ref 相連。`cow` 從它的狀態接著演。
- w：查「要寫哪裡、呼叫哪個」的表。
- free：釋放的呼叫層次。

### 第 3 回 中斷只叫人，工作用輪詢
- 最難懂的一點：收尾的時候（開中斷、放掉所有權）剛好又來封包，為什麼不會漏。

#### 圖 1：np（tree，取代 np，沿用 id）
- 看完會懂：收完才回去等中斷；用滿 64 個就留著所有權，再輪一次。
- 位置：第 1 節，舊 `np` 的位置。舊圖把「用滿」只寫在 caption，看不到迴圈；「放掉 SCHED、開中斷」的順序也和 virtio_net 相反。
- 內容草稿：直向五格，加右邊「放回清單」的迴圈。
- 要讀的原始碼：`net/core/dev.c` 的 `__napi_poll()`、`net_rx_action()`。

#### 圖 2：own（anim，取代 st）
- 看完會懂：`SCHED` 是所有權。別人搶不到時留下 `MISSED`，擁有者放手前看到它就再輪一次。
- 位置：第 3 節，舊 `st` 表格的位置。表格在描述過程，移除。
- 步驟草稿：
  1. 中斷進來，`SCHED` 0 → 1。`napi_schedule_prep()`
  2. 關裝置中斷，掛上清單。`virtqueue_napi_schedule()`
  3. poll 收空佇列。
  4. 收尾先開中斷。`virtqueue_enable_cb_prepare()`
  5. 又到一個封包，搶不到，`MISSED` 變 1。`napi_schedule_prep()`
  6. 看到 `MISSED`，清掉它，`SCHED` 留著，重新排程，回傳 false。`napi_complete_done()`
  7. driver 把中斷再關回去。`virtqueue_napi_complete()`
  8. 再輪詢一次，收走晚到的封包。
- 圖後一句：第 5 步沒發生時，第 6 步會把 `SCHED` 清成 0，然後再看一次佇列。

#### 圖 3：who（timeline，新增）
- 看完會懂：收尾分成三段空檔，封包在哪一段到，都有一個人看得到。
- 位置：第 3 節，`own` 之後、aside 之前。
- 內容草稿：開中斷前到，靠最後再看一次。放掉 `SCHED` 前到，靠 `MISSED`。放掉之後到，中斷照常排程。
- 和 Ch24 第 6 回 `lost` 的差別：那裡只有「開通知後重查」，這裡多了所有權的空檔。
- 要讀的原始碼：`drivers/net/virtio_net.c` 的 `virtqueue_napi_complete()`。

#### 圖 4：batch（timeline，新增）
- 看完會懂：沒有人計時。封包密的時候，輪詢期間到的都由同一次收走，中斷自然變少。
- 位置：第 5 節，第 89 行「批次來自時間差……」之後、`m` 表之前。
- 內容草稿：封包很少，3 個封包 3 次中斷；封包很密，12 個封包 1 次中斷。示意圖，實測在 `m`。
- 要讀的原始碼：`drivers/net/virtio_net.c` 的 `virtnet_poll()`。

#### 不改的舊圖
- life：四個呼叫各自的結果，是查值表。
- m：實測數字。

### 第 4 回 交給協定層之前先併包
- 最難懂的一點：「合併」沒有搬 payload，搬的是指向 payload 的那一格。

#### 圖 1：fit（tree，新增）
- 看完會懂：序號接得上才併。接不上不是丟掉，是先送走舊的，所以順序不會亂。
- 位置：第 2 節，第 47 行「不能併不是丟掉……」之後。
- 內容草稿：剛好接上，併成一個。中間缺一段，舊的先往上送，新的自己暫存。接得上但帶 PSH，併進去後整個立刻往上送。
- 要讀的原始碼：`net/ipv4/tcp_offload.c` 的 `tcp_gro_receive()`（`out_check_final` 之後的 `flush` 和 `pp`），`net/core/gro.c` 的 `dev_gro_receive()`。

#### 圖 2：merge（anim，取代 big）
- 看完會懂：payload 留在原來的記憶體，大封包只多一格 `frags`。
- 位置：第 4 節，舊 `big` 的位置。`gso_size` 和 `frag_list` 由第 70、78 行說明。
- 步驟草稿：
  1. 第 1 個封包暫存。`dev_gro_receive()`
  2. 第 2 個到，序號接得上。
  3. 那一格 frag 抄到 `frags[1]`，payload 不動。`skb_gro_receive()`
  4. 第 2 個只剩用不到的 header，標記成可以釋放。
  5. 大封包的長度加上這一段。
  6. 第 3 個照做一次。
- 選這條路的依據：這台的 frame 1514 B，1536 的緩衝區尾端放不下 `skb_shared_info`，`page_to_skb()` 只複製 14 B，其餘掛 frag，走 `headlen <= offset`。旁證是實測 `max_len=21920`、`max_nr_frags=15`：21920 − 20 = 15 × 1460，15 段用了 15 格，第 1 段的 payload 也在 frag 裡。緩衝區 1536 取自 DHCP 封包，下載時的大小沒有實測。
- 圖後一句：資料在線性區時走正文的 `head_frag` 分支，結果一樣是多一格。實測最多 17 格，放不下才用 `frag_list`。

#### 不改的舊圖
- gn：選 bucket，讀者懂雜湊表，三格就夠。
- cs：三道關的先後。第三道的細節由 `fit` 接手。
- see、up：查值表；實測的呼叫堆疊。

### 第 5 回 送出去：排隊、交給 driver、回收
- 最難懂的一點：停佇列和完成回收在兩顆 CPU 上交錯，為什麼不會停了沒人叫醒。
- 沒有動畫：三個難處都是時間重疊，用 `timeline`。

#### 圖 1：help（timeline，新增）
- 看完會懂：同時只有一顆 CPU 在清佇列。其他人放進去就走，不用等。
- 位置：第 4 節，第 57 行「`qdisc_run_begin()` 保證……」之後。
- 圖後一句：CPU1 搶不到時會設 `MISSED`，CPU0 放手時看到就再排一次，和第 3 回的 `MISSED` 是同一招。
- 要讀的原始碼：`include/net/sch_generic.h` 的 `qdisc_run_begin()`、`qdisc_run_end()`，`net/core/dev.c` 的 `__dev_xmit_skb()`。

#### 圖 2：done（timeline，新增）
- 看完會懂：送出函式回傳時網卡還沒讀資料，要等完成後的回收才能釋放。這是本回預測題的答案。
- 位置：第 6 節開頭，第 84 行「裝置用完緩衝區後發 TX 中斷……」之後。
- 要讀的原始碼：`drivers/net/virtio_net.c` 的 `start_xmit()`、`virtnet_poll_tx()`、`__free_old_xmit()`。

#### 圖 3：race（timeline，取代 race，沿用 id）
- 看完會懂：停下來之後再看一次。回收得早，送出端自己發現；回收得晚，完成端看到停止位就叫醒。
- 位置：第 7 節，舊 `race` 表格的位置。表格在描述過程。
- 圖後一句，保留舊 caption 的內容：兩邊都是「先寫自己的、barrier、再讀對方的」，至少一邊看得到對方。barrier 見 Ch9 第 2 回 `sb`；拿同一把鎖的做法見 Ch14 第 5 回 `stop`。
- 要讀的原始碼：`include/net/netdev_queues.h` 的 `netif_txq_try_stop()`、`__netif_txq_completed_wake()`。

#### 不改的舊圖
- nd：和 `o-x` 的 ref 相連。
- lk、xoff：查值表。
- px：兩條路的分岔，四格就夠。

### 第 6 回 把收包工作分給多顆 CPU
- 最難懂的一點：把封包交給另一顆 CPU，為什麼一整批只要通知一次。

#### 圖 1：split（tree，取代 rss，移到第 2 節）
- 看完會懂：RSS 從中斷就分開；RPS 只搬走 IP 和 TCP 那一段，中斷和 GRO 還在原來的 CPU。
- 位置：第 2 節，第 32 行「CPU 清單來自……」之後。第 1 節的舊 `rss` 移除，那裡還沒介紹 RPS，正文已說清楚「各走各的」。
- 要讀的原始碼：`net/core/dev.c` 的 `netif_receive_skb_list_internal()`、`get_rps_cpu()`。

#### 圖 2：hand（anim，取代 bl）
- 看完會懂：只有第一個封包要記下通知，整批送一次 IPI。對方整串搬走，做完之前新來的也不用再通知。
- 位置：第 3 節，舊 `bl` 的位置。
- 步驟草稿：
  1. 佇列是空的，`SCHED` 變 1，記下要通知 CPU1。`enqueue_to_backlog()`、`napi_schedule_rps()`
  2. 封包放進收件佇列。
  3. 第 2、3 個接在後面。
  4. 這一輪結束，送一次 IPI。`net_rps_action_and_irq_enable()`
  5. CPU1 整串搬到私有佇列。`process_backlog()`
  6. 處理途中又來一個，佇列是空的，但 `SCHED` 還是 1，不通知。`enqueue_to_backlog()`
  7. 私有佇列做完，再搬一次。
  8. 兩條都空，`SCHED` 清成 0。
- 圖後一句：收件佇列就是 `input_pkt_queue`，私有佇列就是 `process_queue`。

#### 圖 3：rfs（timeline，新增）
- 看完會懂：立刻改道，後到的封包可能先做完。等舊 CPU 做完這條流，才換過去。
- 位置：第 4 節，第 61 行「舊 CPU 的佇列已經處理過……」之後。
- 圖後一句：「做完了」的判斷是 `input_queue_head` 追過 `last_qtail`。
- 沒有實測，legend 已寫。
- 要讀的原始碼：`net/core/dev.c` 的 `get_rps_cpu()`，`include/net/rps.h` 的 `rps_input_queue_head_add()`。

#### 不改的舊圖
- df：配置和釋放的四格往返。
- which、pick、where：查值和比較表。

### 正文修正（主 agent 決定，全部由該回製作者改）
- `ch01:37`「之後資料用 `skb_put()` 接在尾端」：現在的 TCP 把 payload 放在 page frag，不用 `skb_put()`（`net/ipv4/tcp.c` 的 `tcp_sendmsg_locked()`）。
- `ch02:49`「32 bit 分成兩半」→ 低 30 位是全部引用，高 2 位是只碰 payload 的引用（`SKB_DATAREF_SHIFT` 是 30）。
- `ch03:61`「driver 看到 false 就不開中斷」→ virtio_net 先開中斷，拿到 false 再關回去（`virtqueue_napi_complete()`）。
- `ch05:102`「原因和上一回……相同」→ 第 3 回。
- `ch06:42`「只有佇列從空變非空時才排程」→ 補條件：對方已經排定或正在處理時（`SCHED` 是 1）不再通知（`enqueue_to_backlog()`）。

### 主 agent 定案（2026-12-25）
- 做 19 張：第 1 回 two、push（動畫）、marks、stale；第 2 回 nl、dr、cow（動畫）、ts；第 3 回 np、own（動畫）、who；第 4 回 fit、merge（動畫）；第 5 回 help、done、race；第 6 回 split、hand（動畫）、rfs。第 3 回 `batch` 不做：實測表 `m` 和前後正文已經說明批次。
- 動畫節錄混了多個函式或多個角色時，在該段開頭放一行註解（src 同格放 `[]`）。程式碼行在 390 寬不能折行。一步只變一件事。`if` 有 `goto`、`return` 時要寫出右大括號，照字面讀不能讀反。
- 紅色只用在出錯。假想的錯誤情形要在圖內標「假設」。legend 最多三句，用「灰色」指灰色格子。

#### 補圖結果（2026-12-25）
- 完成 19 張：two、push（動畫）、marks、stale、nl、dr、cow（動畫）、ts、np、own（動畫）、who、fit、merge（動畫）、help、done、race、split、hand（動畫）、rfs。
- 事實審查：1 個 P1（第 6 回 proof 把 GRO 併完的 skb 數當成線上封包數，主 agent 寫錯）已修，4 個 P2 已修。新手審查：沒有 P1，P2 已處理。
- 正文修正：payload 放在另外的 page；`dataref` 低 30 位／高 2 位；拿到 `false` 才關回中斷；送滿 64 個才交棒；`SCHED` 是 0 才排程；RFS 換 CPU 的條件。
- 未驗證：`own`、`who`、`help`、`race`、`rfs` 的時序只依原始碼；`ts` 的 1792 是計算值；`marks` 的 46、54 是計算值；`merge` 走哪條分支只有旁證；一批多個 skb 時的 IPI 次數沒有量。
