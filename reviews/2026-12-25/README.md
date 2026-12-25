# 全書審查報告（2026-12-25）

## 修復後狀態（2026-12-25）

- 16 個 P1 都已修正，121 個 P2 都已處理。每條改在哪裡，見各章的 `fix-chNN.md`。
- 每章都由沒參與審查和修復的 subagent 複查過，沒有殘留的 P1 或 P2。複查又找到並修正了一批新寫錯或說得太滿的句子。
- 重建後 `check.js` 全部 0 fail。沒有重新打分，以下的分數和清單是**修復前**的狀態。
- 有些說法只由原始碼推得，要開 VM 才能確認，列在 `.ai/RECORD.md` 的「待跑實驗」。
- 沒有處理：手機上要橫向滑動的其他圖，只改了優先的三張（Ch7、Ch9、Ch18）。

## 結論（修復前）

26 章裡 11 章通過、15 章不通過。全書有 16 個 P1（會教錯，或照做會失敗）和 121 個 P2（容易誤解或讀得吃力）。

- **正確性**：主要機制大多講對。16 個 P1 多半改幾句文字就能修好。Ch6、Ch22 要重排圖解頁的步驟，Ch25 要調整整章的練習流程。
- **易讀性**：26 章裡有 23 章的新手可讀性是 4 分，Ch9、Ch14、Ch25 是 3 分。「目標 → 問題 → 程式碼 → 實測」的結構有效。最常見的卡點是名詞先用後解釋，以及一節塞太多概念。

## 怎麼審的

- 10 個沒寫過教材的 subagent 各審 2–3 章。它們先當新手讀完全文，再對照本機 v7.4 原始碼。
- 主 agent 逐一核對了 16 個 P1 的頁面引文和原始碼，全部成立。P2 只抽查，沒有逐條重驗。
- 分級和評分依 `.claude/skills/chapter-review/SKILL.md`。通過的條件是沒有 P1，而且 4 個分數都至少 4 分。
- P2 只算進它所屬的維度。審查 Ch23、Ch24 的 subagent 原本用全章合計，判為不通過；統一算法後改為通過。

沒有驗證的部分：

- 沒有啟動 VM，所以 `verify/run.sh` 和各章 lab 都沒有重跑。實測數字只和存檔的輸出比對。
- 報告裡的建議文字和替代指令沒有實跑過。Ch25 的指令放進教材前，要先在 VM 試。
- Ch6 的 P1 裡，「挑選當下的樹」是由原始碼順序和 `pick.json` 推出，沒有在 VM 直接觀察。
- 動畫和圖解頁大多只目視第 1 步，其餘步驟讀產生器的文字。

## 各章分數

| 章 | 主題 | 結論 | 技術正確性 | 新手可讀性 | 確認錯誤 | 精確度 | P1 | P2 |
|---|---|---|---|---|---|---|---|---|
| [Ch1](ch01.md) | 總覽 | **不通過** | 2 | 4 | 5 | 4 | 1 | 6 |
| [Ch2](ch02.md) | 資料結構 | 通過 | 4 | 4 | 5 | 4 | 0 | 3 |
| [Ch3](ch03.md) | 開機 | **不通過** | 2 | 4 | 5 | 4 | 1 | 5 |
| [Ch4](ch04.md) | process 與 thread | 通過 | 4 | 4 | 5 | 5 | 0 | 2 |
| [Ch5](ch05.md) | 系統呼叫與 exception entry | 通過 | 5 | 4 | 5 | 5 | 0 | 1 |
| [Ch6](ch06.md) | 排程器 | **不通過** | 2 | 4 | 4 | 3 | 1 | 6 |
| [Ch7](ch07.md) | 多核排程 | **不通過** | 2 | 4 | 4 | 3 | 1 | 6 |
| [Ch8](ch08.md) | 中斷與延遲執行 | 通過 | 4 | 4 | 5 | 4 | 0 | 4 |
| [Ch9](ch09.md) | 同步 | **不通過** | 4 | 3 | 5 | 3 | 0 | 7 |
| [Ch10](ch10.md) | RCU 與 per-CPU | **不通過** | 2 | 4 | 5 | 3 | 2 | 6 |
| [Ch11](ch11.md) | 實體記憶體配置 | **不通過** | 3 | 4 | 4 | 4 | 0 | 6 |
| [Ch12](ch12.md) | 虛擬記憶體 | 通過 | 4 | 4 | 4 | 4 | 0 | 4 |
| [Ch13](ch13.md) | page cache、回收與 OOM | 通過 | 4 | 4 | 4 | 4 | 0 | 6 |
| [Ch14](ch14.md) | VFS 與 block 層 | **不通過** | 2 | 3 | 5 | 4 | 1 | 7 |
| [Ch15](ch15.md) | device model 與 driver | 通過 | 4 | 4 | 5 | 4 | 0 | 4 |
| [Ch16](ch16.md) | time-timer | **不通過** | 2 | 4 | 5 | 4 | 1 | 2 |
| [Ch17](ch17.md) | tracing-debug | **不通過** | 2 | 4 | 4 | 4 | 1 | 4 |
| [Ch18](ch18.md) | 網路收送路徑 | 通過 | 4 | 4 | 5 | 4 | 0 | 5 |
| [Ch19](ch19.md) | TCP/IP 與 socket | **不通過** | 2 | 4 | 4 | 4 | 1 | 4 |
| [Ch20](ch20.md) | XDP 與 AF_XDP | **不通過** | 2 | 4 | 4 | 4 | 2 | 2 |
| [Ch21](ch21.md) | eBPF | **不通過** | 2 | 4 | 4 | 3 | 1 | 6 |
| [Ch22](ch22.md) | io_uring 與非同步 I/O | **不通過** | 2 | 4 | 4 | 3 | 1 | 6 |
| [Ch23](ch23.md) | cgroup、namespace 與容器 | 通過 | 4 | 4 | 5 | 4 | 0 | 5 |
| [Ch24](ch24.md) | 虛擬化：KVM 與 virtio | 通過 | 4 | 4 | 5 | 4 | 0 | 6 |
| [Ch25](ch25.md) | kernel 開發流程 | **不通過** | 4 | 3 | 2 | 4 | 2 | 4 |
| [Ch26](ch26.md) | debug-cases | 通過 | 4 | 4 | 5 | 4 | 0 | 4 |

## 第一批：16 個 P1

每一條的引文、證據和可直接貼上的改法都在該章的報告裡。

| 位置 | 頁面寫的 | 實際 | 原始碼 |
|---|---|---|---|
| [Ch1](ch01.md) 第 3 回 | 設定不同的 module 會被 version magic 拒絕 | 字串只含版本和少數選項。其他設定不同時照樣載入，結構偏移可能是錯的 | `include/linux/vermagic.h:41` |
| [Ch3](ch03.md) 第 5 回 | 同一層 initcall 只由連結順序決定 | `_sync` 的項目一定排在同層最後 | `include/asm-generic/vmlinux.lds.h:979` |
| [Ch6](ch06.md) 第 3 回、`eevdf.html` | 先把目前的 task 放回樹，再挑下一個 | 先挑，再放回。實測快照拍的是挑完之後的樹 | `kernel/sched/core.c:6251`、`:6259` |
| [Ch7](ch07.md) 第 1 回 | 子群組的 `sched_entity` 掛在上層 rbtree | v7.4 只有 task 進樹，和 Ch6 矛盾 | `kernel/sched/fair.c:1020` |
| [Ch10](ch10.md) 第 3 回 | 在迴圈裡加 `cond_resched()` 可以修 RCU stall | B1 是搶佔式 kernel，它只回傳 0。Ch6 第 5 回也這樣寫 | `include/linux/sched.h:2144` |
| [Ch10](ch10.md) 第 2 回 | kernel 裡空轉的迴圈會擋住全系統寬限期 | B1 上要在臨界區內，或關了中斷、搶佔、bottom half 才會 | `kernel/rcu/tree_plugin.h:839` |
| [Ch14](ch14.md) 第 2 回 | RCU-walk 走 `..` 要靠全域的 `rename_lock` | 靠 `d_seq`。只有限定範圍的查找才檢查 `rename_lock` | `fs/namei.c:2166`、`:2259` |
| [Ch16](ch16.md) 第 5 回 | 開 NO_HZ_FULL 後，idle CPU 的 tick 會停 | 負責更新時間的那顆 CPU 即使 idle 也不停 | `kernel/time/tick-sched.c:1118` |
| [Ch17](ch17.md) `kprobe-hit.html` | `ret` 不能搬到 slot，是因為結果跟所在位址有關 | `ret` 的目標在暫存器裡。真正原因是它會改 pc | `arch/arm64/kernel/probes/decode-insn.c:91` |
| [Ch19](ch19.md) 第 6 回 | 強制給送端記憶體，是因為不給就沒人能叫醒它，理由寫在註解 | 條件是排隊量加這次需求達到縮小後的 `sndbuf`。只有很小的寫入才被拒絕。註解沒有提到喚醒 | `net/core/sock.c:3505` |
| [Ch20](ch20.md) 第 1 回 | 軟體 GRO 仍在 generic XDP 之前 | 掛了 generic 程式就跳過 GRO，和 Ch18 第 4 回矛盾 | `include/linux/netdevice.h:2680` |
| [Ch20](ch20.md) 第 4 回 | fill ring 空了的丟包只有 `XDP_STATISTICS` 看得到 | 錯誤 tracepoint 和 virtio_net 的 `xdp_drops` 也看得到 | `net/core/filter.c:4707` |
| [Ch21](ch21.md) 第 1 回 | BTF 每個型別是一筆固定大小的紀錄 | 只有開頭固定。成員偏移放在後面接的多筆 `btf_member` | `include/uapi/linux/btf.h:134` |
| [Ch22](ch22.md) 兩張圖解頁 | 執行請求之前就推 `sq.head` | 整批送出後才推。同章第 2 回的正文和實測是對的 | `io_uring/io_uring.c:2205` |
| [Ch25](ch25.md) 第 2、4 回 | 直接使用 `~/ch25-lab/out/`、`bad/`、`fix-ring-space` | 讀者手上還沒有。完整步驟到第 6 回才出現，`bad/` 沒有建立方法 | 讀腳本推得 |
| [Ch25](ch25.md) 第 4 回 | `make O=~/build/b3 M=$PWD modules` | 少了 `-C <kernel 樹>`，在 module 目錄裡跑不起來 | `Documentation/kbuild/modules.rst:48` |

## 第二批：建議跟 P1 一起修的 P2

這些被評為 P2，但句子本身和原始碼相反，或會讓照做的讀者得到不同結果。改動都很小。

- [Ch7](ch07.md) P2-1：new idle 拉到 task 後由誰重挑，說反了。
- [Ch10](ch10.md) P2-4：開頭說 SRCU「翻面兩次」，實際只翻一次。
- [Ch10](ch10.md) P2-5：寬限期的定義寫成「寬限期（寬限期）」，全章正文沒有對照英文 grace period。
- [Ch11](ch11.md) P2-4：越界覆寫不是「那一刻」抓到。紅區到下次配置或釋放才檢查。
- [Ch12](ch12.md) P2-1：預測題說讀 1024 頁會 fault 1024 次，漏了「先關掉大頁」。B1 的大頁預設是 always。
- [Ch14](ch14.md) P2-1：block 層不會擋下對唯讀裝置的寫入，只印一次警告。
- [Ch24](ch24.md) P2-1：dirty 記錄和放寬權限的先後寫反。
- [Ch25](ch25.md) P2-1、P2-3：`Reported-by:` 免問的條件寫得太寬；驗收最後一句可能讓人把練習 patch 真的寄出去。頁面上的寄信指令都有 `--dry-run`，照抄不會寄出。
- [Ch26](ch26.md) P2-1：`test.sh` 只測已 commit 的內容。讀者只用 `git apply` 的話，修好了仍然會 FAIL。

## 跨章問題

### 1. 規則漏寫適用條件
這是最常見的錯誤來源。句子本來在某個設定或情況下成立，寫成了「一定」「只有」「都」。修的時候，看到這類字眼就補上條件，或指明是哪個 build。例子：Ch10 的兩個 P1、Ch12 P2-1、Ch13 P2-1 和 P2-3、Ch16 P1、Ch24 P2-3。

### 2. 圖解頁和正文不一致
正文對、圖解頁的步驟順序錯：Ch22 P1、Ch14 P2-3、Ch17 P2-4。改正文時要一起檢查 `codeviz/`。

### 3. 章和章互相矛盾
Ch6 和 Ch7（rbtree 裡有什麼）、Ch6 和 Ch10（`cond_resched()`）、Ch18 和 Ch20（GRO 與 generic XDP）、Ch6 和 Ch8（fair server）。Ch1 和 Ch3 則有同樣的 `_sync` 遺漏，要一起改。

### 4. 術語替換留下的壞句
統一術語時，一般意思的「核心」「回呼」也被換掉。已用程式搜過全書，要改的有：

- `codestory/17-tracing-debug/ch02-oops.js:79`：「找 callback 叫路徑」→「找回呼叫路徑」
- `codestory/15-device-model/ch06-resources.js:110`、`series.json:221`：「timer kernel」→「timer 的核心程式」
- `codestory/14-vfs-block/ch01-four-objects.js:14`、`:15`，`codestory/18-net-path/ch04-gro.js:32`，`codestory/19-tcp-socket/ch05-congestion-control.js:26`：「kernel 路徑」→「共用的主流程」
- `codestory/07-multicore/series.json:103`、`ch06-load-balance.js:67`：「kernel 之間」→「CPU 之間」
- `codestory/10-rcu-percpu/ch02-grace-period.js:9`：「寬限期（寬限期）」→「寬限期（grace period）」

### 5. 手機上要橫向滑動的圖
150 回裡有 57 回、共 81 張圖，在 390px 寬時只看得到約一半（可視 366px，圖寬 680px）。`tools/shot.js audit` 不檢查這一項。重點落在畫面外的，已在 Ch7 P2-6、Ch9 P2-4、Ch18 P2-5 列出，建議先改這三張。其他只量了寬度，沒有逐張看重點在哪一側。

<details><summary>完整清單（檔案：圖 id）</summary>

- `01-overview/03-builtin-or-module.html`：sec
- `01-overview/05-patched-at-runtime.html`：mem
- `02-data-structures/01-intrusive-list.html`：ring、obj
- `02-data-structures/04-xarray.html`：who
- `02-data-structures/05-maple-tree.html`：gap
- `03-boot/01-primary-entry.html`：el
- `03-boot/03-start-kernel.html`：h、d
- `03-boot/05-initcall-to-init.html`：o、f
- `04-process/04-kernel-stack.html`：align、ovf
- `05-syscall/01-vector-entry.html`：st
- `05-syscall/03-uaccess.html`：as
- `06-scheduler/01-classes.html`：sec、fp
- `07-multicore/01-per-cpu-rq.html`：lines
- `07-multicore/02-wakeup-protocol.html`：two
- `07-multicore/05-pelt.html`：dec
- `08-interrupts/01-irq-entry.html`：path、x
- `08-interrupts/02-genirq.html`：ff、sp
- `08-interrupts/05-workqueue.html`：pd
- `09-synchronization/01-atomic.html`：patch
- `09-synchronization/02-barriers.html`：wfe
- `09-synchronization/03-qspinlock.html`：pair、hand、states
- `09-synchronization/04-mutex.html`：osq、sleep
- `09-synchronization/05-lockdep.html`：cls、hash
- `09-synchronization/06-practice.html`：gd
- `10-rcu-percpu/03-tree-rcu.html`：sm
- `11-page-alloc/01-describe-memory.html`：tree、ac
- `11-page-alloc/02-buddy.html`：split、ha
- `11-page-alloc/03-pcp-and-watermarks.html`：two、gp
- `12-virtual-memory/01-vma.html`：mm3
- `12-virtual-memory/02-fault-entry.html`：entry
- `12-virtual-memory/03-demand.html`：walk、ord、swp
- `12-virtual-memory/04-cow.html`：fk
- `12-virtual-memory/05-rmap.html`：two
- `14-vfs-block/01-four-objects.html`：disp
- `14-vfs-block/03-open-read.html`：pc
- `14-vfs-block/04-bio.html`：bio、fl
- `15-device-model/04-probe.html`：chk、steps
- `15-device-model/06-resources.html`：dl
- `16-time-timer/02-jiffies-timekeeping.html`：shadow
- `16-time-timer/04-hrtimer.html`：rp
- `16-time-timer/06-timer-migration.html`：lazy、req
- `17-tracing-debug/02-oops.html`：fate
- `17-tracing-debug/04-kprobe.html`：hit
- `18-net-path/02-skb-frags.html`：cl
- `18-net-path/04-gro.html`：gn、cs
- `18-net-path/05-tx.html`：px
- `18-net-path/06-steering.html`：df
- `19-tcp-socket/01-socket-and-lookup.html`：look
- `19-tcp-socket/02-socket-lock.html`：bl
- `19-tcp-socket/04-transmit-path.html`：tx1、snd、tsq
- `19-tcp-socket/05-congestion-control.html`：cubic
- `19-tcp-socket/06-memory-pressure.html`：zones、prune
- `21-ebpf/02-safety.html`：pipe
- `21-ebpf/03-ranges.html`：br、dead
- `21-ebpf/05-jit.html`：pack
- `21-ebpf/06-maps.html`：own
- `25-dev-process/01-trees.html`：base

</details>

## 易讀性：最值得先改的 6 處

1. **Ch25 練習環境**：在第 2 回一次建好 repo、分支和 patch，後面各回沿用。
2. **Ch6 第 3 回 §3.3–§3.5**：先修 P1，再把 §3.5 拆開。
3. **Ch10「什麼會擋住寬限期」**：分散在第 2、3、4 回。集中成一張表，分搶佔式和非搶佔式 kernel。
4. **Ch14 第 2 回 §2.2**：程式碼用到後兩節才教的東西。補一行順序：「查到 → 記序號 → 讀欄位 → 重驗 → 才前進」。
5. **Ch11 第 2 回 §2.4**：一節放了 pageblock、migratetype、claim、steal。先看圖，再看程式。
6. **Ch21 第 3 回 §3.1**：一次丟出五種描述。補一個走完全程的小例子。

每章的「讀到哪裡第一次卡住」在各章報告的「易讀性」一節。

## 值得全書沿用的寫法

- 同一組例子貫穿整章，數字前後對得起來（Ch14 的同一個檔案、Ch15 的一對供應者和消費者）。
- 「錯的順序」和「對的順序」上下並排（Ch8、Ch12、Ch22）。
- 分開標示「實跑」「只讀碼」「未確認」，並附確認方法（Ch10、Ch20）。
- 用實測推翻常見說法，再回原始碼找原因（Ch13）。

## 建議的修正順序

1. 16 個 P1、第二批 P2、術語壞句。多半是單句修改，修完重跑 `tools/build-all.sh` 和 `check.js`。
2. Ch6、Ch22 的圖解頁，以及 Ch25 的練習流程。Ch25 要開 VM 實跑。
3. 上面 6 處易讀性，加上三張手機看不到重點的圖。
4. 其餘 P2，依章處理。
