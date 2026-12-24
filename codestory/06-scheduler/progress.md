# Ch6 進度

- [x] 第 1 回 classes。實測：`verify/ch06-class-b1`、`apps/ch06-lab/starve.c`。
- [x] 第 2 回 virtual-time。實測：`apps/ch06-lab/trio.c`、`apps/ch06-lab/pick.json`。
- [x] 第 3 回 pick-eevdf。實測：`verify/ch06-pick-b1`、`apps/ch06-lab/trace.sh`。
- [x] 第 4 回 sleep-wake。實測：`verify/ch06-place-b1`、`verify/ch06-delay-b1`。
- [x] 第 5 回 preemption。實測：`verify/ch06-preempt-full-b1`、`verify/ch06-preempt-lazy-b1`、`apps/ch06-lab/trace-wake.sh`。
- [x] 第 6 回 group-server。實測：`apps/ch06-lab/group.c`、`starve.c`。
- [x] codeviz：`intro`、`overview`、`eevdf`（detail 1 個，數值來自 `apps/ch06-lab/pick.json`）。
- [x] lab：`apps/ch06-lab/lab.sh`，2026-12-25 跑過；`/trio 0 1 2` 也跑過（41.0、32.8、26.2）。

## 注意
- `trace.sh` 會覆寫 `pick.json`。重跑後圖解頁數值會變，第 2、3 回正文寫死的快照數值要一起改。
  `pick.json` 是加上「比對最早合格 deadline」那段之前錄的；比對本身另外用同一份資料跑過（40 次全部相同）。

## 未確認
- `sched_ext` 只讀原始碼：`B1`、`B3` 沒有 `CONFIG_SCHED_CLASS_EXT`。開啟後跑 `tools/sched_ext` 的 `scx_simple`。
- 自訂 slice 對喚醒延遲的效果：需要實機 `cyclictest` 或 `perf sched latency`。
- `CONFIG_DEBUG_PREEMPT` 的警告沒有觸發過。
- fair server 開啟時量到 5.2–5.5%，高於 50/1000。查法：ftrace 記 `sched_switch`，量 server 每次實際跑多久。

## 審查修正（2026-12-25）
- P1-1 到 P1-4 和 P2 已修。`starve.c` 加量 `sched_rt_runtime_us=500000`（FIFO 仍 100%）。

## 剩下
- chapter-review（由主 agent 派）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
