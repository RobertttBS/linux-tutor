# T03：首頁章節看得出在解決什麼問題

狀態：已上線（2026-12-30）。依據：`pm/DECISIONS.md` D4。

**任務**：第一次來的人掃過首頁，就知道 26 章怎麼分、每章回答什麼問題。

## 改哪些檔案
- `tools/build-site.js`：`chapters()`
- `site/site.css`：`.ch` 相關樣式
- `tutor/web/progress.js`：`bar()`
- `tutor/test/site.test.js`、`tutor/test/site-browser.test.js`：補測試，瀏覽器測試名稱以「網站版：首頁章節」開頭

不改 `site/home.html` 的文案、`OUTLINE.md` 和 `series.json`。不做動畫、hero 和新顏色。

## 畫面
- 「全部章節」依 `OUTLINE.md` 的九部分組。每組前面有 `<h3>`，文字照原文，例如「第一部：基礎」。
- 每章章名下一行放 `series.json` 的 `subtitle`，14px、`--ink2`。26 章都有，最長 43 字。不截斷，手機自然換行。
- 沒有任何「學過」或「待複習」時，不畫進度條，只留「29 節，還沒開始」。有進度後照現在顯示。首頁、全書進度和章節目錄用同一條規則。
- 展開箭頭、回數、人數、各回清單和主按鈕不變。
- 字級只用現有的 14、16、18px。

## 做法
- 建置時讀 `OUTLINE.md` 的 `## 第…部：` 和 `### ChN`。有章找不到所屬的部，或沒有 `subtitle`，就讓建置失敗並寫出是哪一章。
- 分組標題放在現有 `<ul class="ch">` 裡的獨立 `<li>`，不改 `details[data-ch]` 結構。

## 驗收
1. `dist/index.html` 有 9 個分組標題、26 個副標。Ch4 在第二部，Ch26 在第九部。
2. 新讀者：首頁沒有 `.tp-bar`。標一節「學過」後，全書和那一章各出現一條，其他章沒有。
3. 1440、390、360 寬都沒有橫向溢出，副標沒有被截斷。人數和標題仍在同一行。
4. 只用鍵盤可以展開每一章，焦點看得到。
5. 390 寬的「從 1–1 開始」仍在第一個畫面內。

```bash
node --test tutor/test/site.test.js
node --test --test-name-pattern='網站版：首頁' tutor/test/site-browser.test.js   # 執行數不能是 0
node tools/verify.js push
git diff --stat    # 只有上面列的檔案
```

再照 `.claude/skills/pm-review/SKILL.md` 看 1440 和 390 寬的深淺色截圖。390 寬的頁面會變長，這是接受的代價。
