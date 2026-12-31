@AGENTS.md

## 介面修改

改網頁版面或 CSS 時，用 `gemini-frontend-design` skill 做檢查，只採用以下項目：
- 文字對比達 WCAG AA，首屏沒有小於 13px 的字。
- 減少字級種類。支援 `prefers-reduced-motion`，不用 `transition: all`。
- 改完後截圖看桌機與手機寬度。

字體和配色：網站版用「路線圖」風格（2026-12-31 使用者指定），改在 `site/skins/metro/`，不要另外換。

不採用：hero 版面、行銷文案、移除有功能意義的標籤（章回、狀態）。本專案的其他規則優先。
