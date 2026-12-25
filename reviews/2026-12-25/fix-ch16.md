# Ch16 修復紀錄

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `codestory/16-time-timer/ch05-tickless.js:114`、`:140`、`:141`、`:143` | 表格補「負責更新時間的那顆照常 tick」。表後說明原因並加 cite。第 4 節註明只適用 NO_HZ_IDLE。未確認項的預期結果補上 CPU 0。 |
| P2-1 | 已修 | `codestory/16-time-timer/ch05-tickless.js:77`、`:97` | 補「進 idle 不一定馬上停」和 `got_tick` 的意思。理由引用 `Documentation/admin-guide/pm/cpuidle.rst`。 |
| P2-2 | 已修 | `codestory/16-time-timer/ch01-clock-hardware.js:103`、`:113`、`:144` | 改成「前後都是單次模式，換的只有 handler」。第 144 行同樣的說法一起改。 |
| 卡關點 1 | 已修 | `codestory/16-time-timer/ch05-tickless.js:75` | 第 2 節開頭加三個問題的小表。 |
| 卡關點 2 | 已修 | `codestory/16-time-timer/ch06-timer-migration.js:25` | 開頭說明實驗機只有一層，多層的部分來自讀原始碼。 |

待跑實驗：另建開啟 `CONFIG_NO_HZ_FULL` 的 build，開機加 `nohz_full=1`，數 `arch_timer` 中斷。預期 CPU 1 跑一個忙碌 task 時很少，CPU 0 即使 idle 也照常。
