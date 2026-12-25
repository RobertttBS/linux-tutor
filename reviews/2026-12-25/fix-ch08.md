# Ch08 修復紀錄

P1：無。P2：4／4 已修。

| 編號 | 結果 | 改在哪 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `codestory/08-interrupts/ch04-threaded-irq.js:23` | 補上 fair server 保留的約 5%，連到 Ch6 第 6 回，數字和該回一致。 |
| P2-2 | 已修 | `codestory/08-interrupts/ch05-workqueue.js:169`、`:170` | 分開寫 `free_irq()`、一般 work、BH work、timer。互等的規則改成適用所有 callback。timer 一句加「一般的」，因為 `TIMER_IRQSAFE` 例外（`kernel/time/timer.c:1612`）。 |
| P2-3 | 已修 | `codestory/08-interrupts/ch03-softirq.js:86`、`:87`、`:93`、`:112`，`ch05-workqueue.js:117`，`series.json:133` | 說明 2 ms 換算成 `jiffies` 後是下一個 tick。另補「每輪做完才看時間，會超過」。頁面標明是推算、沒有實測。 |
| P2-4 | 已修 | `codestory/08-interrupts/ch05-workqueue.js:138` | 出處改到 `drivers/base/dd.c:1362`。 |
| 最大卡關點 1 | 改用別的改法 | `codestory/08-interrupts/ch01-irq-entry.js:149`、`:150` | 沒有把模式 1 移進進階區，因為圖和實測都同時用到兩種模式。改成先講本章用的模式 0（圖的上半），再講模式 1。 |
| 最大卡關點 2 | 已修 | `codestory/08-interrupts/ch04-threaded-irq.js:134` | 第二張表前寫明「寫 driver 時只需要查這一張」。沒有合併兩張表。 |

codeviz 沒有同樣的說法，沒有改。

待跑實驗：在 B1 讓 tasklet 每輪忙算約 1 ms 並重排自己，記錄每次開始的時間和所在的 task。預期第一段在下一個 tick 之後的輪次邊界換到 `ksoftirqd`，長度約 0 到 4 ms 再加最多一輪。
