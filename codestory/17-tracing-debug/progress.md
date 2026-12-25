# Ch17 進度

## 完成
- series.json、第 1～6 回（build.js、check.js：0 fail 0 warn）
- apps/ch17-{oops,ftrace,kprobe,kasan,lockdep}（皆已在 QEMU 跑過）
- verify/ch17-{printk-b1,ftrace-b1,kprobe-b3}

## 未確認
- tracepoint 啟用後 NOP 變成 b：只讀原始碼，沒有量測。
- 組語路徑的 KASAN 漏報：沒有實驗。
- 各工具的效能成本：QEMU TCG，不量。

## 完成（後續）
- codeviz/17-tracing-debug：intro、overview、kprobe-hit（build.js ok）
- verify 三項重跑 ok，apps/ 的 .ko 已刪

- 審查意見 P1-1～5、P2 已修；兩個 build.js、check.js、verify 三項 ok

## 剩下
- 無（待主 agent 審查）
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch17-*`、`apps/ch17-*` 的模組原始碼和主要輸出、`codeviz/17-tracing-debug/` 的產生器。
`codeviz/17-tracing-debug/kprobe-hit.html` 已逐步演過 kprobe 的兩次例外，`overview.html` 演過註冊到移除。這裡不重做，所以第 4 回沒有動畫。
19 張草稿都在主 agent 暫存目錄的 `plan/17-figs.js`，全部通過 `validate()` 和程式碼行比對，並看過寬 390 淺色截圖（`plan/17-shots/`）。`nmi`、`kf`、`wait` 另看過寬 358 深色。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上要左右捲，這是多張圖被取代的共同理由。
ref：全章沒有 `r()`、`data-ref`、`refs:`、`data-state`。**沒有任何 ref 要改。**

引用不重畫：
- lockdep 的環：Ch9 第 5 回 `ring`。`fs_reclaim` 當成鎖：Ch11 第 6 回 `dd`。第 6 回第 1 節第 16 行「兩條湊成環」後面加一句「這個環的圖見 Ch11 第 6 回」。
- 例外表 fixup：Ch5 第 3 回 `fix`。第 2 回第 2 節第 39 行 `fixup_exception()` 那段加一句「怎麼跳過去見 Ch5 第 3 回」。
- 改指令代替判斷旗標：Ch1 第 5 回 `flip`。第 3 回第 4 節 `static_branch_unlikely()` 那段加一句引用。
- use-after-free 的實際案例：Ch26 第 2 回。第 5 回只畫扣留區的作用。

### 第 1 回 printk
- 最難懂的一點：沒有鎖，寫到一半又被 NMI 打斷，為什麼不會卡死，也不會讓讀者看到半則訊息。

#### 圖 1：pipe（tree，取代 pipe，沿用 id）
- 看完會懂：寫的人只管往前寫。每個讀者各記自己讀到哪，慢的讀者不會拖住寫的人。
- 位置：第 1 節，現在 `pipe` 的位置（第 18 行）。舊圖只有方塊和箭頭，看不出「各讀各的」。
- 內容草稿：五則紀錄 #40–#44。`printk()` 存 #44；console 執行緒還在 #41；`/dev/kmsg` 讀到 #43。
- 圖後一句，保留舊 caption：console 落後不會擋住寫的人，落後太多時舊訊息被覆蓋。
- 要讀的原始碼：`kernel/printk/nbcon.c` 的 `nbcon_seq_read()`；`kernel/printk/printk.c` 的 `struct devkmsg_user`（`seq`）。

#### 圖 2：nmi（anim，新增）
- 看完會懂：先佔一格再填。被打斷時，後來的人拿下一格，不必等。讀者停在第一個沒定稿的格子。
- 位置：第 2 節，「結尾沒有換行的訊息只做 `prb_commit()`……」那段（第 46 行）之後。
- 步驟草稿：
  1. A 佔下 #41。`prb_reserve()`
  2. A 填到一半，NMI 打斷，A 停住。`printk_sprint()`
  3. NMI 拿下一格 #42，不等 A。`prb_reserve()`
  4. NMI 把 #42 定稿。`prb_final_commit()`
  5. 讀者讀完 #40，停在 #41，不跳去讀 #42。`_prb_read_valid()`
  6. NMI 結束，A 把 #41 定稿。`prb_final_commit()`
  7. 讀者依序讀 #41、#42。
- 保留到提交之間中斷是關的，所以圖上打斷 A 的是 NMI，不能改成一般中斷。
- 讀者在別顆 CPU 上。`_prb_read_valid()` 的例外（panic 的 CPU 會跳過沒定稿的）寫在 legend。
- 要讀的原始碼：`kernel/printk/printk.c` 的 `vprintk_store()`、`__printk_recursion_counter()`；`kernel/printk/printk_ringbuffer.c` 的 `_prb_read_valid()`。

#### 圖 3：who（timeline，取代 prio）
- 看完會懂：平常存完就走，別人慢慢印。出事時呼叫者自己印完才往下，執行緒停住不插手。
- 位置：第 3 節，現在 `prio` 的位置（第 59 行）。舊表在描述過程。
- 內容草稿：上下兩組，每組「呼叫者」和「執行緒」兩列。
- 圖後一句，接住舊表第三列：panic 和出事時一樣由自己印，必要時還會強行接管 console。
- 要讀的原始碼：`kernel/printk/internal.h` 的 `printk_get_console_flush_type()`；`kernel/printk/nbcon.c` 的 `nbcon_kthread_func()`（緊急時 `goto wait_for_event`）、`nbcon_cpu_emergency_enter()`。

#### 不改的舊圖
- st：四個狀態的意思，查值。`nmi` 只用到其中兩個。
- why、tools：排查和選用的對照表。

### 第 2 回 oops
- 最難懂的一點：葉函式出錯時，為什麼呼叫它的那個函式會從 Call trace 消失。

#### 圖 1：leaf（anim，新增）
- 看完會懂：回溯只走 stack 上的紀錄。葉函式沒有存紀錄，它的返回位址只在 x30，所以呼叫者少一層。
- 位置：第 4 節，「起點是例外當下的 `pc` 和 `x29`……」那段（第 77 行）之後，「兩個測試函式鏈……」之前。
- 步驟草稿（數字取自 `apps/ch17-oops/output-leaf-b1.txt`）：
  1. `box_sum()` 把舊的 x29、x30 存成一筆紀錄，x29 指向它。
  2. 呼叫 `box_value()`，返回位址只寫進 x30。
  3. `box_value()` 沒有存紀錄，讀 NULL 出錯。
  4. 第一行印 pc。`kunwind_init_from_regs()`
  5. 沿 x29 找到 `box_sum()` 存的那筆。`kunwind_next_frame_record()`
  6. 讀它的 lr，印出 `oops_init`。同上。
  7. 沿 fp 到上一筆，印出 `do_one_initcall`。同上。
  8. x30 沒有人讀，`box_sum` 不見了。
- 要讀的原始碼：`arch/arm64/kernel/stacktrace.c` 的 `kunwind_init_from_regs()`、`kunwind_next_frame_record()`；`arch/arm64/include/asm/stacktrace/frame.h`。

#### 圖 2：bug（tree，新增）
- 看完會懂：程式碼裡只留一條 `brk`。檔名、行號、「印過沒」都在另一張表，表用位址指回 `brk`。
- 位置：第 1 節，「`WARN_ON_ONCE()` 的只一次不是在呼叫端記……」那段（第 23 行）之後、`bw` 表之前。
- 內容草稿：上框程式碼（判斷條件 → `brk #0x800`），下框 `__bug_table` 的一筆（`bug_addr`、`file`、`line`、`flags`）。
- 圖後一句：例外處理程式拿 `brk` 的位址比對 `bug_addr`，找到這一筆。
- 要讀的原始碼：`arch/arm64/include/asm/asm-bug.h` 的 `__BUG_ENTRY()`；`lib/bug.c` 的 `__report_bug()`；`include/asm-generic/bug.h` 的 `struct bug_entry`。

#### 圖 3：words（tree，新增）
- 看完會懂：`Code:` 的五個字對到哪個位置。出錯點靠近函式開頭時，前兩個字可能不是指令。
- 位置：第 5 節，「這五個字是從記憶體當下讀的……」那段（第 95 行）之後。
- 內容草稿：−8、−4 是 `ftrace_ops` 的位址，+0 `mov`，+4 `nop`，+8 `ldr`（pc）。
- 要讀的原始碼：`arch/arm64/kernel/traps.c` 的 `dump_kernel_instr()`；`arch/arm64/kernel/ftrace.c` 的 `ftrace_rec_set_ops()`。

#### 不改的舊圖
- lf：兩種情形的實測對照，後面的 aside 會用到第二列。`leaf` 解釋第一列的原因。
- fate：兩個是非判斷，方塊圖就夠，結論也有文字。
- esr、bw、tools：查值表。
- seq：四行訊息的先後，本來就是一條清單。

### 第 3 回 ftrace
- 最難懂的一點：所有函式共用一段跳板，跳板怎麼知道是誰進來、該叫誰。

#### 圖 1：site（tree，取代 site，沿用 id）
- 看完會懂：開和關只差兩格，`mov` 一直不變。
- 位置：第 1 節，現在 `site` 的位置（第 20 行）。舊圖要按按鈕切換，兩個狀態不能並排比。Ch1 第 5 回有文字引用第 3 回，id 沿用即可。
- 內容草稿：上排關閉（`nop_ops`、`mov`、`nop`、本體），下排開啟（`global_ops`、`mov`、`bl ftrace_caller`、本體）。
- 圖後一句，保留舊 note：關閉時多執行 `mov` 和 `nop` 兩條指令，沒有分支、沒有讀記憶體。
- 要讀的原始碼：`arch/arm64/kernel/ftrace.c` 的 `ftrace_init_nop()`、`ftrace_make_call()`、`ftrace_rec_set_ops()`。

#### 圖 2：half（timeline，新增）
- 看完會懂：同時換兩條，別的 CPU 可能跑到舊的第一條和新的第二條，返回位址就丟了。所以 `mov` 要先固定。
- 位置：第 2 節開頭，`ftrace_make_call()` 的程式碼之前。圖前一句：先看兩條一起換會怎樣。
- 內容草稿：上組假想（CPU 1 跑舊 `nop` → CPU 0 寫 `mov`、`bl` → CPU 1 跑新 `bl`），下組實際。
- 要讀的原始碼：`arch/arm64/kernel/ftrace.c` 中 `ftrace_init_nop()` 前面的註解。

#### 圖 3：tramp（anim，新增）
- 看完會懂：`bl` 留在 x30 的返回位址，就是函式自己的位置。往回退就讀到這個函式要叫的 ops，不必查表。
- 位置：第 3 節，「`ip` 是被追蹤的函式……」那段（第 47 行）之後。
- 步驟草稿：
  1. 有人呼叫，x30 是呼叫者的返回位址。
  2. `mov x9, x30`，抄到 x9。
  3. `bl` 跳到跳板，x30 變成 F+8。
  4. 對齊後減 16，讀 F−8 的 ops。`ftrace_caller`
  5. 呼叫 `op->func`。`ftrace_caller`
  6. 還原 x30。`ftrace_caller`
  7. x9 放 F+8。`ftrace_caller`
  8. `ret x9`，回到函式本體。`ftrace_caller`
- 第 4 步驗算：F 對齊 8，x30 = F+8，`bic` 後不變，減 16 是 F−8。
- 要讀的原始碼：`arch/arm64/kernel/entry-ftrace.S` 的 `ftrace_caller`。

#### 不改的舊圖
- cmp、mode、fs：查值表。
- 第 5 節 per-CPU ring buffer 不加圖：保留、提交和第 1 回 `nmi` 同一個道理。第 73 行「寫入分保留和提交兩步，和 printk 一樣」後面加「（第 1 回的動畫）」。

### 第 4 回 kprobe
- 最難懂的一點：為什麼原指令要搬去別處執行，不直接換回來。
- 動畫：不加，`kprobe-hit.html` 已逐步演過。

#### 圖 1：miss（timeline，新增）
- 看完會懂：斷點一拿掉，別的 CPU 就直接通過，這次事件漏掉。斷點留著就不會漏。
- 位置：第 2 節開頭，「註冊時就把原指令複製到……」那段（第 35 行）之前。
- 內容草稿：上組假想（探點 `brk` → 原指令 → `brk`，CPU 1 在中間通過），下組實際（探點一直是 `brk`）。
- 要讀的原始碼：`arch/arm64/kernel/probes/kprobes.c` 的 `arch_prepare_ss_slot()`、`setup_singlestep()`。

#### 圖 2：xol（tree，取代 xol，沿用 id）
- 看完會懂：命中後繞去 slot 跑一條，再回到探點的下一條。
- 位置：第 2 節，現在 `xol` 的位置（第 37 行）。舊圖把兩塊記憶體排成一列，看不出往返。
- 內容草稿：左欄 `kp_target` +0、+4、+8，右欄 slot +0、+4。箭頭「例外 1」「例外 2」。
- 圖後一句：中間跑 handler 的順序在下一節。
- 要讀的原始碼：`arch/arm64/kernel/probes/kprobes.c` 的 `arch_prepare_ss_slot()`、`kprobe_ss_brk_handler()`、`post_kprobe_handler()`。

#### 圖 3：rel（tree，新增）
- 看完會懂：分支指令記的是距離。換地方執行，目標就跟著跑掉，所以要用軟體模擬。
- 位置：第 2 節，「但有些指令搬家後意思就變了……」的程式碼之後、「不能搬但好模擬的……」那段之前。
- 內容草稿：上排 F → F+0x40，下排 S → S+0x40。
- 要讀的原始碼：`arch/arm64/kernel/probes/decode-insn.c` 的 `aarch64_insn_is_steppable()`、`arm_probe_decode_insn()`。

#### 圖 4：stop（timeline，新增）
- 看完會懂：全部的 CPU 到齊，最後到的那顆才改指令。其他人等它改完，做一次 `isb` 再走。
- 位置：第 4 節，「這個 callback 經 `stop_machine`……」那段（第 74 行）之後。
- 要讀的原始碼：`arch/arm64/kernel/patching.c` 的 `aarch64_insn_patch_text_cb()`；`kernel/stop_machine.c` 的 `multi_cpu_stop()`。

#### 不改的舊圖
- hit：handler 和兩次例外的先後，旁邊就有逐步頁的連結。
- off：實測結果。
- rv、vs：對照表。

### 第 5 回 KASAN 與 KFENCE
- 最難懂的一點：一個影子位元組怎麼同時表示「前 4 個能碰」和「都不能碰」。
- 動畫：不加。三個難點都是形狀或時間重疊，靜態圖一眼看完。

#### 圖 1：obj（tree，取代 obj，沿用 id）
- 看完會懂：拿格內的序號和影子比一次，就分得出 `p[99]` 放行、`p[100]` 報錯。`fc` 是負數，所以整格都擋。
- 位置：第 1 節，現在 `obj` 的位置（第 29 行）。舊圖只標出影子的值，沒有示範怎麼比。
- 內容草稿：三格 88～95、96～103、104～111，影子 `00`、`04`、`fc`。下面三行比較。
- 圖後一句：`00` 時直接放行，不做比較。
- 要讀的原始碼：`mm/kasan/generic.c` 的 `memory_is_poisoned_1()`。

#### 圖 2：qr（timeline，新增）
- 看完會懂：扣住期間用舊指標會被抓到。離開扣留區、又配給別人之後就抓不到。
- 位置：第 2 節，`kasan_quarantine_put()` 的程式碼（第 41 行）之後。
- 內容草稿：上組假想不扣住，下組扣住，各標出「用舊指標讀」的時間點。
- 名稱：圖上用「扣住」，和正文「扣住物件」一致。
- 要讀的原始碼：`mm/kasan/common.c` 的 `__kasan_slab_free()`；`mm/kasan/quarantine.c` 的 `kasan_quarantine_put()`、`kasan_quarantine_reduce()`。

#### 圖 3：kf（tree，取代 kf，沿用 id）
- 看完會懂：同樣寫 `p[128]`，靠右放當場報錯，靠左放要到 `kfree` 才發現。
- 位置：第 5 節，現在 `kf` 的位置（第 86 行）。舊圖要切換才能比較。
- 內容草稿：上排靠右（頁內 3968 開始），下排靠左（頁內 0 開始）。
- 計算依據：4096 − 100 = 3996，對齊 128 往下是 3968。3968 + 128 = 4096，剛好是下一頁。
- 圖後一句，保留舊 note：靠右放時，`p[100]`～`p[127]` 落在右側 canary，也要到 `kfree` 才報。
- 要讀的原始碼：`mm/kfence/core.c` 的 `kfence_guarded_alloc()`、`kfence_handle_page_fault()`。

#### 不改的舊圖
- sh、rep、miss、pick：查值和對照表。
- st：實測數字。

### 第 6 回 lockdep 與除錯流程
- 最難懂的一點：`GFP_NOFS` 讓 lockdep 不報，為什麼還是可能死結。
- 動畫：不加。環怎麼長出來在 Ch9 第 5 回 `ring`。

#### 圖 1：nofs（tree，新增）
- 看完會懂：`GFP_NOFS` 只讓會檢查旗標的 shrinker 退出。不看旗標的照樣去拿鎖，自己等自己。
- 位置：第 1 節，「一般 driver 的 shrinker 多半不看它……」那段（第 24 行）之後。
- 內容草稿：拿著 `cache_lock` 配置 → 直接回收 → 分成「檔案系統的，退出」和「不看旗標的，自己等自己」。
- 要讀的原始碼：`mm/page_alloc.c` 的 `fs_reclaim_acquire()`；`mm/shrinker.c` 的 `do_shrink_slab()`；`fs/super.c` 的 `super_cache_scan()`。

#### 圖 2：wait（tree，取代 wait，沿用 id）
- 看完會懂：從等鎖的人找到持有者，一直找到一個不是在等鎖的人，問題就在他等的東西。
- 位置：第 4 節，現在 `wait` 的位置（第 67 行）。舊圖橫跨五欄，手機要捲，也沒畫出鎖。
- 內容草稿：`ch17_waiter` → `cache_lock` → `ch17_holder` → `complete()`（沒有人會呼叫）。
- 舊 caption 改成圖後一句正文。
- 要讀的原始碼：`apps/ch17-lockdep/dbg.c` 的 `holder_fn()`、`waiter_fn()`；輸出 `output-stuck-b2.txt`。

#### 圖 3：hung（timeline，新增）
- 看完會懂：第一次掃描只記下切換次數。下一次掃描次數沒變、又滿 120 秒，才回報。所以從卡住到回報可能超過 120 秒。
- 位置：第 4 節，`task_is_hung()` 的程式碼（第 74 行）之後。
- 內容草稿：第 50 秒卡住，第 120 秒掃描先記下，第 240 秒回報。
- 圖後一句：這時已經卡了 190 秒，報告寫的卻是約 120 秒，因為它從第一次記下的時間算起。
- 沒有實測：`B1`、`B2` 沒開 `CONFIG_DETECT_HUNG_TASK`。數字從程式碼和預設值推得，legend 已註明。
- 要讀的原始碼：`kernel/hung_task.c` 的 `task_is_hung()`、`watchdog()`、`hung_task_info()`。

#### 不改的舊圖
- seq：三次呼叫各留下哪條邊，是範例的步驟清單。
- as、sp、quiet、tool、cfg、ver：查值和檢查清單。

### 正文修正（主 agent 決定）
- `ch01-printk.js:48`：遞迴上限改成準確的說法。`printk_enter_irqsave()` 先檢查「大於 3」再加一，所以同一個環境連最外層最多 4 層；NMI 用另一個計數器。
- `ch02-oops.js:65`：「process context 的 oops 只殺掉當前 task」補例外：出事的是 idle task，或累計次數達到 `oops_limit`，也會 panic。依據 `kernel/exit.c` 的 `make_task_dead()`。

### 主 agent 定案（2026-12-25）
- 做 19 張：第 1 回 pipe、nmi（動畫）、who（取代 prio）；第 2 回 leaf（動畫）、bug、words；第 3 回 site、half、tramp（動畫）；第 4 回 miss、xol、rel、stop；第 5 回 obj、qr、kf；第 6 回 nofs、wait、hung。
- 動畫節錄混了多個函式或多個角色時，在該段開頭放一行註解（src 同格放 `[]`）。程式碼行在 390 寬不能折行。一步只變一件事。
- 假想的錯誤情形要在圖內標「假設」。legend 用「灰色」指灰色格子。
- 計畫裡列的跨章引用（Ch11 第 6 回、Ch5 第 3 回、Ch1 第 5 回、本章第 1 回、Ch26）由該回製作者加。

#### 補圖結果（2026-12-25）
- 完成 19 張：pipe、nmi（動畫）、who、leaf（動畫）、bug、words、site、half、tramp（動畫）、miss、xol、rel、stop、obj、qr、kf、nofs、wait、hung。
- 事實審查、新手審查：都沒有 P1，P2 已處理。
- 正文修正：printk 遞迴最多 4 層；oops 會 panic 的例外（idle task、init、oops_limit）；扣留區在下一次可睡眠的配置才真正釋放；`ldr` literal 可以模擬；`slub_debug=` 改 `slab_debug=`。
- 未驗證：`nmi` 沒在 VM 重現（`B1`、`B2` 都沒開 `CONFIG_ARM64_PSEUDO_NMI`）；`half`、`miss` 上半、`rel` 下排、`qr` 上半是假想情形；`nofs` 右路、`hung` 的秒數、`stop` 的時序只依原始碼。
