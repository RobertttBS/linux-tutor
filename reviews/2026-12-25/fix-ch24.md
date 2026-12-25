# Ch24 修復紀錄

位置相對於 `codestory/24-kvm-virtio/`。本章沒有 P1。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `ch04-stage2.js:115,121`、`series.json:176` | 先放寬權限，成功才記 dirty。小結的「記錄、再放行」同樣寫反，兩份一起改 |
| P2-2 | 已修 | `ch02-world-switch.js:38,41` | 改成呼叫端共用一個巨集、底下兩份 `__kvm_vcpu_run()`，加 cite |
| P2-3 | 已修 | `ch06-virtqueue.js:54`、`codeviz/24-kvm-virtio/gen-vq.js:92` | 補上「不只一段」和「配不到就用環裡的格子」 |
| P2-4 | 已修 | `ch06-virtqueue.js:144,148` | 說明 0 是比較結果，以及取樣點 |
| P2-5 | 已修 | `ch05-irq-timer.js:21` | 改成第 3 回 |
| P2-6 | 已修 | `ch02-world-switch.js:44`、`ch04-stage2.js:105` | 第 2 回解釋 pKVM，第 4 回指回去 |
| 卡關點 | 已修 | `ch04-stage2.js:77` | 先講結論：拿頁可能睡著，所以記序號再對一次 |
