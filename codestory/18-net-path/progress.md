# Ch18 進度

## 已完成
- 第 1–6 回（skb 指標、frags/clone、NAPI、GRO、送出、多 CPU 分流）。
- `codeviz/18-net-path/`：intro、overview、packet（detail）。
- `apps/ch18-lab/`：`lab.sh`（skbdemo）、`measure.sh rx|tx|steer`。
- `verify/ch18-skb-b3`、`verify/ch18-dev-b3`。

## 跑過的量測
- 原始輸出在 `measurements.md`。

## 未確認
- RSS 與多佇列：VM 網卡只有 rx-0、tx-0。
- RFS：未做實驗（查法寫在第 6 回）。
- virtio 的 `DRV_XOFF` 停與喚醒：`netif_tx_wake_queue` 0 次，未觀察到。
- ops locked 驅動的 instance lock 路徑：virtio_net 不是，只讀原始碼。
- `skb_attempt_defer_free()` 的效果：未量。

## 剩下
- 由主 agent：審查、commit、README 連結、RECORD。
2026-12-25：審查 7 個 P1 與 P2 已修。本章完成。
