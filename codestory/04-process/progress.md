# Ch4 進度

- [x] 第 1 回 one-kind-of-task。實測：`apps/ch04-lab/task.c`、`verify/ch04-task-b1`。
- [x] 第 2 回 copy-process。實測：`verify/ch04-fork-b1`。
- [x] 第 3 回 fork-cow。實測：`apps/ch04-lab/cow.c`。
- [x] 第 4 回 kernel-stack。實測：`apps/ch04-stack`。
- [x] 第 5 回 context-switch。實測：`verify/ch04-switch-b1`。
- [x] 第 6 回 switch-state。實測：`apps/ch04-lab/fp.c`。
- [x] codeviz：`intro`、`overview`、`cow`（detail 1 個）。
- [x] lab：`apps/ch04-lab/lab.sh`，2026-12-25 跑過 `/cow 10` 和 `/cow 200 1`（審查修正後重跑）。

## 未確認
- 第 1 回「不加參考保存 task 指標」、第 4 回「讀剛退出 task 的 stack」：需要 B2（KASAN）。
- `copy_process()` 的錯誤回收路徑沒有實際觸發。開 `CONFIG_FAULT_INJECTION` 後讓配置失敗可驗證。
- `ch04-lab`、`ch04-stack` 的位址、切換次數每次執行略有不同。

## 剩下
- chapter-review（由主 agent 派）。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。

## 補圖

共通：anim、tree、timeline 的 `data-ref` 寫成 `圖id-物件id`。取代舊圖時，同一節 `code` 的 `refs` 和 `r()` 都要改指新圖，否則 `emit()` 失敗。原始碼版本 v7.4，行號是規劃時看到的。

### 第 1 回 process 和 thread 是同一種東西
- 最難懂的一點：process 和 thread 的差別只在「指標指向同一份還是兩份」；以及拿著 task 的參考時，它的其他部分可能已經不在了。
#### 圖 1：share（tree，新增）
- 看完會懂：fork 和 pthread_create 都產生一個新的 `task_struct`，差別只在資源指標指向新的一份還是同一份。
- 位置：第 2 節「讓共享變成逐項的選擇」，`copy_mm()` 後面那段「第一個判斷是 kernel thread…」之後、「旗標不是任意組合」之前。
- 內容草稿：上下兩格，用無 label 的外框加標題文字。
  - 上格「fork()：沒有共享旗標」：左「父 task」、右「子 task」；中間兩欄，左欄「位址空間 mm」「檔案表 files」由父指向，右欄同名兩個方塊由子指向，sub 寫「複製的」。
  - 下格「pthread_create()：共享旗標」：左右各一個 task，中間只有一欄 mm、files，兩邊的箭頭都指向同一個方塊。
  - `hot`：下格的兩個共用方塊。
  - legend：「只畫兩種資源。fs、訊號處理函式也是各看一個旗標。fork 複製的是 mm 這個目錄，不是資料頁（第 3 回）。」
- 要讀的原始碼：`kernel/fork.c` 的 `copy_mm()`（`mmget(oldmm); mm = oldmm;` 對 `dup_mm()`）、`copy_files()`（`atomic_inc(&oldf->count)` 對 `dup_fd()`）。
- 注意：pthread 帶的旗標看正文 `flags` 表，圖上不重列。
#### 圖 2：life（timeline，新增）
- 看完會懂：`get_task_struct()` 只讓 `task_struct` 留著；在你放手之前，它的 mm、kernel stack、PID 可能都已經沒了。
- 位置：第 4 節「安全地拿住別的 task」，「用完一定要 put_task_struct()…」那一段之後。
- 內容草稿：橫軸是時間，四條 bar 都從左端開始：
  - 「`task->mm`」最短，結束在「`exit_mm()` 設成 NULL」。
  - 「kernel stack」結束在「最後一次切換之後」（`finish_task_switch()` 的 `put_task_stack()`）。
  - 「用 PID 找得到」結束在「父行程 wait 之後」（`release_task()`，拆除 PID 的是 `__unhash_process()` 的 `detach_pid()`）。
  - 「`task_struct`」最長，延伸到「你呼叫 `put_task_struct()`」，tone accent，`hot`。
  - 第四條下面標「你拿著參考」的區間：從第一段（task 還活著時）到 put。
  - legend：「示意，不按比例。父行程可能在最後一次切換之前就回收，這時 stack 和 PID 的先後相反。mm 可能還有別的 thread 在用，這裡只表示這個 task 的指標變成 NULL。最後的釋放還要等其他參考。」
- 要讀的原始碼：`kernel/exit.c` 的 `exit_mm()`、`do_exit()`（先 `exit_mm()`，後 `exit_notify()`，最後 `do_task_dead()`）、`release_task()`、`put_task_struct_rcu_user()`；`kernel/sched/core.c` 的 `finish_task_switch()`（`TASK_DEAD` 分支）。
#### 不改的舊圖：ts：欄位清單本來就該用 struct，第 1 節需要它。
#### 不改的舊圖：flags：查「哪個呼叫帶哪些旗標」，是查值，和 share 分工不同。

### 第 2 回 造出一個新的 task
- 最難懂的一點：子行程沒有執行過，卻會從 `fork()`「回傳」0。
#### 圖 1：first（anim，取代 ctx）
- 看完會懂：kernel 幫子行程準備兩份假的存檔，所以它第一次被排到時，會像「剛從 fork() 回來」一樣，只差 x0 是 0。
- 位置：第 5 節「安排子 task 第一次從哪裡開始」，放在原本 ctx 的位置（「pt_regs 的 x0 是系統呼叫的回傳值…」之後、「第一次切到它時…」之前）。
- 物件：上排「父的 pt_regs」（sub：x0＝舊值）、「子的 pt_regs」（sub：x0＝舊值）；下排「子的 cpu_context」（分兩格：pc、sp）、「CPU」（sub：正在跑別的 task）。初始隱藏：子的 pt_regs、cpu_context 的 pc 和 sp 的值、所有箭頭。
- 步驟草稿（`code.cite: arch/arm64/kernel/process.c`，步驟 6、7 不標 `line`）：
  1. 父行程在 fork 系統呼叫裡。它的 user 暫存器已經存在自己的 kernel stack 上（pt_regs）。
  2. `*childregs = *current_pt_regs();`：整份抄到子的 kernel stack 頂端。子的 user pc、sp 和父一樣。
  3. `childregs->regs[0] = 0;`：只改 x0。這一格是 fork() 的回傳值。
  4. `p->thread.cpu_context.pc = (unsigned long)ret_from_fork;`：第二份存檔給 context switch 用，寫「從 ret_from_fork 開始」。
  5. `p->thread.cpu_context.sp = (unsigned long)childregs;`：stack 指標指向子的 pt_regs，出現箭頭 cpu_context.sp → 子的 pt_regs。
  6. 子行程第一次被排到。CPU 載入 cpu_context：從 ret_from_fork 開始跑，sp 指向子的 pt_regs。
  7. ret_from_fork 收尾後回 user，從子的 pt_regs 載回暫存器：同一個 user 指令位置，x0＝0。
- `say` 不要寫「父回傳 PID」的先後，父和子誰先回 user 不固定。這件事寫在圖後那一句。
- legend：「只畫 fork 的 user task。x0 的舊值是系統呼叫的第一個參數。kernel thread 走另一個分支。省略 fp 和其他暫存器。」
- 舊 refs：`copy_thread()` 結尾那段 code 的 `m-pc`、`m-sp`，和正文的 `r('m-x0', …)`，分別改指新圖的 pc、sp、子的 pt_regs。
- 要讀的原始碼：`arch/arm64/kernel/process.c` 的 `copy_thread()`（428–538 行，先 `memset` 整個 cpu_context 為 0，所以 x19＝0）；`arch/arm64/kernel/entry.S` 的 `cpu_switch_to`、`ret_from_fork`（`bl schedule_tail`、`cbz x19, 1f`、`b ret_to_user`）。
#### 圖 2：seen（timeline，新增）
- 看完會懂：子行程有一小段時間「找得到但不能跑」，而且 fork 只可能在那之前失敗。
- 位置：第 4 節「讓別人看得到，但還不能跑」，`kernel_clone()` 節錄之後、「注意順序：PID 號碼在喚醒之前就讀好」之前。
- 內容草稿：三條 bar，左到右四個時刻：
  - 「還可能失敗」：從左端到「拿著 tasklist_lock 做的最後檢查」，tone warn。
  - 「用 PID 找得到」：從 `attach_pid()` 到右端，tone accent。
  - 「可以被 CPU 執行」：從 `wake_up_new_task()` 到右端，tone ok。
  - vline 兩條：「公開」「喚醒」。中間的空檔標「TASK_NEW」，`hot`。
  - 圖後一句：這段空檔裡有人送 `kill` 也不會把它排進 runqueue，因為喚醒只認睡眠狀態，不認 TASK_NEW。
  - legend：「示意，不按比例。`TASK_NEW` 從 `sched_fork()` 就設好，比圖上的空檔早。」
- 要讀的原始碼：`kernel/fork.c` 的 `copy_process()`（`sched_fork()` 2284 行；`write_lock_irq(&tasklist_lock)` 2467；`No more failure paths` 2509 附近；`attach_pid(p, PIDTYPE_PID)` 2569）、`kernel_clone()`（`wake_up_new_task()` 2845）；`kernel/sched/core.c` 的 `wake_up_new_task()`、`ttwu_state_match()`。
#### 圖 3：dup（tree，取代舊的 flow dup，沿用 id）
- 看完會懂：整個結構照抄之後，子的指標還指著父的東西，所以每個不能共用的指標都要換掉或清掉。
- 為什麼取代：舊圖第三個方塊是一句話，不是資料；「sve_state、seccomp…」在圖上被截斷；左邊和上面留了一整格空白。
- 位置：第 1 節，舊 dup 的位置。舊圖沒有被任何 refs 引用。
- 內容草稿：左「父 task_struct」、右「子 task_struct」。父指向「父的 kernel stack」和「父的 SVE 緩衝區」。
  - 子到「父的 kernel stack」一條虛線，label「剛抄完」；子到「子的 kernel stack」一條實線，label「換成新的」，`hot`。
  - 子的 `sve_state` 用一個小方塊「NULL」表示，label「清掉」。
  - legend：「只畫兩個指標。mm、files 這些可以共用的，下一節逐項處理。SVE 是可選的向量暫存器，本章的 cortex-a57 沒有。」
  - 箭頭不能穿過方塊：父的東西放左下、子的 stack 放右下，虛線才拉得直。
- 要讀的原始碼：`kernel/fork.c` 的 `dup_task_struct()`（先 `arch_dup_task_struct()`，後 `alloc_thread_stack_node()`）、`alloc_thread_stack_node()`（`tsk->stack = stack`）；`arch/arm64/kernel/process.c` 的 `arch_dup_task_struct()`（`*dst = *src; … dst->thread.sve_state = NULL;`）。
#### 不加圖的段落：第 2 節的倒序 goto。程式碼本身已經是清單，畫成圖只是把標籤放進方塊。

### 第 3 回 fork 並沒有複製記憶體
- 最難懂的一點：寫入時誰複製（已由 `cow` 教）；改了 PTE 為什麼還要清 TLB；被裝置釘住的頁為什麼不能共用。
- 本回已有 anim `cow`，不再加 anim。
#### 圖 1：tlb（timeline，取代 frame）
- 看完會懂：PTE 改成唯讀之後，CPU 裡的舊翻譯還是可寫；要到 flush 之後唯讀才真的生效，而 flush 一定在子行程開始跑之前。
- 為什麼取代：`frame` 表的「父 PTE、子 PTE 變唯讀，指向同一頁」和 `cow` 的第 1–3 步是同一件事。mapcount 和「獨占」已寫在前面的正文，不會遺失。
- 位置：第 3 節「讓雙方共用資料頁，但都不能直接寫」，`dup_mmap()` 結尾那段 code 之後，frame 原本的位置。
- 內容草稿：三列 bar：
  - 「父 PTE」：RW（ok）→ 在 `wrprotect_ptes()` 那一刻變 RO（warn）。
  - 「CPU 的 TLB」：可能還是 RW（ok）→ 到 `flush_tlb_mm(oldmm)` 才清掉，之後「照 PTE：RO」（warn）。
  - 「子行程」：空白 → fork 完成後才開始跑（accent）。
  - vline 兩條：「改 PTE」「flush TLB」。兩條之間的 TLB 區段是 `hot`。
  - 圖後一句：在這段時間，父行程的其他 thread 還可能直接寫進這一頁；子行程還沒開始跑。少了 flush，這段就會延伸到子行程執行之後，父的寫入會被子看到。
  - legend：「示意，不按比例。只看一個匿名頁。其他 CPU 上如果有同一行程的 thread，它們的 TLB 也一起清。」
- 舊 refs：`__copy_present_ptes()` 那段 code 的 `f-pp` 改指「父 PTE 的 RO 段」；`f-cp` 沒有對應物件，直接移除 refs。
- 要讀的原始碼：`mm/memory.c` 的 `__copy_present_ptes()`；`mm/mmap.c` 的 `dup_mmap()`（結尾 `mmap_write_unlock(mm); flush_tlb_mm(oldmm); mmap_write_unlock(oldmm);`）；`kernel/fork.c` 的 `kernel_clone()`（`wake_up_new_task()` 在 `copy_process()` 之後）。
#### 圖 2：pin（tree，新增）
- 看完會懂：如果被裝置釘住的頁也照樣共用，父行程一寫就換到新頁，裝置卻還在寫舊頁；所以 fork 當場把新頁給子行程，父和裝置留在原頁。
- 位置：第 4 節「被裝置釘住的頁當場複製」，`copy_present_ptes()` 那段 code 之後、「寫 driver 時的規則」之前。
- 內容草稿：上下兩格：
  - 上格「假設照樣共用，父行程寫入之後」：父 PTE → 頁 B（新的）；子 PTE → 頁 A；裝置 → 頁 A。父 PTE 和裝置指向不同頁，tone red。
  - 下格「實際：fork 時就複製」：父 PTE → 頁 A，仍可寫；裝置 → 頁 A；子 PTE → 頁 B（內容是 A 的副本）。tone ok，`hot` 是父 PTE 和裝置的兩條箭頭。
  - 圖前那一句要說明上格是假設，不是 kernel 的行為。
  - legend：「只畫一個小頁的匿名頁。判斷是『可能被釘住』，沒被釘住的頁偶爾也會被當場複製。」
- 要讀的原始碼：`mm/memory.c` 的 `copy_present_ptes()`（`Page may be pinned, we have to copy.`，這條路不會呼叫 `wrprotect_ptes()`）、`copy_present_page()`；`include/linux/rmap.h` 的 `__folio_try_dup_anon_rmap()`（可能被釘住而且獨占就回 `-EBUSY`）；`include/linux/mm.h` 的 `folio_needs_cow_for_dma()`。
#### 不改的舊圖：cow：已通過試點。它教「寫入時誰複製」，和 tlb、pin 不重疊。
#### 不改的舊圖：need：用 VMA 種類查結果，是查值。
#### 不加圖的段落：第 1 節的 maple tree 整棵複製。一句話就懂，樹的形狀在第 2 章教。
- 和逐步頁的分工：`codeviz/04-process/cow.html` 逐行走 PTE、mapcount、flush。那頁只用文字帶過 pin，也沒有畫出 TLB 和 PTE 不一致的時間差。

### 第 4 回 每個 task 的 kernel stack
- 最難懂的一點：例外入口沒有空的暫存器，怎麼檢查 `sp`；guard 頁為什麼擋不住大的 frame。
#### 圖 1：jump（memory 的 `states`，新增）
- 看完會懂：guard 只有一頁，小幅越界會當場 fault，但一個超過 4 KiB 的 frame 會整個跳過它，寫壞別人的記憶體而沒有人發現。
- 位置：第 2 節「從 vmalloc 區配置，順便得到 guard」，「保證沒映射的只有一頁…」那一段之後。
- 內容草稿：regions 左邊是低位址，三個狀態用同一組 region id：「下面那一區：別人的記憶體」（data）｜「沒映射，至少 4 KiB」（bad）｜「kernel stack 16 KiB」（hot）。ptr 是「sp」。
  - 狀態「正常」：sp 在 stack 裡。ptr 只能指 region 的起點或終點，所以把 stack 切成「還沒用」「已用」兩塊，sp 指「已用」的起點。
  - 狀態「小幅越界」：sp 指「沒映射」那一塊的起點，note「寫進去就 fault，入口的檢查會印出訊息」。
  - 狀態「一次跳過 guard」：sp 指「別人的記憶體」的起點，note「寫得進去，不會 fault。之後就算下一次例外檢查出 sp 超出範圍，資料已經被寫壞」。
  - caption：「寬度不按比例。左邊那一區也可能是還沒配置的空隙，這時照樣會 fault。」
- 要讀的原始碼：`mm/vmalloc.c` 的 `__get_vm_area_node()`（`size += PAGE_SIZE`）和「Your top guard is someone else's bottom guard」註解；`arch/arm64/include/asm/memory.h` 的 `THREAD_ALIGN`。
#### 圖 2：swap（anim，新增）
- 看完會懂：用三個加減法把 sp 的值暫時搬到 x0，測完一個 bit 再換回來，過程中 x0 原本的值沒有遺失，也沒用到別的暫存器。
- 位置：第 3 節「在用壞之前抓到 overflow」，`kernel_ventry` 那段 code 之後、flow `ovf` 之前。
- 物件：兩個大方塊「sp」和「x0」，sub 是目前的內容；用 S 表示「減去 pt_regs 之後的 sp」，X 表示「被打斷的程式留在 x0 的值」。加一個小文字標「測 bit 14」，初始隱藏。`edges: {}`。
- 步驟草稿（`code.cite: arch/arm64/kernel/entry.S`；原始碼行尾有註解，`lines` 省略註解時要在 `src` 放整行原文）：
  1. 例外進來。x0 裡是別人的值 X，不能弄丟。tbnz 不能直接測 sp。
  2. `sub sp, sp, #PT_REGS_SIZE`：先預留 pt_regs 的位置。這時 sp＝S，還沒寫任何東西。
  3. `add sp, sp, x0`：sp＝S＋X。兩個值都還算得回來。
  4. `sub x0, sp, x0`：(S＋X)－X，所以 x0＝S。
  5. `tbnz x0, #THREAD_SHIFT, 0f`：測 x0 的 bit 14。1 表示掉出 stack，跳去 overflow 處理；這裡假設是 0。
  6. `sub x0, sp, x0`：(S＋X)－S，所以 x0＝X，還原了。
  7. `sub sp, sp, x0`：(S＋X)－X，所以 sp＝S。接著正常處理例外。
- legend：「畫沒有 overflow 的路。S 是已經減去 pt_regs 大小的 sp。省略 EL0 入口多出的前幾行。」
- 要讀的原始碼：`arch/arm64/kernel/entry.S` 的 `kernel_ventry`（39–101 行）。
#### 圖 3：ovf（flow，修改）
- 看完會懂：一個 bit 決定走正常處理，還是換到備用 stack 後 panic。
- 內容草稿：只改位置。`col`、`row` 全部減 1（改成從 0 開始）。目前從 1 開始，左邊和上面各空一整格。標籤、箭頭、id 都不動。要是主 agent 決定在共用產生器裡修，這張就不用改。
- 要讀的原始碼：`arch/arm64/kernel/entry.S` 的 `kernel_ventry`、`__bad_stack`；`arch/arm64/kernel/traps.c` 的 `panic_bad_stack()`。
#### 不改的舊圖：align：第 1 節只講大小、對齊和 bit 14，這張剛好。jump 講的是下一節的 guard，兩張不要合併。
#### 不加圖的段落：第 4 節的 `stack_refcount`。第 1 回的 `life` 已經畫出 stack 比 `task_struct` 早消失。

### 第 5 回 換到另一個 task
- 最難懂的一點：`ret` 執行完，回到的是另一個 task 以前停下的地方。其次是 kernel thread 借用的 mm 什麼時候還。
#### 圖 1：sw（anim，取代 cc）
- 看完會懂：`cpu_switch_to` 換掉 sp 和返回位址之後，同一條 `ret` 就會回到 next 上次停下的地方。
- 位置：第 2 節「換 stack 和暫存器」，放在 cc 原本的位置（「mov sp, x9 那一行之後…」之後、「其他暫存器去哪了？」之前）。
- 物件：左欄「prev 的 stack」「prev 的存檔」；右欄「next 的 stack」「next 的存檔」（sub：上次停下時存的）；中間「CPU」分成三格：sp、返回位址（lr）、current。箭頭：sp→prev 的 stack、current→prev（初始顯示）；sp→next 的 stack、current→next（初始隱藏）。
- 步驟草稿（`code.cite: arch/arm64/kernel/entry.S`；有行尾註解的行，在 `src` 放整行原文）：
  1. `__switch_to()` 呼叫 cpu_switch_to(prev, next)。CPU 還在 prev 的 stack 上，lr 是「prev 要回去的地方」。
  2. `stp x19, x20, [x8], #16` 起的一串：把 x19–x28、fp、sp 存進 prev 的存檔。
  3. `str lr, [x8]`：返回位址也存進去。prev 之後會從這裡繼續。
  4. `ldp x19, x20, [x8], #16` 起到 `ldr lr, [x8]`：從 next 的存檔讀回來。lr 變成「next 要回去的地方」；sp 還沒換。
  5. `mov sp, x9`：換 stack 的瞬間。sp 的箭頭改指 next 的 stack。
  6. `msr sp_el0, x1`：current 改指 next。
  7. `ret`：跳到 lr。next 從它上次呼叫 cpu_switch_to 之後繼續跑，像是那次呼叫剛剛回來。
- legend：「圖中的 next 以前跑過。新建的 task 第一次會回到 ret_from_fork（第 2 回）。省略中斷開關和指標驗證金鑰。」
- 舊 refs：`cpu_switch_to` 那段 code 的 `c-prev`、`c-next`、`c-sp`，和正文的 `r('c-next', 'next')`，改指 prev 的存檔、next 的存檔、sp 格、next 的 stack。
- 要讀的原始碼：`arch/arm64/kernel/entry.S` 的 `cpu_switch_to`（833–860 行）；`arch/arm64/kernel/process.c` 的 `__switch_to()`。
#### 圖 2：lazy（timeline，取代 amm 和 tl）
- 看完會懂：kworker 在跑時，CPU 還掛著 A 的位址空間；`mm_count` 多的那個 1 撐到換成 B、而且 B 收尾之後才歸還。
- 為什麼取代：兩張表講的是同一段「A → kworker → B」，是有先後的過程。
- 位置：第 1 節，「跟著單一 thread 的行程 A 走一輪…」那句之後，tl 原本的位置。amm 刪掉。
- 內容草稿：三列 bar，左到右：
  - 「在跑的 task」：A｜kworker（mm＝NULL）｜B。
  - 「CPU 掛的位址空間」：A｜A（借用，tone warn，`hot`）｜B。切到 B 的時刻要比「在跑的 task」換成 B 早一點，因為 `switch_mm` 在換 stack 之前。
  - 「A 的 mm_count」：1｜2｜1。2 從換到 kworker 之前開始，到 B 的 `finish_task_switch()` 才結束，所以比借用那段長一點。
  - vline 兩條：「借 mmgrab」「還 mmdrop」。
  - legend：「示意，不按比例。A 只有一個 thread，A 的 mm_users 全程是 1（A 在睡，沒有退出）。所有 mm_users 合起來只算一個 mm_count。」
- 舊 refs：`context_switch()` 第一段 code 的 `a-k` 改指借用那段 bar。
- 要讀的原始碼：`kernel/sched/core.c` 的 `context_switch()`（5552 行起，`mmgrab_lazy_tlb`、`switch_mm_irqs_off`、`rq->prev_mm`）、`finish_task_switch()`（`mmdrop_lazy_tlb_sched(mm)`）；`include/linux/sched/mm.h` 的 `mmgrab_lazy_tlb()`（`B1` 有開 `CONFIG_MMU_LAZY_TLB_REFCOUNT`，計數才會真的增加）。
#### 圖 3：oncpu（timeline，新增）
- 看完會懂：prev 剛睡著就被別的 CPU 喚醒時，那顆 CPU 要等 `on_cpu` 變成 0，也就是 prev 的 stack 確定沒人用了，才能讓它在別處跑。
- 位置：第 3 節「在新的 stack 上替前一個收尾」，「`finish_task()` 用 release 語意寫…」那一段之後。
- 內容草稿：三列 bar：
  - 「CPU0 用的 stack」：prev 的（warn）｜next 的（ok），交界標「換 stack」。
  - 「prev 的 on_cpu」：1，延伸到交界之後，到「finish_task()」才結束。交界到 finish_task() 這段是 `hot`。
  - 「CPU1 想喚醒 prev」：等待（mute）｜排進 runqueue（accent），第二段從 on_cpu 變 0 之後開始。
  - legend：「示意，不按比例。CPU1 也可能不等，改成請 CPU0 稍後代為喚醒（ttwu_queue_wakelist）。圖中畫等待的那條路。」
- 要讀的原始碼：`kernel/sched/core.c` 的 `finish_task()`、`finish_task_switch()`、`try_to_wake_up()`（4481 行的 `ttwu_queue_wakelist` 分支和 4494 行的 `smp_cond_load_acquire(&p->on_cpu, !VAL)`）、`prepare_task()`。

### 第 6 回 暫存器以外的狀態
- 最難懂的一點：FP 暫存器的「所有權」為什麼要兩邊都記，只記一邊會錯在哪。
#### 圖 1：own（anim，新增）
- 看完會懂：CPU 記得「我裝的是 A」還不夠；A 去別顆 CPU 改過值再回來時，只有 A 自己記的「上次在哪顆 CPU」能看出這裡的值是舊的。
- 位置：第 3 節「FP/SIMD 等到要回 user 才載回」，`fpsimd_restore_current_state()` 那段 code 之後、表 `fpt` 之前。
- 物件：「CPU0 的暫存器」（sub：A 的值 v1）和小標「記號：A」；「CPU1 的暫存器」（sub：B 的值）和小標「記號：B」；「task A」（sub：上次載入：CPU0）。箭頭表示 A 目前在哪顆 CPU 上。
- 步驟草稿（`code.cite: arch/arm64/kernel/fpsimd.c`）：
  1. A 在 CPU0 上跑。兩邊的記號互相對得上。
  2. 換到 idle。`fpsimd_save_state(last->st);`：A 的值存回記憶體，但暫存器沒有被動過，記號也還在。
  3. 換回 A。`wrong_task = …`、`wrong_cpu = …` 兩個比對都通過，不用載入。
  4. A 被搬到 CPU1。那裡的記號是 B，比對不符，設 TIF_FOREIGN_FPSTATE。這時還沒載。
  5. 回 user 之前：`task_fpsimd_load();` 載入 A 的值，再記下 `last->st = &current->thread.uw.fpsimd_state;` 和 `current->thread.fpsimd_cpu = smp_processor_id();`。CPU1 的記號變 A，A 記 CPU1。
  6. A 在 CPU1 上算出新值 v2。CPU0 的記號還寫著 A，裡面卻是舊的 v1。
  7. A 搬回 CPU0。CPU0 的記號說「是 A」，但 A 記的是 CPU1，`wrong_cpu` 成立，所以要重新載入。
  - 上限 8 步。第 5 步如果覺得變太多，拆成「載入」和「記下雙方」兩步，剛好 8 步。`wrong_task` 在原始碼佔兩行（`… !=` 和 `&next->thread.uw.fpsimd_state;`），兩行都照抄。
- legend：「v1、v2 是示意值。中間這段時間，CPU0 只跑過 idle，沒有別的 user task，也沒有進入會關掉 CPU 電源的深度 idle（那會清掉記號）。省略 SVE。」
- 要讀的原始碼：`arch/arm64/kernel/fpsimd.c` 的 `fpsimd_thread_switch()`（1564 行起）、`fpsimd_save_user_state()`、`fpsimd_restore_current_state()`、`fpsimd_bind_task_to_cpu()`、`fpsimd_cpu_pm_notifier()`。
#### 圖 2：cur（timeline，取代舊的 flow cur，沿用 id）
- 看完會懂：回到 user 時 SP_EL0 要還給 user，所以 kernel 靠 `__entry_task` 記住「這顆 CPU 上是誰」，下次進來時再放回 SP_EL0。
- 為什麼取代：舊圖只有「誰寫誰」，看不出 SP_EL0 會被 user 的值佔用，也就看不出為什麼需要 `__entry_task`。
- 位置：第 2 節「下次從 user 進來時找得到自己」，舊 cur 的位置。
- 內容草稿：兩列 bar，橫軸四段「A 在 kernel｜切換到 B，B 在 kernel｜B 在 user｜B 再進 kernel」：
  - 「SP_EL0」：task A（accent）｜task B（ok）｜B 的 user stack 指標（mute）｜task B（ok）。
  - 「`__entry_task`」：task A｜task B，從切換一路延伸到最後，`hot`。
  - `__entry_task` 變成 B 的時刻要比 SP_EL0 稍早：`entry_task_switch(next)` 在 `cpu_switch_to()` 之前。
  - vline「回 user」「進 kernel」；進 kernel 的時刻標「從 __entry_task 讀回」。
  - legend：「示意，不按比例。只看同一顆 CPU。」
- 舊 refs：`e-var`、`e-sp`（正文三處 `r()`、`entry_task_switch()` 和 `kernel_entry` 兩段 code 的 focus）改指 `__entry_task` 那條 bar，和 SP_EL0 的最後一段。
- 要讀的原始碼：`arch/arm64/kernel/process.c` 的 `__switch_to()`、`entry_task_switch()`；`arch/arm64/kernel/entry.S` 的 `kernel_entry`（233–235 行）、`kernel_exit`（`msr sp_el0, x23`，378 行）、`cpu_switch_to`（`msr sp_el0, x1`，854 行）。
#### 不改的舊圖：fpt：查「哪種情況要載」，是查值。own 講的是為什麼要記兩邊。
#### 不加圖的段落：第 1 節是一串獨立的小函式；第 4 節只有「先存回、再作廢記號」兩步，文字就夠。

#### 補圖結果（2026-12-25）
- 完成：share、life、dup、seen、first、cow、tlb、pin、jump、swap、sw、lazy、oncpu、own、cur。取代的舊圖：dup（flow）、ctx、frame、cc、amm、tl、cur（flow）。`ovf` 沒有改。
- 事實審查和新手審查都沒有 P1。P2 已處理，主 agent 看過改過的 pin、first、cow。
