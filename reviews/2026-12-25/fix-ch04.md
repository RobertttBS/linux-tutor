# Ch04 修復紀錄

P1：無。P2：2／2 已修。

| 編號 | 結果 | 改在哪 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `codestory/04-process/ch02-copy-process.js:68` | 補上途中訊號的去向（`delayed` → 子行程的待處理訊號），加 3 個出處。補了「建立 thread 時不掛」這個條件（`kernel/fork.c:2125`）。 |
| P2-2（最大卡關點 1） | 已修 | `codestory/04-process/ch05-context-switch.js:104`–`110` | 改用 A→B、C→A 的例子和一張小表。`cpu_switch_to()` 全程不改 `x0`，所以 A 拿到的回傳值是 C。 |
| 最大卡關點 2 | 已修 | 同 P2-1 | 同 P2-1。 |
| 術語壞句（報告外） | 已修 | `codestory/04-process/ch02-copy-process.js:18` | 「kernel 是一行結構指派」→「核心是一行結構指派」。 |

codeviz 沒有同樣的說法，沒有改。
