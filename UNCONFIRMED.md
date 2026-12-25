# 未確認項目

從各章 `progress.md` 彙整（2026-12-25）。複審後新增的 15 項已在 2026-12-26 實測，結果寫在各章頁面。只列重點，細節與查法見各章檔案和頁面上的標記。彙整是機械擷取，可能有遺漏。

## 01-overview

- 回1：CPU 進入層不一致的情況，QEMU 未重現。
- 回4：ext4 掛載後實際用哪一張 address_space_operations（沒有 ext4 磁碟）。
- 回5：CFI build 上 static_call 的指令（沒有 CFI build）。
- codeviz/01-overview：intro.html、overview.html（build ok）。截圖已看。

## 02-data-structures

- page cache 查找在併發下的重試次數：可在 `filemap_get_entry` 的 `goto repeat` 下 kprobe 計數。
- per-VMA lock 的命中率：開 `CONFIG_PER_VMA_LOCK_STATS`，讀 `/proc/vmstat` 的 `vma_lock_*`。

## 03-boot

- `device` 層：符號相減是 1164 項，`initcall_debug` log 裡該層有 1165 行 `calling`。多出的一行未查。查法：比對 log 的函式名稱和 `System.map`。

## 04-process

- 第 1 回「不加參考保存 task 指標」、第 4 回「讀剛退出 task 的 stack」：需要 B2（KASAN）。
- `copy_process()` 的錯誤回收路徑沒有實際觸發。開 `CONFIG_FAULT_INJECTION` 後讓配置失敗可驗證。
- `ch04-lab`、`ch04-stack` 的位址、切換次數每次執行略有不同。

## 05-syscall

- 第 4 回提到的 tracefs sched_switch / signal_deliver 觀察法沒有在本環境跑過。查法：VM 裡開 tracefs 事件再跑 sig。
- clear_gp_regs 的設計理由沒有引用來源，正文只寫效果。

## 06-scheduler

- `sched_ext` 只讀原始碼：`B1`、`B3` 沒有 `CONFIG_SCHED_CLASS_EXT`。開啟後跑 `tools/sched_ext` 的 `scx_simple`。
- 自訂 slice 對喚醒延遲的效果：需要實機 `cyclictest` 或 `perf sched latency`。
- `CONFIG_DEBUG_PREEMPT` 的警告沒有觸發過。
- fair server 開啟時量到 5.2–5.5%，高於 50/1000。查法：ftrace 記 `sched_switch`，量 server 每次實際跑多久。
- 未確認：server 量到 5.2–5.5%，高於 5% 的原因。確認方法：在 VM 用 ftrace 記 `sched_switch`。

## 07-multicore

- 第 1 回：lockdep（build B2）未跑。
- 第 2 回：ttwu_runnable 次數（inline）、futex 的 wake_q 用法未量。
- 第 3 回：EAS 路徑未量。
- 第 5 回：pelt tracepoint 更新時機、removed load 前後值未量。
- 第 6 回：should_we_balance 的 ftrace 未量。

## 08-interrupts

- 中斷風暴時 `nobody cared` 的實際訊息（第 2 回）：level SPI 加 handler 回 IRQ_NONE。
- 拆除順序錯誤的 KASAN 報告（第 5 回）：B2 寫一個先 kfree 後取消的 module。
- PREEMPT_RT 的行為只讀原始碼，沒有 RT build（第 4 回已註明）。

## 09-synchronization

- LSE 的效能理由。確認法：在真實硬體上量測。
- PREEMPT_RT 的執行期行為。確認法：建 CONFIG_PREEMPT_RT=y 的 build 再跑 ch09-lockdep。
- context analysis 的警告。確認法：Clang 23 以上，開 CONFIG_WARN_CONTEXT_ANALYSIS。

## 10-rcu-percpu

- 第 1 回 §5：get_cred_rcu 讀到 count 0 的路徑沒有實測（用 kretprobe 計數）。
- 第 3 回 §4：idle CPU 由別人代報 QS 沒有追到事件（rcu:rcu_fqs 的 dti）。
- 第 5 回 §4–6：SRCU 死結、cleanup 防呆、srcu_node 樹升級都沒有實測。
- 第 6 回：PCPU 窗口內真的換 CPU 沒有觀察到；DEBUG_PREEMPT 警告、percpu_counter 誤差沒有實測。
- B1 沒開 CONFIG_SECURITY_YAMA，CW 的 yama 只讀原始碼，串列行為由 port 執行。

## 11-page-alloc

- bad page state 未觸發（回 1）。
- highatomic 保留區未觸發、extfrag 次數未量（回 2）。
- reclaim 重試次數未量（回 4）。
- barn 命中率、__slab_free 各分支次數，需要 CONFIG_SLUB_STATS（回 5）。
- mempool 耗盡，需要 CONFIG_FAULT_INJECTION（回 6）。

## 12-virtual-memory

- 回 3：第一次換出後 SwapCached 204 kB 但 majflt=0 的細節；64kB mTHP。
- 回 4：子行程某一次多複製一份的原因；沿用後遠端 CPU 的 spurious fault。
- 回 5：B2 上回收與大量 exit 併行時 lockdep/KASAN 的結果。
- 回 6：TLBI/DSB 實際執行次數；釋放順序做錯時 KASAN 的反應。

## 13-reclaim

oom 測試有時連殺兩個，成因未確認。

## 14-vfs-block

- 回 3：I/O 錯誤路徑沒有注入實測
- 回 4：block_bio_complete 沒開來看
- 回 5：完成時是否換 CPU 沒量
- 未驗證：`hot`、`par` 的多核競爭；`life` 沒有實測；`ra` 的送出時機由公式推得；`inv`、`stop`、`bat` 依原始碼；98310 + 2 沒有和相鄰的請求合併，原因未確認。

## 15-device-model

- remove sysfs 屬性時持鎖造成的死結，沒有在 B2 重現（第 1 回）。
- 兩個 driver 配同一裝置且第一個 probe 失敗，沒有實測（第 3 回）。
- devm_add_action_or_reset 的失敗路徑沒有做 fault injection（第 6 回）。
- mtd 對 of_platform_populate 傳 NULL 是否刻意（第 2 回）。

## 16-time-timer

- 圖後一句，保留舊圖的第三格：實測在 4609 執行，比格的到期點再晚 1；這是執行上的差，和分層無關，成因未確認。
- `ch04-hrtimer.js:52`「A 與 B，A 等到自己的期限」是推論，不能只用「tick 夾在中間」解釋。照 `__hrtimer_run_queues()`，夾在中間的 tick 執行時會帶到 A。15339 µs 比較可能是 tick 因 idle 停掉，或 tick 正好在 15 ms 附近。建議把第 53 行 caption 的最後一句改成「最後一列沒有抓 trace。可能是 tick 停掉後 A 等到自己的期限，也可能是搭上 15 ms 附近的 tick，未確認」。

## 17-tracing-debug

- tracepoint 啟用後 NOP 變成 b：只讀原始碼，沒有量測。
- 組語路徑的 KASAN 漏報：沒有實驗。
- 各工具的效能成本：QEMU TCG，不量。

## 18-net-path

- RSS 與多佇列：VM 網卡只有 rx-0、tx-0。
- RFS：未做實驗（查法寫在第 6 回）。
- virtio 的 `DRV_XOFF` 停與喚醒：`netif_tx_wake_queue` 0 次，未觀察到。
- ops locked 驅動的 instance lock 路徑：virtio_net 不是，只讀原始碼。
- `skb_attempt_defer_free()` 的效果：未量。

## 19-tcp-socket

- BPF 版擁塞控制沒有實際載入（VM 沒有 clang）。查法：回5 第 6 節。
- 子 cgroup 的 socket 記帳沒有實測。查法：回6 第 5 節。
- 小 tcp_mem 時 mem 超過上限，超出部分來自哪條路徑。查法：回6 第 4 節。
- TCPBacklogDrop 沒有重現。

## 20-xdp

- 未確認：zero-copy 收送路徑（本環境 bind 失敗）；mlx5 全部（只讀碼）。

## 21-ebpf

- 回 1：XDP link 在 loader 結束後的拆除（只讀原始碼）。
- 回 2：`bpf_xdp_adjust_head` 後用舊指標被拒、非 root 路徑、unreachable insn、`len = data_end - data` 寫法。
- 回 4：`infinite loop detected` 訊息、open-coded iterator 實驗。
- 回 5：`BPF_PROBE_MEM` 的 xlated、kallsyms 裡的 `bpf_prog_<tag>_<name>`。
- 回 6：htab `goto again` 重走、刪除後元素被重用的時序。

## 22-io-uring

- 未確認：uring_cmd（未跑）、zcrx（需網卡 header split）、效能、overflow 配置失敗的丟棄路徑。

## 23-cgroup-namespace

- 回 2：socket fd 傳出後 netns 不拆；cleanup_net 批次處理。
- 回 4：搬 cgroup 後舊頁不重新記帳；rmdir 後 page cache 過繼給父層。
- 回 6：set_active_memcg() 的歸帳差異。

## 24-kvm-virtio

- mmu notifier 競態、dirty logging、slot 外指令抓取的注入、kick 時序、vhost 路徑：只讀原始碼。

## 25-dev-process

- 未確認：sparse 的 __user 訊息；真的寄信與郵件服務改寫內容；b4 需要網路的功能；kunit.py run。

## 26-debug-cases

- ftrace 案例裡 kmemleak 掃 4 次沒報出洩漏的原因。查法：對 lab 映像用 kmemleak=scan 多掃幾次，或在 mm/kmemleak.c 的 scan_block 追是誰還指著物件。
