# Ch17 修復紀錄

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `codeviz/17-tracing-debug/gen-detail.js:99`；`codestory/17-tracing-debug/ch04-kprobe.js:80` | `ret` 和 `bl` 的原因分開寫。第 4 回正文原本只講相對位址，補上「會自己改 pc」，兩處一致。 |
| P2-1（README 壞句） | 已修 | `codestory/17-tracing-debug/ch02-oops.js:79` | 節標題改成「從當下的暫存器找回呼叫路徑」。 |
| P2-2 | 已修 | `codestory/17-tracing-debug/ch05-kasan.js:30`、`:105` | 「不適合正式環境」限定為 generic KASAN。加一則進階說明兩種標籤模式。 |
| P2-3 | 已修 | `codestory/17-tracing-debug/ch02-oops.js:149`、`:154` | 圖補 `exited with irqs disabled`，「四行」改「五行」。 |
| P2-4 | 已修 | `codeviz/17-tracing-debug/gen-overview.js:35`、`:36`、`:38` | 執行 `post_handler` 時 `current` 仍是 p、狀態是 `HIT_SSDONE`。移除那一步才顯示 NULL。 |
| 卡關點 1 | 已修 | `codestory/17-tracing-debug/ch03-ftrace.js:67` | 用具體位址算一次減 16。 |
| 卡關點 2 | 已修 | `codestory/17-tracing-debug/ch04-kprobe.js:165`、`:169` | 回傳值表格移到文字說明前。 |

沒有處理：第 5 回「三次開機」的次數只有單次輸出存檔（報告列為未確認，不是 P2）。待跑實驗：`kfence` 情境在 interval=1 和 100 各開機三次並存檔，預期抽中次數和表格一致。
