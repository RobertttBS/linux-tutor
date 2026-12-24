# Ch5 進度

## 完成
- 第 1–5 回、series.json（含 lab）、index.html。
- codeviz/05-syscall：intro.html、overview.html、write.html（detail）。
- apps/ch05-lab（已跑過原版和兩個改法）。
- verify/ch05-{entry,dispatch,uaccess,pan,exit,vdso}-b1。pan 用 -cpu max。

## 未確認
- 第 4 回提到的 tracefs sched_switch / signal_deliver 觀察法沒有在本環境跑過。查法：VM 裡開 tracefs 事件再跑 sig。
- clear_gp_regs 的設計理由沒有引用來源，正文只寫效果。

## 剩下
- 審查（主 agent）。
2026-12-25：審查 3 個 P1 與 P2 已修。本章完成。
