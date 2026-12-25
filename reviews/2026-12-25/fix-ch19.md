# Ch19 修復紀錄

檔案都在 `codestory/19-tcp-socket/`。

| 編號 | 結果 | 改在哪裡 | 說明 |
|---|---|---|---|
| P1-1 | 已修，比報告多補一段 | `ch06-memory-pressure.js:93-96`、`:142-143`，`series.json:213` | 改成「排隊量加這次需求達到縮小後的 `sndbuf` 就強制給」。複查更正：沒排資料、但一次要得多的 socket 也拿得到，因為 `sndbuf` 最低只縮到約 4.5 KB。報告漏了 `tcp_wmem_schedule()`：被拒絕後 TCP 還會補到 `tcp_wmem[0]`，所以手上沒資料的連線也能前進。小結和對照表一起改 |
| P2-1 | 已修 | `ch01-socket-and-lookup.js:127` | 改成邊走邊比，碰到 reuseport 群組就當場挑 |
| P2-2 | 已修 | `ch04-transmit-path.js:107` | 200% 只到 `ssthresh` 的一半；補上在途封包數較大時用在途數 |
| P2-3 | 已修 | `ch04-transmit-path.js:134`、`:138` | 補上只有一個在途封包時加最小 RTO，且不會晚於 RTO |
| P2-4 | 已修 | `ch06-memory-pressure.js:83` | `pass` 圖移到規則之前，送端特例放在三種放行之後 |
| README 壞句 | 已修 | `ch05-congestion-control.js:26` | 「kernel 路徑」改成「共用的主流程」 |
| 卡關點 1（§6.4） | 已修 | 同 P1-1、P2-4 | |
| 卡關點 2（§5.4） | 已修 | `ch05-congestion-control.js:84` | 表前說明前五件不做、後三件照做 |
| README 手機寬圖 | 不修 | `look`、`bl`、`tx1`、`snd`、`tsq`、`cubic`、`zones`、`prune` | 不在 README 建議先改的三張內 |
