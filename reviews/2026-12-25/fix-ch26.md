# Ch26 修復紀錄

本章沒有 P1。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P2-1 | 已修 | `codestory/26-debug-cases/ch06-fix-and-test.js:124` | 加 `git switch main`、`git am`，寫明 `fix.patch` 要先進 commit 和原因。`git am` 標明還沒實跑。 |
| P2-2 | 已修 | `apps/ch26-bisect/test.sh:25`、`:28`；`codestory/26-debug-cases/ch05-bisect.js:36`、`:41`、`:48`、`:129` | 兩處樣式加 `Kernel panic`，引用的程式碼、判定圖和正文同步。另寫明代價：開機映像壞掉的 panic 也會算 bad。存檔輸出標明是舊樣式跑的。 |
| P2-3 | 已修 | `codestory/26-debug-cases/ch01-oops.js:28`、`:31` | `Comm` 改成「當時這顆 CPU 上的 task」，補中斷的情形和 cite。 |
| P2-4 | 已修 | `codestory/26-debug-cases/ch04-ftrace.js:70`～`:75` | 補啟用、送請求、讀 trace 三步，和 B3 映像的開機指令。 |
| 卡關點 1 | 已修 | `codestory/26-debug-cases/ch01-oops.js:19`、`:23` | 先看 B1 的 NULL 位址，再看 B2 的影子位址。 |
| 卡關點 2 | 已修 | `codestory/26-debug-cases/ch02-kasan.js:85`～`:88` | 「怪現象」拆成三項。 |

`test.sh` 的判定在 Mac 上測過新舊兩版。輸入是 13 段存檔輸出、1 份存檔的 oops panic 紀錄、5 個自造的紀錄。只有「直接 panic、沒有其他錯誤」的紀錄從 255 變成 1，其他結束碼相同。存檔輸出是舊腳本過濾過的，不是完整開機紀錄。

待跑實驗：
1. 在 VM 的 `ringlog` repo 重跑 `git bisect run test.sh`。預期仍是 `7f3303c`。
2. `GUEST=` 換成會讓 init 結束的腳本跑 `test.sh`。預期印 `Kernel panic`，結束碼 1。
3. `git switch main`、`git am fix.patch` 後跑 `test.sh`。預期 `bad=0`、結束碼 0。只用 `git apply` 時預期仍是 FAIL。
