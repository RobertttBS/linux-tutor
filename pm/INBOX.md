# 等 Robert 決定

### Q1 做完 `pm/ROBERT-CHECKLIST.md` 的 10 分鐘驗收？　[等待中]
建議：先做第 1 項。登入來源沒設好，第 2、3 項都會失敗。
沒回覆時：這四項維持「未驗證」。
請回：`1 過、2 過、3 錯：＿＿、4 過`

### Q2 刪掉 iCloud 同步留下的重複檔？　[等待中]
建議：刪。都是 2026-12-25 到 26 的舊副本，git 沒有追蹤，也沒有程式用到。
沒回覆時：不動。清單如下：

| 路徑 | 大小 | 說明 |
|---|---|---|
| `.git/index 2` 到 `.git/index 12`（11 個） | 48 到 118 KB | git 索引的舊副本，git 只讀 `.git/index` |
| `tutor/bank 2/` | 空資料夾 | 正本是 `tutor/bank/` |
| `apps/ch17-lockdep/dbg 2.ko` | 335 KB | 編譯產物。旁邊已經沒有 `dbg.ko`，要用時重編 |
| `apps/ch18-lab/grostat 2.ko` | 212 KB | 編譯產物。旁邊已經沒有 `grostat.ko`，要用時重編 |

請回：「同意刪除 INBOX Q2 列出的 14 個項目」

### Q3 下一階段的目標？　[等待中]
`pm/BRIEF.md` 還是 2026-12-26 的草稿，要由你確認，PM 不能自己改。
建議：Q1 做完後，在一般 session 跑 `/interview`。
沒回覆時：只做你直接交代的工作，BRIEF 不動。

### Q4 `zephyr_tutor` 要不要一起修排名乾等 10 秒？　[等待中]
建議：修。`../zephyr_tutor/tutor/web/stats-site.mjs` 有同樣的輪詢，這次範圍只有本專案，所以沒改。
沒回覆時：不動。
請回：「同意在 zephyr_tutor 修 Google 登入載入」
