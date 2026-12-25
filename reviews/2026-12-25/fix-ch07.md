# Ch7 多核排程 修復紀錄

路徑省略 `codestory/07-multicore/`；其他目錄寫完整路徑。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch01-per-cpu-rq.js:41-43` | 群組的 `sched_entity` 不進 rbtree，階層只折算 `h_load`。和 Ch6 第 3、6 回一致，補 `cite`。 |
| P2-1 | 已修 | `ch06-load-balance.js:97` | 拉到 fair task 時自己重挑；`RETRY_TASK` 由 `__pick_next_task()` 重挑。 |
| P2-2 | 改用別的改法 | `ch06-load-balance.js:117` | 兩個檢查都補了。報告寫「第一次先不搬」，改成「這一層還沒有失敗紀錄時先不搬」，因為程式看的是 `nr_balance_failed`。 |
| P2-3 | 已修 | `ch06-load-balance.js:107` | 補 SMT 時優先選整顆核心都閒的 CPU。 |
| P2-4 | 改用別的改法 | `series.json:103`、`ch06-load-balance.js:67` | 兩處都改成「CPU 之間」。 |
| P2-5 | 已修 | `ch06-load-balance.js:116` | 補 `migration_type` 的 5 種單位和 `imbalance` 的扣法。 |
| P2-6 | 已修 | `ch05-pelt.js:58` | 圖改成 390 寬，並換成有數字的例子（1000 老了 70 格 → 219）。 |
| 卡關點 1（§2.3） | 已修 | `ch02-wakeup-protocol.js:101` | 先放三段時間圖，再放交握表，註明第一次讀可以跳過。 |
| 卡關點 2（§6.4–§6.5） | 已修 | 同 P2-5 | |
| 易讀性：§4.4「fair 類比 deadline」 | 已修 | `ch04-remote-enqueue.js:87` | 改成「fair 類照 Ch6 第 4 回的規則」。 |
| 「沒查到的部分」的輪詢備註 | 已修 | `codeviz/07-multicore/gen-overview.js:7` | 註明 arm64 沒有輪詢旗標這條路。 |
