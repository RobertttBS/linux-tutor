# Ch21 修復紀錄

檔案都在 `codestory/21-ebpf/`。HTML 由 `build.js` 重建。

| 編號 | 結果 | 改在哪 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch01-load.js:23-27` | 只有開頭 12 byte 固定。補 `struct btf_member` 的程式碼、筆數位置、偏移單位（bit）和 bitfield 的例外。 |
| P2-1 | 已修 | `ch05-jit.js:151-155` | 步驟補「準備 tail call 計數器」，解釋 tail call 和上限 33，程式碼範圍延到 `prepare_bpf_tail_call_cnt()`，dump 對照補兩條 x26 指令。 |
| P2-2 | 改用別的改法 | `ch05-jit.js:41`、`:43` | 只說「把一條換成多條」用 `bpf_patch_insn_data()`。沒有照報告寫「會改變條數的都經過它」：刪除指令走 `verifier_remove_insns()`（`kernel/bpf/fixups.c:577`）。 |
| P2-3 | 已修 | `ch05-jit.js:64` | 改成建立 map 時決定，並補 CPU 緩解措施這個條件。限定 arm64，因為 JIT 自己宣告不需要的只有 powerpc 和 loongarch。 |
| P2-4 | 已修 | `ch03-ranges.js:181` | 刪掉沒有出處的「換來實作面積小」。 |
| P2-5 | 已修 | `series.json:102`、`:123-124` | 兩題都改用「偏移 N」。 |
| P2-6（README 易讀性第 6 項） | 已修 | `ch03-ranges.js:18-35` | 後三個欄位標出在哪裡講。補 `x &= 8; if (x > 0)` 四步小表。數值用 v7.4 的 `tnum.c`、`cnum.c`、`reg_bounds_sync()` 在使用者空間編譯後算出；log 標未確認。 |
| 最大卡關點 1 | 已修 | `ch03-ranges.js:148` | 動畫前補一段心智模型。 |
| 最大卡關點 2 | 改用別的改法 | `ch03-ranges.js:18` | 沒有加弧的圖，改用實際數字說明 -1 到 1（`base` = 2^64 − 1、`size` = 2）。 |

待跑實驗：載入 `r0 = bpf_ktime_get_ns(); r0 &= 8; if r0 > 0`，用 `log_level=2` 看分支裡的 r0。預期印成常數 8。
