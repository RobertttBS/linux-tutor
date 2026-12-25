# 蘇格拉底家教

每節先探底、再講解、最後確認。規格看 [SPEC.md](SPEC.md)。Ch1–Ch15 的 88 回都有題目。

## 只看選擇題

打開任何一回的頁面（例如 `codestory/05-sched/05-mq-best.html`）就可以作答，不需要金鑰。

## 用 Claude Code 或 Antigravity 語音上課（實驗版）

不需要 API key。開語音的步驟見 [首頁 README](../README.md)。開好後說「開始學習」，或直接說「上第 5 章第 5 回」。
家教照 `.claude/skills/tutor-voice/SKILL.md`，用 `node tutor/claude.js` 控制頁面的高亮和選擇題。檔名和網址裡的 `claude` 只是名稱，Antigravity 用的是同一套。

- 作答可以點選，也可以用說的。頁面會顯示記錄到的答案，並標出接下來要講的地方。
- 更新這個 repo 之後，要重新啟動 `node tutor/server.js`。
- 說「跳到第 3 節」會留在同一堂課，前後幾節的作答存進同一份筆記。
- 說「下課」，或按面板的「結束並存筆記」，就會存筆記到 `tutor/notes/`。這個模式沒有逐字稿。
- 還沒下課就換到另一回時，會先把這一堂存成筆記，再開新的。
- 上完一回，家教會告訴你下一回是什麼。
- 說「開始學習」時，進度是從 `tutor/notes/` 的下課筆記讀出來的。沒有下課存筆記的課，和自己在網頁上做的選擇題，都不會算進去。
- 某一節不想再補：在筆記的 TODO 把那一項打勾。
- 想自己查進度：`node tutor/claude.js progress`。
- 想自己查有哪些回：`node tutor/claude.js list`，或 `list 5` 只看第 5 章。
- 沒有下課就關掉本機服務，這堂課的紀錄會消失。

## API key 版

沒有 Claude Code 或 Antigravity 時才用這個版本。網頁會用你的 Gemini API key 自己連線。

需要 Node 22 以上（`node -v` 可以查），不用安裝其他套件。

1. 先不用金鑰，試一次流程。這時的家教是假的，只有字幕：

   ```bash
   node tutor/server.js --mock
   ```

2. 用 Chrome 打開 http://localhost:4174/ ，選一回，按「開始」。

3. 要用真的語音時，先建立設定檔：

   ```bash
   cp tutor/.env.example tutor/.env
   ```

4. 到 https://aistudio.google.com/apikey 申請金鑰，填進 `tutor/.env` 的 `GEMINI_API_KEY=` 後面。

5. 回到終端機按 Ctrl+C 停掉示範，再啟動一次，並允許瀏覽器使用麥克風：

   ```bash
   node tutor/server.js
   ```

戴耳機時可以隨時開口打斷家教。用喇叭時，家教講話期間不會收音，要打斷就按「我要插話」。

家教沒反應時，先看面板上方的音量條會不會動。終端機也會印出麥克風音量和中斷原因，不會印出你說了什麼。

下課時會存兩個檔案：筆記，和檔名結尾是「逐字稿」的對話全文。預設存在 `tutor/notes/`，只留在你的電腦，不進 git。要改位置就設定 `NOTES_DIR`；如果指到會自動備份到 git 的資料夾（例如 vault），逐字稿也會一起進去。

免費層的對話內容，Google 可能拿去改進產品。不想這樣，就用付費層的金鑰。

## 教材重建之後

`build.js` 和 `tools/build-all.sh` 都會覆寫 HTML，所以要再加一次題目：

```bash
node tutor/inject.js
node tutor/check.js
```

`check.js` 如果說找不到依據，代表正文改過，那一題要跟著改。

## 新增一回的題庫

1. 在 `tutor/bank/<章>/` 新增 `<回>.json`，欄位照 `05-sched/05-mq-best.json`，題目照 [SPEC.md](SPEC.md) §5 的出題守則。
2. 執行上面兩個指令。
3. 請沒看過出題過程的人先盲答，再核對答案。

## 測試

```bash
node --test tutor/test/*.test.js
```
