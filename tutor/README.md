# 蘇格拉底家教

每節先探底、再講解、最後確認。教材是 Ch1–Ch26 的 150 回。規格看 [SPEC.md](SPEC.md)，從原專案搬了哪些功能看 [PARITY.md](PARITY.md)。

## 只看選擇題

打開任何一回的頁面（例如 [Ch2 第 1 回](../codestory/02-data-structures/01-intrusive-list.html)）就可以作答，不需要金鑰，也不用啟動服務。沒有題目的回，代表題庫還沒審過。

- 每節開頭的「先想一想」不計分。每節最後的「確認一下」會自動標成「學過」或「待複習」。
- 每節最後可以自己改標記。
- 整體進度在每章目錄頁和[全書進度](../codestory/index.html)。
- 作答和進度存在你的瀏覽器，不會送出去。要重做一節，按題目下面的「重新作答」；要整回重來，在本回小結按「清除這一回的作答」。

## 用 Claude Code 或 Antigravity 語音上課（實驗版）

不需要 API key，需要 Node 22.12 以上。開語音的步驟見[首頁 README](../README.md#語音上課claude-code-或-antigravity實驗版)。開好後說「開始學習」，或直接說「上第 2 章第 1 回」。
家教照 [tutor-voice skill](../.claude/skills/tutor-voice/SKILL.md)，用 `node tutor/claude.js` 控制頁面的標示和選擇題。檔名和網址裡的 `claude` 只是名稱，Antigravity 用的是同一套。

**上課時**

- 作答可以點選，也可以用說的。頁面會顯示記錄到的答案，並標出接下來要講的地方。
- 家教會標出程式碼的某幾行、圖上的某個方塊，或把動畫停在正在講的那一步。
- 你可以隨時自己操作動畫。這時家教不會搶畫面，頁面會顯示「跳到家教講的第 n 步」，按下去就回到家教講的地方。
- 自己捲走之後，按「回到目前上課位置」就會回來。捲動頁面不會影響家教上到哪一節。
- 說「跳到第 3 節」會留在同一堂課，前後幾節的作答存進同一份筆記。
- 重新整理頁面，會回到目前的進度。

**下課**

- 說「下課」，或按面板的「結束並存筆記」，就會存筆記到 `tutor/notes/`。這個模式沒有逐字稿。
- 還沒下課就換到另一回時，會先把這一堂存成筆記，再開新的。
- 沒有下課就關掉本機服務，這堂課的紀錄會消失。
- 上完一回，家教會告訴你下一回是什麼。

**進度**

- 說「開始學習」時，家教會說出上次的進度，再給最多 2 個建議。
- 進度來自下課筆記，加上你在本機頁面上做的選擇題和標記。後者存在 `NOTES_DIR/學習進度.json`。
- 在公開網站上的作答存在瀏覽器，不會算進來。
- 某一節不想再補：在頁面把它標成「學過」，或在筆記的 TODO 把那一項打勾。
- 想自己查進度：`node tutor/claude.js progress`。
- 想自己查有哪些回：`node tutor/claude.js list`，或 `node tutor/claude.js list 2` 只看第 2 章。

**服務**

- 更新這個 repo 之後，要重新啟動 `node tutor/server.js`。
- 預設埠是 4174。被別的程式佔用時，在 `tutor/.env` 改 `TUTOR_PORT`。
- 指令說連到的不是這套教材時，代表那個埠上是別的教材，一樣改 `TUTOR_PORT`。

## 網站版（還沒部署）

不用下載，在網頁貼上自己的 Gemini API key 就能上課。規格看 [SPEC.md](SPEC.md) §13，建置和部署看 [site/README.md](../site/README.md)。

## API key 版

沒有 Claude Code 或 Antigravity 時才用這個版本。網頁會用你的 Gemini API key 自己連線。這個 repo 還沒有用真的金鑰試過。

需要 Node 22.12 以上（`node -v` 可以查），不用安裝其他套件。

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

戴耳機時可以隨時開口打斷家教。用喇叭時，家教講話期間不會收音，要打斷就按「我要插話」。也可以在「⋯」裡勾「允許直接插話」，用喇叭也能直接開口打斷；家教可能聽到自己的聲音而中斷，有回音就關掉。這個選擇會記在瀏覽器。想直接往下，按「⋯」裡的「跳過這一節」或說「進下一節」。不方便說話時，可以在面板打字。

按「暫停」會中斷連線並放開麥克風，按「繼續」接著上。5 分鐘沒有互動也會自動暫停。

在電腦上可以拖曳面板左緣調整寬度，連按兩下還原。寬度會記在瀏覽器。

家教沒反應時，先看面板上方的音量條會不會動。終端機也會印出麥克風音量和中斷原因，不會印出你說了什麼。

下課時會存兩個檔案：筆記，和檔名結尾是「逐字稿」的對話全文。預設存在 `tutor/notes/`，只留在你的電腦，不進 git。要改位置就設定 `NOTES_DIR`；如果指到會自動備份到 git 的資料夾（例如 vault），逐字稿也會一起進去。

免費層的對話內容，Google 可能拿去改進產品。不想這樣，就用付費層的金鑰。費用見 [SPEC.md](SPEC.md) §7。

## 教材重建之後

`build.js` 會覆寫 HTML，所以要再加一次題目。`tools/build-all.sh` 會自己執行 `inject.js`，不用再跑第一行：

```bash
node tutor/inject.js
node tutor/check.js
```

`check.js` 如果說找不到依據，代表正文改過，那一題要跟著改，改完要重審。

## 新增或修改題庫

1. 新增或修改 `tutor/bank/<章>/<回>.json`。欄位照 `tutor/bank/02-data-structures/01-intrusive-list.json`，題目照 [SPEC.md](SPEC.md) §5 的出題守則。
2. 請沒看過出題過程的人審題：

   ```bash
   node tutor/review.js show 2-1                               # 只印題目和選項，盲答用
   node tutor/review.js grade 2-1 s1-c1=B s1-c2=A              # 對答案並印出說明。每題確認題都要寫，答不出來寫 s1-c1=-
   node tutor/review.js pass 2-1 --blind 9/10 --note "一句話"   # 記下通過
   node tutor/review.js status 2                               # 看第 2 章的審題狀態，不寫章號就看全書
   ```

   先用 `show` 盲答，再用 `grade` 核對，修完問題才執行 `pass`。流程見 [SPEC.md](SPEC.md) §5。

3. 執行 `node tutor/inject.js` 和 `node tutor/check.js`。沒審過，或審過之後又改過的題庫，不會放進頁面。

## 測試

```bash
node --test tutor/test/*.test.js
```
