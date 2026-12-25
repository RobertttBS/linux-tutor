# Ch22 修復紀錄

正文在 `codestory/22-io-uring/`，圖解頁在 `codeviz/22-io-uring/`。HTML 由 `build.js` 重建。

| 編號 | 結果 | 改在哪 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `gen-detail.js`（`submit()`、`commitSq()`、兩段的呼叫處）、`gen-overview.js:34-40` | 取件和 issue 時 H 不動、SQE 留在格子裡。新增「推 sq.head」一步，反白 `io_uring.c:2111`。命中時在寫 CQE 之後；沒命中時在 `enter` 返回之前。25 步和 7 步逐步看過，順序和第 2 回 §2.5、`verify/ch22-rings-b3.expected`（flush 後 cq.tail=8 sq.head=0）一致。 |
| P1-1 附帶 | 已修 | `gen-detail.js`（`wake`、`commit` 兩步） | 最後一步說推了 `cq.head`，圖上原本沒動，現在會動。等磁碟時的狀態改成「enter 已返回」。 |
| P2-1 | 已修 | `ch05-cost.js:68` | 直接 I/O 和 `->iopoll` 的條件限定在讀寫。 |
| P2-2 | 已修 | `ch06-boundary.js:117`、`:132`、`series.json` | 補上 SQ thread，結論一起改。 |
| P2-3 | 已修 | `ch05-cost.js` 圖 `br` 的 legend 和第 6 步、`:138` | 標明圖用 Unix datagram。圖後補 TCP 的行為，標未實測。 |
| P2-4 | 已修 | `ch01-shared-ring.js:60` | 補 32 bit 溢位和無號相減。 |
| P2-5 | 已修 | `ch03-eagain.js:111` | 例子換成不能 poll 的字元裝置。 |
| P2-6 | 已修 | `ch04-complete.js:40`、`:59` | 圖前只留規則，來源和例外移到圖後的兩列表。 |
| 最大卡關點 1 | 已修 | `ch04-complete.js:16` | §4.1 開頭加「誰發現、誰收尾」小表。放在 §4.1 而不是回首。 |
| 最大卡關點 2 | 已修 | `ch04-complete.js:132` | 第一張表前先給判斷法。 |

待跑實驗：TCP multishot recv 配 2 個緩衝區，送 2 筆、停一下、再送第 3 筆。預期前 2 筆各得一個帶 `F_MORE` 的 CQE，第 3 筆到了才出現 `-ENOBUFS`。
