# Ch12 進度

## 完成
- 回 1-6（vma、fault-entry、demand、cow、rmap、tlb），build.js 0 fail 0 warn。
- codeviz/12-virtual-memory：intro、overview、cow（detail）。
- lab：apps/ch12-lab/lab.sh（16384 / 32 / 0 次 fault，三種都跑過）。

## 實測
- tools/vm.sh apps/ch12-lab/run.sh（輸出存 output-b1.txt）。
- tools/vm.sh apps/ch12-lab/gdb.sh（輸出存 output-rmap-b1.txt）。
- verify/run.sh ch12-fault-b1、ch12-tlbi-b1。

## 未確認
- 回 3：第一次換出後 SwapCached 204 kB 但 majflt=0 的細節；64kB mTHP。
- 回 4：子行程某一次多複製一份的原因；沿用後遠端 CPU 的 spurious fault。
- 回 5：B2 上回收與大量 exit 併行時 lockdep/KASAN 的結果。
- 回 6：TLBI/DSB 實際執行次數；釋放順序做錯時 KASAN 的反應。

## 剩下
- 無。等獨立審查。
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`apps/ch12-lab/output-b1.txt`、`codeviz/12-virtual-memory/` 的產生器、Ch4 第 3 回的 `cow`、`tlb`、`pin`，以及 Ch13 的圖清單。
`codeviz/12-virtual-memory/cow.html` 已經逐步演過 fork 後的 PTE、計數和 TLB。Ch4 第 3 回已經有 `cow`（誰複製）、`tlb`（fork 後要 flush）、`pin`（裝置釘住的頁）。第 4 回不重畫這三件事。
草稿在主 agent 暫存目錄的 `plan/12-figs.js`，下面每一張都已試畫並看過截圖。製作者仍要逐項對原始碼。
新圖的 ref 寫法是 `圖id-物件id`。寬度一律 390。
避開：Ch2 r5 `mn`（maple tree 節點）、Ch3 r2 `ttbr`、Ch4 r5 `lazy`、Ch5 r3 `fix`（例外表）、Ch5 r5 `ov`、Ch9 r5 `ring`、Ch10 r2 `gp`、Ch13 r5（swap 來回）。

### 第 1 回 位址空間是一本區間帳
- 最難懂的一點：解鎖時沒有碰任何 VMA，為什麼它們的寫鎖會一起失效。

#### 圖 1：mm（tree，取代 mm，沿用 id）
- 看完會懂：同樣是空的 PTE，在 VMA 裡就補一頁，不在 VMA 裡就是非法存取。
- 位置：第 1 節，現在 `mm` 的位置。舊圖只列三個欄位名稱，看不出兩本帳怎麼「對不上」。
- 內容草稿（`12-figs.js` 的 `mm`）：
  - 上排是 VMA：蓋住前 4 頁，第 5 頁沒有。
  - 中排是 PTE：第 1 頁有，其餘 4 頁空。
  - 下排是結果：第 1 頁直接用；第 2–4 頁缺頁後補一頁；第 5 頁收到 SIGSEGV。
- 保留舊圖的 caption。
- 要改的 ref（第 18、19 行）：`f-mt` → `mm-vma`；`f-pgd` → `mm-p0`；`f-lock` 移除。
- 要讀的原始碼：`arch/arm64/mm/fault.c` 的 `do_page_fault()`；`mm/memory.c` 的 `handle_pte_fault()`、`do_pte_missing()`。

#### 圖 2：split（timeline，取代 split，沿用 id）
- 看完會懂：權限不同就切開，又相同就併回，挖洞後兩邊不能併。
- 位置：第 4 節，現在 `split` 的位置。舊圖要按四次才看得完，手機上還要左右捲。新圖四個時刻一次比較。
- 內容草稿（`split`）：四列，VMA 數依序是 1、3、1、2。數字取自實測輸出。
- 要改的 ref（第 73 行）：`s-b` → `split-b2`。
- 要讀的原始碼：`mm/vma.c` 的 `is_mergeable_vma()`、`vma_modify()`、`vma_merge_new_range()`。

#### 圖 3：wl（anim，取代 wl，沿用 id）
- 看完會懂：鎖一個 VMA 是把總號抄進去。解鎖是總號加一，抄過的號碼全部對不上。
- 位置：第 5 節，現在 `wl` 的位置。舊表格只有一個 VMA，看不出「一次解開全部」。
- 步驟草稿（`wl`）：
  0. 總號 6，X、Y、Z 記著舊號碼 5、3、5。
  1. 拿到 mmap 寫鎖，總號變 7。還沒有人被鎖。
  2. 把 7 抄進 X，X 鎖住。
  3. 把 7 抄進 Y，Y 鎖住。Z 不用動。
  4. 總號變 8，X 和 Y 一起解鎖。
  5. 下一個寫者把總號變 9，留下的 7 仍然對不上。
- VMA 的舊號碼一定是奇數，不能照舊表寫 4（見最後的「正文錯誤」）。
- 圖後保留「兩個序號相等而且是奇數，代表寫鎖中」那一段，刪掉「表裡的數字是示意」。
- 要改的 ref：第 89 行 `w-1` → `wl-mm`；第 92 行 `w-3` → `wl-mm`。
- 要讀的原始碼：`include/linux/mmap_lock.h` 的 `mmap_write_lock()`、`vma_start_write()`、`vma_end_write_all()`；`mm/mmap_lock.c` 的 `__vma_start_write()`、`vma_seqcount_is_write_locked()`；`include/linux/mm_types.h` 的 `vm_lock_seq` 註解。

#### 不改的舊圖
- vf：欄位分類，查值用。
- mm3：一直線的步驟，正文已經說清楚兩種 callback 的先後，不是難點。
- rule：查「要拿哪把鎖」，查值用。

### 第 2 回 只鎖一段就能處理 fault
- 最難懂的一點：讀者加了計數以後，為什麼還要再比一次號碼；寫者怎麼趕走讀者。

#### 圖 1：par（timeline，新增）
- 看完會懂：有人在改 VMA X 時，碰 Y 的缺頁不用等，只有碰 X 的要等。
- 位置：第 3 節開頭，「來自 user mode 的 fault 先走捷徑」那一段之前。
- 內容草稿（`par`）：
  - 上半「假設只有 mmap_lock 一把鎖」：A 改 X；B 缺頁在 Y，要等 A 做完。
  - 下半「實際」：A 改 X；B 缺頁在 Y，馬上補頁；C 缺頁在 X，改去排 `mmap_lock`。
- 要讀的原始碼：`arch/arm64/mm/fault.c` 的 `do_page_fault()`；`mm/mmap_lock.c` 的 `lock_vma_under_rcu()`、`lock_mm_and_find_vma()`。

#### 圖 2：fp（tree，取代 fp，沿用 id）
- 看完會懂：查不到、鎖不到、範圍變了、下層要求重試，這四種都退回大鎖。權限不符直接送訊號，不退回。
- 位置：第 3 節，現在 `fp` 的位置。舊圖少了「查不到」和「範圍變了」兩條退路，也沒畫權限不符，手機上要左右捲。
- 內容草稿（`fp`）：左欄五步由上往下，右欄是每一步失敗的去處。
- 要改的 ref：第 57、62 行 `f-try` → `fp-try`；第 58 行 `f-fill` → `fp-fill`，`f-ok` 移除；第 62 行 `f-lock` → `fp-lock`，`f-chk` → `fp-rng`。第 57 行的 `chk` 可以加 `fp-perm`。
- 要讀的原始碼：`mm/mmap_lock.c` 的 `lock_vma_under_rcu()`；`arch/arm64/mm/fault.c` 的 `do_page_fault()`。

#### 圖 3：door（anim，新增）
- 看完會懂：寫者先用旗標擋住新讀者，等舊讀者走，再改用號碼擋人。所以讀者加完計數還要再比一次號碼。
- 位置：第 4 節，`__vma_start_exclude_readers()` 那段程式碼之後。
- 步驟草稿（`door`）：
  0. 讀者 A 正在用。寫者已經拿著 mmap 寫鎖，總號是 7，VMA 記著 5。
  1. 寫者在計數上加大旗標，新讀者加不了計數。
  2. 讀者 B 看到旗標，改走 `mmap_lock`。
  3. A 離開，叫醒寫者。
  4. 寫者把 7 抄進 VMA。
  5. 寫者拿掉旗標，開始改。
  6. 讀者 C 加計數成功，再比號碼，相等。它把計數減回去，改走 `mmap_lock`。
  7. 寫者放掉 mmap 寫鎖，總號變 8，讀者又可以進來。
- 圖後一句：加計數之前的那次比較只是省事，真正擋住 C 的是加完之後的這一次。
- 要改的 ref：第 89 行 `flag` 的 `q-2` 可以加上 `door-sg`。
- 要讀的原始碼：`mm/mmap_lock.c` 的 `vma_start_read()`、`__vma_start_exclude_readers()`、`__vma_start_write()`、`__vma_end_exclude_readers()`；`include/linux/mmap_lock.h` 的 `vma_refcount_put()`。

#### 圖 4：fv（tree，新增）
- 看完會懂：位址落在洞裡時，`find_vma()` 回傳後面那個 VMA。要自己比起點，才知道位址在不在裡面。
- 位置：第 5 節，「`find_vma()` 回傳的是」那一段之後。
- 內容草稿（`fv`）：甲在 VMA A 裡，可以用；乙在洞裡，拿到後面的 VMA B，非法；丙在堆疊下方，拿到堆疊，可以往下長。
- 四張圖都有各自的難點。主 agent 要減量時，先刪這張。
- 要讀的原始碼：`mm/mmap.c` 的 `find_vma()`；`mm/mmap_lock.c` 的 `lock_mm_and_find_vma()`。

#### 不改的舊圖
- entry：分派只有一層，圖夠清楚。
- acc：查「哪種存取要哪個權限」，查值用。
- seq：四個檢查各自防什麼，查值用，和程式碼逐行相連。`door` 教過程，不取代它。
- slow：三種情況對照實測路徑，查值用。

### 第 3 回 缺的是哪一種頁
- 最難懂的一點：兩個執行緒同時補同一頁，怎麼不會裝兩次。

#### 圖 1：race（timeline，新增）
- 看完會懂：兩邊都看到空的 PTE，各自備好一頁。後拿到鎖的人再看一次，發現變了，就丟掉自己那頁。
- 位置：第 2 節，「注意順序：走到分派之前」那一段之後，`disp` 之前。
- 內容草稿（`race`）：上列是 PTE，從「空」變成「指向頁 1」。執行緒 1：看到空、備好頁 1、鎖後裝上。執行緒 2：看到空、備好頁 2、等鎖、再看發現變了。
- 圖後一句：先備頁再拿鎖，是因為配置可能要睡，而拿著這把鎖不能睡。
- 要讀的原始碼：`mm/memory.c` 的 `do_anonymous_page()`（`pte_offset_map_lock()`、`vmf_pte_changed()`、`release:`）、`handle_pte_fault()`。

#### 圖 2：zero（tree，取代 zero，沿用 id）
- 看完會懂：讀過的頁都指到同一張零頁。寫了哪一頁，才只有那一頁換成自己的。
- 位置：第 3 節，現在 `zero` 的位置。舊圖是動作清單，看不出「很多 PTE 指同一張」。
- 內容草稿（`zero`）：上半 4 個 PTE 都唯讀，指向零頁。下半第 1 頁改指新的頁並可寫，其他不變。
- 要改的 ref：第 51 行 `z-zero` → `zero-z1`；第 54 行 `z-av` 移除，`z-new` → `zero-own`，`z-pte` → `zero-w1`；第 55 行 `z-new` → `zero-own`。
- 圖後補一句：下半的寫入走 `do_wp_page()`，因為 PTE 已經存在。
- 要讀的原始碼：`mm/memory.c` 的 `do_anonymous_page()`、`do_wp_page()`、`wp_page_copy()`（`pfn_is_zero`）。

#### 不改的舊圖
- walk：修過 OS 課的讀者知道多層 page table。這張只負責標出哪兩層可能是大頁，夠用。
- disp：PTE 狀態對函式，查值用。
- ord：三個條件依序檢查，不是難點。
- x：三種情況帶實測次數，查值用。
- swp：分支只有「swap cache 有沒有」，夠清楚。完整的換出和換回屬於 Ch13 第 5 回，圖後可加一句「完整過程見 Ch13 第 5 回」。
- 這一回不放 `anim`。

### 第 4 回 fork 之後的第一次寫入
- 最難懂的一點：換頁時為什麼要先把 PTE 清空，不能直接蓋成新的。
- 圖前可用一句引用「Ch4 第 3 回」：誰複製、fork 後的 flush、被裝置釘住的頁，那裡都有圖。這一回不放 `anim`。

#### 圖 1：ex（timeline，取代 ex，沿用 id）
- 看完會懂：fork 把獨占旗標清成 0。子行程換走以後，旗標不會自己變回 1，要等父行程寫入時數引用才設回來。
- 位置：第 3 節，現在 `ex` 的位置。舊圖把狀態畫成方塊，看不出旗標和「實際有幾個人在用」會不一致。
- 內容草稿（`ex`）：上列是誰指著 A（父；父、子；只剩父）。下列是旗標（1；0；還是 0；1）。三條直線是 fork、子寫入、父寫入。
- 要改的 ref：第 52 行 `ex-share` → `ex-f2`，`ex-pin` 移除；第 53 行 `ex-share` → `ex-f2`，`ex-pin` 改成純文字並引用「Ch4 第 3 回」。
- 要讀的原始碼：`include/linux/rmap.h` 的 `__folio_try_dup_anon_rmap()`；`mm/memory.c` 的 `do_wp_page()`（`SetPageAnonExclusive`）。

#### 圖 2：dec（tree，取代 dec，沿用 id）
- 看完會懂：依序問四個問題，就知道會沿用還是複製。
- 位置：第 4 節，現在 `dec` 的位置。舊表格漏掉「不是匿名頁一定複製」，也看不出先後。
- 內容草稿（`dec`）：1 共享映射？是→原頁改可寫。2 是匿名頁？否→複製。3 獨占旗標是 1？是→沿用。4 數引用，只剩自己？是→沿用，否→複製。
- 圖後保留 LRU 批次和 swap cache 會多算引用的那一段。
- 要改的 ref：第 65 行 `w-sh` → `dec-a1`，`ex` 的 `w-re` → `dec-q3`，`re` 的 `w-re` → `dec-a3`，`w-cp` → `dec-a5`；第 69 行 `w-cp` → `dec-a5`，`w-re` → `dec-a4`。
- 要讀的原始碼：`mm/memory.c` 的 `do_wp_page()`、`wp_can_reuse_anon_folio()`。

#### 圖 3：loose（timeline，取代 loose，沿用 id）
- 看完會懂：別顆 CPU 留著唯讀的舊翻譯，最壞是多 fault 一次，不會寫錯地方。
- 位置：第 5 節，現在 `loose` 的位置。舊表格描述的是時間上的先後。
- 內容草稿（`loose`）：PTE 從 RO 變 RW。CPU0 清掉自己的 TLB。CPU1 還是 RO，寫入時 fault，發現 PTE 早就可寫，清掉舊的後繼續。
- 圖後一句對照：Ch4 第 3 回的 `tlb` 是反方向，留著可寫的舊翻譯就會出錯。
- 「CPU1 多 fault 一次」沒有實測，legend 那句不能刪。
- 要改的 ref：第 82 行 `r-1` 移除，`r-2` → `loose-p2`；第 86 行 `r-2` → `loose-p2`，`r-3` → `loose-a2`。
- 要讀的原始碼：`arch/arm64/mm/fault.c` 的 `__ptep_set_access_flags_anysz()`；`mm/memory.c` 的 `handle_pte_fault()`、`fix_spurious_fault()`；`arch/arm64/include/asm/pgtable.h` 的 `flush_tlb_fix_spurious_fault`。

#### 圖 4：ord（timeline，取代 ord，沿用 id）
- 看完會懂：直接蓋掉 PTE，會有一段時間兩顆 CPU 看到不同的頁。先清空並失效 TLB，就沒有這段時間。舊頁最後才放手。
- 位置：第 6 節，現在 `ord` 的位置。
- 內容草稿（`ord`）：上半「假設直接蓋掉」，CPU1 還在用舊頁時 CPU0 已經用新頁。下半「實際」，PTE 經過「空」，兩顆 CPU 的 TLB 都清掉後才出現新頁；最下一列是舊頁，新 PTE 裝好後才放手。
- 舊表格第①列（拿鎖後確認 PTE 沒變）沒有進圖，圖後補一句，並引用第 3 回的 `race`。
- 要改的 ref（第 98 行）：`o-1` 移除；`o-2` → `ord-d2`；`o-3` → `ord-d3`；`o-4` → `ord-g2`。
- 要讀的原始碼：`mm/memory.c` 的 `wp_page_copy()`，特別是 `ptep_clear_flush()` 和 `folio_remove_rmap_pte()` 上面的兩段註解。

#### 不改的舊圖
- fk：四步一直線，不是難點。
- pte：三個位元的對照，查值用。

### 第 5 回 從實體頁找回所有映射
- 最難懂的一點：子 VMA 為什麼要同時掛在父的和自己的 anon_vma 上。

#### 圖 1：av（anim，取代 av，沿用 id）
- 看完會懂：從舊頁出發會看父子兩個 VMA。從子寫出的新頁出發，只看子 VMA。
- 位置：第 2 節，現在 `av` 的位置。舊圖把 `anon_vma_chain` 放在中間卻沒有連線，也沒有畫頁，看不出反查從哪裡開始。
- 步驟草稿（`av`）：
  0. fork 之前：舊頁 → 父的 anon_vma → 父 VMA。
  1. fork 出子 VMA，先掛到父的 anon_vma 上。
  2. 再給子 VMA 一個自己的 anon_vma。
  3. 子行程寫入，新頁記著子的 anon_vma。
  4. 回收舊頁：父子兩個 VMA 都會看。
  5. 子 VMA 的 PTE 已經改指新頁，看了 PTE 才知道，跳過。
  6. 回收新頁：只看子 VMA。
- 要改的 ref：第 30 行三個 `c-avc` → `av-pc`；第 33 行 `c-up` → `av-pc`，`c-root` → `av-pa`，`c-own` → `av-ca`；第 34 行同樣改法。
- 要讀的原始碼：`mm/rmap.c` 的 `anon_vma_fork()`、`anon_vma_clone()`、`__folio_set_anon()`、`rmap_walk_anon()`；`mm/page_vma_mapped.c` 的 `check_pte()`。

#### 圖 2：calc（tree，新增）
- 看完會懂：頁只記「第幾頁」。每個 VMA 用自己的起點加上差幾頁，就得到位址。VMA 搬家時不用改頁。
- 位置：第 3 節，「位址不存，用算的」那一段之後，`it` 之前。
- 內容草稿（`calc`）：直線標出第 102 頁。甲、乙都從第 100 頁開始，起點不同，各自加 2 頁。丙從第 104 頁開始，不會走到。
- 要改的 ref：第 51 行 `i-addr` 可以改指 `calc-ar`。
- 要讀的原始碼：`mm/internal.h` 的 `__vma_address()`、`vma_anon_address()`、`vma_filebacked_address()`；`mm/rmap.c` 的 `rmap_walk_anon()`。

#### 不改的舊圖
- two：一個指標分兩種去處，形狀清楚。
- it：匿名和檔案兩套名稱對照，查值用。
- u：五步一直線，和程式碼逐行相連。
- lk：三個檢查各保證什麼，查值用。
- 第 5 節的五行實測輸出不加圖，圖 1 已經說明為什麼走得到子行程。

### 第 6 回 讓舊翻譯失效
- 最難懂的一點：號碼用完重發時，沒有打斷任何 CPU，為什麼新主人不會用到舊翻譯。

#### 圖 1：asid（anim，取代 asid，沿用 id）
- 看完會懂：換世代時，正在跑的人保留號碼。每顆 CPU 在下次換人之前清自己的 TLB，所以重發的號碼不會撞到舊翻譯。
- 位置：第 1 節，現在 `asid` 的位置。舊圖有四個方塊，看不到號碼、CPU 和 TLB。
- 步驟草稿（`asid`，號碼縮成 3 個）：
  0. CPU0 跑 A，CPU1 跑 B，C 在睡。三個號碼都發出去了。
  1. CPU0 要換成 D，沒有空號。
  2. 世代加一。
  3. A 和 B 保留原號，3 號空出來。
  4. 替每顆 CPU 記下「要清 TLB」，不送 IPI。
  5. D 拿到 3 號，CPU0 清完 TLB 才跑 D。
  6. CPU1 繼續跑 B，沒有被打斷。
  7. CPU1 下次換人之前才清。
- 要改的 ref：第 19、20 行 `a-fast` → `asid-c1`，`a-gen` → `asid-g`，`a-flush` → `asid-m0`。
- 要讀的原始碼：`arch/arm64/mm/context.c` 的 `check_and_switch_context()`、`new_context()`、`flush_context()`。

#### 圖 2：early（timeline，取代 mg）
- 看完會懂：先釋放頁，別顆 CPU 會透過舊翻譯寫到別人的頁。先失效再釋放，兩段就不重疊。
- 位置：第 4 節，現在 `mg` 的位置。舊圖只有正確的順序，看不出錯了會怎樣。
- 內容草稿（`early`）：每半三列，CPU0、CPU1、這頁。上半的「舊翻譯還能寫」和「配給別人了」重疊；下半不重疊。
- 舊圖的「有人並行批次就清整個 ASID」正文第 72 行已經說明，不進圖。
- 要改的 ref：第 71 行 `m-nest` 移除，`m-2` → `early-d2`；第 74 行兩個 `m-2` → `early-d2`。
- 要讀的原始碼：`include/asm-generic/tlb.h` 開頭的註解；`mm/mmu_gather.c` 的 `tlb_flush_mmu()`、`tlb_finish_mmu()`。

#### 圖 3：bt（timeline，取代 bt，沿用 id）
- 看完會懂：每頁照樣廣播，但最後只等一次。等完之前，插進來的 munmap 要自己先清一次。
- 位置：第 5 節，現在 `bt` 的位置。舊表格描述的是時間重疊。
- 內容草稿（`bt`）：第一列每頁「廣播、等」。第二列連續三次廣播、等一次、釋放。第三列標出不安全的時段。第四列是插進來的 munmap。
- munmap 只知道「有過批次」，不知道批次等完了沒有，所以標籤不能寫「還沒等完」。
- 要改的 ref：第 86 行 `b-add` → `bt-b1`；第 87 行 `b-sync` → `bt-x`；第 90 行兩個 `b-chk` → `bt-g`。
- 要讀的原始碼：`arch/arm64/include/asm/tlbflush.h` 的 `arch_tlbbatch_add_pending()`、`arch_tlbbatch_flush()`；`mm/rmap.c` 的 `set_tlb_ubc_flush_pending()`、`flush_tlb_batched_pending()`；`mm/vmscan.c` 的 `shrink_folio_list()`。

#### 不改的舊圖
- seq：三條指令各做什麼，查值用。
- fl：旗標對照，查值用。

### 給 Ch13 第 5 回的草稿
- `12-figs.js` 的 `ch13_swp`（anim，8 步）：PTE 從指向頁變成記著格號，寫出，放掉，缺頁，照格號找 swap cache，沒有才讀磁碟並預讀隔壁。它的內容屬於 Ch13 第 5 回，Ch12 不用。

### 正文錯誤（製作者不要自己改，除非主 agent 授權）
1. `ch01-vma.js:94`：表格寫 VMA X 的 `vm_lock_seq` 是「4（舊值）」。這個值不可能出現。`include/linux/mm_types.h` 的 `vm_lock_seq` 註解寫「Assigned the (odd) mm seqcount on write lock」，`mm/mmap_lock.c` 的 `vma_seqcount_is_write_locked()` 註解寫 attached VMA 的偶數值只會是 0。換成圖 `wl` 後自然消失。
2. `ch04-cow.js:72`：複製的條件漏了「不是匿名頁」。`mm/memory.c` 的 `do_wp_page()` 要先通過 `folio_test_anon()`，所以零頁和私有映射的檔案頁一定複製。換成圖 `dec` 後自然消失。
3. `ch06-tlb.js:20`：「舊號碼全部作廢」不精確。`arch/arm64/mm/context.c` 的 `flush_context()` 會保留正在 CPU 上的 ASID，`new_context()` 讓它們沿用原號。建議改成「舊號碼要重新確認，正在 CPU 上跑的保留原號」。
4. `ch04-cow.js:103`（不精確）：只寫「減舊頁的 mapcount」。小頁能不能沿用看的是引用計數（`wp_can_reuse_anon_folio()` 的 `folio_ref_count()`），那個引用在 `wp_page_copy()` 更後面才放掉。原始碼註解本身用 mapcount 說明，所以不算錯。圖 `ord` 用「放手」一詞涵蓋兩者。

### 主 agent 定案（2026-12-25）
- 第 5 回 `av` 的步驟順序已改（以成品為準）：假如子還沒寫就回收舊頁，兩個 VMA 都會看；子寫入後，看 PTE 跳過；回收新頁只看子。理由：`try_to_unmap()` 拆完最後一個映射就停。
- 18 張全部採用，包含 `fv`。`ch13_swp` 交給 Ch13 第 5 回參考。
- 正文修正交給各回製作者（例外授權）：r6 第 20 行「舊號碼全部作廢」→「舊號碼要重新確認，正在 CPU 上跑的保留原號」；r4 第 103 行補「也放掉舊頁的引用」。其餘兩處隨新圖取代而消失。
- 用詞與引用（跨章審查）：r1 第 25 行「參考計數」→「引用計數」；r4 開頭加「Ch4 第 3 回看過 fork 的 COW，這回看判斷獨占的完整條件」（若已有回指就不重複）。

#### 補圖結果（2026-12-25）
- 完成 18 張：mm、split、wl（動畫）、par、fp、door（動畫）、fv、race、zero、ex、dec、loose、ord、av（動畫）、calc、asid（動畫）、early、bt。
- 事實審查：1 個 P1（第 6 回正文漏寫「換世代後每顆 CPU 第一次切換一定走慢路徑」，和 `asid` 相反），已改。新手審查：沒有 P1。P2 已處理。
- 正文修正：寫 fault 有四種可能（補上零頁和檔案頁）；拿不到 folio 的鎖也會複製；髒頁省不到批次失效的好處。
- 未驗證：`loose` 的另一顆 CPU 多 fault 一次；`early` 的錯誤順序；`bt` 實際合併幾次。都只有原始碼依據。
