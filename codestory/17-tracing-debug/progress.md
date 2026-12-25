# Ch17 進度

## 完成
- series.json、第 1～6 回（build.js、check.js：0 fail 0 warn）
- apps/ch17-{oops,ftrace,kprobe,kasan,lockdep}（皆已在 QEMU 跑過）
- verify/ch17-{printk-b1,ftrace-b1,kprobe-b3}

## 未確認
- tracepoint 啟用後 NOP 變成 b：只讀原始碼，沒有量測。
- 組語路徑的 KASAN 漏報：沒有實驗。
- 各工具的效能成本：QEMU TCG，不量。

## 完成（後續）
- codeviz/17-tracing-debug：intro、overview、kprobe-hit（build.js ok）
- verify 三項重跑 ok，apps/ 的 .ko 已刪

- 審查意見 P1-1～5、P2 已修；兩個 build.js、check.js、verify 三項 ok

## 剩下
- 無（待主 agent 審查）
2026-12-25：審查 5 個 P1 與 P2 已修。本章完成。
