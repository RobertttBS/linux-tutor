# Ch14 修復紀錄

路徑省略 `codestory/14-vfs-block/`。`gen-walk.js` 在 `codeviz/14-vfs-block/`。

| 編號 | 結果 | 位置 | 說明 |
|---|---|---|---|
| P1-1 | 已修 | `ch02-path-walk.js:75`、`:77`（cite） | `..` 靠 `d_seq`（`follow_dotdot_rcu()`）。補上 `LOOKUP_IS_SCOPED` 的例外：走過 `..` 後比對 `mount_lock` 和 `rename_lock`，變過回 `-EAGAIN` |
| P2-1 | 已修 | `ch04-bio.js:30` | 唯讀只印一次警告，`bio` 照樣往下送；超出尾端才以錯誤結束 |
| P2-2 | 已修 | `ch02-path-walk.js:88` | `try_to_unlazy()` 回 `false`，呼叫它的函式回 `-ECHILD` |
| P2-3 | 已修 | `gen-walk.js:73`–`:77`、`:101`–`:110`、`:116`–`:118` | 查到時目前位置不動，多一列 `next_seq`，驗過才前進。第二輪把 `a` 拆成 4 步。全頁從 27 步變 31 步 |
| P2-4 | 已修 | `ch02-path-walk.js:43`、`:46`、`:61` | §2.2 先介紹 `nd`，說明其他名詞後面才講。「查到 → 記下序號 → 讀欄位 → 重驗序號 → 才前進」放在 §2.3，因為序號在那裡才定義 |
| P2-5 | 已修 | `ch05-blk-mq.js:34`、`:74`、`:87` | tag 兩列移到 §5.2。budget 已查證：只有 SCSI 實作（`block/blk-mq-sched.c:78`），每個裝置一份（`drivers/scsi/scsi_lib.c:1414`） |
| P2-6、README 術語壞句 | 已修 | `ch01-four-objects.js:14`、`:15` | 「kernel 路徑」改成「共用的主流程」 |
| P2-7 | 已修 | `ch04-bio.js:120`–`:122` | 貼 `output-b1.txt` 的 `direct-1m` 開頭 8 行（省略裝置編號和優先權欄），說明 `[dd] 2` 是請求數 |
| 卡關點 1、README 易讀性第 4 項 | 已修 | 同 P2-3、P2-4 | |
| 卡關點 2 | 改用別的改法 | `ch05-blk-mq.js:115` | 用 5 列小表「請求現在可能在哪」，沒有另畫圖 |
| 易讀性：§4.5 的 hctx | 已修 | `ch04-bio.js:113` | 補「`hctx` 是硬體佇列，下回細講」 |
| 易讀性：§3.4 間接區塊、§5.4 太長 | 不修 | — | 前者可跳過；後者要重寫整節 |
| README 手機橫向捲動（`disp`、`pc`、`bio`、`fl`） | 不修 | — | README 沒有列入優先三張，要重畫圖 |
