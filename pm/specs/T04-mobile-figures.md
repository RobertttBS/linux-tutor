# T04 手機上要左右滑的圖（排程）

量測日期 2026-12-31。指令：`node tools/shot.js swipe codestory/*/[0-9]*.html`（390px 寬）。

- 改之前 78 張要滑，其中 1 張沒有滑動提示。每張滑到底都看得完，沒有真的被切掉的字。
- 這次改好 3 張：Ch5-1 `st`、Ch11-1 `ac`、Ch19-5 `cubic`。
- 剩 75 張，都有「可左右滑動」提示。

- 有分頁的圖每個狀態都量，表裡是最差的那個。HTML 表格不在這份清單裡，有些表格在手機上也要左右滑。

## 怎麼做
- `ring` 先不動：`tutor/test/anim-control.test.js` 拿它當「不是動畫的流程圖」範例。要改時，先替那個測試換一個固定的範例。
- 內容要一眼並排比較的，改成寬 390 的 `tree`，或自己畫的 `svg`。寫法照這次的 3 張。
- 改圖要對照正文、重建那一章、由沒參與的人審，再重跑 `swipe`。
- 甲批在下次重建那一章時一起改。乙批有人反映才改。

## 甲批：一打開有四成以上的字看不到（18 張）

| 頁面 | 圖 | 看不到的字段 | 被邊界切開 |
|---|---|---|---|
| `02-data-structures/01-intrusive-list` | `ring` | 5／9 | 0 |
| `01-overview/03-builtin-or-module` | `sec` | 4／8 | 0 |
| `06-scheduler/01-classes` | `sec` | 4／8 | 0 |
| `09-synchronization/03-qspinlock` | `pair` | 2／4 | 0 |
| `10-rcu-percpu/03-tree-rcu` | `sm` | 4／8 | 0 |
| `12-virtual-memory/03-demand` | `ord` | 2／4 | 0 |
| `16-time-timer/02-jiffies-timekeeping` | `shadow` | 4／8 | 0 |
| `19-tcp-socket/06-memory-pressure` | `zones` | 4／8 | 0 |
| `21-ebpf/02-safety` | `pipe` | 6／12 | 0 |
| `25-dev-process/01-trees` | `base` | 4／8 | 0 |
| `12-virtual-memory/03-demand` | `walk` | 4／9 | 0 |
| `14-vfs-block/03-open-read` | `pc` | 4／9 | 0 |
| `19-tcp-socket/04-transmit-path` | `snd` | 4／9 | 0 |
| `02-data-structures/01-intrusive-list` | `obj` | 3／7 | 1 |
| `16-time-timer/06-timer-migration` | `req` | 3／7 | 0 |
| `04-process/04-kernel-stack` | `ovf` | 4／10 | 0 |
| `14-vfs-block/01-four-objects` | `disp` | 4／10 | 0 |
| `19-tcp-socket/04-transmit-path` | `tsq` | 4／10 | 1 |

## 乙批：其餘（57 張）

| 頁面 | 圖 | 看不到的字段 | 被邊界切開 |
|---|---|---|---|
| `04-process/04-kernel-stack` | `align` | 3／8 | 2 |
| `07-multicore/02-wakeup-protocol` | `two` | 3／8 | 0 |
| `09-synchronization/03-qspinlock` | `hand` | 3／8 | 1 |
| `02-data-structures/05-maple-tree` | `gap` | 2／6 | 0 |
| `03-boot/05-initcall-to-init` | `o` | 2／6 | 0 |
| `03-boot/05-initcall-to-init` | `f` | 2／6 | 0 |
| `05-syscall/03-uaccess` | `as` | 2／6 | 1 |
| `07-multicore/01-per-cpu-rq` | `lines` | 3／9 | 1 |
| `09-synchronization/01-atomic` | `patch` | 2／6 | 0 |
| `11-page-alloc/01-describe-memory` | `tree` | 4／12 | 0 |
| `12-virtual-memory/01-vma` | `mm3` | 3／9 | 0 |
| `16-time-timer/04-hrtimer` | `rp` | 2／6 | 0 |
| `16-time-timer/06-timer-migration` | `lazy` | 1／3 | 0 |
| `18-net-path/02-skb-frags` | `cl` | 2／6 | 0 |
| `18-net-path/04-gro` | `cs` | 2／6 | 0 |
| `18-net-path/06-steering` | `df` | 2／6 | 1 |
| `21-ebpf/03-ranges` | `br` | 3／9 | 0 |
| `21-ebpf/03-ranges` | `dead` | 1／3 | 0 |
| `11-page-alloc/03-pcp-and-watermarks` | `gp` | 3／10 | 0 |
| `12-virtual-memory/02-fault-entry` | `entry` | 3／10 | 0 |
| `02-data-structures/04-xarray` | `who` | 2／7 | 0 |
| `03-boot/03-start-kernel` | `h` | 2／7 | 0 |
| `11-page-alloc/02-buddy` | `ha` | 2／7 | 0 |
| `12-virtual-memory/04-cow` | `fk` | 2／7 | 0 |
| `18-net-path/05-tx` | `px` | 2／7 | 0 |
| `01-overview/05-patched-at-runtime` | `mem` | 2／8 | 2 |
| `03-boot/01-primary-entry` | `el` | 2／8 | 0 |
| `09-synchronization/02-barriers` | `wfe` | 2／8 | 0 |
| `09-synchronization/04-mutex` | `osq` | 2／8 | 0 |
| `12-virtual-memory/03-demand` | `swp` | 2／8 | 0 |
| `17-tracing-debug/02-oops` | `fate` | 3／12 | 1 |
| `19-tcp-socket/01-socket-and-lookup` | `look` | 2／8 | 0 |
| `08-interrupts/01-irq-entry` | `path` | 3／13 | 4 |
| `17-tracing-debug/04-kprobe` | `hit` | 3／13 | 1 |
| `11-page-alloc/02-buddy` | `split` | 2／9 | 0 |
| `14-vfs-block/04-bio` | `fl` | 2／9 | 1 |
| `03-boot/03-start-kernel` | `d` | 2／10 | 0 |
| `14-vfs-block/04-bio` | `bio` | 2／10 | 0 |
| `09-synchronization/05-lockdep` | `cls` | 1／6 | 0 |
| `09-synchronization/05-lockdep` | `hash` | 1／6 | 0 |
| `19-tcp-socket/04-transmit-path` | `tx1` | 1／6 | 1 |
| `21-ebpf/05-jit` | `pack` | 1／6 | 0 |
| `19-tcp-socket/06-memory-pressure` | `prune` | 2／13 | 2 |
| `11-page-alloc/03-pcp-and-watermarks` | `two` | 1／9 | 0 |
| `12-virtual-memory/05-rmap` | `two` | 1／10 | 2 |
| `06-scheduler/01-classes` | `fp` | 1／11 | 2 |
| `08-interrupts/01-irq-entry` | `x` | 0／6 | 0 |
| `08-interrupts/02-genirq` | `ff` | 0／8 | 0 |
| `08-interrupts/02-genirq` | `sp` | 0／5 | 0 |
| `08-interrupts/05-workqueue` | `pd` | 0／6 | 0 |
| `09-synchronization/04-mutex` | `sleep` | 0／7 | 2 |
| `09-synchronization/06-practice` | `gd` | 0／3 | 0 |
| `15-device-model/04-probe` | `chk` | 0／9 | 0 |
| `15-device-model/04-probe` | `steps` | 0／11 | 0 |
| `15-device-model/06-resources` | `dl` | 0／8 | 0 |
| `19-tcp-socket/02-socket-lock` | `bl` | 0／6 | 0 |
| `21-ebpf/06-maps` | `own` | 0／4 | 1 |
