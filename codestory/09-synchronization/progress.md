# Ch9 同步：進度

## 已完成
- code-story 6 回（atomic、barriers、qspinlock、mutex、lockdep、practice）與 index.html。
- codeviz/09-synchronization：intro、overview、qspinlock（detail）。
- 實驗：apps/ch09-sync、apps/ch09-lockdep（含整章 lab）、apps/ch09-litmus。

## 量測
- verify/ch09-lse-a57-b1、ch09-lse-max-b1、ch09-size-b1、ch09-size-b2。
- ch09-sync 在 B1 SMP=4；ch09-lockdep 在 B2，一個情境開機一次。輸出存在各 apps 目錄的 output*.txt。
- litmus：VM 原生 arm64 跑 SB/MP；herd7 7.58 跑四個核心 litmus。

## 未確認
- LSE 的效能理由。確認法：在真實硬體上量測。
- PREEMPT_RT 的執行期行為。確認法：建 CONFIG_PREEMPT_RT=y 的 build 再跑 ch09-lockdep。
- context analysis 的警告。確認法：Clang 23 以上，開 CONFIG_WARN_CONTEXT_ANALYSIS。

## 剩下
- 審查（由主 agent 另派）。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
