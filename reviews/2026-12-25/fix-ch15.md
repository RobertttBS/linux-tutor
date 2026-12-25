# Ch15 修復紀錄

路徑省略 `codestory/15-device-model/`。本章沒有 P1。`codeviz/15-device-model/` 沒有同樣的說法，內容沒改。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `ch03-match-bind.js:91` | 手動 bind 不經過 `driver_probe_device()`，得到 `-EAGAIN`，不會因此進延後清單。依原始碼，未實測 |
| P2-2 | 已修 | `ch05-deferred.js:106`、`:107` | 補 `sync_state` 的定義和用途。用途已查證：`Documentation/driver-api/driver-model/driver.rst:210` |
| P2-3 | 已修 | `ch04-probe.js:19`、`:42` | 解釋 runtime PM，供應者限定 link 帶 `DL_FLAG_PM_RUNTIME`；說明 `suppliers_empty=0` 的意思 |
| P2-4、README 術語壞句 | 已修 | `ch06-resources.js:110`、`series.json:221` | 「timer kernel」改成「kernel 的 timer 程式」 |
| 卡關點 1 | 已修 | `ch05-deferred.js:11`–`:14` | §5.1 開頭加兩列的表：誰發現、probe 有沒有跑、之後怎樣 |
| 卡關點 2 | 已修 | 同 P2-2 | |
| 可考慮補充：關機走 `shutdown` | 已修 | `ch04-probe.js:116` | 補一則短註，依 `device_shutdown()` |
| 易讀性：§1.2、§2.4、§3.2 的卡點 | 不修 | — | §1.2 已指向第 5 回；另外兩處報告沒有要求改 |
| README 手機橫向捲動（`chk`、`steps`、`dl`） | 不修 | — | README 沒有列入優先三張，要重畫圖 |
