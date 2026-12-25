# Ch25 修復紀錄

位置相對於 `codestory/25-dev-process/`。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 改用別的改法 | `apps/ch25-lab/setup-repo.sh`、`apps/ch25-lab/demo/`、`ch02-people.js:35-54`、`ch03-patch.js:7`、`ch04-checks.js:7`、`ch06-send.js:17,47,106-117`、`series.json:219` | 不讓讀者在第 2 回貼一串 git 指令，改由腳本一次建好 `fix-ring-space`、`out/`、`bad/`、`demo/`。分支名沿用 `fix-ring-space`。lab 用自己的 `myfix`、`myout`，不覆蓋前面的東西。第 4、6 回的輸出和 commit ID 換成實跑結果 |
| P1-2 | 已修 | `ch04-checks.js:94-120` | 三條 `make` 都補 `-C`。另補 `modules_prepare` 和 `KBUILD_MODPOST_WARN=1`，和 `tools/module.sh` 相同。沒有在 VM 跑，頁面標未確認 |
| P2-1 | 已修 | `ch03-patch.js:132,133,136,137` | 兩個條件都寫出，加 bugzilla email 的提醒和 cite |
| P2-2 | 已修 | `ch03-patch.js:149,151` | 補工具輸入、prompt 和不得自行寄信。原文用 can，所以寫「文件列出的項目」，不寫成硬規定；寄信那句標明出自找 bug 的步驟 |
| P2-3 | 已修 | `ch06-send.js:242` | 寫明練習 patch 永遠不要寄出 |
| P2-4 | 已修 | `codeviz/25-dev-process/layout.js` | 箭頭改成跟著 patch 走，圖例同步 |
| 卡關點（README 易讀性第 1 項） | 已修 | 同 P1-1 | |
| README 跨章問題 5：第 1 回 `base` 圖要橫向滑動 | 不修 | — | README 只列出寬度，沒有列為優先 |

在 Mac 的全新 repo 跑過（git 2.54.0）：`setup-repo.sh`（用 `sed -i` 的替身，因為 Mac 是 BSD sed）、第 3 回的 git 指令、checkpatch、get_maintainer、`maintainer-demo.sh`、`git am`、amend、range-diff、`send-email --dry-run`、lab 的 B 和 C。第 6 回加測試的 `sed` 指令沒有原樣跑，用 awk 做出同樣的內容。

待跑實驗：
- 在 VM 跑 `setup-repo.sh`。預期 `fix-ring-space` 的 ID 是 `44038cbcdb42`。
- 在 `~/ch25-lab/demo` 跑第 4 回的 `make` 指令。預期預設 2 個警告，`W=1` 3 個，`C=1` 印出 sparse 不能用。
