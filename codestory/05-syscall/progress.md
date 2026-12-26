# Ch5 進度

## 完成
- 第 1–5 回、series.json（含 lab）、index.html。
- codeviz/05-syscall：intro.html、overview.html、write.html（detail）。
- apps/ch05-lab（已跑過原版和兩個改法）。
- verify/ch05-{entry,dispatch,uaccess,pan,exit,vdso}-b1。pan 用 -cpu max。

## 未確認
- 第 4 回提到的 tracefs sched_switch / signal_deliver 觀察法沒有在本環境跑過。查法：VM 裡開 tracefs 事件再跑 sig。
- clear_gp_regs 的設計理由沒有引用來源，正文只寫效果。

## 剩下
- 審查（主 agent）。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–5 回全部、`series.json`、`codeviz/05-syscall/` 的 intro、overview、write。
`write.html` 已經逐步演過「成功的 write()：存暫存器 → 分派 → 還原」，本章的圖都不重做這條主線，只畫它沒有的：溢位檢查、fault 修復、訊號、時間重疊。
行號是規劃時的 v7.4 原始碼。數字（+220、+544、`0x4155a4`）取自正文的 B1 量測。

### 第 1 回 svc 落地：換到 kernel 並存好現場
- 最難懂的一點：在「一個空暫存器都沒有」的情況下檢查 sp。五行加減法讀起來像魔術。

#### 圖 1：vec（tree，取代 grp）
- 看完會懂：向量表是 4×4 的格子，直的是「從哪裡來」、橫的是「哪一種」；user 的 svc 固定落在 0x400 那一格。
- 位置：第 2 節「讓 CPU 落在對的入口」，「每一格放的不是位址，是指令」那一段之後（現在 grp 的位置）。
- 內容草稿：
  - 欄標題四個：sync、IRQ、FIQ、SError。
  - 列標題四個（由上到下）：「kernel，用 SP_EL0」、「kernel，用 SP_EL1」、「user，64 位元」、「user，32 位元」。
  - 16 個 box，裡面只寫偏移：第 1 列 0x000 0x080 0x100 0x180；第 2 列 0x200 0x280 0x300 0x380；第 3 列 0x400 0x480 0x500 0x580；第 4 列 0x600 0x680 0x700 0x780。
  - `hot`：0x400。第 1 列全部用 `mute`（kernel 不這樣跑，走到就 panic）。
  - 沒有箭頭（`edges: {}`）。寬 390：列標題約 100，四欄各約 66，box 約 60×36。列標題放不下就拆兩行 `text`。
  - legend：「偏移從 VBAR_EL1 算起，每格 0x80（128）位元組。」
  - 圖後一句：user 的 page fault 也落在 0x400（同樣是 sync），所以下一回還要再分一次；kernel 自己讀 user 記憶體時 fault 則落在 0x200（第 3 回會用到）。
- 要改的 ref：第 2 節 `vectors` 程式碼的 focus，`g-el1h` 改指 `vec-<0x200 那格的 id>`，`g-el0` 改指 `vec-<0x400 那格的 id>`。
- 要讀的原始碼：`arch/arm64/kernel/entry.S` 的 `SYM_CODE_START(vectors)`（16 個 `kernel_ventry` 的順序）、`.macro kernel_ventry`（`.align 7` = 128 位元組）；`arch/arm64/kernel/entry-common.c` 的 `UNHANDLED(el1t, 64, …)`、`el0t_64_sync_handler()`、`el1h_64_sync_handler()`。

（主 agent 定案：原計畫的 `swp` 動畫不做，跟 Ch4 第 4 回的 `swap` 重複。製作者在講 sp 檢查的那段正文末尾加一句「逐步的動畫在 Ch4 第 4 回」，產生器會自動變成連結。）
#### 不改的舊圖
- hw：比較「誰負責、存在哪」，表格合適。
- st：位址和 bit 14 的關係，跟圖 2 互補。
- pr：查欄位用。搬值的過程 `write.html` 已逐步演過。

### 第 2 回 從例外原因到那一個函式
- 最難懂的一點：順序為什麼重要。中斷開關和「追蹤狀態正不正確」是兩件重疊的事，單一直線的流程圖看不出重疊。

#### 圖 1：win（timeline，取代 order）
- 看完會懂：中斷打開的那一段，完整包在「追蹤狀態已經正確」的那一段裡面；頭尾兩小段不能呼叫一般函式。
- 位置：第 2 節「讓 kernel 知道自己已經離開 user」，`enter_from_user_mode()` 程式碼之後（現在 order 的位置）。
- 內容草稿：橫軸是 `el0_svc()` 由上到下，左進右出。三條橫列：
  - 「追蹤狀態」：`enter_from_user_mode` 做完之後到 `exit_to_user_mode` 之前是一條 `ok` 長條「正確」；頭尾是 `warn` 短條「還沒更新」「已切回 user」。
  - 「中斷」：頭 `black`「關」；`local_daif_restore(DAIF_PROCCTX)` 到 `local_irq_disable()` 是 `accent`「開」；尾「關」。
  - 「能做的事」：頭尾 `red`「只能跑 noinstr」；中間 `ok`「一般 C 程式」。中間這條比「開」寬，跟「正確」同寬。
  - 直線標四個時刻，位置由左到右：狀態更新完、開中斷、關中斷、狀態切回。直線下方用日常用語；函式名寫在 legend 或正文，不塞進圖。
  - legend：「示意，不按時間比例。關中斷之後的待辦迴圈會短暫再打開中斷（第 4 回），圖中沒有畫。」
  - 注意 B1：`CONFIG_NO_HZ_FULL` 沒開，`user_exit_irqoff()` 是空函式，B1 也沒開 `CONFIG_PROVE_LOCKING` 和 `CONFIG_TRACE_IRQFLAGS`，lockdep 和 tracing 那部分同樣是空的；正文已註明三項都看設定。圖上用「追蹤狀態」，不要寫成「RCU 停了」。
- 要改的 ref：`el0_svc()` 程式碼的 focus `o-in`、`o-irq`、`o-run`、`o-out` 改指 win 裡對應的 id。
- 要讀的原始碼：`arch/arm64/kernel/entry-common.c` 的 `el0_svc()`、`arm64_syscall_enter_from_user_mode()`、`arm64_syscall_exit_to_user_mode()`；`include/linux/irq-entry-common.h` 的 `enter_from_user_mode()`、`exit_to_user_mode()` 和它們上方的註解；`include/linux/context_tracking.h` 的 `user_exit_irqoff()` 兩個版本。

#### 圖 2：spec（timeline，新增）
- 看完會懂：比大小的結果還沒出來時，CPU 已經先往下讀表；遮罩讓這次偷跑只能讀到第 0 格。
- 位置：第 4 節「用不可信的號碼查表」，「`array_index_nospec()` 不靠分支…」那一段之後、`nos` 之前。
- 內容草稿：一個越界的號碼，橫軸是時間。
  - 共用一列「比大小」：長條「結果還沒算出來」，右端一條 `vline`「發現越界，丟掉偷跑的結果」。
  - 「沒有遮罩」列：比大小還沒完成時就有一條 `red`「讀表外的位址」，右邊越過直線留下 `warn`「cache 留下痕跡」。
  - 「有遮罩」列：同一段時間先是 `accent`「索引 AND 0」，接著 `ok`「讀第 0 格」。越過直線之後沒有可洩漏的東西。
  - legend：「示意，不按比例。索引合法時遮罩是全 1，AND 之後不變。推測執行是硬體行為，本機沒有量測。」
- 要讀的原始碼：`arch/arm64/kernel/syscall.c` 的 `invoke_syscall()`；`include/linux/nospec.h` 的 `array_index_nospec()` 和註解；`arch/arm64/include/asm/barrier.h` 的 `array_index_mask_nospec()`；`Documentation/admin-guide/hw-vuln/spectre.rst` 的 variant 1 段落（bounds check 之前的推測、cache 副作用）。

#### 不改的舊圖
- ec：查值用的表。
- p2：欄位的前後值，一眼看完。
- nos：實際指令。圖 2 講為什麼，它講怎麼做。指令已對過 B1 的反組譯。
- wr：三層轉接，chain 合適。

### 第 3 回 碰 user 的記憶體
- 最難懂的一點：kernel 自己 fault 了，卻能從另一個地址繼續跑。關鍵是改存下來的 pc，這是兩次例外進出之間發生的事，靜態的兩張卡片看不出來。

#### 圖 1：fix（anim，取代 ex）
- 看完會懂：fault 之後 kernel 用當時的 pc 查表，把存下來的 pc 改成修復碼的位址，所以例外返回時 CPU 不是回到原指令，而是到修復碼。
- 位置：第 3 節「讓 fault 變成一個回傳值」，「`fixup_exception()` 用 fault 時的 pc 查表…」那一段之後（現在 ex 的位置）。
- 步驟草稿：左邊直排是複製常式的兩個位置 `+220 ldtr`、`+544 修復碼`；中間是 `pt_regs` 的 `pc` 一格；右邊是例外表的一筆「指令 +220 → 修復 +544」。一個小標記「CPU 在這裡」指向左邊其中一格。
  1. CPU 執行 +220 的 `ldtr`，要讀 user 位址 0x10。那裡沒有映射，引發 fault。
  2. 例外入口把當時的 pc 存起來：pt_regs 的 pc = +220。照平常返回的話，會重做同一條指令。
  3. page fault handler 先照正常流程找 VMA。找不到，沒有頁可以配。（找得到的話就配頁、返回 +220 重做，不會走到下一步。）
  4. 用存下來的 pc（+220）查例外表，找到一筆。
  5. 把存下來的 pc 改成那一筆的修復位址：+220 → +544。
  6. 例外返回。CPU 從 +544 繼續，沒有 oops。
  7. 修復碼用 x0 回傳「還有幾個位元組沒複製」。上層看到不是 0，`write` 回 `-EFAULT`。
  - 程式碼：`cite: 'arch/arm64/mm/extable.c'`，用 `ex = search_exception_tables(instruction_pointer(regs));`（第 4 步）和 `regs->pc = get_ex_fixup(ex);`（第 5 步）。其餘步驟沒有 line。
  - legend 必寫：「+544 會先再試讀 1 個位元組；這次也 fault，再走一次同樣的路到 +560 才算剩下的長度，圖中合併。」（來源：`copy_from_user.S` 標籤 9997 的 `USER(9998f, ldtrb tmp1w, [srcin])`；B1 反組譯 +544 `cmp`、+552 `ldtrb`、+560 `sub`。第二次 fault 是從原始碼推得，沒有用 GDB 停過。）
- 要改的 ref：`x-insn`（正文 `r('x-insn', …)` 和 `user_ldst` 的 focus）、`x-ent`（兩處 focus）、`x-fix`（一處 focus）改指 fix 的對應物件。
- 要讀的原始碼：`arch/arm64/lib/copy_from_user.S`；`arch/arm64/include/asm/asm-uaccess.h` 的 `user_ldst`；`arch/arm64/kernel/entry-common.c` 的 `el1h_64_sync_handler()`、`el1_abort()`；`arch/arm64/mm/fault.c` 的 `do_translation_fault()`、`do_page_fault()`（`lock_mmap` → `bad_area` → `no_context`）、`__do_kernel_fault()`；`mm/mmap_lock.c` 的 `lock_mm_and_find_vma()`；`arch/arm64/mm/extable.c` 的 `fixup_exception()`、`ex_handler_uaccess_err_zero()`。

#### 圖 2：perm（table，取代 ld）
- 看完會懂：同樣在 kernel 裡執行，`ldtr` 只碰得到 user 頁；一般 `ldr` 什麼都碰得到，除非 CPU 有 PAN。
- 位置：第 2 節「把複製寫成只能碰 user 的指令」。移到「另一道防線叫 PAN」那一段之後，因為表要用到 PAN。原位置的 ld 移除（它只是兩個方塊，重複正文）。
- 內容草稿：欄位「在 EL1 執行的指令｜碰 user 頁｜碰只有 kernel 能讀的頁」。
  - 一般 `ldr`，沒有 PAN：成功｜成功（最危險，cls `bad`）
  - 一般 `ldr`，PAN=1：fault｜成功
  - `ldtr`：成功｜fault（cls `ok`）
  - caption：「假設頁已經映射而且可讀。存 `str`、`sttr` 同理。」
- 要讀的原始碼：`arch/arm64/lib/copy_from_user.S` 的 `ldrb1`、`strb1` 巨集；`arch/arm64/Kconfig` 的 `config ARM64_PAN` 說明；`arch/arm64/mm/fault.c` 的 `do_page_fault()` 裡 `is_el1_permission_fault` 那一段。`ldtr` 用 EL0 權限是 Arm 架構定義，原始碼沒有直接寫。
- `ld` 沒有被任何 focus 引用，直接移除即可。

#### 不加的圖
- 「先查 page table 再讀，中間被 munmap」：修過 OS 課的讀者看一句話就懂，不畫。

#### 不改的舊圖
- as：access_ok 的範圍，memory 合適。
- out：查結果用的表。

### 第 4 回 回去之前的待辦
- 最難懂的一點：訊號到了之後，同一個 `read()` 怎麼先跑 handler 再重做。pc 和 x0 被改了三次，還有一份存在 user 堆疊上。

#### 圖 1：sig（anim，取代 rs）
- 看完會懂：重做系統呼叫和呼叫 handler 都只是改 pt_regs；原本的（已倒回的）現場先寄放在 user 堆疊，handler 結束後再裝回來，於是 CPU 又執行一次 svc。
- 位置：第 4 節「改寫返回點來呼叫訊號處理函式」，「接著 `handle_signal()` 在 user 堆疊上寫一個訊號框…」那一段之後。rs 移除。沒有 `SA_RESTART` 的情況正文第二段已經說完，不必保留第二張卡片。
- 步驟草稿：例子是 `read(fd, …)` 睡在空的 pipe，handler 有設 `SA_RESTART`。左邊是 pt_regs 的兩格 `pc`、`x0`；右邊直排 user 程式的三個位置「svc」「svc 的下一條」「handler」，`pc` 用箭頭指向其中一個；下方是 user 堆疊，訊號框一開始隱藏。
  1. read() 睡著時：pc 指向 svc 的下一條，x0 是 fd。
  2. 訊號叫醒它。它回 `-ERESTARTSYS`：x0 = −512。這個值不會給 user 看到。
  3. 出口看到 −512，先假設要重做：x0 還原成 fd（取自 orig_x0），pc 倒回 svc。
  4. 取出訊號，handler 有 `SA_RESTART`，維持重做的決定。（沒有的話，這裡改成 x0 = −EINTR、pc = svc 的下一條。）
  5. 把 pt_regs 抄一份到 user 堆疊的訊號框：框裡 pc = svc、x0 = fd。
  6. 改 pt_regs：pc = handler，x0 = 訊號編號。
  7. 返回 user，handler 執行。它返回時發出 `rt_sigreturn`，kernel 把訊號框裝回 pt_regs：pc = svc、x0 = fd。
  8. 再返回 user：CPU 重新執行 svc，read() 從頭來一次。
  - 程式碼：`cite: 'arch/arm64/kernel/signal.c'`。第 3 步 `regs->regs[0] = regs->orig_x0;` 和 `regs->pc = restart_addr;`；第 5 步 `handle_signal(&ksig, regs);`；第 6 步 `regs->pc = (unsigned long)ksig->ka.sa.sa_handler;`；第 7 步 `__get_user_error(regs->pc, &sf->uc.uc_mcontext.pc, err);`。每一步只能亮一行，第 3 步亮 `regs->pc = restart_addr;`。
  - legend：「pt_regs 只畫 pc 和 x0。訊號框還存了其他暫存器、訊號遮罩和浮點狀態。handler 經由 vDSO 或 C library 給的 restorer 發出 rt_sigreturn。」
- 要改的 ref：`arch_do_signal_or_restart()` 的 focus `rs-x0`、`rs-pc` 改指 sig 的 x0、pc 兩格。
- 要讀的原始碼：`arch/arm64/kernel/signal.c` 的 `arch_do_signal_or_restart()`、`handle_signal()`、`setup_rt_frame()`、`setup_sigframe()`、`setup_return()`、`SYSCALL_DEFINE0(rt_sigreturn)`、`restore_sigframe()`；`fs/pipe.c` 的 `anon_pipe_read()`（回 `-ERESTARTSYS` 的地方）。

#### 圖 2：lost（timeline，新增）
- 看完會懂：先讀旗標、再關中斷，中間到的訊號會被漏掉；先關中斷再讀，晚到的訊號會變成一個掛著的中斷，一回 user 就觸發。
- 位置：第 2 節「把所有待辦集中在唯一的出口」，「先關中斷再讀旗標是關鍵…」那一段之後（該段有 `walk`，圖放在它後面）。
- 內容草稿：上下兩組，同一條時間軸。訊號由另一顆 CPU 送來，用一條 `vline`「訊號到：設旗標、送 IPI」，兩組都落在「讀旗標」之後、「返回 user」之前。
  - 上組「錯的順序：中斷還開著」：讀旗標（沒事）→ IPI 在 kernel 裡就被處理掉 → 返回 user → `red` 長條「帶著沒處理的訊號一直跑」。
  - 下組「正確的順序：先關中斷」：關中斷 → 讀旗標（沒事）→ IPI 掛著（`warn`）→ 返回 user，IPI 立刻觸發 → `ok`「再進一次 kernel，看到旗標，送訊號」。
  - legend：「示意，不按比例。上組是假想的寫法，kernel 沒有這樣做。」
  - 為什麼上組會漏：從 kernel 裡被中斷打斷，返回時只看要不要換人（`irqentry_exit_to_kernel_mode_preempt()`），不送訊號。
- 要讀的原始碼：`arch/arm64/kernel/entry-common.c` 的 `arm64_syscall_exit_to_user_mode()`、`__el1_irq()`；`include/linux/irq-entry-common.h` 的 `__exit_to_user_mode_prepare()`、`irqentry_exit_to_kernel_mode_preempt()`；`kernel/signal.c` 的 `signal_wake_up_state()`；`kernel/sched/core.c` 的 `kick_process()`。

#### 圖 3：life（timeline，取代 tl）
- 看完會懂：從 svc 到 eret，哪一段時間能用 `current`、哪一段中斷是開的；中斷打開的那一段完整落在 `current` 可用的那一段裡。
- 位置：第 5 節「原樣還原並回到 EL0」，現在 tl 的位置。tl 是 8 列×6 欄的表，內容其實是四條重疊的時間帶。
- 內容草稿：橫軸由左到右是進入 → 執行 → 返回，不按比例。四條橫列：
  - 「SP_EL0」：user sp → `current`（`accent`）→ user sp。分界是 `msr sp_el0, tsk` 和 `msr sp_el0, x23`。
  - 「中斷」：關（`black`）→ 開（`ok`）→ 關。分界是 `local_daif_restore(DAIF_PROCCTX)` 和 `local_irq_disable()`。
  - 「返回位址的簽章金鑰」：user → kernel（`accent`）→ user。左分界在 SP_EL0 換成 `current` 之後，右分界在 SP_EL0 換回 user sp 之後。
  - 「浮點暫存器」：user 的值 → 從「執行」開始是 `warn`「換過任務就可能是別人的」→ 出口迴圈裡載入後又是 user 的值。這條的右分界在「關中斷」附近、SP_EL0 換回之前。
  - 先後順序照原始碼，左到右：換 SP_EL0、換金鑰、開中斷、關中斷、（出口迴圈）載回浮點、換回 SP_EL0、換回金鑰、eret。
  - legend：「示意，不按比例。出口迴圈有待辦時會短暫再開中斷，沒有畫。金鑰那一列只在有指標驗證的 CPU 上成立，本機 cortex-a57 沒有量測。」
  - 圖前那句「把整趟進出排成一張表。每一列只寫這一刻改變了什麼能用。」要改寫成看圖的提示。
- 要讀的原始碼：`arch/arm64/kernel/entry.S` 的 `kernel_entry`（`mrs x21, sp_el0` 到 `scs_load_current_base`）和 `kernel_exit`（`msr sp_el0, x23` 到 `eret`）；`arch/arm64/kernel/entry-common.c` 的 `el0_svc()`；`arch/arm64/include/asm/entry-common.h` 的 `arch_exit_to_user_mode_work()`（`fpsimd_restore_current_state()`）。
- 跟第 2 回 win 的分工：win 只講「追蹤狀態」和中斷；life 講暫存器的主人。兩張都有中斷那一列，用同一個名稱和顏色。

#### 不改的舊圖
- hk：四個掛點的先後，chain 合適。
- bits：查旗標用的表。
- ex：四個暫存器從哪裡裝回，struct 合適。

### 第 5 回 不進 kernel 就拿到時間
- 最難懂的一點：沒有鎖，讀者怎麼知道自己讀到一半被改過。

#### 圖 1：ov（timeline，取代 sq）
- 看完會懂：讀的那一段只要跟寫的那一段重疊，前後兩次讀到的序號就一定不同，或一開始就是奇數；所以讀者自己就能發現並重讀。
- 位置：第 2 節「讓寫的人更新時不必等任何讀的人」，`vc` 之後（現在 sq 的位置）。
- 內容草稿：橫軸是時間，三條橫列：
  - 「寫者（kernel）」：一條 `accent`「改資料」。
  - 「序號」：238（`ok`，偶數）→ 239（`red`，奇數，寬度跟「改資料」對齊並略寬）→ 240（`ok`）。
  - 「讀者（user）」：第一條從 238 時開始、跨進 239、在 240 才結束，標「第一次：238 ≠ 240，丟掉」（`mute` 或 `red`）；第二條完全在 240 裡，標「第二次：240 = 240，採用」（`ok`）。
  - 讀序號的時刻用 `vline` 標出，共四次。
  - legend：「示意，不按比例。數字取自本回的例子。如果讀者在奇數時才來，它會先原地等到偶數才開始讀。」
  - 正文 caption「這叫 seqcount。讀者可能重試，寫者永遠不等。」改寫成圖後那一句。
- 要讀的原始碼：`include/vdso/helpers.h` 的 `vdso_write_begin()`、`vdso_write_end()`、`vdso_read_begin()`、`vdso_read_retry()`；`kernel/time/vsyscall.c` 的 `update_vsyscall()`；`lib/vdso/gettimeofday.c` 的 `do_hres()`。

#### 圖 2：pg（tree，取代 map）
- 看完會懂：每個 process 的 [vvar] 和 [vdso] 位址不同，指到的是同一批實體頁；kernel 寫一次，所有 process 都看得到。
- 位置：第 1 節「把 kernel 的程式放進 user 的位址空間」，「程式怎麼找到它？…同一批實體頁」那一段之後。原本 map 的位置移除，讓圖接在「同一批實體頁」後面。
- 內容草稿：中間直排兩個實體頁 box「時間資料頁」「vDSO 程式頁」。左邊 process A 的外框，裡面 `[vvar] r--`、`[vdso] r-x`；右邊 process B 同樣兩格。上方 kernel 一格「更新時間」。
  - 箭頭：A 的 [vvar] → 時間資料頁、B 的 [vvar] → 時間資料頁、A 的 [vdso] → vDSO 程式頁、B 的 [vdso] → vDSO 程式頁、kernel → 時間資料頁（標「寫」）。
  - `hot`：時間資料頁。
  - legend：「[vvar] 實際有 4 頁（16 KiB），只畫存時間的那一頁；[vdso] 在 B1 是 8 KiB。在 time namespace 裡的 process，這一格會先指到另一張特別的頁。」
- 要改的 ref：`__setup_additional_pages()` 的 focus `m-data`、`m-text` 改指 pg 裡 process A 的兩格。
- 要讀的原始碼：`arch/arm64/kernel/vdso.c` 的 `__vdso_init()`（程式頁直接取自 kernel 映像的 pfn）、`__setup_additional_pages()`；`lib/vdso/datastore.c` 的 `vdso_setup_data_pages()`、`vvar_fault()`（所有 mm 都給 `vdso_data_pages + pgoff`）、`vdso_install_vvar_mapping()`；`include/vdso/datapage.h` 的 `enum vdso_pages`。

#### 不加的圖
- 第 3 節「時間 = 基準 + 差」：公式一行就清楚，不畫。

#### 不改的舊圖
- vc：三組欄位的用途。
- fc：實際指令的主幹。
- ids：查結果用的表。

#### 補圖結果（2026-12-25）
- 完成：vec、win、spec、fix、perm（表格）、lost、sig、life、ov、pg。取代的舊圖：grp、order、ex、ld、rs、tl、sq、map。
- 事實審查：圖沒有 P1；`nos` 圖對 `csdb` 的說明有 1 個 P1，已修。新手審查：沒有 P1。P2 已處理。
