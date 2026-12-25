# Ch6 排程器 修復紀錄

路徑省略 `codestory/06-scheduler/`；其他目錄寫完整路徑。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch03-pick-eevdf.js:8-9`、`:22`、`:76-79`、`:88-99`、`:139`；`codeviz/06-scheduler/gen-eevdf.js:95-210`；`codeviz/06-scheduler/gen-overview.js:39` | 順序改成「挑選 → 放回 → 拿下來」。§3.3 的樹標明假想，§3.4 加真實過程的小表。圖解頁由前後快照重建挑選當下的樹，40 次裡可重建的 39 次（第 2–40 次）都和 kernel 的選擇相同。加第 16 次（真的進搜尋迴圈），剪左子樹改成最後的「假想」段。 |
| P2-1 | 已修 | `ch02-virtual-time.js:78` | `h_load` 可能變小也可能變大。 |
| P2-2 | 已修 | `ch02-virtual-time.js:133` | 立刻縮放目前這張到期日剩下的距離。 |
| P2-3 | 已修 | `ch01-classes.js:159-160`、`series.json`（結論由產生器同步） | 結論限定在「挑選和切換」，補上喚醒選 CPU 只有 `p->pi_lock`。 |
| P2-4 | 已修 | `ch01-classes.js:86` | 第一次出現處解釋 `rq->donor`。 |
| P2-5 | 已修 | `ch03-pick-eevdf.js:106-129`、`ch04-sleep-wake.js:111-113` | §3.5 拆成「保護期」和「超支記帳」兩節，原 §3.6 變成 §3.7。next buddy 的程式碼移到第 4 回 §4.5。`set_protect_slice()` 留在 §3.5，因為它定義 `vprot`。 |
| P2-6 | 已修 | `ch06-group-server.js:53` | 拿掉 PELT，改用一句話說明 `runnable_avg`。 |
| 卡關點 1（§3.3–§3.5） | 已修 | 同 P1-1、P2-5 | |
| 卡關點 2（§4.5） | 已修 | `ch04-sleep-wake.js:113` | 判斷表前補一句總結。 |
