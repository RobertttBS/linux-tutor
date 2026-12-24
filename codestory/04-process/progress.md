# Ch4 進度

- [x] 第 1 回 one-kind-of-task。實測：`apps/ch04-lab/task.c`、`verify/ch04-task-b1`。
- [x] 第 2 回 copy-process。實測：`verify/ch04-fork-b1`。
- [x] 第 3 回 fork-cow。實測：`apps/ch04-lab/cow.c`。
- [x] 第 4 回 kernel-stack。實測：`apps/ch04-stack`。
- [x] 第 5 回 context-switch。實測：`verify/ch04-switch-b1`。
- [x] 第 6 回 switch-state。實測：`apps/ch04-lab/fp.c`。
- [x] codeviz：`intro`、`overview`、`cow`（detail 1 個）。
- [x] lab：`apps/ch04-lab/lab.sh`，2026-12-25 跑過 `/cow 10` 和 `/cow 200 1`（審查修正後重跑）。

## 未確認
- 第 1 回「不加參考保存 task 指標」、第 4 回「讀剛退出 task 的 stack」：需要 B2（KASAN）。
- `copy_process()` 的錯誤回收路徑沒有實際觸發。開 `CONFIG_FAULT_INJECTION` 後讓配置失敗可驗證。
- `ch04-lab`、`ch04-stack` 的位址、切換次數每次執行略有不同。

## 剩下
- chapter-review（由主 agent 派）。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。
