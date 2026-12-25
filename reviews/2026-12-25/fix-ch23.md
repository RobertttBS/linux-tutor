# Ch23 修復紀錄

位置相對於 `codestory/23-cgroup-namespace/`。本章沒有 P1。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `ch03-userns.js:106,109,111,113` | 補上第二道檢查 `CAP_SYS_ADMIN`，`new_idmap_permitted()` 改成第三道。「先 `exec` 再寫會失敗」由 `security/commoncap.c` 推得，頁面標未確認並附試法 |
| P2-2 | 已修 | `ch06-container.js:44,62`、`series.json:204` | 圖例、圖後說明、猜題答案都補上 `O_TRUNC` 不複製舊內容，加 cite |
| P2-3 | 已修 | `ch06-container.js:122-125` | 拆成兩列。另外寫明 workqueue 和中斷也要帶旗標才記帳，和前文「預設不記帳」一致 |
| P2-4 | 已修 | `ch04-cgroup.js:34` | 第一次出現時解釋 memcg |
| P2-5 | 已修 | `ch04-cgroup.js:12,26,112`、`series.json:165,169`、`ch02-mount-net.js:67,74,75,76,88,124` | 控制器和網路協定改稱子系統。指可載入 module 的地方保留 |
| 卡關點 | 已修 | `ch04-cgroup.js:85` | 講規則之前先說兩類控制器的管理單位不同 |

待跑實驗：`unshare -U sh` 後執行 `echo "0 <uid> 1" > /proc/self/uid_map`，預期 EPERM。用沒有 AppArmor 限制的 B3 跑。
