# Ch11 修復紀錄

路徑都在 `codestory/11-page-alloc/`。

| 編號 | 狀態 | 改在哪 | 說明 |
|---|---|---|---|
| P1 | 無 | — | 報告沒有 P1 |
| P2-1 | 已修 | `ch04-slowpath.js:13`、`:17`、`:18` | 快速路徑失敗分成兩種原因：低於 `low`，或沒有夠大的連續塊。補 cite |
| P2-2 | 已修 | `ch03-pcp-and-watermarks.js:122`、`ch02-buddy.js:113` | 兩回說法一致：不准借小塊，整個 pageblock 都空的仍可借，本地 node 看過一輪才放寬 |
| P2-3 | 已修 | `ch06-gfp-and-api.js:81`、`:82` | `__GFP_NOFAIL` 會動用保留量，但不保證解得開。補一句庫存只給自己用 |
| P2-4 | 已修 | `ch05-slub-sheaves.js:119`、`:124`、`:127` | 紅區在配置或釋放時才比對。報告指出發現的地方。要抓寫入當下用 KASAN |
| P2-5 | 已修 | `ch01-describe-memory.js:75` | 補單頁 folio 只能用第一段，讀大塊欄位前先用 `folio_test_large()` 確認 |
| P2-6（README 易讀性第 5 項） | 已修 | `ch02-buddy.js:104`–`:113` | 先看 claim／steal 的圖，再看 `__rmqueue()`。`ALLOC_NOFRAGMENT` 移到進階。補一句 `*mode` 的用途 |
| 最大卡關點：第 3 回驗收 | 已修 | `ch03-pcp-and-watermarks.js:163` | 讀數字前先列預期值 |
