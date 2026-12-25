# Linux 核心導讀

給學過作業系統的大學生與碩士生：從課本走到真正的工程。原始碼固定在 Linux `v7.4`，arm64。

全部章節見 [OUTLINE.md](OUTLINE.md)，規則見 [SPEC.md](SPEC.md)。重開機後先執行 `tools/vm.sh`。

| 章 | 連載 | 逐步圖解 |
|---|---|---|
| Ch2 kernel 的資料結構 | [連載](codestory/02-data-structures/index.html) | [圖解](codeviz/02-data-structures/intro.html) |
| Ch3 開機 | [連載](codestory/03-boot/index.html) | [圖解](codeviz/03-boot/intro.html) |
| Ch4 process 與 context switch | [連載](codestory/04-process/index.html) | [圖解](codeviz/04-process/intro.html) |
| Ch1 系統全貌與讀原始碼的方法 | [連載](codestory/01-overview/index.html) | [圖解](codeviz/01-overview/intro.html) |
| Ch5 系統呼叫 | [連載](codestory/05-syscall/index.html) | [圖解](codeviz/05-syscall/intro.html) |
| Ch6 排程器 | [連載](codestory/06-scheduler/index.html) | [圖解](codeviz/06-scheduler/intro.html) |
| Ch7 多核排程 | [連載](codestory/07-multicore/index.html) | [圖解](codeviz/07-multicore/intro.html) |
| Ch8 中斷與延後執行 | [連載](codestory/08-interrupts/index.html) | [圖解](codeviz/08-interrupts/intro.html) |
| Ch9 同步 | [連載](codestory/09-synchronization/index.html) | [圖解](codeviz/09-synchronization/intro.html) |
| Ch10 RCU 與 per-CPU | [連載](codestory/10-rcu-percpu/index.html) | [圖解](codeviz/10-rcu-percpu/intro.html) |
| Ch11 實體記憶體配置 | [連載](codestory/11-page-alloc/index.html) | [圖解](codeviz/11-page-alloc/intro.html) |
| Ch12 虛擬記憶體 | [連載](codestory/12-virtual-memory/index.html) | [圖解](codeviz/12-virtual-memory/intro.html) |
| Ch14 VFS 與 block 層 | [連載](codestory/14-vfs-block/index.html) | [圖解](codeviz/14-vfs-block/intro.html) |
| Ch15 device model 與 driver | [連載](codestory/15-device-model/index.html) | [圖解](codeviz/15-device-model/intro.html) |
| Ch16 時間與 timer | [連載](codestory/16-time-timer/index.html) | [圖解](codeviz/16-time-timer/intro.html) |
| Ch13 page cache 與回收 | [連載](codestory/13-reclaim/index.html) | [圖解](codeviz/13-reclaim/intro.html) |
| Ch17 追蹤與除錯 | [連載](codestory/17-tracing-debug/index.html) | [圖解](codeviz/17-tracing-debug/intro.html) |
| Ch18 網路收發路徑 | [連載](codestory/18-net-path/index.html) | [圖解](codeviz/18-net-path/intro.html) |
| Ch19 TCP/IP 與 socket | [連載](codestory/19-tcp-socket/index.html) | [圖解](codeviz/19-tcp-socket/intro.html) |
| Ch20 XDP 與 AF_XDP | [連載](codestory/20-xdp/index.html) | [圖解](codeviz/20-xdp/intro.html) |
| Ch21 eBPF | [連載](codestory/21-ebpf/index.html) | [圖解](codeviz/21-ebpf/intro.html) |
| Ch23 cgroup、namespace 與容器 | [連載](codestory/23-cgroup-namespace/index.html) | [圖解](codeviz/23-cgroup-namespace/intro.html) |
| Ch22 io_uring 與非同步 I/O | [連載](codestory/22-io-uring/index.html) | [圖解](codeviz/22-io-uring/intro.html) |
| Ch25 kernel 開發流程 | [連載](codestory/25-dev-process/index.html) | [圖解](codeviz/25-dev-process/intro.html) |
| Ch24 虛擬化 KVM、virtio | [連載](codestory/24-kvm-virtio/index.html) | [圖解](codeviz/24-kvm-virtio/intro.html) |
