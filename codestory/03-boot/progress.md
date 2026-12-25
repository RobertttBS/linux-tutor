# Ch3 進度

- [x] 回目表（`series.json`，含 `lab`）
- [x] 第 1 回 `ch01-primary-entry.js`
- [x] 第 2 回 `ch02-mmu-on.js`
- [x] 第 3 回 `ch03-start-kernel.js`
- [x] 第 4 回 `ch04-many-threads.js`
- [x] 第 5 回 `ch05-initcall-to-init.js`
- [x] codeviz：`codeviz/03-boot/`（intro + overview）
- [x] 整章 lab（2026-12-25 在 B1 跑過兩步）

## 實測
- `verify/ch03-{mmu,init,threads,initcall}-b1`（B1，四個都 ok）。
- `apps/ch03-boot/ps.sh`：PID 1 是 init、PPid 0，PID 2 是 kthreadd。
- QEMU log：`initcall_debug`、`initcall_blacklist=populate_rootfs`、`earlycon`、`-M virt,virtualization=on -cpu max`（EL2、VHE）。

## GDB 注意事項
- 中斷返回時可能重複停在同一個硬體斷點（`ch03-threads-b1.gdb` 有處理）。
- PID 1 和 kthreadd 誰先跑不固定，量測不比順序。

## 未確認
- `device` 層：符號相減是 1164 項，`initcall_debug` log 裡該層有 1165 行 `calling`。多出的一行未查。查法：比對 log 的函式名稱和 `System.map`。

## 剩下
- 主 agent：審查（`chapter-review`）、README 連結、commit。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。

## 補圖（Ch3 開機）

跨章分工：
- 「登記 → linker 收集 → 迴圈走訪」的動畫在 Ch1 第 3 回 `sec`。本章第 5 回不重做，只改 `l`。
- 「fork 出來的子行程第一次怎麼回 user」在 Ch4 第 2 回 `first`。本章第 5 回 `exec` 講的是「沒有 user 現場的 PID 1，現場由 execve 寫進去」。
- `codeviz/03-boot/overview` 已經逐步走完整條開機路。本章的圖各只教一個機制，不重走全程。
- 取代舊圖時，舊 id 會消失。每一段列了要改指的 `refs`；漏改時 `emit()` 會失敗。

### 第 1 回 接手一顆什麼都沒開的 CPU
- 最難懂的一點：x0 每次呼叫都被拿去做別的事，所以 FDT 位址一進來就得搬走。舊表只寫「活到哪裡」，看不出誰和誰重疊。
#### 圖 1：regs（timeline，取代舊的 table regs，沿用圖 id）
- 看完會懂：x0 只有一開頭是 FDT 位址，之後一直換用途；x21 把同一個值一路帶到寫進 `__fdt_pointer` 為止。
- 位置：第 2 節，原表的位置（「x21 之後一路帶到…」那段之後，AAPCS64 的 aside 之前）。
- 內容草稿：橫軸是執行順序，不按比例。
  - 直線由左到右：`primary_entry`、`preserve_boot_args`、`init_kernel_el`、`__primary_switched`、`start_kernel`。390 寬放不下全名時，用 ①–⑤ 標在線上，圖下方用 `text` 對照。
  - x0 列：`primary_entry` 到 `preserve_boot_args` 一段是「FDT」（強調色）。之後是一段「一直換用途」（`mute`）：`boot_args` 的位址、page table 的位址、boot mode、`SCTLR_EL1` 的值。
  - x19 列：「進來時 MMU 開著嗎」，從 `record_mmu_state` 開始。它比 x21 早一步，因為 `record_mmu_state` 先呼叫。
  - x20 列：「boot mode」，從 `init_kernel_el` 返回後的 `mov x20, x0` 開始，到 `__primary_switched` 裡呼叫 `finalise_el2` 為止。
  - x21 列：「FDT」（和 x0 第一段同色），從 `mov x21, x0` 到 `str_l x21, __fdt_pointer, x5`。
  - `boot_args[]` 列：從 `stp` 開始，畫到右邊界。
  - `hot`：x21。
- legend：「順序照 head.S，長度不按時間。x19 最後一次被讀是在呼叫 init_kernel_el 之前；檔頭註解把它保留到 start_kernel。」
- 舊 refs：`r-x21`、`r-ba` 出現在第 39 行的 code focus 和第 40 行的 `r()`。改指新圖的 x21 長條和 boot_args 長條（格式 `regs-<物件id>`）。
- 要讀的原始碼：`arch/arm64/kernel/head.S` 的 `primary_entry`（含上方的暫存器註解）、`record_mmu_state`、`preserve_boot_args`、`__primary_switch`、`__primary_switched`；`arch/arm64/mm/proc.S` 的 `__cpu_setup`（回傳的 x0）。
#### 不改的舊圖：hdr：固定偏移的欄位，struct 正合適。
#### 不改的舊圖：el：兩路分開再匯合，形狀就是重點。EL2 之後怎麼升回去在 Ch1 第 1 回。
#### 不加圖的段落：第 4 節是「依序設好幾個暫存器」，程式碼已經是清單。

### 第 2 回 打開 MMU，再搬到高位址
- 最難懂的一點：MMU 打開的下一條指令為什麼還抓得到，以及 PC 什麼時候、靠哪張表換到高位址。
#### 圖 1：ttbr（anim，取代 tl）
- 看完會懂：先裝好新表、確認兩邊都通，才移動 PC；移走之後才拆舊表。每一刻 PC 所在的那一半都有表可查。
- 位置：第 3 節，原 `tl` 的位置（「兩個基底暫存器在開機期間換了好幾次表」之後）。把這句的「下面是完整的時間軸」改成「看 PC 在哪一半、那一半掛哪張表」。
- 物件：左欄上下兩個方塊「高位址」「低位址」，中欄是各自掛的表（`TTBR1`、`TTBR0`，sub 寫表名），右欄一個方塊「RAM 裡的 kernel 映像」。一個小標記「PC」放在左欄方塊旁。箭頭：左欄 → 表 → RAM。空表沒有通往 RAM 的箭頭。
- 步驟（7 步）：
  1. MMU 關。PC 是實體位址，直接抓 RAM，不查表。`TTBR0`、`TTBR1` 還不用。箭頭：PC → RAM。
  2. `msr ttbr0_el1, x2`：低位址掛上 idmap。idmap 的虛擬位址等於實體位址，MMU 仍關。
  3. `load_ttbr1 x1, x1, x3`：高位址掛上 `reserved_pg_dir`。它是空表，現在走高位址會 fault。
  4. `set_sctlr_el1 x0`：MMU 打開。PC 的數字沒變，改成經過 idmap，到的還是同一塊 RAM。
  5. `bl __pi_early_map_kernel`：C 程式建好正式映射，高位址最後掛 `swapper_pg_dir`。現在兩邊都通到同一份映像。PC 還在低位址。
  6. `br x8`：PC 跳到高位址。
  7. `setup_arch()` 的 `cpu_uninstall_idmap()`：低位址改掛 `reserved_pg_dir`。拿實體位址當指標從此會 fault。
- 程式碼行（cite `arch/arm64/kernel/head.S`，照抄整行，含行尾註解）：`msr	ttbr0_el1, x2`、`load_ttbr1 x1, x1, x3`、`set_sctlr_el1	x0`、`bl	__pi_early_map_kernel`、`br	x8`。第 1、7 步不標行。這幾行分屬 `__enable_mmu` 和 `__primary_switch`，在 legend 說明。
- legend：「第 5 步省略中間的 init_pg_dir（見上一節）。每次換 TTBR1 都會先短暫掛空表並清 TLB。第 7 步在 setup_arch()，不在列出的程式碼裡。」
- 原 `tl` 的 `caption`（換 TTBR1 時 CPU 要在 idmap 上執行）講的是另一件事，移到圖後的 `.p()` 保留一句。`tl` 沒有列 id，沒有 refs 要改。
- 要讀的原始碼：`arch/arm64/kernel/head.S` 的 `__enable_mmu`、`__primary_switch`；`arch/arm64/kernel/pi/map_kernel.c` 的 `map_kernel()`；`arch/arm64/mm/proc.S` 的 `idmap_cpu_replace_ttbr1`；`arch/arm64/include/asm/mmu_context.h` 的 `cpu_uninstall_idmap()`；`arch/arm64/kernel/setup.c` 的 `setup_arch()`。
#### 圖 2：wx（memory 的 `states`，取代 pass）
- 看完會懂：程式段先可寫、後可執行，中間有一刻完全沒有映射；它從來沒有同時可寫又可執行。
- 位置：第 2 節，原 `pass` 的位置。
- 內容草稿：同一條高位址的 kernel 映像，區段由低到高：程式段 `_stext`–`_etext`、rodata、init 程式段、init 資料、data/bss。四個狀態裡 id 固定，只改 sub 和顏色：
  1. 「第一次映射」：五段都是「可寫、不可執行」。`TTBR1` = `init_pg_dir`。
  2. 「重定位」：權限不變。`relocate_kernel()` 透過這組可寫映射改寫映像裡的絕對位址。note 說明為什麼需要可寫。
  3. 「拆掉」：程式段變「沒有映射」（`dim`），接著清 TLB。只有 `_stext`–`_etext` 被拆，init 程式段沒有。note 說明原因：新映射要用 contiguous bit，不能和舊項目並存在 TLB。
  4. 「重新映射」：程式段和 init 程式段變「唯讀、可執行」。其餘不變。note：根表複製到 `swapper_pg_dir` 並換上。
- 圖後一句：rodata 這時還是可寫，第 5 回的 `mark_readonly()` 才把它改成唯讀。
- legend 寫進 `caption`：「寬度不按比例。省略開頭不執行的 `_text`–`_stext`。畫的是 `CONFIG_RELOCATABLE=y`（B1）、沒有 `rodata=off` 的情況。」
- 舊 refs：第 35、38、39 行的 `p1`–`p4`。改用 focus 的 `state: 'wx:<狀態名>'`；`rw` 和 `a` 指狀態 1，`rel` 指 2，`un` 指 3，`re` 和 `sw` 指 4。
- 要讀的原始碼：`arch/arm64/kernel/pi/map_kernel.c` 的 `map_segment()`、`unmap_segment()`、`map_kernel()`；`arch/arm64/kernel/pi/relocate.c` 的 `relocate_kernel()`；`arch/arm64/include/asm/pgtable-prot.h` 的 `PAGE_KERNEL`、`PAGE_KERNEL_ROX`；`arch/arm64/mm/mmu.c` 的 `mark_rodata_ro()`。
#### 不改的舊圖：s1：某一刻三個暫存器的實測值，是查值。
#### 不改的舊圖：t：進 `start_kernel` 時的實測值，是查值。
#### 不加圖的段落：第 1 節不另外加圖。它的難點就是 `ttbr` 的第 4 步，重畫一張靜態圖會重複。製作者在第 1 節結尾加一句「第 3 節的動畫會走一遍」。

### 第 3 回 照相依順序叫起子系統
- 最難懂的一點：`memblock` 沒有「空閒清單」。可用的記憶體是兩張清單相減算出來的，配置只是多記一筆占用。
#### 圖 1：mb（anim，取代舊的 memory mb，沿用圖 id）
- 看完會懂：可以配置的地方 = 「有的」減「占用的」。配置一塊記憶體，就是在「占用的」多記一段。
- 位置：第 1 節，原 `mb` 的位置。
- 物件：三列橫條，左到右是低到高的實體位址（`0x40000000` 到 `0x7fffffff`）。第一列「memory（有的）」，第二列「reserved（占用的）」，第三列「可配置」。第三列是算出來的，核心沒有存它，在 legend 說明。
- 步驟（5 步）：
  1. 剛進 `setup_arch()`：兩張清單都是空的，什麼都不能配。
  2. `setup_machine_fdt()` 先把 FDT 自己記進 reserved（`memblock_reserve(dt_phys, size)`）。這時還不知道有多少 RAM，memory 仍是空的。
  3. 接著掃 FDT 的 memory 節點，`memblock_add()` 記下 1 GiB。第三列第一次出現：整段 RAM 扣掉 FDT。
  4. `arm64_memblock_init()` 把 initrd 和 kernel 映像記進 reserved。第三列在這兩處出現缺口。程式裡 initrd 先、kernel 後。
  5. `paging_init()` 要一頁當 page table：在第三列由高往低找到空位，記進 reserved，第三列的高位端少一塊。
- 程式碼行（cite `mm/memblock.c`，照抄整行）：第 2、4 步標 `return memblock_add_range(&memblock.reserved, base, size, nid, flags);`，第 3 步標 `return memblock_add_range(&memblock.memory, base, size, MAX_NUMNODES, 0);`，第 5 步標 `if (found && !__memblock_reserve(found, size, nid, MEMBLOCK_RSRV_KERN))`。最後這行在 `memblock_alloc_range_nid()`，1604 行，是整行。
- 實測位置（B1，停在 `mm_core_init`，2026-12-25 用 GDB 讀）：kernel `0x40200000`＋`0x3030000`，initrd `0x48000000`＋`0x1e4000`，FDT `0x48200000`＋`0x100000`，其餘 22 段都在 `0x7cc00000` 以上。照這個左右順序擺，寬度放大到看得見。
- legend：「寬度不按比例。FDT、initrd、kernel 的先後位置取自 B1 實測。省略 CMA 和其他保留區。第三列是相減的結果，不是另一張清單。」
- 舊 refs：第 16 行 focus 的 `mb-fdt`、`mb-rsv`。改指 reserved 列裡的 FDT、kernel 長條。
- 要讀的原始碼：`arch/arm64/kernel/setup.c` 的 `setup_machine_fdt()`、`setup_arch()`；`drivers/of/fdt.c` 的 `early_init_dt_scan_nodes()`；`arch/arm64/mm/init.c` 的 `arm64_memblock_init()`；`arch/arm64/mm/mmu.c` 的 `early_pgtable_alloc()`、`paging_init()`；`mm/memblock.c` 的 `__memblock_reserve()`、`memblock_add()`、`memblock_alloc_range_nid()`、`memblock_find_in_range_node()`；`include/linux/memblock.h` 的 `for_each_free_mem_range`。
#### 圖 2：d（flow，修改舊圖 d）
- 看完會懂：中斷一打開，第一個 timer 中斷就會同時用到三樣東西，所以三樣都要先好。
- 現在的 d 是五個方塊排成一條線，只重述程式碼的順序。改成「誰需要誰」：
  - 第 1 列（中間）：`mm_core_init`，sub「能配置」。
  - 第 2 列三個並排：`sched_init`（sub「runqueue、目前的 task」）、`init_IRQ`（sub「處理函式、irq stack」）、`time_init`（sub「timer」）。
  - 第 3 列（中間）：`local_irq_enable`，sub「第一個 timer 中斷」，`kind: 'ok'`。
  - 邊：第 1 列到第 2 列三條（三者都要配置記憶體）；第 2 列到第 3 列三條；`init_IRQ` → `time_init` 一條（登記 timer 中斷要先有 irqchip）。
- `caption`：「箭頭的意思是『要先好』。程式碼裡還有別的初始化夾在中間。」
- 核對過的依據：`sched_init()` 呼叫 `zalloc_cpumask_var_node()`（B1 有 `CONFIG_CPUMASK_OFFSTACK=y`，所以真的配置）；`init_irq_stacks()` 用 `__vmalloc_node()`；`arm_arch_timer.c` 用 `alloc_percpu()` 和 `request_percpu_irq()`；沒有 irqchip 時 `default_handle_irq()` 直接 panic；`sched_tick()` 讀 `rq->curr`。
- 節點 id 不變，refs 不用改。標題改成「第一個 timer 中斷需要什麼」。
- 要讀的原始碼：`kernel/sched/core.c` 的 `sched_init()`、`sched_tick()`；`arch/arm64/kernel/irq.c` 的 `init_IRQ()`、`init_irq_stacks()`、`default_handle_irq()`；`arch/arm64/kernel/time.c` 的 `time_init()`；`drivers/clocksource/arm_arch_timer.c` 裡呼叫 `request_percpu_irq()` 的函式。
#### 圖 3：cap（timeline，取代 pk）
- 看完會懂：早期程式能做什麼，取決於它落在哪兩個時刻之間；配置、收中斷、睡眠、看得到 printk 是在四個不同時刻打開的。
- 位置：第 5 節，原 `pk` 的位置。圖前一句：這張把前四節也收在一起。
- 內容草稿：直線依序 ① `setup_arch()`、② `mm_core_init()`、③ `local_irq_enable()`、④ PID 1 進 `kernel_init_freeable()`、⑤ PL011 probe（arch 層 initcall）。長條：
  - 「配置」：①–② 是 `memblock`，② 之後是 `kmalloc`（兩段不同色）。
  - 「收中斷」：③ 之後。
  - 「能睡眠」：④ 之後。
  - 「log buffer」：從最左邊開始，全程。
  - 「序列埠，有 earlycon」：從 ① 之中開始。
  - 「序列埠，沒有 earlycon」：⑤ 之後。
- legend：「橫軸是順序，不按時間。kmalloc 從 ② 執行到一半起可用。沒有 earlycon 時，⑤ 會先把 log buffer 重播一次。」
- 原 `pk` 第三列的重播說明，正文第 88 行附近已經有，不必另寫。`pk` 沒有列 id，沒有 refs 要改。
- 要讀的原始碼：`init/main.c` 的 `start_kernel()`、`kernel_init_freeable()`；`arch/arm64/kernel/setup.c` 的 `setup_arch()`（`parse_early_param()` 的位置）；`drivers/tty/serial/earlycon.c` 的 `param_setup_earlycon()`；`drivers/tty/serial/amba-pl011.c` 的 `pl011_init()`；`kernel/printk/printk.c` 的 `register_console()`。
#### 不改的舊圖：h：交接只有兩步，箭頭已經說明誰向誰要頁。
#### 不改的舊圖：sl：查「我的程式在這裡跑，能不能睡」，是查值。它有 driver 那一列，`cap` 沒有。

### 第 4 回 從一條執行流變成很多條
- 最難懂的一點：第二顆 CPU 醒來時沒有 stack，也沒有人能傳參數給它。它要自己去一個約定好的地方拿。
#### 圖 1：ap（anim，取代 s）
- 看完會懂：CPU0 先替 CPU1 做好 idle task，把指標放在一個全域變數再叫醒它；CPU1 開了 MMU 才去拿，拿到之後才有 stack。
- 位置：第 3 節，原 `s` 的位置。
- 物件：左邊「CPU0」（sub：PID 1 在執行）、右邊「CPU1」（sub：在韌體裡）、中間上方 `secondary_data.task`（sub：空）、中間下方「idle task 和它的 stack」。
- 步驟（7 步）：
  1. `fork_idle()` 已經在 RAM 裡建好 CPU1 的 idle task，含 kernel stack。CPU1 還停在韌體裡。
  2. `secondary_data.task = idle;`：指標放進全域變數，出現箭頭 `secondary_data.task` → idle task。
  3. `ret = boot_secondary(cpu, idle);`：經 PSCI 請韌體叫醒 CPU1，只給進入點的實體位址。
  4. CPU0 開始等 `cpu_running`，最多 5 秒。
  5. CPU1 從 `secondary_entry` 開始：MMU 關、沒有 stack。它自己設好暫存器，用 `swapper_pg_dir` 開 MMU。
  6. CPU1 讀 `secondary_data.task`，把它設成 `current`，`sp` 指到它的 stack。出現箭頭 CPU1 → idle task。
  7. CPU1 標記自己上線，`complete(&cpu_running)`。CPU0 繼續往下走。CPU1 之後進 idle 迴圈。
- 程式碼行（cite `arch/arm64/kernel/smp.c`，照抄整行）：`secondary_data.task = idle;`、`ret = boot_secondary(cpu, idle);`、`wait_for_completion_timeout(&cpu_running,`、`complete(&cpu_running);`。第 1、5、6 步不標行。
- legend：「第 1 步在 smp_init()，第 5、6 步在 head.S，都不在列出的程式碼裡。畫的是用 PSCI、每顆 CPU 依序帶起來的情況。省略 CPU1 開 MMU 時暫用的 idmap。」
- 注意：第 4 步和第 5–6 步實際上同時進行。say 不要寫成「CPU0 等了之後 CPU1 才開始」。
- 舊 refs：第 52 行的 `s-data`、`s-psci`、`s-done`，第 53 行的 `s-psci`。改指 `ap` 的 `secondary_data.task`、CPU1、CPU0。
- 要讀的原始碼：`kernel/smpboot.c` 的 `idle_threads_init()`、`idle_init()`；`kernel/fork.c` 的 `fork_idle()`；`arch/arm64/kernel/smp.c` 的 `__cpu_up()`、`secondary_start_kernel()`；`arch/arm64/kernel/psci.c` 的 `cpu_psci_cpu_boot()`；`arch/arm64/kernel/head.S` 的 `secondary_entry`、`secondary_startup`、`__secondary_switched`、`init_cpu_task`。
#### 圖 2：c（timeline，取代舊的 flow c，沿用圖 id）
- 看完會懂：PID 1 和 kthreadd 生出來時只是排隊，因為 PID 0 關著搶佔；PID 0 主動讓出 CPU 之後，才有人開始跑。
- 位置：第 1 節，原 `c` 的位置。
- 內容草稿：三列 PID 0、PID 1、PID 2。直線依序：建 PID 1、建 kthreadd、`complete(&kthreadd_done)`、`schedule_preempt_disabled()`。
  - PID 0：從左邊到 `schedule_preempt_disabled()` 是「執行 rest_init」。之後 `mute`，標「沒事時才輪到它：idle 迴圈」。
  - PID 1：從「建 PID 1」到「讓出」是「排隊」（淺色）。之後是「執行 kernel_init」。
  - PID 2：從「建 kthreadd」到「讓出」是「排隊」。之後排在 PID 1 後面一小段，標「執行 kthreadd」。
- legend：「只有一顆 CPU。讓出之後 PID 1 和 kthreadd 誰先跑不固定，圖畫的是其中一種。」
- 核對過的依據：`init_idle()` 把 PID 0 的 preempt count 設成 `PREEMPT_DISABLED`；`schedule_preempt_disabled()` 才讓出。B1 實測（2026-12-25）：`rest_init` 入口 `preempt.count=1`；依序停在 `complete`、`schedule_preempt_disabled`、`kernel_init`（`kthreadd_done.done=1`）、`kthreadd`。
- 正文第 24 行和這張圖衝突，要先由主 agent 改掉（見「正文的錯誤」）。改好之前不要畫 PID 1 在 completion 上等。
- 舊 refs：第 13–15 行 code focus 的 `c-init`、`c-kt`、`c-done`、`c-idle`。`c-init`、`c-kt`、`c-idle` 改指三列的長條，`c-done` 改指 `complete` 那條直線。
- 要讀的原始碼：`init/main.c` 的 `rest_init()`、`kernel_init()`；`kernel/sched/core.c` 的 `init_idle()`、`schedule_preempt_disabled()`；`arch/arm64/include/asm/preempt.h` 的 `init_idle_preempt_count`；`include/linux/preempt.h` 的 `PREEMPT_DISABLED`。
#### 不改的舊圖：i：三個函式在不在 `__init` 區段，是查值。

### 第 5 回 跑完 initcall，交給 /init
- 最難懂的一點：PID 1 從來沒有從 user 進來過，卻能「返回」user。
#### 圖 1：exec（anim，取代 x）
- 看完會懂：PID 1 的 stack 頂端本來就留了一格放 user 現場，只是空的；execve 把 `/init` 的進入點填進去，照常返回就會落在 user。
- 位置：第 4 節，原 `x` 的位置（`ret_from_fork` 程式碼之後）。
- 物件：左邊「PID 1 的 kernel stack」外框，頂端一格 `pt_regs`（兩行：pc、模式），下方一格放目前的函式名。右邊「位址空間」方塊（sub：沒有自己的）和「CPU」方塊（sub：EL1）。
- 步驟（7 步）：
  1. PID 1 第一次被排到，從 `ret_from_fork` 開始。`pt_regs` 清成 0，模式故意填成不合法的返回，誤用會當場出錯。
  2. `blr x19`：呼叫 `kernel_init()`。x19 是建立 PID 1 時放進去的函式位址。
  3. `kernel_init()` 做完初始化，呼叫 `kernel_execve("/init")`。
  4. execve 換上新的位址空間。PID 還是 1。
  5. `start_thread()` 把進入點和 EL0 填進 `pt_regs`。user stack 的位址也在這裡填。
  6. `kernel_execve()` 回傳 0，`kernel_init()` 跟著回傳，回到 `ret_from_fork` 的下一行。
  7. `b ret_to_user`：把 `pt_regs` 裝回暫存器，`eret`。CPU 到 EL0 執行 `/init`。
- 程式碼行（cite `arch/arm64/kernel/entry.S` 的 `ret_from_fork`，照抄整行）：`bl	schedule_tail`、`cbz	x19, 1f`（含行尾註解）、`mov	x0, x20`、`blr	x19`、`bl	asm_exit_to_user_mode`、`b	ret_to_user`。第 1 步標 `bl	schedule_tail`，第 2–5 步標 `blr	x19`，第 6 步標 `bl	asm_exit_to_user_mode`，第 7 步標 `b	ret_to_user`。
- legend：「stack 只畫頂端，不按比例。省略 ELF 載入的其他步驟。動態連結的程式，進入點是動態連結器。」
- 圖後一句可連到 Ch4 第 2 回：fork 出來的 user 行程走同一條路，差別是它的 `pt_regs` 抄自父行程。
- 舊 refs：第 85 行的 `x-ki`、`x-user`。改指 `exec` 的「目前的函式」那格和 CPU。
- 要讀的原始碼：`arch/arm64/kernel/process.c` 的 `copy_thread()`（`args->fn` 不是空的那個分支）；`arch/arm64/kernel/entry.S` 的 `ret_from_fork`、`ret_to_user`、`kernel_exit`；`init/main.c` 的 `kernel_init()`、`run_init_process()`；`fs/exec.c` 的 `kernel_execve()`、`exec_mmap()`；`fs/binfmt_elf.c` 裡呼叫 `START_THREAD` 的函式；`arch/arm64/include/asm/processor.h` 的 `start_thread()`、`start_thread_common()`。
#### 圖 2：l（memory，修改舊圖 l）
- 看完會懂：同一張表由兩個迴圈分段走，`early` 那段在其他 CPU 上線前走完；`rootfs` 沒有自己的一輪，跟著 `fs` 走。
- 改法：
  - 把 `l-mid` 拆成「postcore…subsys」（58+140+212）和「fs」（66），讓 `fs` 和 `rootfs` 相鄰。
  - 加 `spans`：`early` 下方「do_pre_smp_initcalls()」；`pure` 到 `late` 下方「do_initcalls()」；`fs` 到 `rootfs` 上方「同一輪」。
  - 標題和其他數字不變。
- 舊 refs：第 14、18 行用到 `l-early`、`l-core`，id 保留就不用改。
- 圖前加半句：表是怎麼收集出來的，見 Ch1 第 3 回的動畫。
- 核對過的依據：`do_pre_smp_initcalls()` 從 `__initcall_start` 走到 `__initcall0_start`；`initcall_levels[]` 裡 `__initcall5_start` 的下一個是 `__initcall6_start`，`__initcallrootfs_start` 夾在中間（B1 `nm` 確認位址順序）。
- 要讀的原始碼：`init/main.c` 的 `do_pre_smp_initcalls()`、`initcall_levels[]`、`do_initcall_level()`；`include/asm-generic/vmlinux.lds.h` 的 `INIT_CALLS`。
#### 不改的舊圖：o：重點只有「中間隔著其他 CPU 上線」，三個方塊剛好。
#### 不改的舊圖：f：三步的收尾順序。說明原因的是後面兩段文字。
#### 不改的舊圖：ord：查「哪個來源失敗時怎麼辦」，是查值。

### 正文的錯誤（主 agent 收尾時改；製作者不改）
- `ch04-many-threads.js:24`：「`complete()` 之前 `kernel_init` 就可能已經開始跑」在 7.4 的 arm64 不成立。PID 0 關著搶佔，到 `schedule_preempt_disabled()` 才讓出。註解裡會發生這件事的 `PREEMPT_VOLUNTARY`，arm64 不能選（`ARCH_HAS_PREEMPT_LAZY`）。建議改成：completion 把「先有 kthreadd」寫成明確的保證，不靠搶佔設定；在 B1 上 PID 1 走到 `wait_for_completion()` 時它已經完成。第 28 行的結論「擋住先跑的那一方」跟著調整。
- `codeviz/03-boot/gen-overview.js:84-85`：「PID 1 在這之前會等」和 `t1: '等 kthreadd'` 同一個問題。建議改成「排隊中」。
- `ch01-primary-entry.js:44`：x20「活到 `__primary_switch`」照抄檔頭註解，但 `__primary_switched` 還用它兩次（`set_cpu_boot_mode_flag`、`finalise_el2`）。圖 `regs` 取代這張表後就消失。
- `ch02-mmu-on.js:13`：idmap「程式段唯讀可執行，其餘可讀寫」不精確。唯讀可執行的範圍是 `_stext` 到 `__initdata_begin`，包含 rodata。開 MMU 的 `.idmap.text` 就在這段裡、`_etext` 之後。

#### 補圖結果（2026-12-25）
- 完成：regs、ttbr、wx、mb、d、cap、c、ap、l、exec。取代的舊圖：regs（table）、tl、pass、mb（memory）、pk、c（flow）、s、x、l（memory）；d 改內容。
- 事實審查和新手審查都沒有 P1。P2 已處理。正文修正：`complete()` 的時序、idmap 範圍、init 程式段不必先拆的原因。
