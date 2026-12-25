# Ch03 修復紀錄

位置相對於 `codestory/03-boot/`。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch05-initcall-to-init.js:57-61` | 同層分兩段，`_sync` 最後跑。加 PL011 和 `of_platform` 的例子 |
| P2-1 | 改用別的改法 | `ch05-initcall-to-init.js:105,110` | 建議文字放進表格會把手機上的第三欄擠出畫面，所以寫在表格下一段 |
| P2-2 | 已修 | `ch02-mmu-on.js:122`、`series.json:116` | 改成從 `start_kernel()` 的第一行就能用 |
| P2-3 | 已修 | `ch01-primary-entry.js:62` | 標籤改成「MMU 和 cache 都開著嗎」 |
| P2-4 | 已修 | `ch01-primary-entry.js:100` | 說明兩種 cache 處理的原因 |
| P2-5 | 已修 | `ch03-start-kernel.js:125` | 第一次出現前先解釋 `earlycon` |
| 卡關點 1 | 已修 | `ch02-mmu-on.js:62` | contiguous bit 那段移進進階框 |
| 卡關點 2 | 已修 | 同 P2-4 | |
| 易讀性：completion、probe、usermode helper | 已修 | `ch04-many-threads.js:11`、`ch05-initcall-to-init.js:73,161` | 各補一句解釋 |
