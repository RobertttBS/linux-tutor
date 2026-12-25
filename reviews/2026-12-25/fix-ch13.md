# Ch13 修復紀錄

路徑都在 `codestory/13-reclaim/`。

| 編號 | 狀態 | 改在哪 | 說明 |
|---|---|---|---|
| P1 | 無 | — | 報告沒有 P1 |
| P2-1 | 已修 | `ch04-lru.js:121`、`:124`、`:127`、`:129` | 走訪由回收帶動，不是定期。說明 B3 在這台 QEMU 上沒有走訪 page table（`enabled=0x0001`） |
| P2-2 | 已修，補充條件 | `ch02-writeback.js:113`、`:124` | 補 cgroup 那一層。報告說多數實驗在 cgroup 裡，但這一節的 `dirty` 實驗沒有放進 cgroup，頁面照實寫 |
| P2-3 | 已修 | `ch05-swap.js:95`、`series.json:185` | 分開寫旋轉式裝置和全部 SSD 的預讀方式。補 cite |
| P2-4 | 已修 | `series.json:165`、`:222` | 預測題和 lab 答案都標明原因還沒直接量到 |
| P2-5（最大卡關點） | 已修 | `ch02-writeback.js:27`、`:33`、`:34`、`:52` | 先解釋 buffer_head。delalloc 和三條路徑移到進階，表格改成清單 |
| P2-6 | 已修 | `ch04-lru.js:118` | 表格前先定義 tier。補 cite |
