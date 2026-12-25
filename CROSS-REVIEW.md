# linux-tutor 跨章審查（唯讀）

路徑相對於 /Users/robert/Desktop/linux-tutor。行號為審查當下，另一個工作階段正在改 js，套用前用引文重新定位。

## A. 矛盾與事實錯誤

1. codestory/17-tracing-debug/ch06-lockdep-debug.js:126
   - 現況：「Ch9 的 lockdep lab 就是這個形式：改順序前有 splat、debug_locks: 0；改後沒有 WARNING、debug_locks: 1。」
   - 事實：apps/ch09-lockdep/ld.c 只有 abba、irq、hardirq、wait、sleep 五個出錯情境；run.sh 沒有修正版。codestory/09-synchronization/ch05-lockdep.js:125 的實測也只有出錯結果。這是沒做過的實驗結果。
   - 改法：刪掉「改後」那半句；或在 apps/ch09-lockdep 加修正情境、實測後再寫。
2. codestory/01-overview/ch05-patched-at-runtime.js:162
   - 現況：「arm64 打開 ftrace 時，編譯器在每個函式前面留兩條 nop。」
   - 對照：codestory/17-tracing-debug/ch03-ftrace.js:18 寫 B1 用 -fpatchable-function-entry=4,2（4 個 NOP，2 個在入口前）。
   - 判定：Ch17 對。arch/arm64/Makefile:140（CALL_OPS，builds/b1/.config 有開）是 =4,2；=2（:143）是沒開 CALL_OPS 的情況。
   - 改法：「每個函式開頭留兩條 nop；B1 另在入口前多放兩條當資料欄位（Ch17 第 3 回）」。

## B. 錯誤引用（目標不存在或內容不在那裡）

1. codestory/21-ebpf/ch06-maps.js:44
   - 現況：「每個 bucket 是一個 hlist_nulls 鏈（Ch10）。」Ch10 全章沒有 hlist_nulls。
   - 改法：改成「Ch19 第 1 回」（codestory/19-tcp-socket/ch01-socket-and-lookup.js:46-50 有講 nulls marker）。
2. codestory/21-ebpf/ch06-maps.js:77
   - 現況：「這跟 Ch11 的 SLAB_TYPESAFE_BY_RCU 是同一類保證」。Ch11 全章沒有提到它。
   - 改法：改成「Ch19 第 1 回」（ch01-socket-and-lookup.js:29-30、59）。
3. codestory/21-ebpf/ch01-load.js:95
   - 現況：「RCU Tasks Trace（Ch10 的另一種 grace period）」。Ch10 全章沒有 Tasks Trace。
   - 改法：就地說明「讀者可以睡的另一種 RCU，call_rcu_tasks_trace()」，拿掉 Ch10；或在 Ch10 第 5 回補一段。
4. codestory/17-tracing-debug/ch06-lockdep-debug.js:94
   - 現況：「正式環境偶發與 bisect 只做了示意，見 Ch26。」Ch26 有 bisect，沒有正式環境偶發或 KFENCE；ch05-bisect.js:71-74 只講讓偶發可判定。
   - 改法：「bisect 見 Ch26 第 5 回；正式環境偶發本教材沒有實作」。
5. codestory/26-debug-cases/ch03-lockdep.js:39
   - 現況：「同類的兩把鎖巢狀取得需要另外標註（Ch9、Ch17）。」Ch17 沒講巢狀標註。
   - 改法：改成「（Ch9 第 5 回）」。
6. codestory/03-boot/ch05-initcall-to-init.js:20
   - 現況：「見 Ch1 第 3 回的動畫。」codestory/01-overview/ch03-builtin-or-module.js 的圖只有靜態的 memory（:38）、tree、table。
   - 改法：「見 Ch1 第 3 回的 initcall 表」。補圖工作階段若在 Ch1 第 3 回加了動畫，則保留。

## C. 弱引用與懸空承諾

1. codestory/16-time-timer/ch03-timer-wheel.js:85：「改用 delayed_work（Ch8）」。Ch8 只在 ch05-workqueue.js:136 的取消表格出現一次，沒有講它是什麼。改法：就地加一句「delayed_work 是 timer 到期後才排進 workqueue 的 work」。
2. codestory/04-process/ch05-context-switch.js:47：「細節在記憶體章」。承諾有兌現，但記憶體有 Ch11、Ch12 兩章。改法：「Ch12 第 6 回」。
3. codestory/12-virtual-memory/ch04-cow.js（開頭 recall）：fork COW、PageAnonExclusive、重用判斷在 Ch4 第 3 回已講過，Ch12 全章沒有提 Ch4。改法：加「Ch4 第 3 回看過 fork 的 COW，這回看判斷獨占的完整條件」。
4. codestory/14-vfs-block/ch03-open-read.js：重新介紹 address_space 與 page cache，沒有指回 Ch13 第 1 回。改法：加一句回指。

逐條核對過的其他跨章引用（清單在 scratchpad/refs.txt）沒有發現問題。沒有找到「之後再講」但全書沒講的其他承諾。

## D. 其他跨章不一致

1. 章名三處不同：README.md 寫 Ch4「process 與 context switch」、Ch5「系統呼叫」、Ch8「延後執行」；series.json 與 OUTLINE.md 寫「process 與 thread」「system call 與 exception entry」「延遲執行」。以 series.json 為準改 README。
2. README.md 章節表順序是 2,3,4,1,…,16,13,…,23,22,25,24，缺 Ch26。
3. 回的寫法混用「第 N 回」與「回 N」。建議統一「第 N 回」。「回 N」只出現在三章（已排除「回 1」作回傳值的誤判）：
  - codestory/11-page-alloc/ch01-describe-memory.js:76,85,87,118；ch03-pcp-and-watermarks.js:83；ch04-slowpath.js:16,44,52,59；ch06-gfp-and-api.js:88
  - codestory/14-vfs-block/ch01-four-objects.js:97；ch03-open-read.js:8,58；ch05-blk-mq.js:90
  - codestory/19-tcp-socket/ch03-receive-path.js:44,57,72,74,87；ch04-transmit-path.js:68；ch05-congestion-control.js:69；series.json:222

## E. 術語（建議統一詞；少數用法列行號）

### E1. 統一為「搶佔」
搶占與搶佔兩種字形。
  - codestory/05-syscall/ch02-dispatch.js:66
  - codestory/05-syscall/ch04-return.js:82
  - codestory/07-multicore/ch04-remote-enqueue.js:92
  - codestory/07-multicore/ch06-load-balance.js:133
  - codestory/08-interrupts/ch01-irq-entry.js:44,86,186,192,206
  - codestory/08-interrupts/ch04-threaded-irq.js:124,135
  - codestory/08-interrupts/series.json:99,102
  - codestory/11-page-alloc/ch03-pcp-and-watermarks.js:44
  - codestory/11-page-alloc/ch05-slub-sheaves.js:33
  - codestory/20-xdp/ch03-redirect.js:19
  - codestory/21-ebpf/ch06-maps.js:36,37

### E2. 統一為「引用計數」
另有 參考計數、reference count、refcount。
  - codestory/01-overview/ch04-follow-the-pointer.js:45
  - codestory/04-process/ch01-one-kind-of-task.js:34,91
  - codestory/04-process/ch03-fork-cow.js:156
  - codestory/04-process/ch04-kernel-stack.js:137
  - codestory/04-process/series.json:170
  - codestory/12-virtual-memory/ch01-vma.js:25

### E3. 統一為「死結」
另有 死鎖。
  - codestory/05-syscall/ch03-uaccess.js:118
  - codestory/08-interrupts/ch02-genirq.js:95
  - codestory/08-interrupts/ch03-softirq.js:118,125
  - codestory/11-page-alloc/ch03-pcp-and-watermarks.js:29
  - codestory/11-page-alloc/ch04-slowpath.js:29
  - codestory/11-page-alloc/ch06-gfp-and-api.js:13,30,33,101,106,112
  - codestory/11-page-alloc/series.json:150
  - codestory/21-ebpf/ch06-maps.js:62

### E4. 統一為「描述子」
descriptor 有四種寫法：descriptor、描述子、描述符、描述元；硬體 ring 的項目可保留 descriptor，其餘用描述子。
  - codestory/15-device-model/ch03-match-bind.js:10
  - codestory/18-net-path/ch05-tx.js:105
  - codestory/24-kvm-virtio/ch01-kvm-api.js:10

### E5. 統一為「行程」
另有 process、進程。
  - codestory/17-tracing-debug/ch06-lockdep-debug.js:35
  - codestory/21-ebpf/ch06-maps.js:18

### E6. 統一為「排程器」
另有 調度、scheduler。
  - codestory/11-page-alloc/ch05-slub-sheaves.js:42

### E7. 統一為「使用者空間」
與 user space 約各半（43 比 41）；userspace、用戶另有零星。
  - codestory/19-tcp-socket/ch06-memory-pressure.js:61
  - codestory/21-ebpf/ch06-maps.js:15
  - codestory/23-cgroup-namespace/ch05-cpu-memory.js:27

### E8. 統一為「映射」
另有 對映（Ch24 為主）。
  - codestory/01-overview/ch05-patched-at-runtime.js:161,164
  - codestory/20-xdp/ch06-mlx5.js:68
  - codestory/24-kvm-virtio/ch02-world-switch.js:35
  - codestory/24-kvm-virtio/ch04-stage2.js:28,56,82,90,94,97,104,112
  - codestory/24-kvm-virtio/series.json:166,177,229

### E9. 統一為「runqueue」
Ch7 用「隊伍」46 次，Ch6 用 runqueue。建議 Ch7 第一次寫「runqueue（下稱隊伍）」或全改 runqueue。
  - codestory/06-scheduler/ch01-classes.js:56,60
  - codestory/06-scheduler/series.json:161
  - codestory/07-multicore/ch01-per-cpu-rq.js:6,17,28,47,48,55,56,61,64,70,87,94,96,113,114,124,161
  - codestory/07-multicore/ch02-wakeup-protocol.js:6,39,48,50,58,62,71,97,114,115,118,139
  - codestory/07-multicore/ch03-select-cpu.js:45,69
  - codestory/07-multicore/ch04-remote-enqueue.js:5,16,34,48,61,69
  - codestory/07-multicore/ch05-pelt.js:8,10
  - codestory/07-multicore/ch06-load-balance.js:58,59,133,134
  - codestory/07-multicore/series.json:4,98,99,102,103,123,162,179,182
  - codestory/09-synchronization/ch03-qspinlock.js:104
  - codestory/09-synchronization/series.json:144

### 大量混用，只給分布（次數是中文敘述內的粗估，不含 code 標籤）
| 建議 | 並存寫法與次數 | 分布重點 |
|---|---|---|
| kernel | kernel 581、核心 439 | 「核心」在 Ch21、Ch22 為主，Ch4、Ch5 多用 kernel。「核」易與 CPU core 混淆 |
| thread | thread 287、執行緒 43 | 執行緒集中在 Ch9、Ch11、Ch12、Ch13 |
| stack | stack 279、堆疊 71 | 堆疊集中在 Ch5、Ch21、Ch23 |
| 脈絡（指 context） | 脈絡 33、情境 54 | Ch9、Ch17、Ch24 用情境；實驗的 scenario 也叫情境，兩義撞名 |
| system call | 系統呼叫 56、system call 28、syscall 25 | Ch5 用系統呼叫，Ch22 用 system call，Ch23 用 syscall |
| page table | page table 61、頁表 21 | 頁表集中在 Ch24（17 次） |
| page fault | 缺頁 62、page fault 33 | Ch12、Ch13、Ch24 用缺頁，Ch5 用 page fault |
| callback | callback 89、回呼 34 | Ch22 用回呼，Ch10、Ch16 用 callback |
| module | module 157、模組 71 | 模組集中在 Ch17、Ch19、Ch23 |
| 寬限期 | 寬限期 107、grace period 10 | Ch21 只用 grace period；第一次寫「寬限期（grace period）」 |

「第 N 章」「Ch N」「上一章」三種章引用並存，建議正文一律「Ch N」。

## F. 建議閱讀順序（貼進 README.md）

```markdown
## 建議閱讀順序

先讀共同基礎，再依興趣選一條路線。路線內照箭頭順序讀。

### 共同基礎（全部路線必讀）
[Ch1 系統全貌與讀原始碼](codestory/01-overview/index.html) → [Ch2 資料結構](codestory/02-data-structures/index.html) → [Ch3 開機](codestory/03-boot/index.html) → [Ch4 process 與 thread](codestory/04-process/index.html) → [Ch5 system call](codestory/05-syscall/index.html) → [Ch8 中斷](codestory/08-interrupts/index.html) → [Ch9 同步](codestory/09-synchronization/index.html) → [Ch10 RCU 與 per-CPU](codestory/10-rcu-percpu/index.html) → [Ch6 排程器](codestory/06-scheduler/index.html)

Ch3 趕時間可以先跳過。

### 除錯工具（建議基礎之後就讀）
[Ch17 追蹤與除錯](codestory/17-tracing-debug/index.html)

### 路線
- **記憶體**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html)
- **儲存與 I/O**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html) → [Ch14 VFS 與 block](codestory/14-vfs-block/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch22 io_uring](codestory/22-io-uring/index.html)
- **網路**：[Ch7 多核排程](codestory/07-multicore/index.html) → [Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch16 時間與 timer](codestory/16-time-timer/index.html) → [Ch18 網路收發](codestory/18-net-path/index.html) → [Ch19 TCP/IP](codestory/19-tcp-socket/index.html) → [Ch20 XDP](codestory/20-xdp/index.html) → [Ch21 eBPF](codestory/21-ebpf/index.html)
- **虛擬化與容器**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html) → [Ch23 cgroup 與 namespace](codestory/23-cgroup-namespace/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch18 網路收發](codestory/18-net-path/index.html) → [Ch24 KVM 與 virtio](codestory/24-kvm-virtio/index.html)
- **driver 開發**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch16 時間與 timer](codestory/16-time-timer/index.html)

### 收尾：把修改送進 upstream
[Ch25 開發流程](codestory/25-dev-process/index.html) → [Ch26 除錯案例](codestory/26-debug-cases/index.html)

Ch26 需要 Ch9、Ch17、Ch25。
```
