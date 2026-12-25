# Ch1 進度

## 已完成
- series.json（回目表、predict、lab、map）。
- 第 1–5 回：ch01–ch05。build.js：5 頁，0 fail，0 warn，每回估 ~12 分鐘。

## 跑過的實測（2026-12-25，build B1）
- verify/ch01-{el,el-virt,el-vhe,read,initcall,syscall,ftrace,jumptable}-b1
- apps/ch01-lab/lab.sh（unlikely 與 likely 兩版）、kbuild.sh、graph.sh
- Kconfig FS_DAX 實驗（暫存 O= 目錄）、gen_compile_commands.py、gdb info line、get_maintainer.pl --no-git

## 未確認
- 回1：CPU 進入層不一致的情況，QEMU 未重現。
- 回4：ext4 掛載後實際用哪一張 address_space_operations（沒有 ext4 磁碟）。
- 回5：CFI build 上 static_call 的指令（沒有 CFI build）。

- codeviz/01-overview：intro.html、overview.html（build ok）。截圖已看。

- 審查修正完成：PAN、text 唯讀時機、def_chr_fops、module 門檻限 B1、jump_label 空函式、VHE 預設條件、回 1 時間軸、四張 flow 圖改 table/chain。build/check/verify 通過。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。

## 補圖（Ch1）

共同事項：build 是 B1。座標由製作者決定，寬度 390 以內。原始碼是 v7.4。
不要重做 `codeviz/01-overview/` 的內容：它已經一步一步走過一般檔案（tmpfs）的 `i_fop` → `f_op` → `read_iter`。

### 第 1 回 kernel 在哪一層跑
- 最難懂的一點：有 VHE 的機器開機時是 EL2 → EL1 → EL2。為什麼要先降再升？升回去時，在 EL1 設好的東西去了哪裡？
#### 圖 1：el（anim，取代 tl）
- 看完會懂：kernel 先在 EL1 把環境設好，再經由事先留在 EL2 的 stub 回到 EL2，並把 EL1 的設定搬上去。
- 位置：第 3 節，表 `cfg` 之後，取代 `tl` 和它前後兩段說明（「把有 VHE、從 EL2 開機的路徑按時間排開」和「每一列依序是 EL、MMU、向量表」）。後一段的 `booting.rst` 依據移到圖後一句。接著的「第 6 步先設定 HCR_EL2」aside 要改成對應的步號（本圖第 7 步）。
- 版面：上下兩條橫帶，上 EL2、下 EL1。每條帶有兩格：「MMU」「向量表」。一個 CPU 圓點在兩帶之間移動。
- 步驟（8 步，標題註明 `-cpu max`、預設命令列）：
  1. 韌體把 CPU 交給 `primary_entry`。CPU 在 EL2。兩層 MMU 都是關，向量表都是「未設」。
  2. `init_el2` 在 EL2 的向量表格填入「hyp stub」。原因：降下去之後，只有靠它才回得來。
  3. `eret`：CPU 圓點移到 EL1。EL2 的 stub 留著。
  4. `__enable_mmu`：EL1 的 MMU 變成開。
  5. `__primary_switched`：EL1 的向量表變成 `vectors`。
  6. `finalise_el2` 執行 `hvc`：CPU 圓點回到 EL2，進入 stub。這時 EL2 的 MMU 仍是關。
  7. stub 確認有 VHE 後，把 EL1 的設定搬到 EL2：向量表變 `vectors`（`__finalise_el2`），MMU 變開（`enter_vhe`）。EL1 帶改 `mute`。
  8. `eret` 沒有降回 EL1，因為 stub 改了 `spsr_el1` 的返回層。CPU 留在 EL2，進入 `start_kernel()`。
- 程式碼行：都可取自 `arch/arm64/kernel/head.S`：`mrs	x1, CurrentEL`、`msr	vbar_el2, x0`、`eret`、`bl	__enable_mmu`、`msr	vbar_el1, x8 …`、`bl	finalise_el2 …`、`bl	start_kernel`。第 6、7 步共用 `finalise_el2` 那一行。
- legend：只畫開機的那顆 CPU。省略 page table、stack、TCR 這些一起搬的暫存器。沒有 VHE 時停在第 6 步：stub 回傳錯誤，CPU 回到 EL1。假設韌體交棒時 MMU 是關的（EFI 路徑可能是開的）。
- 要讀的原始碼：`arch/arm64/kernel/head.S` 的 `primary_entry`、`init_kernel_el`／`init_el2`、`__enable_mmu`、`__primary_switch`、`__primary_switched`；`arch/arm64/kernel/hyp-stub.S` 的 `elx_sync`、`__finalise_el2`、`enter_vhe`、`finalise_el2`
#### 圖 2：mode（tree，新增；製作時由 memory 改成 tree，手機上才能並排比較）
- 看完會懂：初值故意填成「相反」的兩個值，所以只有全部 CPU 都從同一層進來時，兩格才會相等。
- 位置：第 5 節，「兩格的初值分別是 EL2 和 EL1 的代碼…」那一段之後、`is_hyp_mode_available` 程式碼之前。
- 內容：兩個區塊 `[0]`（EL1 進來的 CPU 寫這格）、`[1]`（EL2 進來的 CPU 寫這格）。四個狀態：
  - 初值：`EL2 | EL1`，還沒有 CPU 寫過。
  - 全部從 EL1 進：`EL1 | EL1`。只有 [0] 被寫，[1] 是初值。相等，EL2 不可用。
  - 全部從 EL2 進：`EL2 | EL2`。只有 [1] 被寫，[0] 是初值。相等，EL2 可用。
  - 有的 EL1、有的 EL2：`EL1 | EL2`。兩格都被寫，不相等，開機時警告。
  - 每個狀態用 `hot` 標被寫過的格，`dim` 標仍是初值的格。實際數值是 `0xe11`（EL1）、`0xe12`（EL2）。
- 要讀的原始碼：`arch/arm64/mm/mmu.c` 的 `__boot_cpu_mode[]`；`arch/arm64/kernel/head.S` 的 `set_cpu_boot_mode_flag`；`arch/arm64/include/asm/virt.h` 的 `is_hyp_mode_available()`、`is_hyp_mode_mismatched()`；`arch/arm64/kernel/smp.c` 的 `hyp_mode_check()`
#### 不改的舊圖：bt：真正的呼叫鏈，縮排就是它的意思。Ch5 會細講這條路。
#### 不改的舊圖：fork：比較兩種進入方式，不是單一過程；圖 1 只走其中一種。
#### 不改的舊圖：cfg：三種設定的查表。

### 第 2 回 哪些程式碼真的在映像裡
- 最難懂的一點：一行程式要過兩道關才進映像。第一道看整個檔案有沒有被編，第二道看它外面的 `#ifdef` 成不成立。
#### 圖 1：gate（tree，新增）
- 看完會懂：拿到任何一行程式，先問「檔案有沒有編」，再問「這一段有沒有被前處理器留下」；兩個都是才在 vmlinux。
- 位置：第 3 節，`IS_ENABLED()` 那一段「兩者產生的機器碼可以一樣…」之後、`conclude` 之前的 aside 之前。圖前一句：把前兩節合起來，判斷一行程式在不在映像裡。
- 內容：左欄由上往下是兩個問題和一個結果，右欄是中途離開的出口。每個出口放一個 B1 的真實例子。
  - 問題 1「這個檔案在哪張清單？」（Makefile 的 `obj-$(CONFIG_…)`）
    - `=y` → 往下到問題 2
    - `=m` → 右：「進 .ko，不在 vmlinux」，例：`fs/btrfs/`（`BTRFS_FS=m`）
    - 沒開 → 右：「整個檔案不編」，例：`fs/ext4/verity.c`（`FS_VERITY` 沒開）
  - 問題 2「外面的 #ifdef 成立嗎？」
    - 否 → 右：「前處理器刪掉」，例：`ext4_file_read_iter()` 裡的 `ext4_dax_read_iter(iocb, to)`（`FS_DAX` 沒開）
    - 是，或沒有 `#ifdef` → 往下：「會被編譯，進 vmlinux」，例：同一函式最後的 `generic_file_read_iter(iocb, to)`
- legend：上層目錄也要被列進清單。module 內的程式也要過第二關，這裡不畫。編譯器仍可能再刪掉永遠不成立的分支，例如 `IS_ENABLED()` 為 0 的 `if`。
- 要讀的原始碼：`fs/Makefile`、`fs/ext4/Makefile`、`fs/ext4/file.c` 的 `ext4_file_read_iter()`、`include/linux/kconfig.h` 的 `IS_ENABLED`、`builds/b1/.config`
#### 不改的舊圖：dirs：查值用的表。
#### 不改的舊圖：kb：只說一份 `.config` 產生兩個檔案，已經夠短。圖 1 接著說這兩個檔案怎麼一起決定結果。
#### 不改的舊圖：dax：前後兩行的實測紀錄，表比圖清楚。
#### 不改的舊圖：tool：兩份索引的來源，沒有難懂的形狀。

### 第 3 回 內建或事後插入的同一份程式
- 最難懂的一點：沒有任何一個檔案列出全部 driver，開機迴圈卻能逐一呼叫它們。清單是連結時才出現的。
#### 圖 1：sec（擱置：製作者讀原始碼被權限系統拒絕，舊圖保留）
- 看完會懂：每個檔案自己登記一格，linker 依級別排成一張表，迴圈只從頭走到尾；加 driver 不用改迴圈。
- 位置：第 2 節，`do_initcall_level()` 程式碼之後，取代舊圖。圖前一句：看登記怎麼變成一張表。
- 版面：上排是目的檔方塊，下排是 initcall 表的格子，下方一個指標 `fn`。
- 步驟（6 步）：
  1. 三個檔案各自編好，順序任意擺：`loop.o`（`module_init` → 第 6 級）、`misc.o`（`subsys_initcall` → 第 4 級）、`char-mem.o`（`fs_initcall` → 第 5 級）。每個 .o 帶著自己的一格登記。
  2. 連結：linker script 依級別把登記排進表：4 `misc_init`、5 `chr_dev_init`、6 `loop_init`。檔案之間仍然互不認識。
  3. 設定裡多開一個 driver：`virtio_blk.o` 出現，表在第 6 級尾端多一格 `virtio_blk_init`。`init/main.c` 一行都沒改。（同一級依連結順序；`drivers/block/Makefile` 裡 `loop.o` 在 `virtio_blk.o` 前面。）
  4. 開機：`fn` 指到第 4 級，`do_one_initcall()` 呼叫 `misc_init`。
  5. `fn` 走到第 5 級，呼叫 `chr_dev_init`。
  6. `fn` 走到第 6 級，先呼叫 `loop_init`，再呼叫 `virtio_blk_init`。`loop_init` 要用的 misc 層在第 4 級就準備好了。
- 程式碼行（`init/main.c`，照抄整行）：`for (fn = initcall_levels[level]; fn < initcall_levels[level+1]; fn++)`、`do_one_initcall(initcall_from_entry(fn));`。第 1–3 步不標行。
- legend：表實際有 1963 格，這裡只畫四格，其他級別省略。每格存的是相對位移，不是完整指標。B1 本來就有 `VIRTIO_BLK=y`，第 3 步是把它拆開來看。
- 要讀的原始碼：`include/linux/init.h` 的 `____define_initcall` 和各級巨集；`include/asm-generic/vmlinux.lds.h` 的 `INIT_CALLS_LEVEL`、`INIT_CALLS`；`init/main.c` 的 `initcall_levels[]`、`do_initcall_level()`、`do_initcalls()`；`drivers/char/misc.c`、`mm/char-mem.c`、`drivers/block/loop.c`、`drivers/block/virtio_blk.c` 的登記行；`drivers/block/Makefile`
- 注意：Ch3 第 5 回的圖 `l` 已經列出每一級的項目數。這張只教「登記、收集、走訪」，不列數量。
#### 圖 2：two（tree，取代 ld）
- 看完會懂：內建和 module 走不同的路找到 init 函式，最後匯到同一個 `do_one_initcall()`。
- 位置：第 3 節，取代 `ld`。它前面的「用一個小 module 看實際情況…」改成接這張圖。
- 內容：左右兩條路往下，匯到中間同一格，再到「你的 init 函式」。
  - 左「開機，內建（loop_init）」：`do_initcalls()` → `do_initcall_level()`。旁註：從 initcall 表找到函式。
  - 右「insmod，module（ch01who_init）」：`finit_module` → `init_module_from_file()` → `load_module()` → `do_init_module()`。旁註：從 .ko 裡的 `init_module` 找到函式（`mod->init`）。
  - 匯合：`do_one_initcall(fn)` → init 函式。
- legend：右路省略 `idempotent_init_module()`。`load_module()` 可能被 inline，所以 backtrace 不一定看得到。
- 要讀的原始碼：`init/main.c` 的 `do_initcalls()`、`do_initcall_level()`、`do_one_initcall()`；`kernel/module/main.c` 的 `SYSCALL_DEFINE3(finit_module…)`、`idempotent_init_module()`、`init_module_from_file()`、`load_module()` 結尾、`do_init_module()`；`scripts/mod/modpost.c` 產生 `.init = init_module` 的那幾行
#### 圖 3：undo（擱置：同上，未製作）
- 看完會懂：登記由上往下做，清理由下往上掉；在哪一步失敗，就從對應的標籤進去，只撤銷已經做完的。
- 位置：第 5 節，「失敗時用 goto 跳到對應的清理標籤…」那一段之後。
- 內容（全部來自 `loop_init()`）：
  - 左欄往下：檢查參數 → `misc_register()` → `__register_blkdev()` → 建立預設裝置，`return 0`。
  - 右欄往上：`misc_out:` `misc_deregister()` → `err_out:` `return err`。畫成 `misc_out` 在下、`err_out` 在上。
  - 失敗箭頭：檢查參數失敗 → `err_out`；`misc_register()` 失敗 → `err_out`（什麼都還沒登記成功）；`__register_blkdev()` 失敗 → `misc_out`（要撤銷 misc），再往上掉進 `err_out`。
- legend：原始碼裡 `misc_out` 寫在 `err_out` 前面，執行時由上往下掉；圖把它倒過來，讓它和左欄對齊。兩個參數檢查合成一格。
- 要讀的原始碼：`drivers/block/loop.c` 的 `loop_init()`
#### 不改的舊圖：fail：實測結果的對照，適合表。
#### 不改的舊圖：initrule：規則清單，適合表。

### 第 4 回 沿著函式指標找到實作
- 最難懂的一點：開一個裝置檔時，`f_op` 會被換好幾次，`i_fop` 卻一直不變。所以從 `i_fop` 找到的表不是答案。
#### 圖 1：hop（anim，取代 fl）
- 看完會懂：開 `/dev/zero` 時 `f_op` 依序指向三張表，最後一張才有 `read`；inode 的 `i_fop` 從頭到尾沒變。
- 位置：第 2 節，「字元裝置多一次換手…」那一段之後，取代 `fl`。圖前一句：以 `/dev/zero` 為例，看 `f_op` 換了幾次。
- 版面：左邊兩格 `inode（i_fop）`、`struct file（f_op）`；右邊三張表：`def_chr_fops`（open＝`chrdev_open`）、`memory_fops`（open＝`memory_open`）、`zero_fops`（read＝`read_zero`）。箭頭從左指到右。
- 步驟（6 步）：
  1. 裝置節點的 inode 建立時，`init_special_inode()` 讓 `i_fop` 指向 `def_chr_fops`。所有字元裝置都一樣。
  2. `open()`：`do_dentry_open()` 建立的 `struct file` 出現，`f_op` 抄自 `i_fop`，也指向 `def_chr_fops`。
  3. 呼叫這張表的 `open`，也就是 `chrdev_open()`。它用裝置號碼（主號 1）找到登記過的 `memory_fops`。`f_op` 還沒變。
  4. `replace_fops()`：`f_op` 改指 `memory_fops`。`i_fop` 不動。
  5. 接著呼叫新表的 `open`：`memory_open()` 用次號 5 查 `devlist[]`，直接寫 `filp->f_op`，改指 `zero_fops`。
  6. 之後的 `read()`：`vfs_read()` 看 `f_op->read`，走到 `read_zero()`。`i_fop` 仍是 `def_chr_fops`。
- 程式碼行（`fs/char_dev.c`，標第 1、3、4、5 步）：`.open = chrdev_open,`、`fops = fops_get(p->ops);`、`replace_fops(filp, fops);`、`ret = filp->f_op->open(inode, filp);`。
- legend：第 1、2、6 步的程式在別的檔案。省略參考計數、鎖、fsnotify。多數字元 driver 在第 4 步就到了，`/dev/zero` 多一層是因為主號 1 由好幾個裝置共用。
- 要讀的原始碼：`fs/inode.c` 的 `init_special_inode()`；`fs/open.c` 的 `do_dentry_open()`；`fs/char_dev.c` 的 `chrdev_open()`、`def_chr_fops`、`__register_chrdev()`；`include/linux/fs.h` 的 `replace_fops`；`mm/char-mem.c` 的 `devlist[]`、`memory_open()`、`memory_fops`、`zero_fops`、`chr_dev_init()`
- 注意：圖後一句要保留「一般檔案沒有這幾次換手，`f_op` 就等於 `i_fop`」，因為本節的實測是 tmpfs 的 `/init`。
#### 圖 2：graph（tree，取代同名的 chain 圖 graph）
- 看完會懂：讀 `/proc/version` 要連續跳三個函式指標，每一跳都能用同樣的兩步找到：看是哪個欄位，再看誰填的。
- 位置：第 4 節，取代 `graph`。
- 內容：左欄四個函式由上往下，箭頭標籤寫經過的指標；右欄寫「誰填的」。
  - `vfs_read()` → `proc_reg_read_iter()`：經 `f_op->read_iter`（中間隔著 `new_sync_read()`）。填的人：`proc_get_inode()` 設 `i_fop = &proc_iter_file_ops`，open 時抄到 `f_op`。
  - `proc_reg_read_iter()` → `seq_read_iter()`：經 `proc_ops->proc_read_iter`。填的人：`proc_create_single_data()` 設 `proc_ops = &proc_single_ops`。
  - `seq_read_iter()` → `version_proc_show()`：經 `m->op->show`。填的人：`single_open()` 在 open 時設 `op->show`，值來自 `proc_version_init()` 登記的函式。
- legend：trace 只列出函式，不會列出指標；指標和填的人是讀原始碼補上的。省略 `new_sync_read()`。
- 要讀的原始碼：`fs/proc/inode.c` 的 `proc_get_inode()`、`proc_reg_read_iter()`；`fs/proc/generic.c` 的 `proc_single_ops`、`proc_create_single_data()`、`proc_single_open()`；`fs/seq_file.c` 的 `single_open()`、`seq_read_iter()`；`fs/proc/version.c`
#### 不改的舊圖：fops：一個結構的欄位，struct 圖正合適。
#### 不改的舊圖：out：四個檔案的實測比較。
#### 不改的舊圖：rules、ops：查值用的表。
- 第 6 節（`read_folio` 當參數傳）不加圖：難處在搜尋方法，兩段程式碼已經並排看得到。

### 第 5 回 執行中的指令和原始碼不一樣
- 最難懂的一點：打開一個 key 時，核心怎麼找到散在各處的分支點，又怎麼確定大家都看到新指令。
#### 圖 1：flip（anim，新增）
- 看完會懂：打開開關的人沿著表逐一改指令，最後通知其他 CPU；執行分支的人從頭到尾沒有讀過 key。
- 位置：第 3 節，「aarch64_insn_patch_text_nosync() 經由另一個可寫的映射…」那一段之後、計數的 aside 之前。圖前一句：看一次打開要動到哪些東西。
- 版面：左上 key A（顯示 `enabled`）；中間三列 `__jump_table`（A 第 1 筆、A 第 2 筆、B 第 1 筆，已依 key 排好）；右邊兩個程式位置，各顯示一條指令；下方一格「其他 CPU」。
- 步驟（8 步）：
  1. 關閉：`enabled`＝0。兩個位置都是 `nop`，CPU 直接往下走，不讀 key。
  2. `static_key_enable()` 拿到 mutex，把 `enabled` 設成 -1，表示正在打開。指令還沒變。
  3. key A 記著自己在表裡的第一筆，從那裡開始。
  4. 第 1 筆指出位置 1：`nop` 改成 `b`。這時位置 2 還是 `nop`，新舊並存。
  5. 第 2 筆指出位置 2：`nop` 改成 `b`。
  6. 下一筆屬於 key B，停止。位置數越多才越慢，跟整張表多長無關。
  7. `kick_all_cpus_sync()` 對其他 CPU 發 IPI 並等它們回應，確保之後都執行新指令。
  8. `enabled` 設成 1，放開 mutex。
- 程式碼行（`kernel/jump_label.c`，照抄整行）：`atomic_set(&key->enabled, -1);`、`entry = static_key_entries(key);`、`for (; (entry < stop) && (jump_entry_key(entry) == key); entry++) {`、`if (!arch_jump_label_transform_queue(entry, jump_label_type(entry))) {`、`arch_jump_label_transform_apply();`、`atomic_set_release(&key->enabled, 1);`。
- legend：以 `static_branch_unlikely()` 搭配預設關閉的 key 為例；`likely` 時 `nop` 和 `b` 相反。省略 CPU hotplug 鎖、module 自己的表，以及開機後不再改的 `__init` 位置。
- 要讀的原始碼：`kernel/jump_label.c` 的 `static_key_enable_cpuslocked()`、`jump_label_update()`、`__jump_label_update()`（有 `HAVE_JUMP_LABEL_BATCH` 的那一版）、`jump_label_type()`、`jump_label_can_update()`、`jump_label_init()`；`arch/arm64/kernel/jump_label.c`；`arch/arm64/kernel/patching.c` 的 `aarch64_insn_patch_text_nosync()`；`kernel/smp.c` 的 `kick_all_cpus_sync()`
#### 圖 2：wait（timeline，新增）
- 看完會懂：為什麼要有 -1。第二個 `inc` 看到 -1 就必須排隊，等指令全部改完才返回；不然它會以為開關已經有效。
- 位置：第 5 節，`static_key_slow_inc_cpuslocked()` 程式碼之後。
- 內容：三列，時間往右。
  - CPU0 的 `inc`：拿到 mutex → 把 0 換成 -1 → 「改寫所有位置」長條 → 寫入 1 → 放開 mutex。
  - CPU1 的 `inc`：在改寫途中進來。快速路徑看到值不大於 0，失敗 → 「等 mutex」長條（虛線或 `warn`）→ 拿到後加一 → 返回。
  - `enabled` 的值：0 → -1（和改寫一樣長）→ 1 → 2。
  - 一條 `vline` 標「全部位置都是新指令」，放在寫入 1 之前。
- legend：時間不按比例。之後的 `inc` 看到大於 0，直接加一，不拿 mutex。
- 要讀的原始碼：`kernel/jump_label.c` 的 `static_key_slow_inc_cpuslocked()`、`static_key_fast_inc_not_disabled()`
#### 不改的舊圖：mem：同一段指令的前後兩個狀態，畫得正好；它教一個位置，圖 1 教全部位置。
#### 不改的舊圖：mist、cnt：查值和實測用的表。
#### 不改的舊圖：ft：兩個版本的比較；函式入口的形狀在 Ch17 第 3 回有圖。

#### 補圖結果（2026-12-25）
- 完成：el、gate、hop、flip（anim 或 tree，見各圖計畫）、mode、two、graph、wait。擱置：sec、undo（舊圖保留）。
- 事實審查：gate 有 1 個 P1（`fs/btrfs/acl.c` 會判錯），已修；主 agent 看過修正後的圖。新手審查：沒有 P1。P2 都已處理。
