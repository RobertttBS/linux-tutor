# Ch8 中斷與延遲執行：進度

## 完成
- 回 1–5（中斷入口、genirq、softirq、threaded IRQ、workqueue）、整章 lab。
- codeviz/08-interrupts：intro、overview、oneshot（detail）。
- build.js／check.js：code-story 0 fail 0 warn；code-walkthrough build ok。

## 跑過的實測（B1 除非另註）
- `verify/run.sh ch08-timer-b1 ch08-softirq-b1 ch08-eoimode-b1`：全部 ok。
- module（`tools/module.sh apps/ch08-lab b1`，QEMU 加 `-M virt,gic-version=3`，用 `-append` 的 `ch08=` 選實驗）：
  hard、thread（oneshot 1/0）、softirq、bh、wq（門檻 1000000 與 10000）、bhwq。
- 同上加 `threadirqs`：`ch08=hard`。
- B2（module 要用 `tools/module.sh apps/ch08-lab b2` 重編）：`ch08=atomic,hard,softirq`。
  之後已用 b1 重編，apps/ch08-lab/lab.ko（gitignore）是 B1 版。

## 未確認
- 中斷風暴時 `nobody cared` 的實際訊息（第 2 回）：level SPI 加 handler 回 IRQ_NONE。
- 拆除順序錯誤的 KASAN 報告（第 5 回）：B2 寫一個先 kfree 後取消的 module。
- PREEMPT_RT 的行為只讀原始碼，沒有 RT build（第 4 回已註明）。

## 剩下
- 主 agent：verify、chapter-review、commit、README。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。
