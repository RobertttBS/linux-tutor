# Ch10 修復紀錄

路徑以 `codestory/10-rcu-percpu/` 為準。P1 共 2 條、P2 共 6 條，全部處理。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch03-tree-rcu.js:141`、`:154` | 修法改成依擋住的原因處理。說明 `cond_resched()` 在 B1 只剩除錯檢查，和 Ch6 第 5 回一致 |
| P1-2 | 已修 | `ch02-grace-period.js:94` | 補上條件：臨界區裡，或關著中斷、搶佔、softirq。可搶佔的 kernel 裡，其他長迴圈由 tick 記成 QS。報告寫這句在進階區，實際在正文 |
| P2-1 | 已修 | `ch03-tree-rcu.js:98` | 改成 `smp_mb__after_unlock_lock()` 的保證，並說明 arm64 上是空的 |
| P2-2 | 已修 | `ch02-grace-period.js:86` | 代查的是寬限期 kthread |
| P2-3 | 已修 | `ch01-publish-subscribe.js:90` | 限定為這種串列，補上 `list_bidir_del_rcu()` 例外 |
| P2-4 | 已修 | `series.json:180` | 翻面一次，檢查兩組 |
| P2-5 | 已修 | `ch02-grace-period.js:9` | 改成「寬限期（grace period，程式裡縮寫成 gp）」 |
| P2-6 | 已修 | `ch06-percpu.js:48` | 說明這裡的臨界區不擋搶佔，並提早介紹「紙條」 |
| 卡關點 1 | 改用別的改法 | `ch03-tree-rcu.js:64-69` | 報告建議時間軸，改成三列小表：`cpustart`、`cpuqs`、`rcu_core()` 回報各改了什麼 |
| 卡關點 2 | 已修 | `ch03-tree-rcu.js:142-153` | 加「什麼會擋住寬限期」表，分 B1 和非搶佔式，附原始碼與 `Documentation/RCU` 依據。修法寫在下方進階區 |
| 同類問題 | 已修 | `ch02-grace-period.js:87` | QS 表的 tick 那列補上 softirq，和 `tree_plugin.h` 的判斷一致 |
| README 橫向捲動清單的 `sm` | 不修 | 無 | README 沒有把它列為優先，也沒有指出重點在畫面外 |
| 易讀性：第 1 回 §1.3、第 2 回 §2.4、第 4 回 §4.3 的第一次卡住 | 不修 | 無 | §1.3 已有「CPU 在拿到 `p` 之前不知道要讀哪裡」那句；另兩處報告沒有提修改建議 |

待跑實驗：B1 把 stall 逾時調成 3 秒，在臨界區外、什麼都沒關的 kthread 空轉 5 秒，同時呼叫 `synchronize_rcu()`。預期沒有 stall 警告，`synchronize_rcu()` 不必等 5 秒。`rcu10.c` 目前沒有這個 mode，要先加。
