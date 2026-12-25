# Ch21 eBPF 進度

## 完成
- series.json、回 1–6、lab（series.json 的 `lab`）。
- codeviz/21-ebpf/：intro、overview、verifier（明細）。
- apps/ch21-lab/：`build.sh`（VM 內建置 initramfs 到 /var/tmp/linux-tutor-ch21*.cpio）、`run.sh`。
- verify/ch21-{check,loop,life,jit,maps}-b3：5 項都 ok（需先跑 build.sh）。
- build：code-story 0 fail 0 warn；code-walkthrough 3 頁 ok。截圖：每回桌機、回 6 手機寬。

- 審查意見 P1-1 到 P1-4、P2 已修（新增 linked_mov / linked_and 量測：run.sh linked）。

## 未確認（正文已標）
- 回 1：XDP link 在 loader 結束後的拆除（只讀原始碼）。
- 回 2：`bpf_xdp_adjust_head` 後用舊指標被拒、非 root 路徑、unreachable insn、`len = data_end - data` 寫法。
- 回 3 §3.1：`x &= 8; if (x > 0)` 的分支裡，log 是否把 x 印成常數 8。用 v7.4 的 tnum、cnum、`reg_bounds_sync()` 在使用者空間算出 8，沒有跑 verifier。
- 回 4：`infinite loop detected` 訊息、open-coded iterator 實驗。
- 回 5：`BPF_PROBE_MEM` 的 xlated、kallsyms 裡的 `bpf_prog_<tag>_<name>`。
- 回 6：htab `goto again` 重走、刪除後元素被重用的時序。

## 剩餘
- 獨立複審（主 agent 安排）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch21-*`、`apps/ch21-lab` 的程式、`codeviz/21-ebpf/` 的產生器。
`codeviz/21-ebpf/verifier.html` 已逐步演過「R1–R3 怎麼變、range 變成 14、讀 offset 12 通過或被拒、兩次 safe」，`overview.html` 演過載入主線。這兩段不重做成動畫。
18 張草稿在主 agent 暫存目錄的 `plan/21-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過截圖（`plan/21-shots/`）。4 個動畫和 `hold`、`mm` 另以寬 358 深色截圖。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
每張圖前用一句 `.p()` 說要看什麼，圖後一句接結論。
ref：全章沒有 `r()`、`data-ref`、`refs:`、`data-state` 指到任何圖。**沒有 ref 要改。**

引用不重畫：
- 節點被重用、跟著走到別的串列、尾端號碼不對就重查：Ch19 第 1 回 `nulls`。第 6 回移除 `nul`，改成引用。
- 先佔格子再填、讀者停在沒寫完的那一格：Ch17 第 1 回 `nmi`。第 6 回 `rb` 圖後加引用；`rb` 的重點是叫醒誰。
- 讀者與寬限期：Ch10 第 2 回 `gp`。第 1 回 `hold` 圖後加引用。
- 例外表 fixup：Ch5 第 3 回 `fix`。第 5 回第 32 行後加引用。
- 同一顆 CPU 上加一被插隊：Ch10 第 6 回。第 6 回第 36 行後加引用，不畫。

### 第 1 回 把一支程式交給核心
- 最難懂的一點：指令裡的位移是暫定的，改它的依據是名字；引用數到 0 之後還不能馬上釋放。

#### 圖 1：relo（tree，取代 relo，沿用 id）
- 看完會懂：.o 檔裡除了指令，還有一筆「這條要什麼」的紀錄。libbpf 用名字去目標核心的 BTF 查，再改指令。
- 位置：第 2 節，第 31 行「核心建置時把 BTF 放進 image……」那段之後、程式碼之前。第 1 節的舊 `relo` 移除。
- 內容草稿：上面一框是 .o 檔，指令（位移 4）和紀錄（task_struct 的 tgid）。紀錄往下「用名字找」到目標核心的 BTF（1660），再到改好的指令（位移 1660）。
- 舊 caption「off 欄位是 16 bit，超過 32767 就不能這樣改」改成圖後一句正文，要保留。
- 要讀的原始碼：`tools/lib/bpf/relo_core.c` 的 `bpf_core_calc_relo_insn()`、`bpf_core_patch_insn()`。

#### 圖 2：hold（timeline，取代 life）
- 看完會懂：fd 和掛載各算一個持有者。數到 0 時可能還有 CPU 在跑，等寬限期過了才釋放。
- 位置：第 5 節，現在 `life` 的位置。
- 內容草稿：六列。fd、掛載、持有者數（1、2、1、0）、CPU 0 正在執行、寬限期、程式碼的記憶體。
- 圖後一句：GDB 量到的 2、1、0 是 fd 加 pin，走法相同。再加一句引用 Ch10 第 2 回。
- 「持有者數」不是 XDP 掛載時的 refcnt：掛載時 driver 端另外握引用，legend 已寫。
- 要讀的原始碼：`kernel/bpf/syscall.c` 的 `__bpf_prog_put()`、`bpf_prog_put_deferred()`、`__bpf_prog_put_noref()`、`bpf_link_dealloc()`。

#### 不改的舊圖
- caps、hk、att：查值和比較屬性的表。

### 第 2 回 讀之前先證明讀得到
- 最難懂的一點：一次比較，只有其中一邊得到證明，而且同 id 的指標一起得到。

#### 圖 1：fork（tree，新增）
- 看完會懂：比較不成立的那邊，r1 和 r3 的 range 都變 14；成立的那邊，r1 還是 0，只有 r3 被標成超過結尾。
- 位置：第 3 節，第 64 行「重點有兩個……」那段之後。
- 內容草稿：上面是 `if r3 > r2`，左右兩框各放 r1、r3。
- 和 `verifier.html` 的差別：那一頁一步只看得到一條路，這張把兩邊並排。
- range 是從封包開頭算。r3 自己在 +14，所以不能寫成「r3 可讀 14 bytes」。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `try_match_pkt_pointers()`、`find_good_pkt_pointers()`、`mark_pkt_end()`。

#### 圖 2：bill（tree，新增）
- 看完會懂：拿到引用就記一筆。NULL 的那條路自動刪掉；其他路沒有還，結束時就被拒絕。
- 位置：第 5 節，第 99 行「`leak` 那支只是少呼叫……」那段之後。
- 內容草稿：acquire 後分成 NULL 和不是 NULL。後者再分成有還、忘了還。最下面是通過、通過、拒絕。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `mark_ptr_or_null_regs()`、`check_reference_leak()`。

#### 圖 3：stale（tree，新增）
- 看完會懂：緩衝區搬家後，暫存器裡的舊位址指向已釋放的記憶體，所以 verifier 把封包指標全部作廢。
- 位置：第 6 節，第 106 行 `clear_all_pkt_pointers()` 程式碼之後。
- 內容草稿：左右兩欄，呼叫前、呼叫後。`ctx->data` 改指新的，r6 還指著舊的。
- 圖後一句：verifier 只知道這個 helper 可能搬，所以沒搬也一樣作廢。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `clear_all_pkt_pointers()`；`net/core/filter.c` 的 `bpf_skb_pull_data()`。

#### 不改的舊圖
- pipe：只講六個階段的先後和哪一回會講，看標籤就夠。
- log：指令和狀態逐行對照，查值用。
- three：三種寫法代入同一條不等式。封包格子的圖在 `verifier.html`。

### 第 3 回 用範圍代替數值，用比較省掉路徑
- 最難懂的一點：為什麼可以停，以及 precise 為什麼要事後才往回補。

#### 圖 1：lk（tree，取代 lk，沿用 id；同時取代 ml）
- 看完會懂：`r2 = r0` 之後比較 r2，r0 也收窄；中間多一條 `r2 &= 1`，關係就斷了。
- 位置：第 3 節，第 53 行「連結只在……」那段之後，現在 `ml` 的位置。舊 `lk` 移除。
- 內容草稿：左右兩欄，對應 `linked_mov` 和 `linked_and`。
- 舊 `lk` 用 r1、r2 和 id=7，與正文、實驗的 r0、r2、id=1 不一致，新圖統一。
- `ml` 表的 log 字串在這一節的 proof 已有，不會遺失。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `sync_linked_regs()`、`clear_scalar_id()`、`check_cond_jmp_op()`。

#### 圖 2：cover（tree，新增）
- 看完會懂：舊的範圍裝得下新的才能停；舊的沒標 precise 就不比範圍。
- 位置：第 4 節，第 78 行「第一個判斷是整個效能的關鍵……」那段之後。
- 內容草稿：同一把尺。舊 0～15，新 A 3～7 停，新 B 0～20 繼續走。下半是沒標 precise 的情形。
- 要讀的原始碼：`kernel/bpf/states.c` 的 `regsafe()`、`states_equal()`。

#### 圖 3：mp（anim，取代 mp，沿用 id）
- 看完會懂：值被用在安全判斷時，才沿原路退回去，把每個存檔裡的 r1 標成重要。之後別條路到這裡就要比範圍。
- 位置：第 6 節，現在 `mp` 的位置（第 101 行之後）。
- 步驟草稿：
  1. 走到 43，r1 = 8 當位移，在 16 bytes 內。（重跑 `run.sh loop` 的 log 為準，規劃時誤寫 6）
  2. 開始追 r1。34 到 43 之間有 3 次加法（35、39、42），繼續。`backtrack_insn()`
  3. 退到存檔，r1 補上 P。`bpf_mark_chain_precision()`
  4. 再退 4 次加法，還是 r1。
  5. 更早的存檔也補 P。
  6. 15 是常數，沒有要追的，停。
  7. 另一條路到同一個存檔點，r1 = 4。
  8. 有 P 就要比範圍，5 裝不下 4，要自己走完。`regsafe()`
- `15`、`42`、`43`、`P5` 取自舊 `mp` 表引用的 log。存檔 r1 = 1 的位置、另一條路的 r1 = 4 是照規則補的例子，製作時重跑 `run.sh loop` 對一次，對不上就在 legend 寫「示意」。
- 要讀的原始碼：`kernel/bpf/backtrack.c` 的 `bpf_mark_chain_precision()`、`backtrack_insn()`；`kernel/bpf/states.c` 的 `regsafe()`。

#### 圖 4：lat（tree，新增）
- 看完會懂：路徑數是 2 的 k 次方，但 acc 只有 k + 1 種值，所以要分開走的只有 k + 1 份。acc 不重要時只剩 1 份。
- 位置：第 6 節，第 115 行「第二、三列比第一列多……」那段之後，`cnt` 表留在原處。
- 內容草稿：左邊三角形，每層 1、2、3、4 個值；右邊一直線。
- 要讀的原始碼：`kernel/bpf/states.c` 的 `bpf_is_state_visited()`（存檔要隔至少 2 次跳躍和 8 條指令）。

#### 不改的舊圖
- reg：欄位表。br：一次比較分成兩份範圍，方塊已經夠清楚。
- dead：清理前後可以切換，只有三格。cnt、cmp：查值和比較表。
- 環狀的弧（cnum）不加圖：它是欄位的表示法，後面只用到上下界；繞回的圖在 Ch16 第 2 回 `turn`。

### 第 4 回 迴圈要能被證明會結束
- 最難懂的一點：一百萬圈為什麼走一次本體就夠。

#### 圖 1：open（tree，新增）
- 看完會懂：迴圈裡的舊狀態自己還沒走完，拿它當證明等於自己證明自己。
- 位置：第 3 節，第 40 行「用 `EXACT` 比較是必要的……」那段之後。
- 內容草稿：左邊分支會合，舊狀態底下都走完；右邊迴圈，舊狀態、本體、目前狀態連成一圈。
- 例外寫在 legend：算得出圈數的迴圈和 iterator 不靠這條，它們已經另外知道會結束。
- 要讀的原始碼：`kernel/bpf/states.c` 的 `bpf_is_state_visited()`。

#### 圖 2：wd（anim，取代 wd，沿用 id）
- 看完會懂：先算出圈數，再把 sum 放寬成所有圈的範圍。這一份走一次就回到原樣，所以停。
- 位置：第 4 節，現在 `wd` 的位置（第 54 行之後）。
- 步驟草稿：
  1. 第一次到迴圈頭，sum = 0。`handle_loop_entry_exit()`
  2. 算出 1,000,000 圈。`bpf_compute_loop_iters()`
  3. 存下放寬前的樣子。`bpf_split_cur_state()`
  4. 放寬成 0～2999997，3 的倍數。`bpf_widen_scev_regs()`
  5. 放寬後的也存一份。`bpf_is_state_visited()`（`need_loop_checkpoint()` 成立）
  6. 走一次本體，3～3000000。
  7. 回到迴圈頭，夾回 0～2999997。`bpf_clamp_scev_regs()`
  8. 和存下的一樣，停。
- 圖後一句對上實測：8 條指令各走一次，加上回到迴圈頭那次，共 9。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `handle_loop_entry_exit()`、`maybe_clamp_scev_regs()`；`kernel/bpf/scev.c` 的上列函式和 `linear_bounds()`。

#### 圖 3：iter（tree，取代 iter，沿用 id）
- 看完會懂：每次到 `_next` 都分成「沒了」和「還有」兩條。i 放寬成任意值之後，下一次就和上次一樣，可以停。
- 位置：第 5 節，現在 `iter` 的位置；改放到第 77 行「收斂靠……」那段之後。
- 內容草稿：第 1 次 i = 0、第 2 次 i = 1、第 3 次 i = 任意值、第 4 次一樣就停。前三次各有一條走到出口。
- 圖後補名稱：「當作回 NULL」是 DRAINED，「還有元素」是 ACTIVE。
- 要讀的原始碼：`kernel/bpf/verifier.c` 的 `process_iter_next_call()`、`widen_imprecise_scalars()`；`kernel/bpf/states.c` 的 `is_iter_next_insn()` 分支。

#### 不改的舊圖
- un、st：查值表。

### 第 5 回 改寫成機器看得懂的樣子
- 最難懂的一點：JIT 為什麼要走三趟，為什麼要寫在另一塊再搬。

#### 圖 1：ctx（tree，新增）
- 看完會懂：`xdp_md` 只是格式，記憶體裡沒有。讀一個欄位，實際是沿 `xdp_buff` 到 `xdp_rxq_info` 讀兩次。
- 位置：第 1 節，第 17 行「`rx_queue_index` 更遠……」那段之後、`xl` 表之前。
- 內容草稿：上面是程式寫的（+16），下面是改寫後的（+32 rxq，再 +8 queue_index）。
- 要讀的原始碼：`net/core/filter.c` 的 `xdp_convert_ctx_access()`；`include/net/xdp.h` 的 `struct xdp_buff`、`struct xdp_rxq_info`。

#### 圖 2：idx（tree，取代 arr）
- 看完會懂：查 array 只是比上限、乘大小、加起來，所以不用呼叫函式。
- 位置：第 3 節，現在 `arr` 的位置。
- 內容草稿：上面一條是 `bpf_array`，304 之後接 4 個元素。key = 2 算出位址，key = 4 得 NULL。
- 圖後把三個動作對回 xlated 的 `r1 += 304`、`if r0 >= 0x4`、`r0 <<= 3`（第 46 行已有，接一句即可）。
- 要讀的原始碼：`kernel/bpf/arraymap.c` 的 `array_map_gen_lookup()`。

#### 圖 3：jit（anim，新增）
- 看完會懂：先知道長度才能配置，先知道位置才能填跳躍，全部寫好才一次搬進不能寫的執行區。
- 位置：第 4 節，第 62 行「第一趟不寫任何東西……」那段之後。
- 步驟草稿：
  1. 往後跳幾條，還不知道。
  2. 第一趟只數，得到上限。`build_body()`（`ctx->image` 是 NULL）
  3. 配置暫存區和執行區。`bpf_jit_binary_pack_alloc()`
  4. 第二趟定位置：26、28、29、35。`ctx.write = false`
  5. 第三趟填跳躍：35 − 27 = 8。`bpf2a64_offset()`
  6. 46 條寫進暫存區。
  7. 複製到執行區。`bpf_jit_binary_pack_finalize()`
  8. `bpf_func` 指向執行區。
- 位置來自 `verify/ch21-jit-b3.expected` 的第 26–35 條。第一趟的上限沒有量過，不寫數字。
- 第 5 節之後的 W^X（第 99 行）可以回指這張圖，用文字「第 4 節的動畫」，不要用 ref。
- 要讀的原始碼：`arch/arm64/net/bpf_jit_comp.c` 的 `bpf_int_jit_compile()`、`build_body()`、`emit()`、`bpf2a64_offset()`；`kernel/bpf/core.c` 的 `bpf_jit_binary_pack_finalize()`。

#### 不改的舊圖
- xl、regmap：對照表。call：呼叫層次。
- pack：多支程式共用一頁、空隙填 BRK，是 `jit` 沒有的內容。手機要捲，但只有四格，看標籤就懂。

### 第 6 回 讓資料活過一次執行
- 最難懂的一點：lookup 拿到的指標為什麼不會壞，卻可能讀到別人的值。

#### 圖 1：upd（anim，新增；同時取代第 5 節的 reuse）
- 看完會懂：換下來的舊元素直接變成下一次更新的新元素，沒有等寬限期。手上的指標還能讀，但內容換了主人。
- 位置：第 4 節，第 61 行「但這不是 RCU 更新……」那段之後。
- 步驟草稿：
  1. 程式拿到指向元素甲的指標。備用格有元素乙。
  2. 更新 key 7，拿走乙。`alloc_htab_elem()`
  3. 在乙寫好新值。
  4. 乙插到桶頭。`hlist_nulls_add_head_rcu()`
  5. 拿掉甲。`hlist_nulls_del_rcu()`
  6. 甲放進備用格。`htab_map_update_elem()`
  7. 同一顆 CPU 更新已存在的 key 9，拿到甲並重寫。
  8. 程式再讀，讀到 key 9 的值。
- 第 5 節移除 `reuse`，第 73 行後加一句：「刪除也一樣，只是甲放回的是 freelist，不是備用格。」
- 要讀的原始碼：`kernel/bpf/hashtab.c` 的 `htab_map_update_elem()`、`alloc_htab_elem()`、`free_htab_elem()`。

#### 圖 2：rb（tree，取代 rb，沿用 id）
- 看完會懂：讀者停在最前面沒寫完的那筆。後面的先提交也不叫醒它，那一筆提交時才叫醒，一次讀完。
- 位置：第 6 節，現在 `rb` 的位置（第 91 行之後）。
- 內容草稿：上下兩個時刻，各三筆記錄。上面第 1 筆還在寫，下面第 1 筆提交。
- 圖後補名稱：「讀到這裡」是 `consumer_pos`，「劃到這裡」是 `producer_pos`，「還在寫」是 BUSY bit。再引用 Ch17 第 1 回 `nmi`。
- 舊 caption 的「資料頁映射兩次」由圖 3 說明。
- 要讀的原始碼：`kernel/bpf/ringbuf.c` 的 `__bpf_ringbuf_reserve()`、`bpf_ringbuf_commit()`；`tools/lib/bpf/ringbuf.c` 的 `ringbuf_process_ring()`。

#### 圖 3：mm（tree，取代 perm）
- 看完會懂：user space 只能寫 consumer_pos 那一頁。同一批資料頁接兩次，跨過尾端的記錄讀起來仍然連續。
- 位置：第 7 節，現在 `perm` 的位置（第 112 行之後）。
- 內容草稿：左邊四段位址，右邊三頁，兩段資料指向同一頁。黃色是一筆跨尾端的記錄。
- 要讀的原始碼：`kernel/bpf/ringbuf.c` 的 `struct bpf_ringbuf`、`bpf_ringbuf_area_alloc()`、`ringbuf_map_mmap_kern()`。

#### 移除的舊圖
- nul：只有一條直線，看不出為什麼會走錯。主題已在 Ch19 第 1 回 `nulls`。第 46 行後加一句引用，舊 caption 和第 46 行重複，不用留。
- reuse：由 `upd` 接手。

#### 不改的舊圖
- own：兩個持有者指向一個 map，沒有時間變化。

### 跨章分工（新增的主題）
- 用名字改位移（CO-RE）：第 1 回 `relo`。沒有持有者後還要等正在跑的 CPU：第 1 回 `hold`。
- 借一筆記一筆、每條路都要還：第 2 回 `bill`。
- 舊狀態裝得下新狀態：第 3 回 `cover`。事後往回補標記：第 3 回 `mp`。路徑會合成 k + 1 種：第 3 回 `lat`。
- 祖先狀態不能當證明：第 4 回 `open`。放寬迴圈變數：第 4 回 `wd`。
- JIT 三趟和搬到執行區：第 5 回 `jit`。
- 換下來的元素馬上重用：第 6 回 `upd`。資料頁接兩次：第 6 回 `mm`。

### 正文修正
行號是規劃當下的，已逐行看過內容。
1. P1，`ch06-maps.js:55`、`:60`、`:66`、`series.json:217`：正文說更新途中「一直找得到」「保住查找不落空」。不成立。讀者已經走過桶頭、站在前面的別的元素上時，新元素插在它後方，接著舊元素被拿掉，它走到尾端兩個都沒看到。尾端桶號正確，不會重查，回 NULL。依據：`kernel/bpf/hashtab.c` 的 `htab_map_update_elem()`（先 `hlist_nulls_add_head_rcu()`，再 `hlist_nulls_del_rcu()`）和 `lookup_nulls_elem_raw()`。這是讀原始碼的推論，沒有實測。
   - `:55` →「更新途中，查找這個 key 的人幾乎都找得到元素。」
   - `:60`「走這條鏈的查找找得到其中一個。」→「從桶頭開始走的查找會先遇到新的。已經走過桶頭、還沒走到舊元素的查找，可能兩個都錯過，回 NULL。所以程式要處理查不到。」
   - `:66`、`series.json:217`「保住查找不落空」→「讓查找落空的空窗變得很小」。
2. P2，`ch04-loops.js:54`：「存一個檢查點，然後……放寬……再回到迴圈頭時就被檢查點蓋住」。先存的那份是放寬前的，蓋不住。蓋住它的是放寬後再存的那一份，而且回來時會先夾回範圍。依據：`handle_loop_entry_exit()`、`need_loop_checkpoint()`、`bpf_clamp_scev_regs()`。改成「算得出來，先存一份放寬前的狀態，再把會變的暫存器放寬成整個迴圈可能出現的範圍，也存一份。走一圈回到迴圈頭時，範圍夾回來，就和放寬後那份一樣。」
3. `ch06-maps.js:36`、`:37`：「可以被搶占」「可搶占」→「搶佔」，共 2 處。
4. `ch06-maps.js:62`：「死鎖」→「死結」，1 處。
5. `ch06-maps.js:44`：「（Ch10）」→「（Ch19 第 1 回）」。Ch10 沒有 `hlist_nulls`。
6. `ch06-maps.js:77`：「Ch11 的」→「Ch19 第 1 回的」。Ch11 沒有 `SLAB_TYPESAFE_BY_RCU`。
7. `ch01-load.js:95`：最後兩句 →「所以機器碼要等一個寬限期（grace period）才能收。會睡的程式用另一種 RCU，它的讀者可以睡，所以改用 <code>call_rcu_tasks_trace()</code> 等。」同節 `life` 圖的「RCU grace period」隨圖移除。
8. `ch06-maps.js:61`、`:73`：「grace period」→「寬限期」，和動畫一致。
9. 「回 N」指別回：六個 `chNN-*.js`、`series.json`、`codeviz` 產生器都沒有（已搜尋）。只有 `progress.md:4、8、13–17` 有，不給讀者看，可不改。
10. 用詞（跨章審查 E5「行程」），選做：`ch01-load.js:57、84、89、121、122`、`series.json:113` 的「程序」→「行程」。`:35` 的「載入程序」指載入器，要另外改成「載入程式」。

### 主 agent 定案（2026-12-25）
- 做 18 張：第 1 回 relo、hold；第 2 回 fork、bill、stale；第 3 回 lk、cover、mp（動畫）、lat；第 4 回 open、wd（動畫）、iter；第 5 回 ctx、idx、jit（動畫）；第 6 回 upd（動畫）、rb、mm。移除 `life`、`ml`、`arr`、`nul`、`reuse`、`perm`。
- 正文修正 1–8、10 全部採用，由該回製作者改；`series.json` 由主 agent 改。

### 補圖結果（2026-12-25）
- 18 張圖：動畫 mp、wd、jit、upd；其餘是靜態圖。取代 `life`、`ml`、`lk`、`mp`、`wd`、`iter`、`arr`、`rb`、`perm`、`relo`，移除 `nul`、`reuse`。沒有刪掉新圖。
- 事實審查：0 個 P1，9 個 P2 都已處理。新手審查：0 個 P1，9 個 P2；沒改的是手機上 `jit`、`mp` 整張偏長，和 `wd`、`jit` 前幾步的空白（要留位置給後面出現的方塊）。
- 正文 P1（規劃時發現）已修：hash map 更新途中，查找可能新舊兩個都錯過、回 NULL。
- 未驗證：查找落空、元素重用、`iter` 四次走法、`stale` 的時序都是讀碼結論；`mp` 第 8 步「沒有 P 就停」沒有實測。`run.sh` 的 life、ref、core、maps 和 GDB 量測這次沒有重跑。
