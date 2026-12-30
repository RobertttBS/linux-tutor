# PM 狀態

更新：2026-12-31　已合併到 `main` 並部署，Version ID `9f09fde9-45cc-437a-8350-2606a31c30e3`
成果：修好 `sharpen` 稽核找到的 5 項，驗收後上線。範圍和授權是 Robert 2026-12-31 在對話裡給的。`pm/BRIEF.md` 仍是未確認的草稿，沒有拿來當依據。

## 驗收條件

| # | 條件 | 結果 | 證據 |
|---|---|---|---|
| A1 | 兩支檢查會看 COOP 和 Permissions-Policy | 通過 | 把 `_headers` 改壞後，`check-worker.js` 報 14 個問題，`smoke.js` 三種頁面都報錯。線上標頭相符 |
| A2 | Google 載入失敗不再乾等 10 秒 | 通過 | `gis.test.js` 5 項、`stats-browser.test.js` 2 項都過。換回舊的輪詢，瀏覽器測試會失敗 |
| A3 | 掃描 57 回在 390px 的溢出和裁切 | 通過 | `shot.js swipe`：改之前 78 張要滑，滑到底仍看不到的字 0 處。改好 3 張，剩 75 張排程在 [T04](specs/T04-mobile-figures.md) |
| A4 | 更新 RECORD、STATUS、DECISIONS 和真人清單 | 通過 | [DECISIONS](DECISIONS.md)、[清單](ROBERT-CHECKLIST.md)、[INBOX](INBOX.md) |
| A5 | `verify.js deploy` 全過、0 略過，`tutor/check.js` 通過 | 通過 | commit `b7c9e73`：457 項測試過、0 失敗、0 略過；150 回題庫通過；254 頁和 Worker 78 項 0 個問題 |
| H1 | 登入來源、Drive 同步、排名、Gemini Live | 等主管 | [10 分鐘清單](ROBERT-CHECKLIST.md) |

## 任務

| 任務 | 狀態 | 審查 |
|---|---|---|
| S1 標頭斷言 | 通過 | 獨立審查通過 |
| S2 Google 登入載入 | 通過 | 第一次退回：排名沒有跟著恢復。已修 |
| S3 D1 重讀 | 延後 | 量化和重新評估的條件在 DECISIONS |
| S4 手機圖 | 通過，其餘排程 | 圖的內容沒有 P1。`swipe` 第一次退回：漏量分頁。已修 |
| S5 PM 檔案和殘留檔清單 | 通過 | 殘留檔等主管同意，見 INBOX Q2 |

## 環境
- 本機、Chrome、`wrangler dev` 都能用。VM 沒有開，這次沒有新的 kernel 實測。
- 電腦很忙時，計時敏感的測試會失敗。先看 `uptime`，再跑 `verify.js`。

## 下一步
等 Robert 回 `pm/INBOX.md`。
