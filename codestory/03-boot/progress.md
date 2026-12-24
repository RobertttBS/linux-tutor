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
