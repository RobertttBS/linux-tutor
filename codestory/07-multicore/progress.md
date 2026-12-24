# Ch7 多核排程：進度

## 完成
- 第 1–6 回（series.json、ch01–ch06、index.html）。
- CW：`codeviz/07-multicore/` intro（7 步）與 overview（14 步）。
- lab：`apps/ch07-lab/lab.sh`。

## 已跑的量測
- `verify/ch07-{rq,ttwu,select,pelt,lb,numa}-b1`
- `apps/ch07-lab/lab.sh`：TTWU_QUEUE 開關、ftrace、duty 25/50/100、spread。

## 未確認
- 第 1 回：lockdep（build B2）未跑。
- 第 2 回：ttwu_runnable 次數（inline）、futex 的 wake_q 用法未量。
- 第 3 回：EAS 路徑未量。
- 第 5 回：pelt tracepoint 更新時機、removed load 前後值未量。
- 第 6 回：should_we_balance 的 ftrace 未量。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
