# Ch2 進度

- [x] 第 1 回 intrusive list。實測：`verify/ch02-list-b1`、`apps/ch02-poison`（B1）。
- [x] 第 2 回 hlist。實測：`verify/ch02-hlist-b1`、`apps/ch02-lab`。
- [x] 第 3 回 rbtree。實測：`apps/ch02-lab`。
- [x] 第 4 回 XArray。實測：`verify/ch02-xarray-b1`、`apps/ch02-lab`。
- [x] 第 5 回 maple tree。實測：`apps/ch02-lab`。
- [x] codeviz：`intro`、`overview`、`augmented-insert`（detail 1 個）。
- [x] lab：`apps/ch02-lab`，2026-12-25 跑過 `n=1024 stride=1` 和 `stride=4096`。

## 未確認
- page cache 查找在併發下的重試次數：可在 `filemap_get_entry` 的 `goto repeat` 下 kprobe 計數。
- per-VMA lock 的命中率：開 `CONFIG_PER_VMA_LOCK_STATS`，讀 `/proc/vmstat` 的 `vma_lock_*`。

## 剩下
- chapter-review（由主 agent 派）。

2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
