# Ch01 修復紀錄

位置相對於 `codestory/01-overview/`。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch03-builtin-or-module.js:79-97`、`series.json:143` | 改節標題、目標、問題、小結。新增表格 `magic`，列出擋得住和擋不住的差異。補上開 `MODVERSIONS` 時不比版本字串 |
| P2-1 | 已修 | `ch01-where-it-runs.js:31-32` | 「與架構無關」移到 `ksys_read()` |
| P2-2 | 已修 | `ch01-where-it-runs.js:136` | futex 關 PAN 限定在沒有 LSUI 的 CPU，並解釋 LSUI |
| P2-3 | 已修 | `ch05-patched-at-runtime.js:182` | 第一次呼叫在 `setup_arch()`，`start_kernel()` 那次直接返回 |
| P2-4 | 已修 | `ch03-builtin-or-module.js:43` | 補 `_sync` 排在同級最後，說法和 Ch3 第 5 回一致 |
| P2-5 | 已修 | `series.json:116` | 補上 `tools/` 約 4000 個檔案（本機計數 4016） |
| P2-6 | 已修 | `ch05-patched-at-runtime.js:15,51,56`、`series.json:177` | 解釋 tracepoint、CPU hotplug、IPI |
| 卡關點 1 | 已修 | 同 P2-6 | |
| 卡關點 2 | 已修 | `ch04-follow-the-pointer.js:26` | 說明 `/init` 為什麼走到 shmem。條件是有開 tmpfs 且沒有 `root=` |
| 易讀性：preempt 計數、folio | 已修 | `ch03-builtin-or-module.js:55`、`ch04-follow-the-pointer.js:160` | 各補一句解釋 |
| 易讀性：第 1 回 VHE | 不修 | — | 報告沒有給改法，§1.4 本身就在解釋 VHE |
