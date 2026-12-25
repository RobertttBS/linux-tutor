# Ch20 進度
- 回 1–6：完成，build.js 0 fail 0 warn（各約 12 分）。
- lab：apps/ch20-lab（build.sh 後 run.sh veth|copy|zc|auto|norefill [iommu]）。
- 量測：verify/ch20-{hook,redirect,xsk,zc}-b3（需先跑 apps/ch20-lab/build.sh）。
- 未確認：zero-copy 收送路徑（本環境 bind 失敗）；mlx5 全部（只讀碼）。
- codeviz/20-xdp：intro、overview、rx（detail），build ok；截圖已看。
- 剩下：無。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch20-*`、`codeviz/20-xdp/` 的產生器、`apps/ch20-lab/xsklab.c`。
`codeviz/20-xdp/rx.html` 已逐步演過「copy 模式收三個封包」（ring 索引、memcpy、整批公布、fill ring 用完就丟），`overview.html` 演過主線。這裡不重做，所以第 4 回的動畫演送包方向。
19 張草稿在主 agent 暫存目錄的 `plan/20-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（`plan/20-shots/`）。寬度一律 390。還沒放進頁面看。
舊的 `flow`、`memory`、`queue` 在手機上要左右捲，這是多張圖被取代的共同理由。
每張圖前用一句 `.p()` 說要看什麼，圖後一句接結論。
`text` 物件不要用 `tone: 'mute'`：深色模式會變成黑字，看不見。

引用不重畫：
- 先宣告要睡、再檢查一次：Ch7 第 2 回 `miss`。第 5 回第 95 行「安全的順序是先設旗標，再看一次 ring」後面加引用。第 6 回第 65 行同一件事，不另外畫。
- 停佇列後再看一次：Ch18 第 5 回 `race`。不必再引用，上一條已夠。
- 讀者與寬限期：Ch10 第 2 回 `gp`。第 1 回第 4 節（換程式）和第 3 回 `safe` 圖後加引用。
- release／acquire 為什麼需要：Ch9 第 2 回。第 4 回第 38 行加引用。
- 一批只通知一次：Ch18 第 6 回 `hand`。第 6 回第 46 行加引用，doorbell 不另外畫。

### 第 1 回 在 sk_buff 之前決定封包命運
- 最難懂的一點：native 和 generic 跑同一支程式，為什麼 generic 省不到成本。
- 動畫：不加。這一回是位置和邊界，沒有移動。

#### 圖 1：buf（tree，取代 buf，沿用 id）
- 看完會懂：四個指標切開同一塊 buffer，程式能直接讀寫的是 `data_meta` 到 `data_end`。
- 位置：第 1 節，現在 `buf` 的位置。
- 內容草稿：由低位址到高位址五段：headroom、metadata、封包、tailroom、保留區。左邊是指標，右邊一條線是 `frame_sz`。
- 舊 caption 的兩句：`data_hard_end` 移到 legend；「保留區讓這塊 buffer 之後能原地變成 sk_buff」圖裡已寫，圖後第 31 行也有說。
- 要改的 ref（`ch01-hook.js:12、13、17、18、19`）：`b-pkt` → `buf-pkt`、`b-tail` → `buf-tail`、`b-meta` → `buf-meta`、`b-head` → `buf-head`。全部在同一節。
- 要讀的原始碼：`include/net/xdp.h` 的 `struct xdp_buff`、`xdp_prepare_buff()`、`xdp_data_hard_end()`。

#### 圖 2：modes（tree，取代 modes，沿用 id）
- 看完會懂：同樣回 DROP，native 還沒建 sk_buff，generic 已經建好了。
- 位置：第 3 節，現在 `modes` 的位置。舊圖是一條折線，看不出兩邊差在哪一步。
- 內容草稿：左右兩欄，各四格。native：收到、XDP 程式、建 sk_buff、stack。generic：收到、建 sk_buff、XDP 程式、stack。
- 圖後一句：在 veth 上是例外，native 收到的本來就是 skb（第 2 回第 1 節）。
- 要讀的原始碼：`net/core/dev.c` 的 `__netif_receive_skb_core()`、`do_xdp_generic()`；`drivers/net/virtio_net.c` 的 `receive_small()`。

#### 圖 3：bound（tree，新增）
- 看完會懂：每算出一個新的長度，就要再跟 `data_end` 比一次，前一次比過的不算數。
- 位置：第 5 節，第 95 行「`(void *)(eth + 1) > end` 是……」那段之後。
- 內容：同一個 60 bytes 的假設封包比三次：要讀 14、34 可以，IP header 自稱 60 時要讀 74，超出。（原稿的 10 bytes 封包在 `virtio_net` 到不了 XDP 程式，已改。）
- 計算依據：Ethernet header 14；IP header 最短 20、最長 15 × 4 = 60。
- 圖後接回本節的 conclude。這裡的紅色是「不能讀」，verifier 會拒絕載入沒有檢查的程式，不會真的讀到界外。
- 要讀的原始碼：`apps/ch20-lab/xdp.bpf.c` 的 `lab_frame()`。

#### 不改的舊圖
- act：五個回傳值的對照，查值。
- 第 4 節換程式不畫：道理在 Ch10 第 2 回 `gp`。

### 第 2 回 driver 為 XDP 付出什麼
- 最難懂的一點：poll 返回後 `xdp_buff` 就沒了，硬體還沒讀完，誰記得封包在哪裡、該還給誰。

#### 圖 1：pp（tree，取代 pp，沿用 id）
- 看完會懂：這個 NAPI 自己丟的頁走不加鎖的快取，別的 CPU 還的頁走要上鎖的 ring。
- 位置：第 2 節，現在 `pp` 的位置。舊圖只畫歸還的三條路，看不出誰能走哪一條，也沒畫頁怎麼再被拿出來。
- 內容草稿：左邊外框「這個佇列的 NAPI」裡有「丟棄封包」和「快取」。右邊「別的 CPU」放進 `ptr_ring`。快取空了整批從 ring 補，都空了才找頁配置器。
- 圖後一句，保留舊圖的第三條路：頁還有別人引用時不能重用，直接退出 pool。
- 要讀的原始碼：`net/core/page_pool.c` 的 `__page_pool_put_page()`、`page_pool_recycle_in_cache()`、`page_pool_put_unrefed_netmem()`、`page_pool_refill_alloc_cache()`。

#### 圖 2：frm（anim，取代 frm，沿用 id）
- 看完會懂：描述資訊抄進 buffer 自己的最前面，poll 返回後還在，送完靠它知道還給誰。
- 位置：第 3 節，現在 `frm` 的位置。舊圖只有最後的版面，看不到 `xdp_buff` 消失。
- 步驟草稿：
  1. 知道封包位置的只有 stack 上的 `xdp_buff`。
  2. 在 `data_hard_start` 劃出 `xdp_frame`。`xdp_convert_buff_to_frame()`
  3. 抄位置和長度。`xdp_update_frame_from_buff()`
  4. 抄記憶體種類。`xdp_convert_buff_to_frame()`
  5. 送出佇列記下 `xdp_frame` 的位址。`virtnet_xdp_xmit()`
  6. poll 返回，`xdp_buff` 沒了。
  7. 網卡讀封包。
  8. 送完，依種類還給 page pool。`xdp_return_frame()` → `__xdp_return()`
- 第 5–8 步不在 `xdp.h`，不標重點行，已寫在 legend。
- 圖後保留舊 caption，並改準（見「正文修正」）。
- 要改的 ref（`ch02-driver.js:51`）：`f-frame` → `frm-fr`。
- 要讀的原始碼：`include/net/xdp.h` 的上列函式；`net/core/xdp.c` 的 `__xdp_return()`；`drivers/net/virtio_net.c` 的 `virtnet_xdp_xmit()`。

#### 圖 3：grow（tree，新增）
- 看完會懂：headroom 有 256，最前面 40 bytes 留給 `xdp_frame`，程式只能往前長 216。
- 位置：第 5 節，第 82 行「負的 offset 是往前長……」那段之後。
- 內容草稿：三條。一開始 40 + 216；offset −50 可以；offset −230 踩到那 40 bytes，回 `-EINVAL`。
- 計算依據：`struct xdp_frame` 是 8 + 4×4 + 8 + 4×2 = 40（照欄位手算，製作者用 B3 的 `ptype/o struct xdp_frame` 確認）。
- 要讀的原始碼：`net/core/filter.c` 的 `bpf_xdp_adjust_head()`；`include/net/xdp.h` 的 `struct xdp_frame`。

#### 不改的舊圖
- t1：兩個 driver 的對照，查值。
- 第 4 節（veth 對端沒有 NAPI）不加圖：只有一個條件，程式碼和實測輸出已經說清楚。

### 第 3 回 redirect 分兩階段
- 最難懂的一點：查 map 得到的指標沒有 `rcu_read_lock()` 保護，為什麼到 flush 時還有效。

#### 圖 1：bulk（anim，取代 q-bq）
- 看完會懂：helper 只記目標；封包先排進各目標的 bq；poll 結束前沿 flush list 一次送出，沒用過的不看。
- 位置：第 2 節，現在 `q-bq` 的位置。舊圖只有一條靜態的格子，看不到兩階段。
- 步驟草稿：
  1. helper 把目標「甲」寫進 `ri`，封包沒動。`__bpf_xdp_redirect_map()`
  2. 甲第一次用到，先掛上 flush list。`bq_enqueue()`
  3. 封包 1 放進甲的 bq。`bq_enqueue()`
  4. 封包 2 也給甲，直接放。`bq_enqueue()`
  5. 封包 3 給乙，乙掛上 flush list。`bq_enqueue()`
  6. 封包 3 放進乙的 bq。`bq_enqueue()`
  7. flush，乙先送。`list_add()` 加在最前面，所以後掛的先走。`__dev_flush()`
  8. 甲送 2 個，只呼叫 driver 一次。`__dev_flush()` → `bq_xmit_all()`
- 第 1 步不在 `devmap.c`，不標重點行。第 5 步 `ri` 也一起改成乙，是同一個封包的動作。
- 圖後兩句：bq 是每個目標、每顆 CPU 各一個，16 格。第 17 個要放進來時，先送掉那 16 個。
- 要改的 ref（`ch03-redirect.js:32`）：`full` 和 `put` 的 `q-bq` → `bulk-qa`。`list` 那行可加 `refs: ['bulk-list']`。
- 要讀的原始碼：`kernel/bpf/devmap.c` 的 `bq_enqueue()`、`bq_xmit_all()`、`__dev_flush()`；`net/core/filter.c` 的 `xdp_do_redirect()`、`xdp_do_flush()`。

#### 圖 2：safe（timeline，新增）
- 看完會懂：刪除 map 項目的一方要等 poll 結束才釋放，所以 flush 放在 poll 裡，指標一定還有效。
- 位置：第 3 節，第 44 行「整個『查 map → 排入 → flush』都在同一次 poll……」那段之後。
- 內容草稿：上半 CPU 0 一次 poll 內查 map、排入、flush；CPU 1 刪項目，等 poll 完，釋放。下半標「假設 flush 拖到 poll 之後」：用到已釋放的指標。（原稿寫「下一次 poll 才 flush」，和原始碼不符，已改：flush list 的頭在 `net_rx_action()` 的 stack 上。）
- 圖後一句：CPU 1 沒有真的停下來等，`call_rcu()` 登記後就返回，釋放由 RCU 稍後做；寬限期見 Ch10 第 2 回。
- 要讀的原始碼：`kernel/bpf/devmap.c` 的 `dev_map_delete_elem()`、`__dev_map_entry_free()`；`net/core/filter.c` 裡 `xdp_do_flush()` 上方的註解。

#### 圖 3：cpu（timeline，取代 cpu，沿用 id）
- 看完會懂：一批只上一次鎖、叫醒一次，建 sk_buff 和跑 stack 在另一顆 CPU 同時進行。
- 位置：第 4 節，現在 `cpu` 的位置。舊圖四個方塊只說資料往哪走，看不到兩顆 CPU 同時工作。
- 內容草稿：CPU 0 跑 8 次 XDP、一次鎖、叫醒、繼續收下一批。CPU 1 睡著、建 skb、跑 stack。
- 圖後一句：超過 8 個時每 8 個上一次鎖，叫醒仍然只在 flush 時做一次。
- 要讀的原始碼：`kernel/bpf/cpumap.c` 的 `bq_enqueue()`、`bq_flush_to_queue()`、`__cpu_map_flush()`、`cpu_map_kthread_run()`。

#### 不加圖的節
- 第 1 節：`bulk` 第 1 步已演。第 5 節 generic redirect：沒有批次、直接送，一句話就夠。

### 第 4 回 跟 user space 共用緩衝區
- 最難懂的一點：核心還沒送完，為什麼就能保證歸還通知一定放得下。

#### 圖 1：loop（tree，取代 rxloop 和 txloop）
- 看完會懂：chunk 收一圈、送一圈；每個 ring 只走一個方向，所以各只有一個生產者和一個消費者。
- 位置：第 1 節，現在 `rxloop` 的位置，`txloop` 一併移除。兩張舊圖形狀相同，並在一張才看得出四個 ring 的對稱。
- 內容草稿：上排 user 的四個動作，中排 fill、RX、TX、CQ，下排核心的四個動作，箭頭接成兩圈。
- 沒有 ref 指向 `rxloop`、`txloop`。表 `rings` 的列 id（`r-fq` 等）也沒有人用。
- 要讀的原始碼：`Documentation/networking/af_xdp.rst` 的 Rings；`apps/ch20-lab/xsklab.c` 的 `main()`。

#### 圖 2：idx（tree，新增）
- 看完會懂：索引一直加、取格子時才取餘數。兩個索引落在同一格時，相減才分得出滿和空。
- 位置：第 2 節，第 38 行「索引是一直遞增的 32 位元數……」那段之後。這段後半說 release 和 acquire，製作者把圖插在 `.code` 之前，圖後一句接「順序靠成對的 release 和 acquire」。
- 內容草稿：16 格。fill 的 56 和 40 都在第 8 格，差 16，滿的。RX 兩個 40 也在第 8 格，差 0，空的。
- 數字來源：本回 verify 的 lab 結束輸出。
- 要讀的原始碼：`net/xdp/xsk_queue.h` 的 `xskq_prod_nb_free()`、`xskq_prod_write_addr()`。

#### 圖 3：cq（anim，新增）
- 看完會懂：名額在開始送之前就佔走。CQ 看起來是空的也可能沒有名額；user 不領走，核心就不會再送。
- 位置：第 5 節，第 86 行「skb 的 destructor 是……」那段之後。
- 步驟草稿：
  1. TX ring 有甲、乙、丙，CQ 可以歸還 2 個。`__xsk_generic_xmit()`
  2. 甲先要一個名額。`xsk_cq_reserve_locked()`
  3. 甲變成 skb，交給網卡。`xsk_build_skb()`、`__dev_direct_xmit()`
  4. 乙同樣兩步。
  5. 丙要不到名額，回 `-EAGAIN`，留在 TX ring。`__xsk_generic_xmit()`
  6. 甲送完，位址寫進 CQ。`xsk_destruct_skb()` → `xsk_cq_submit_addr_locked()`
  7. user 領走甲，名額空出一個。`xskq_prod_nb_free()`
  8. user 再呼叫 `sendto()`，丙送出。
- 第 4、8 步把第 2、3 步的兩個動作合成一步，因為前面已拆開演過。
- 名額是 `cached_prod` 加一，不是佔住某一格。位址寫在哪一格由送完的先後決定，legend 已寫。
- 要讀的原始碼：`net/xdp/xsk.c` 的上列函式；`net/xdp/xsk_queue.h` 的 `xskq_prod_reserve()`、`xskq_prod_submit_n()`。

#### 不改的舊圖
- rings：每個 ring 放什麼、誰生產，查值。`loop` 畫的是方向和循環。
- st：實測數字。索引怎麼一步步變，`rx.html` 已逐步演過，在圖後加連結。

### 第 5 回 讓網卡直接寫進 UMEM
- 最難懂的一點：driver 說支援 zero-copy，為什麼在這台機器上就是 bind 不起來。

#### 圖 1：two（tree，取代 two，沿用 id）
- 看完會懂：差別在網卡事先拿到哪一塊記憶體。拿到 chunk，就不用再複製。
- 位置：第 1 節，現在 `two` 的位置。舊圖兩條路共用方塊，線交疊，要左右捲。
- 內容草稿：左右兩欄。copy：網卡 → page pool 的頁 → memcpy → UMEM chunk → RX ring。zero-copy：網卡 → UMEM chunk → RX ring。
- 要讀的原始碼：`net/xdp/xsk.c` 的 `xsk_rcv()`、`__xsk_rcv()`、`xsk_rcv_zc()`；`net/xdp/xsk_buff_pool.c` 的 `xp_alloc()`。

#### 圖 2：swap（anim，新增）
- 看完會懂：先讓裝置停手、把舊頁全部收回，才換來源。順序反過來，ring 裡會混著兩種 buffer。
- 位置：第 2 節，第 35 行 `virtnet_rq_bind_xsk_pool()` 的程式碼之後、第 36 行之前。
- 步驟草稿：
  1. ring 裡是 page pool 的頁。
  2. 停 NAPI。`virtnet_rx_pause()`
  3. 裝置停用佇列。`virtqueue_reset()` → `virtqueue_disable_and_recycle()`
  4. 舊頁退回 page pool。`virtqueue_disable_and_recycle()`、`virtnet_rq_unmap_free_buf()`
  5. 佇列重新啟用，ring 是空的。`virtqueue_enable_after_reset()`
  6. 換來源。`virtnet_rq_bind_xsk_pool()`
  7. 用 chunk 補滿。`virtnet_rx_resume()` → `try_fill_recv()`
  8. 啟動 NAPI。`virtnet_napi_enable()`
- 第 3–5 步重點行相同，因為都在 `virtqueue_reset()` 裡面。圖後一句說明。
- 這條路徑在本章環境沒有跑到，legend 已標「讀碼結論」。
- 要讀的原始碼：`drivers/net/virtio_net.c`、`drivers/virtio/virtio_ring.c` 的上列函式。

#### 圖 3：kimg（tree，新增）
- 看完會懂：arm64 的核心映像放在 vmalloc 區間裡，所以編進核心的 static 變數會被當成 vmalloc 位址擋下。
- 位置：第 3 節，第 61 行「`xsk_hdr` 是 `static` 變數……」那段之後、`KIMAGE_VADDR` 程式碼之前。
- 內容草稿：由低到高三段。線性映射（`kmalloc()`，可以）、module 區（`=m`，檢查擋不到但頁會算錯，推論）、vmalloc 區（`=y`，拒絕）。
- 要讀的原始碼：`arch/arm64/include/asm/memory.h` 的 `MODULES_VADDR`、`KIMAGE_VADDR`；`arch/arm64/include/asm/pgtable.h` 的 `VMALLOC_START`；`mm/vmalloc.c` 的 `is_vmalloc_addr()`；`drivers/virtio/virtio_ring.c` 的 `virtqueue_map_single_attrs()`。

#### 不改的舊圖
- res：實測結果。cost、own：逐項對照，查值。
- 第 5 節的喚醒漏接不畫：和 Ch7 第 2 回 `miss` 同一個道理，加引用。

### 第 6 回 真實網卡 mlx5 的路徑
- 最難懂的一點：RQ 已經放手的頁，為什麼送出中的封包還能用。
- 動畫：不加。批次收尾和第 3 回 `bulk` 同一個道理；全章只有這回沒有任何實測，靜態圖比較不會讓讀者以為是觀察到的順序。
- 四張圖的 legend 都要保留「讀碼結論，未在硬體上執行」。

#### 圖 1：irq（tree，取代 irq，沿用 id）
- 看完會懂：很多 CQ 共用一個中斷，中斷處理函式從 EQ 讀出是哪幾個有事。
- 位置：第 1 節，現在 `irq` 的位置。舊圖沒有畫 CQ，正好缺了這一節的問題。
- 內容草稿：網卡 → CQ 5、CQ 9（CQ 12 沒事）→ EQ 裡的 5、9 → 中斷處理函式 → NAPI。
- 圖後一句補函式名：處理函式是 `mlx5_eq_comp_int()`，它呼叫每個 CQ 的 `mlx5e_completion_event()`；同一個 NAPI 被排兩次只算一次。
- 要讀的原始碼：`mlx5/core/eq.c` 的 `mlx5_eq_comp_int()`；`en_txrx.c` 的 `mlx5e_completion_event()`；`en_main.c` 的 `mlx5e_open_channel()`。

#### 圖 2：sq（tree，取代 sq，沿用 id）
- 看完會懂：三種送出來源各走各的佇列；一般 RQ 和 XSK RQ 的 `XDP_TX` 走同一個。
- 位置：第 2 節，現在 `sq` 的位置。舊表格描述的是「誰放進哪裡」，屬於形狀。
- 內容草稿：左 rq、xskrq、別的裝置、AF_XDP 的 TX ring；右 `rq_xdpsq`、`xdpsq`、`xsksq`。
- 圖後補上 `ndo_xdp_xmit` 這個名字（舊表格有）。
- 要讀的原始碼：`en.h` 的 `struct mlx5e_channel`；`en_main.c:719` 和 `en/xsk/setup.c:77` 的 `rq->xdpsq = &c->rq_xdpsq`。

#### 圖 3：hold（timeline，新增）
- 看完會懂：`frags++` 讓 RQ 放手時少還一份引用，頁留到送完才回收。
- 位置：第 3 節，第 53 行 `mlx5e_handle_rx_cqe()` 的程式碼之後。
- 內容草稿：上半 RQ、網卡、這頁三列，頁留到送完。下半標「假設沒有 `frags++`」，RQ 放手就回收，網卡還在讀。
- 計算依據：頁一開始預付 `MLX5E_PAGECNT_BIAS_MAX` 份引用。RQ 放手時還 `BIAS_MAX − frags` 份，剩下 1 份給送出那邊。
- 要讀的原始碼：`en_rx.c` 的 `mlx5e_handle_rx_cqe()`、`mlx5e_page_release_fragmented()`；`en/xdp.c` 的 `mlx5e_free_xdpsq_desc()`。

#### 圖 4：pick（tree，新增）
- 看完會懂：每顆 CPU 只用自己編號的佇列，所以不用鎖；channel 比 CPU 少時，多出來的 CPU 沒有佇列可用。
- 位置：第 6 節，第 91 行「一顆 CPU 一個 `xdpsq`……」那段之後。
- 內容草稿：CPU 0–2 對到 channel 0–2，CPU 3 回 `-ENXIO`。
- 要讀的原始碼：`en/xdp.c` 的 `mlx5e_xdp_xmit()`。

#### 不加圖的節
- 第 4 節：開關 bit 的順序，正文一句話說完，讀者走完才拆見 Ch10 第 2 回。
- 第 5 節：基底結構放開頭，程式碼和實測偏移已經說清楚。

### 跨章分工（新增的主題）
- 描述資訊放進 buffer 的 headroom：第 2 回 `frm`。page pool 兩層：第 2 回 `pp`。
- 先排入、poll 結束前沿 flush list 送：第 3 回 `bulk`。poll 本身保護 map 指標：第 3 回 `safe`（Ch21 可引用）。
- 四個 ring 的循環：第 4 回 `loop`。索引一直加、相減分滿和空：第 4 回 `idx`（Ch22 第 1 回、Ch24 第 6 回可引用）。先要歸還的名額再送：第 4 回 `cq`。
- 換 buffer 來源前先清空 ring：第 5 回 `swap`。arm64 核心映像在 vmalloc 區間：第 5 回 `kimg`。
- 送出中的頁留一份引用：第 6 回 `hold`。

### 正文修正
1. `ch03-redirect.js:19`（用詞）：「搶占」→「搶佔」。
2. `ch06-mlx5.js:68`（用詞）：「對映」→「映射」。
3. 「回 N」：給讀者看的檔案裡沒有。只有 `progress.md:2`「回 1–6」，不給讀者看，可不改。
4. `ch03-redirect.js:35`（P2，由 `bulk` 取代解決）：caption「滿 16 個就當場送掉一批」。`bq_enqueue()` 是放入前檢查 `count == 16`，第 17 個來才送。新的圖後文字照這個寫。
5. `ch04-af-xdp.js:69`（P2）：「NAPI 這一批全部處理完，才一次推進 RX 的 producer 和 fill ring 的 consumer」→「NAPI 這一批全部處理完，才推進 RX 的 producer，並補齊 fill ring 的 consumer」。`xskq_cons_get_entries()` 在私有快取用完時會先公布 consumer，`rx.html` 也演過批次中途變成 2。
6. `ch02-driver.js:56`（P2）：「headroom 小於 sizeof(xdp_frame) 時轉換失敗」→「headroom 扣掉 metadata 後小於 sizeof(xdp_frame) 時轉換失敗」。依 `xdp_update_frame_from_buff()`。
7. `ch06-mlx5.js:33`（P2）：「poll 的順序是先回收送出完成，再收包」漏了例外。`mlx5e_napi_poll()` 裡 `xsksq` 的完成是收包之後才回收。改成「先回收一般 TX 和兩個 XDP SQ 的送出完成，再收包；`xsksq` 的完成在收包之後回收」。
8. `ch06-mlx5.js:32`（P2，由 `sq` 取代解決）：`rq_xdpsq`「這個 channel 的 RQ」沒說 `xskrq` 也用它。依 `en/xsk/setup.c:77`。
9. `ch06-mlx5.js:52`（P2）：「引用加一，送完成回收時才還」→「`frags` 加一，RQ 放手時就少還一份引用，這一份等送完才還」。頁的引用是預付的，這裡沒有真的增加引用計數。
10. `ch01-hook.js:86`（P2）：「換程式時它暫停所有 RX queue」→「換程式和拿掉程式時，它都先暫停所有 RX queue」。`virtnet_xdp_set()` 在兩種情況都先呼叫 `virtnet_rx_pause_all()`。
11. `ch05-zero-copy.js:103`（P2）：「三次都失敗」和前一句「`auto iommu` 成功但 `zerocopy=0`」衝突 →「三次都沒有拿到 zero-copy」。
12. `ch04-af-xdp.js:42`（P2）：「在 arm64 上會讀到舊 descriptor」→「在 arm64 上可能讀到舊 descriptor」。本章沒有實測。

### 主 agent 定案（2026-12-25）
- 做 19 張：第 1 回 buf、modes、bound；第 2 回 pp、frm（動畫）、grow；第 3 回 bulk（動畫）、safe、cpu；第 4 回 loop、idx、cq（動畫）；第 5 回 two、swap（動畫）、kimg；第 6 回 irq、sq、hold、pick。
- 正文修正 1、2、4–12 全部採用，由該回製作者改。
- legend 最多三句。沒有重點行的步驟要在 legend 說原因。一步只變一件事，同一件事的因果可以同時變。

### 補圖結果（2026-12-25）
- 19 張圖：動畫 frm、bulk、cq、swap；其餘是靜態圖。取代舊圖 q-bq、rxloop、txloop 和送出佇列的表格。沒有刪掉新圖。
- 事實審查：2 個 P1 已修（`buf` 的保留區是留給 `skb_shared_info`，不是原地變 `sk_buff`；`kimg` 的「=m 檢查擋不到」只在沒開 KASLR 時成立）、4 個 P2 已處理。
- 新手審查：2 個 P1 已修（`swap` 的 UMEM 框改成 fill ring；`buf` 的 metadata 標成可讀寫）。P2 沒採用：`bound` 的封包長度維持 60；`frm` 有 5 步沒有重點行，圖說已說明。
- 未驗證：`frm` 第 5–8 步、`grow`、`swap`、`kimg` 的 =m、`safe` 下半、mlx5 四張圖、`cq` 的 CQ 滿，都是讀碼結論。別的裝置在 redirect 時還會讀 `rq->xdp_prog`，也是讀碼推論。
