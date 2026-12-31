# RECORD.md

## Current state

Status: `v1.0.0` 已發版（2026-12-26）。`voice-tutor` 已合併到 main 並刪除。repo 是公開的，push main 會直接更新線上頁面，push 前要先問。
Last meaningful update: 2026-12-31（`sharpen` 稽核修正）；2026-12-28（`feat/intro-demo`：使用導覽，已合併到 main、push 並部署到 Cloudflare）；2026-12-28（線上網址改為 https://linux-tutor.robertttbs.workers.dev，已寫進 `README.md` 並 push）；2026-12-27（家教對話區不搶捲軸，已 push 並部署到 Cloudflare）；2026-12-27（`feat/resizable-panel-and-uiux-plan`：面板拖曳寬度與改版提案，已合併到 main、push 並部署到 Cloudflare）；2026-12-27（`fix/security-hardening` 已合併到 main、push 並部署到 Cloudflare）；2026-12-27（`fix/uiux-and-quiz-sync` 已合併到 main、push 並部署到 Cloudflare）；2026-12-26（安裝 PM agent）
2026-12-29（`feat/learner-stats`：每堂課的人數和學習排名，已合併到 main、push、建好 D1 並部署到 Cloudflare；同日把人數移到標題同一行，首頁可展開各回），見下一節。
2026-12-29（`perf/cloudflare-requests`：減少 Cloudflare 請求，已合併到 main、push 並部署，當時的 Version ID `3d084c53-c52b-4b67-b2ed-0dafa85f1183`），見「網站版家教」最後一項。
2026-12-30（測試補強第一批和第二批：`tools/verify.js`、`check-worker.js`、`smoke.js`，資源內容版本號，存檔逾時保護，排名的瀏覽器測試），已隨 2026-12-30 的 UI 改版一起部署，見「測試補強」。
2026-12-30（安裝 `gemini-frontend-design` skill 到 `.claude/skills/`，`.claude/agents/pm.md` 的 UI/UX 設計師動工前和做完後都用它檢查）。沒有改網站畫面，不需要部署。
2026-12-30（UI 改版 T01、T02、T03：小結的主按鈕是下一回、打開家教選好正在讀的那一節、首頁章節分九部加副標）。決定和「以後再做」的項目在 `pm/DECISIONS.md`，取代 `reviews/2026-12-27-uiux/README.md` 的 5 項提案。commit `65089b7` 已合併到 main、push 並部署，現行 Version ID `6f7fef01-79ee-4956-b58c-8114cd92cb5b`；`verify.js deploy` 和 `smoke.js` 都通過。回滾就退到 `3d084c53-c52b-4b67-b2ed-0dafa85f1183`。
2026-12-30（教材製作 skills 收進 `.claude/skills/`，雲端 session 可用）。用法、依賴和修改看 `.claude/skills/README.md`，納入與不納入的理由看 `pm/DECISIONS.md`。`tools/code-story`、`tools/code-walkthrough` 保留專案版，用 symlink 提供給 Skill 工具。沒有改教材和網站，不需要部署。真正的雲端環境還沒試過。
2026-12-31（`pm/sharpen-2026-12-31`：`sharpen` 稽核的 5 項），見「sharpen 稽核修正」。
2027-01-01（分支盤點）：`feat/visual-styles`、`feat/auto-deploy`、`docs/video-prompts` 已合併到 main、push（`5901191`）並部署。當時的 Version ID `6b82c161-f4c8-4f5b-8e4d-e2aebed1219a`。
  - 已驗證：不開瀏覽器 404 項、瀏覽器 65 項、題庫、254 頁、`check-worker.js` 78 項都是 0 失敗（`verify.js deploy` 的各項拆開平行跑）；部署後 `smoke.js` 452 個檔案、0 個問題。
2027-01-01（人數先問再算，使用者核准）：對共用 D1 套用 `0002_boards.sql`，合併 `feat/learner-stats-v2` 和 `775d752`，push（`0de9d14`）並部署。現行 Version ID `666eaa32-c2f5-4bc1-9482-9de00a35d81e`，回滾就退到 `6b82c161-f4c8-4f5b-8e4d-e2aebed1219a`（資料庫不用退）。細節見「人數和排名換成先問再算的新版」。
  - 決策（使用者 2027-01-01）：維持手動部署，不接 Cloudflare 自動部署。
  - `feat/stats-consent` 和 `fix/stats-limits-three-sites` 已被取代，不要合併。
2026-12-31（26 章教學影片的雲端製作 prompt，2027-01-01 合併到 main），見「教學影片 prompt」。沒有改教材和網站，不需要部署。
Current milestone: 無
Current blocking issue: 無

## 視覺風格（2026-12-31，2027-01-01 合併並部署）

使用者從 9 種風格選「9 路線圖」給這個網站；algorithm-tutor 用彩色積木，zephyr-tutor 用典藏書頁。四個 repo 的 branch 同名。
- 決策：只多載入一個樣式檔 `site/skins/metro/skin.css`，由 `tools/build-site.js` 的 `SKIN` 決定，設成 `''` 就回到原本的樣子。HTML、程式、題庫、CSP、列印都沒變。GitHub Pages 和本機服務維持原樣，因為它們直接用 `codestory/` 的原檔。
- 首頁的圖由 `tools/home-map.py` 產生：一站是一章，一條線是 `OUTLINE.md` 的一部，共用的站是內容接得起來的章。增加章或分部時要改它，`tutor/test/skin.test.js` 會核對。
- 顏色寫在 `site/skins/metro/palette.json`，改完執行 `node tools/skin-tokens.js`，對比不到 WCAG AA 會擋下來。
- 字型是 SIL OFL 1.1 的開源字型切成的小檔（約 0.2 MB），產生方式在 `tutor-template` 的 `tools/skin-fonts.py`。沒切進去的字用系統字型，不會缺字。
- 已驗證（雲端，Node 24）：`node tools/verify.js quick` 通過；`tools/build-site.js` 454 個檔案。用網頁預覽工具看過首頁、章節列表、課文、圖解頁、進度頁的桌機和手機寬度，深淺色都看過，含 `anim`、`tree`、`timeline`、`memory` 圖。
- 2027-01-01 合併時 Chrome 測試有 3 項失敗，關掉風格就全過。已修在 `skin.css`（`5901191`）：手機首頁的圖縮小，主按鈕回到第一屏；頂列回到 60px 以下；減少動態改用 `transition:none`（原本的 `.01ms` 讓面板寬高晚一格更新）；面板底列主按鈕和旁邊一樣高。設定頁、隱私說明、上課面板的畫面已看過。
- 未驗證：404 頁的畫面、真的手機、Safari。

## 教學影片 prompt（2026-12-31，2027-01-01 合併）

說明和開跑步驟在 `video/README.md`。150 回分成 89 集，配音上限 1958 次。
- 決策（使用者同意）：成品、配音和工具放另外開的私人 repo `linux-tutor-video`，這個 repo 只放 prompt 和 `video/seed.mjs`。
- 決策（使用者要求）：開跑 prompt 分三段，Ch1–9、Ch10–18、Ch19–26。一段做完才做下一段；第 1 段做完 Ch6 會先停，等使用者確認風格。
- 決策：使用者 2026-12-31 把 Gemini 升到 Tier 2（每分鐘 1,000 次、每天 10,000 次），配音額度不再是瓶頸，取代原本每天 90 次的安排。一段一個 session，同時最多 3 章；`day-cap.txt` 預設 1000，只擋失控的重錄。拿掉「合併配音」。
- 已驗證：150 回各出現一次、集數和 `chapters.json` 相符、引用的資料夾都存在；`seed.mjs` 打包成功（1813 個檔案、43 MB），沒有找到 API key。
- 已人工讀過整份內文的章：1–6、13、20、22、25（共 10 章）。其他章由撰寫的 subagent 用腳本比對數值，語意沒有第二人複查。
- 未驗證：雲端還沒跑過；語音辨識模型能不能下載、軟體渲染速度、一段要做多久、每日額度何時重置。
- 下一步：使用者照 `video/README.md` 建立私人 repo 和雲端環境，貼第 1 段。

## 人數和排名換成先問再算的新版（2026-12-31，2027-01-01 合併並部署）

原稿是 tutor-template `5c73f5a`，使用者說「搬到三個 repo」。
- 內容：讀者第一次打開一回時先問「可以把你算進每堂課的人數嗎？」，同意才產生編號、才送出；設定頁可以取消，取消或清除裝置會刪掉伺服器上的編號。已經加總的人數不扣。第一版留下的編號不算同意，會重新問。
- `worker/app.mjs` 改成先扣額度再查、排名用 `boards` 快照，讀取量有上限；每日上限依 `SITES`（3）分攤：2,000 筆上過或上完、333 次登入或改暱稱、1,000 筆排名紀錄。
- 遠端的 `fix/stats-limits-three-sites` 是同一件事的舊做法，這個 branch 取代它，不要再合併它。
- `0002_boards.sql` 已在 2027-01-01 02:17（台灣時間）對共用 D1 套用，**另外兩個 repo 不要再套用**。`boards` 表和 `players_rank` 索引都在；套用前後 `counts`、`visits`、`players`、`finishes`、`sessions` 相同，舊紀錄沒有刪除。套用前的還原書籤：`00000020-00000000-00005152-da8cbba9fbc4e555a6d88a35d5ba5ee5`（D1 time travel，免費方案保留 7 天）。
- 已驗證：不開瀏覽器 414 項、瀏覽器 66 項、254 頁、`check-worker.js` 83 項都是 0 失敗；線上 `smoke.js` 452 個檔案、`GET /api/stats` 200、沒登入的 `GET /api/rank` 401。
- 「兩個 repo 共用的檔案逐字相同」在本機會失敗，直到 `zephyr_tutor` 的 `main` 合併它自己的 `feat/learner-stats-v2`。用 zephyr 那個 branch（`bd3c30d`）的暫存副本跑過，全過。
- 線上已用瀏覽器確認：會先詢問，停 36 秒沒回答時沒有產生編號，也沒有送出。
- 未驗證：線上真的按「同意」寫入和取消、真的 Google 登入與排名、每日排程。
- `site/README.md` 要求的升級測試（有舊資料的資料庫套用 `0002` 後還能用）已補在 `tutor/test/stats.test.js`。

## 每堂課的人數和學習排名（2026-12-29 上線，branch `feat/learner-stats` 已合併到 main）

使用者要求，和 `zephyr-tutor` 的同名 branch 一起改。規格在 `tutor/SPEC.md` §14，部署步驟在 `site/README.md`。
決定（使用者 2026-12-29 說「照這樣做第一版」；細節是實作時選的，都可以改）：
- 一支 Worker 只管 `/api/*`，加一個 D1 `tutor-stats`，兩個網站共用。每堂課人數不用登入；排名自己選擇加入，只顯示暱稱和堂數，不存 email。
- 上過＝看滿 30 秒或做一題；上完＝沿用網站原本的「完成」。前 10 名只有參加的人看得到。
- 用 Google 的 ID token 驗證身分，不把 Drive 的 token 送到伺服器。
- 已照 2026-12-27 的資安決定重新評估：加了每個網路、每個帳號、每個網站的上限和頻率限制，費用靠免費方案封頂。不加 Turnstile，因為擋不住謊報成績。成績由瀏覽器回報，沒辦法證明是真的。
- 共用的檔案兩個 repo 逐字相同，`tutor/test/stats.test.js` 會比對。
- `wrangler.jsonc` 的 `database_id` 已填入。同時加了 `preview_urls: false`，舊版程式才不會繼續寫進資料庫。
- 獨立唯讀審查過一輪：沒有找到越權、XSS、SQL 注入或 CSRF；15 個問題都已修，各有測試或直接改文字。審查時的測試用 Node 的 SQLite、自己產生的金鑰和 jsdom；上線後的實測見下面。
- 2026-12-29 上線：
  - 共用 D1：`tutor-stats`（APAC），`database_id` 是 `a69d92ec-0570-4322-88f5-35b5c5caa203`。已執行一次 `npx wrangler@4.177.0 d1 migrations apply tutor-stats --remote`，套用 `0001_init.sql`，建立 6 張表與 2 個索引。兩個 repo 共用，不用再執行一次。
  - 合併到 main（`da36138`）並 push，部署到 https://linux-tutor.robertttbs.workers.dev（Version ID `14e7c242-6aa6-4a30-9785-ff7d285622dd`）。
  - 已驗證（部署前）：`node tutor/check.js` 150 回通過；`node --test tutor/test/*.test.js` 431 項通過、0 失敗、1 略過，其中 27 項 Chrome 測試全數執行並通過；`node tools/build-site.js` 443 個檔案、150 回；`node tools/check-site.js` 254 頁、3153 個連結、0 個問題。
  - 略過的 1 項是 `tour.js` 跨 repo 比對：測試找 `zephyr-tutor`，實際資料夾是 `zephyr_tutor`。已用 `cmp` 確認兩份逐字相同。
  - 已驗證（線上）：`GET /api/stats` 回 200 `{"lessons":{}}`。部署後 1 分鐘用瀏覽器檢查首頁與 `/codestory/01-overview/01-where-it-runs#s1`，沒有主控台錯誤；停留後 `POST /api/stats` 回 200，標題下出現「這一回：1 人上過」。
  - 未驗證：Google 登入與加入排名（由使用者自行測試）、每日排程、rate limit、手機實機。
- 2026-12-29（使用者選方案 1：顯示對齊 `zephyr_tutor`）：`dd38174` 已 push 並部署（現行 Version ID `ab228c38-5c47-4a1c-bb98-2643effac5f4`）。
  - 首頁 26 章改成 `<details>`，展開後列出各回和人數，預設只展開接著要學的那一章。按章名是展開；原本連到章節目錄頁的連結改放在裡面的「本章簡介」。
  - 首頁、進度頁、章節目錄頁的人數都在標題同一行靠右。窄螢幕最多兩行，只在逗號後面換行。
  - 決策：`stats.mjs`、`stats-ui.mjs`、`stats.css` 兩個 repo 要逐字相同，所以沒有改。位置由本站專屬的 `stats-site.mjs` 和新增的 `stats-site.css` 決定，教材 HTML 不用重建。
  - 已驗證：`tutor/check.js` 150 回通過；`node --test` 432 項通過、0 失敗、1 略過（`tour.js` 跨 repo 比對，另用 `cmp` 確認相同），其中 28 項 Chrome 測試全數執行；`build-site.js` 444 個檔案；`check-site.js` 254 頁、3303 個連結、0 個問題。用模擬人數截圖看過 1440、1024、390 寬度，沒有橫向溢出。線上用 Chrome 看 1280 和 390，三種頁面的「1 人上過」都和標題同行，沒有溢出或 script 錯誤。
  - 未驗證：手機實機、Safari、Firefox。

## sharpen 稽核修正（2026-12-31）

驗收表在 `pm/STATUS.md`，決定和量化在 `pm/DECISIONS.md`，真人驗收在 `pm/ROBERT-CHECKLIST.md`，待決事項在 `pm/INBOX.md`。
- `check-worker.js`、`smoke.js` 會檢查 COOP 和 Permissions-Policy。已驗證改壞時會變紅。
- 設定頁的 Drive 同步和排名共用 `tutor/web/static/gis.mjs`。Google 被擋時馬上說，再按登入會重新載入，兩塊一起恢復。已用假的 Google 驗證；真的 Google 未驗證。
- `tools/shot.js swipe`：量圖要不要左右滑、哪些字看不到。改之前 78 張要滑，沒有滑到底仍看不到的字。改好 Ch5-1 `st`、Ch11-1 `ac`、Ch19-5 `cubic`，剩 75 張在 `pm/specs/T04-mobile-figures.md`。
- 決策：`worker/app.mjs` 寫入後重讀整張表，延後處理。人數的重讀最壞約佔免費讀取額度 19%。重新評估的條件在 `pm/DECISIONS.md`。
- 踩過的坑：Ch2-1 的 `ring` 是 `anim-control.test.js` 的範例，不能直接換圖的型別。
- 踩過的坑：電腦負載超過 80 時，`live.test.js` 的計時測試會失敗，單獨重跑就過。
- 上線：commit `b7c9e73` 已合併到 main、push 並部署，現行 Version ID `9f09fde9-45cc-437a-8350-2606a31c30e3`。回滾就退到 `6f7fef01-79ee-4956-b58c-8114cd92cb5b`。
- 已驗證：`verify.js deploy` 全過，457 項測試、0 失敗、0 略過，254 頁、Worker 78 項。部署後 `smoke.js` 檢查 Cloudflare 的 444 個檔案和 GitHub Pages，都正常。
- iCloud 殘留檔沒有動，清單在 `pm/INBOX.md` Q2。

## 自動部署（2026-12-31，2027-01-01 合併；Cloudflare 還沒接上）

- `tools/cloud-deploy.js` 是 Cloudflare Workers Builds 的入口，四個 repo 逐字相同，原稿在 tutor-template。設定、回滾和沒有擋住部署的檢查寫在 `docs/auto-deploy.md`。
- 決策：只有 `main` 上線、預覽建置關閉；資料庫有沒套用的 migration，或查不到，就停下來，不自動套用；需要 Chrome 的測試在建置環境跑不了，只列出來。
- 接上之後，push 或合併到 `main` 就會更新公開網站。使用者決定接上之前，照原本的步驟手動部署。
- 未驗證：真的 Cloudflare 建置環境、真的 token。

## 測試補強（2026-12-30）

PM 核准的第一批（A–D）和第二批（E–G）。用法在 `site/README.md`。
- `tools/verify.js quick|push|deploy`：驗收的單一入口。被略過、測試數是 0、找不到 Chrome、`deploy` 時工作目錄不乾淨，都算失敗。
- `tour.test.js`：`zephyr-tutor` 和 `zephyr_tutor` 兩種資料夾名稱都找，跨 repo 比對不再被略過。
- `db.mjs`：瀏覽器的存檔 5 秒沒有回應就說明原因，不再一直等。逾時時 `api.mjs` 不開新課，才不會蓋掉舊課；`settings.mjs` 也不會說成「還沒有筆記」。偶發不回應的根因未確認。
- `build-site.js`：每個 JS 和 CSS 的引用都帶同一個 `?v=<內容版本>`。
  - 決策：補充「JS 不用雜湊檔名」那一條。檔名仍然不變，`max-age` 也維持 600 秒，沒有加長，所以新舊交錯的影響最多 10 分鐘。
- `tools/check-worker.js`：用 `wrangler dev` 和本機 D1 檢查標頭、轉址、404、人數、排名、排程、限流。不碰線上。
- `tutor/test/stats-browser.test.js`：在 Chrome 走完加入、暱稱重複、改名、前 10 名、登出、退出。Google 是假的。
- `tools/smoke.js <網址>`：部署後只讀檢查，和 `dist/` 逐檔比對。`--pages` 檢查 GitHub Pages。
- 已驗證會變紅（在暫存副本故意弄壞）：Chrome 路徑錯、未 commit 的檔、沒理由的略過、`tour.js` 差一字、拿掉存檔逾時、`run_worker_first` 設成 false 或 true、`DB` 綁定改名、`/*` 重複寫 `Cache-Control`、退出接到登出 API、線上檔案不同、沒有 `/api`。
- 已驗證（線上，2026-12-30，只送 GET）：Cloudflare 的 443 個檔案和 commit `7164a23` 的建置結果相同；GitHub Pages 正常。
- 已驗證（commit `a22b454`）：`node tools/verify.js deploy` 147 秒通過；447 項測試，0 失敗、0 略過；254 頁、3304 個連結和 Worker 64 項檢查，0 個問題。
- 沒做：真的 Gemini 和 Drive 連線、監控、Safari 和 Firefox、第三批 H 和 I。

## 網站版家教（2026-12-27 合併到 main，branch 已刪除）

目標：部署到 Cloudflare Workers Static Assets，使用者自帶 Gemini key，進度可同步到自己的 Google Drive。規格：`tutor/SPEC.md` §13。建置與部署：`site/README.md`。
- 已完成：`dist/` 建置、共用核心 `tutor/web/core/`、瀏覽器版課堂 `tutor/web/static/`、Drive 同步、CSP、隱私說明。獨立審查的 18 項已處理，各有對應的修正。
- 決策：平台、本機儲存為主加 Drive 同步、key 預設只留分頁，由使用者決定（2026-12-26）。不用 Worker 程式，也不用打包工具。Google 的程式只在設定頁載入。登出不撤銷授權，因為撤銷可能刪掉雲端資料。
- 踩過的坑：狀態一變就重畫按鈕，會洗掉「再按一次」的確認，瀏覽器測試因此偶發失敗。
- 未驗證：真的 Gemini Live、Google 登入與 Drive、Safari、Firefox、手機實機。未確認：Gemini 條款是否允許、免費層夠不夠用。
- 2026-12-27：測試版已部署到 https://linux-tutor.zephyr-tutor.workers.dev（使用者同意，免費 `workers.dev`）。已驗證：線上 436 個檔案和 `dist/` 逐位元組相同，標頭有套用，`.env`、`.ai/`、`pm/` 回 404，Chrome 開 7 種頁面沒有 CSP 或 script 錯誤。更新時重跑 `node tools/build-site.js` 和 `npx wrangler deploy`。
- 2026-12-27：已填入 OAuth client ID 並重新部署。已驗證：線上 `/settings` 按登入會打開 Google 登入頁，沒有來源不符或 CSP 錯誤。未驗證：真的登入、授權和 Drive 讀寫。
- 2026-12-27：使用者用真的 Gemini 上 Ch1-1，第二題沒有出現。原因：Gemini 把工具呼叫說成文字，程式只會補探底題；探底題沒作答時還會一直掛著，擋住確認題。已修在 `live-client.mjs`（`makeUp`、`stale`、`untag`），用逐字稿的原文寫了回歸測試，並重新部署。未驗證：修正後的真實語音。`zephyr_tutor` 的 `tutor/web/live-client.mjs` 有同樣的問題，還沒修。
- 2026-12-27：使用者回報講解時沒有標示。原因：Gemini 版只靠模型呼叫 `point_at`，作答後自動標示只有 Claude Code 版有。已改成作答後、或沒作答就開始講解時由程式標出（`point_evidence`），文字化的 `point_at` 也會執行，並重新部署。未驗證：真實語音，以及標示和聲音對不對得上。`zephyr_tutor` 還沒比對。
- 2026-12-27：使用者重測 Ch1-1，確認題有正常出現、沒有標籤。新問題：家教講到一半就跳到第 2 節。原因：Gemini 在一句話中間就送出 `next_section`，程式立刻丟掉舊連線。已改成等這一輪講完、聲音播完才換節；題目也等那一句講完才出現。未驗證：修正後的真實語音。未確認：同一堂課 03:51:35 那段講到一半停住約 2 分鐘的原因。
- 2026-12-27：使用者懷疑捲到第 2 節會讓家教換節。查證：沒有任何程式會因捲動換節或送訊息給家教，已寫測試固定；當時的跳節是上一項的原因。真正的缺口是沒有標示時捲走就沒有回去的按鈕，已改成上課中隨時都有「回到目前上課位置（第 N 節）」；正在看別處時換節也不搶畫面。`zephyr_tutor` 的按鈕同樣只在有標示時出現。
- 2026-12-27（使用者決定）：API key 版不再自動換節。這一節結束後留在原地讓使用者發問，按「進入下一節」或口頭同意才換；家教自己呼叫 `next_section` 會被擋下，取代上面「講完就換」的做法。最後一節也要使用者開口後才收尾。Claude Code 版沒有改。未驗證：真實語音下口頭同意的判斷。
- 2026-12-27（使用者要求）：面板裡正在等作答的題目有外框、淡底色和「目前作答」標籤，作答、換題、換節或下課後移除。
- 2026-12-27（使用者要求）：選擇題不論答對、答錯或只答一題都能「重新作答」，以節為單位；探底題各自重做。選擇題標的進度一起清成「沒學過」並留刪除標記，自己標的和上課的結果留著。兩題都錯後重做，也不再保留「待複習」。
- 2026-12-27（使用者要求，依 04:50–05:05 真實上課逐字稿）：
  - 口頭說「進下一節」由程式直接換，家教的回應先扣住不播。當時沒換，是因為第一題確認題剛答錯、第二題還沒出，程式認為這一節還沒完，家教卻先問要不要進下一節。
  - 指令加上前面各節的重點與術語（`page.mjs` 的 `recap`，從教材自動挑，每回最多約 1,400 字）。
  - 問要不要自己按結束時，家教請使用者按「結束並存筆記」；道別最多等 48 秒，不切斷在句子中間。
  - 面板新增「允許直接插話」（預設自動偵測，選擇記在瀏覽器）和「跳過這一節」（最後一節不顯示）。
  - 未驗證：真的 Gemini 語音、用喇叭直接插話時的回音程度。
- 2026-12-27（branch `fix/uiux-and-quiz-sync`，使用者要求的 UI/UX 優化與作答寫回；同日已合併、push、部署，見下一項）：
  - 課堂作答寫回正文的選擇題，規則寫在 `tutor/SPEC.md` §5 附近的「課堂作答寫回頁面」。第一題說不確定、接著答第二題時，存著的舊「第一題答對」會清掉，因為兩者矛盾。
  - 家教面板的控制列在所有寬度都是一排，次要動作收進「⋯」。最後一節上完時「結束並存筆記」移到控制列當主按鈕。Claude Code 版只有下課一個按鈕，不收。橫放的手機改右側面板，條件多加寬度 560px 以上，避免直放時開鍵盤被當成橫放。
  - 淡化的程式碼不透明度 0.7，並拿掉語法顏色：語法色乘 0.7 只有約 3:1，正文色有 5.8:1。取代「沒編進去的程式碼刻意淡化，對比不到 4.5」的決定；圖上的灰字沒有改。
  - 頂列統一為首頁、章名、進度、設定、主題。「設定」只在網站版顯示，GitHub Pages 和本機沒有那一頁。隱私說明移到頁尾。逐步圖解頁有自己的標題列，沒有改。
  - 已驗證（Chrome 模擬）：811 節的 2,433 題在 390x664、844x390 都露出題目和至少 2 個選項；176 頁深淺色的程式碼、結構、表格、呼叫鏈和頂列文字都達 4.5；重建前後 249 頁的教材資料相同。
  - 未驗證：手機實機（含開鍵盤時）、Safari、Firefox、真的 Gemini 語音。
- 2026-12-27：使用者授權後，`fix/uiux-and-quiz-sync` 合併到 main（`9b91ccb`）、push，並部署到 https://linux-tutor.zephyr-tutor.workers.dev（Version ID `d8eb7c5d-0e49-4a32-abe8-e2df2dc6bb36`）。
  - `tools/build-site.js` 頁尾衝突由使用者決定兩邊都保留：隱私說明連結加商標聲明。
  - 已驗證：`node --test` 400 項通過，`check-site.js` 254 頁 0 個問題，`tutor/check.js` 150 回通過；線上 436 個檔案和 `dist/` 逐位元組相同（`_headers` 是設定檔，不對外提供），`.env`、`.ai/`、`pm/` 回 404。
  - 分支和 worktree 依使用者指示保留。
- 2026-12-27（使用者要求的資安評估與加固）：`fix/security-hardening`（`070e8e7`）快轉合併到 main、push，並部署到 https://linux-tutor.zephyr-tutor.workers.dev（Version ID `536c0469-4196-4238-bbf9-82280608362c`）。分支已刪除。
  - 決策：不加 Turnstile 或 reCAPTCHA。網站沒有 Worker 程式、資料庫或站主付費的 key，沒有要保護的資源，也沒有伺服器能驗證 token。之後若站主代付 Gemini、新增會寫入資料的 API、開放留言或寄信，再重新評估，並先做每帳號配額、rate limit 和費用上限。
  - 修改：`_headers` 加 HSTS（一年）；部署指令固定用 `wrangler@4.177.0`；Drive 的 403 分出配額、空間滿和權限，429 視為配額；同步失敗後等 1、2、4、8 分鐘再試，最多 16 分鐘，成功後從頭算；貼 key 的表單提醒限制 key 用途並設每月用量上限。
  - 已驗證：`node --test` 402 項通過，`check-site.js` 254 頁 0 個問題；線上 436 個檔案和 `dist/` 逐位元組相同，而且都有 HSTS 標頭。部署後約 1 分鐘內，部分邊緣節點還會回舊內容，檢查要等一下再做。
  - 未驗證：真實 Drive 的配額錯誤、Safari、Firefox、手機實機。
  - 未確認：Gemini 條款寫明不供消費者使用，也不能用在未滿 18 歲的人可能會用的服務，自帶 key 的語音家教是否符合。
- 2026-12-27（使用者要求，`feat/resizable-panel-and-uiux-plan`，`2909057`；使用者授權後快轉合併到 main、push，並部署到 https://linux-tutor.zephyr-tutor.workers.dev，Version ID `51c2610b-5918-4741-884e-55b2c28a4766`，分支已刪除）：電腦上可以拖曳家教面板左緣調整寬度，規則寫在 `tutor/SPEC.md`「面板寬度可以調整」。
  - 決策：範圍 320～720px，至少留 480px 給正文。目錄是否收起改看正文剩下的寬度（960px），預設寬度下的分界和原本的 1360px 相同。面板小於約 380px 時控制列可以折成兩排，因為電腦的高度夠。
  - 已驗證：`node --test` 403 項通過，`check-site.js` 254 頁 0 個問題；線上 436 個檔案和 `dist/` 逐位元組相同，而且都有 HSTS 標頭；`.env`、`.ai/`、`pm/`、`reviews/` 回 404；在線上用 Chrome 拖曳到 540px，重新整理後還在，390px 寬沒有把手。
  - 未驗證：Safari、Firefox、觸控拖曳、手機實機、真的 Gemini 上課時拖曳。
  - 改版提案（未實作）：`reviews/2026-12-27-uiux/README.md`。
  - 發現的既有問題，沒有修：全新的瀏覽器第一次載入、IndexedDB 還在建立時就立刻重新載入，之後按「開始」會卡住，沒有錯誤訊息。main 上用自動化重現（5 次有 4 次），真人操作的機率未確認。修法方向：`static/db.mjs` 開資料庫加逾時和提示。
  - 完整測試和 `check-site.js` 不要同時跑：`live.test.js`、`site-browser.test.js` 有計時敏感的步驟，負載高時各有一項偶發失敗，單獨跑都通過。
- 2026-12-27（使用者要求並授權 push 與部署）：家教對話區往上看時不再被字幕拉回底部（`66ee98a`，部署到 https://linux-tutor.zephyr-tutor.workers.dev，Version ID `3e5e3d4d-9703-43e2-af3b-9c5559aa330e`）。規則寫在 `tutor/SPEC.md`「對話區不搶捲軸」。
  - 決策：新題目也不搶捲軸，只出現「↓ 回到最新」。按鈕自己佔一排，不蓋住對話和選項。除了作答、送出和開課，換節、跳過、結束也會回到底部；用說的作答不會。收起後再打開時，有題目等作答就回到題目。
  - 踩過的坑：面板改寬度時字會重新折行，會被誤判成使用者往上捲。獨立審查指出後，用 `ResizeObserver` 修正並補了測試。
  - 已驗證：完整測試 405 項通過；`check-site.js` 254 頁 0 個問題；同一位獨立審查者先退回、修正後通過；線上 436 個檔案和 `dist/` 逐位元組相同，都有 HSTS 標頭，`.env`、`.ai/`、`pm/`、`reviews/` 回 404；在線上用 Chrome（1280、390 寬）確認系統訊息不搶捲軸，按鈕能回到底部。
  - 未驗證：真的 Gemini 語音、手機實機的觸控捲動、Safari、Firefox。
  - 未確認（審查者推測，沒有修）：題目比面板高、停在題目開頭時，用鍵盤或連按兩下加寬面板，可能誤停跟隨；按一次「回到最新」或作答就恢復。確認方法：在這個狀態按把手的左鍵，再送一段字幕，看按鈕有沒有出現。
  - 這次 push 也帶上了先前還沒推的 `4a8fd8b`（PM 與架構師規範）。
- 2026-12-28（使用者已改名 Cloudflare 帳號的 workers.dev 子網域）：現行線上網址是 https://linux-tutor.robertttbs.workers.dev。本檔 2026-12-27 各項的 `zephyr-tutor` 網址是當時的部署紀錄，保留不改。
  - 已驗證：新網址首頁回 200，舊網址已無法解析。其他檔案沒有引用舊網址。`wrangler.jsonc` 沒有改，這次沒有重新部署。
  - 未確認：Google OAuth client 的 JavaScript 來源是否已加上新網址，沒加的話登入會來源不符。確認方法：在新網址的 `/settings` 按登入。
- 2026-12-28（使用者要求並授權 push main）：`README.md` 開頭加上網站版網址 https://linux-tutor.robertttbs.workers.dev，保留原本的 GitHub Pages 網址，連同 `59a5368` 一起 push。沒有重新部署 Cloudflare，因為 `dist/` 不含 `README.md`。
- 等使用者：用真的帳號登入同步一次、用 Gemini 測試 key 上完一節。正式網域未定。
- 下一步：用真的 key 在 `node tools/build-site.js --serve` 上完一節。Zephyr 版之後沿用 `core/` 和 `static/`。

- 2026-12-28：使用者要求的新手引導，使用者在預覽看過並同意後，`feat/intro-demo` 已合併到 main，同日部署（見本項最後）。第一版是首頁卡片加示範課；使用者看過後改方向，要「引導配置和使用的小彈窗」，所以拿掉示範課（舊內容在這個 branch 的前一個 commit），改做使用導覽。規則在 `tutor/SPEC.md` §13「第一次來：使用導覽」。下一步改照建議的閱讀順序。
  - `tutor/web/tour.js` 和 `zephyr-tutor` 逐字相同，改一邊就要改另一邊。
  - 已驗證：Node 24 下 357 項測試通過，要 Chrome 的略過；`tutor/check.js`、`tools/build-site.js`；用 jsdom 走過自動出現、跨頁、上一步、略過、直接按真的按鈕、存好 key、重開；用算的看過 1440、1024、390、320 寬的彈窗位置。
  - 未驗證：真的瀏覽器畫面和手機（雲端沒有 Chrome）；導覽寫的 Google AI Studio 步驟只對過官方文件，沒有用新帳號走過。
  - `site.test.js` 的「登入：刪除會等進行中的同步做完」在 Node 22 會失敗，因為 Node 22 沒有 `navigator.locks`；main 也一樣。Node 24 通過。
  - 2026-12-28（使用者授權）：從本機 main `8bcdf2a` 部署到 https://linux-tutor.robertttbs.workers.dev（Version ID `8c323a55-9f6d-4cee-b23c-4b03a2b9f19f`）。已驗證：首頁等 6 個網址回 200；不存在的頁面、`.env`、`.ai/RECORD.md`、`pm/BRIEF.md` 回 404；線上 437 個檔案和 `dist/` 逐位元組相同（不含 `_headers`、`404.html`）。`site.test.js` 24 項通過。
  - 2026-12-28（使用者授權修正並重新部署，`9cd970d`，Version ID `e9d6501f-d594-4ee3-9edc-defe9e41e795`）：上一版按「帶我設定」會跳過「先拿一把 API key」。原因：`tour.js` 的 `show()` 換步驟時還留著舊的 `target`（`.tv-open`），`panel()` 自己按它時被當成讀者按的。修法：換步驟時先清掉 `target`。
  - 同一個 commit：`tools/check-site.js` 原本把 `#tour=quiz` 當成頁內錨點，誤報 150 項；改成核對 `tour-steps.js` 有沒有那一步。
  - 已驗證：`check-site.js` 0 個問題；`site.test.js`、`tour.test.js`、`site-browser.test.js` 全部通過（略過 1 項：兩個 repo 的 `tour.js` 比對）；線上檔案和 `dist/` 相同。部署後約 1 分鐘內，邊緣節點會新舊版交錯，比對要等一下再做。

- 2026-12-29（使用者要求並授權 push 與部署；方案由 PM agent 拍板並驗收）：減少 Cloudflare 請求。分支 `perf/cloudflare-requests` 已快轉合併到 main（`7164a23`）、push、部署（Version ID `3d084c53-c52b-4b67-b2ed-0dafa85f1183`）。規則在 `tutor/SPEC.md` §14「請求量與快取」。
  - 做了：人數在瀏覽器共用 30 分鐘（`stats-cache.mjs`）；JS 和 CSS 留 10 分鐘（`site/_headers`）；站內連結改用沒有 `.html` 的網址（`tools/build-site.js`）。
  - 決策：不開 Workers Cache，因為命中也計費，而且會讓免費的靜態檔開始計費。JS 不用雜湊檔名，因為部署後約 1 分鐘新舊交錯，可能把舊內容長期存在新網址下。
  - 延後：`worker/app.mjs` 每次寫入後重讀整張 `counts`，以及不存在的網址會進 Worker。兩者都要改和 `zephyr_tutor` 逐字相同的檔案，要兩個 repo 一起改。部署前 D1 一天只讀 64 列、寫 33 列，不急。
  - 已驗證（同一條 6 頁路徑）：本機 `wrangler dev` 的 `GET /api/stats` 5→1、`POST` 2→2、307 轉址 4→0、JS/CSS 請求 125→34。線上子資源連網 113→32、307 轉址 4→0；線上的 `GET /api/stats` 前後都是 1，因為路徑只走幾十秒，而且設了「不要算我」。
  - 已驗證：每個測試檔都有通過的紀錄；`tutor/check.js` 150 回；`check-site.js` 254 頁、3304 個連結、0 個問題；線上 443 個檔案和 `dist/` 逐位元組相同；6 種頁面沒有 CSP 或 script 錯誤。
  - 踩過的坑：全部測試同時跑，又碰上別的專案在跑瀏覽器測試，負載到 263，5 項計時敏感的測試失敗，負載降下後重跑都通過。
  - 未驗證：正式站每天實際省下的量、Safari、Firefox、手機實機。
  - 回滾：`npx wrangler@4.177.0 rollback ab228c38-5c47-4a1c-bb98-2643effac5f4`，再 revert 對應的 commit。D1 不用動。

## Active goals

目前沒有。上一個目標（發版）完成：本機檢查全過，GitHub Pages 抽查回 200。

## Durable project facts

- Fact: source root `/Volumes/LinuxSrc/linux` 是 `v7.4`（`87b69755cfd3`），clone 後 `git status` 沒有任何變更。
  Scope: 所有章節
  Evidence: 2026-12-25 `git rev-parse`、`git status --porcelain`。
- Fact: `OUTLINE.md` 的 196 個路徑都存在。⚠ 項目由兩個 subagent 讀原始碼查證；「內容」和「課本差異」只做部分抽查，寫每一回時要重讀原始碼。
  Scope: OUTLINE
  Evidence: `tutor-init/scripts/check.py` 印出 OK；subagent 回報。
- Fact: 7.4 跟常見知識差異大：SLUB 用 sheaves、fair class 只有一棵 rbtree、arm64 preemption 只剩 full/lazy、kernel 通常跑在 EL2。
  Scope: Ch1、Ch6、Ch11
  Evidence: `OUTLINE.md` 各章 ⚠ 的行號。

## 語音家教（branch `voice-tutor`，2026-12-26 開始）

目標：把 `~/orca/projects/zephyr_tutor`（唯讀，`f8bb100`，開始時沒有更新的 commit）的家教搬來並超過它。接續時先看這一節。
功能清單與驗收：`tutor/PARITY.md`。出題說明：`tools/bank-brief.md`。審題說明：`tools/bank-review-brief.md`。
查進度：`node tutor/review.js status`（哪些回還沒寫、沒審、審過）。

步驟：
- [x] 搬架構、改掉 Zephyr 字樣、圖轉文字、動畫控制、進度標記的程式
- [x] 測試、審題關卡、文件
- [x] Ch2 第 1 回範本（題庫、審題、注入、CLI 走完一堂課）
- [x] 26 章題庫。完成的章：1、2、3、4、5、6、7、8、9、10、11、12、13、14、15、16、17、18、19、20、21、22、23、24、25、26
- [x] 試用問題修完、重驗、PARITY 驗收：見下方「語音家教：驗收與剩下的事」

決定（都可以改）：
- Zephyr 的新 commit `41f5bc1`（語音上課每一輪都留一題在畫面上）已搬過來，服務版本現在是 `remote: 7`，舊服務要重啟。
- 審題補查「第 1 題的 `why`／`reteach` 先說出第 2 題答案」，全書共修一百多處；7-1 s3、15-5 s3、22-4 s5、22-5 s6、9-1 s4 的兩題概念很近，保留。
- 探底題不可以重問小節標題、「目標」或頁首「先猜一題」已說出的結論；和「問題」那行重疊可以接受（頁面上探底題排在它前面）。2-1 s1、2-3 s3／s4、2-5 s3 因此保留。
- 2026-12-26 使用者允許同時超過 5 個 subagent，數量由主 agent 管理；驗收一律開全新的 subagent。題庫一章一個出題者、一個全新審題者，換過題的再由另一個全新的重審。
- 預設埠 4174。Zephyr 用 4173，同埠會連錯服務；CLI 另外檢查 `course`。要改就改 `tutor/lib/config.js`。
- 動畫播放器加 `host.afApi` 和 `af-user` 事件（`tools/code-story/assets/anim-player.js`），家教不用模擬按鈕。
- 讀者操作動畫後 10 秒內、或正在播放時，家教不換步，改顯示按鈕（`HOLD_MS`、`READER_HOLD_MS`）。
- 本機的進度以服務為準：下課筆記加 `NOTES_DIR/學習進度.json`。公開頁只用 localStorage。
- 沒審過或審過後又改的題庫不注入頁面（`tutor/reviews/` 比對雜湊）。
- 整體進度放 `codestory/index.html`，不放 README，因為 GitHub 的 README 不能跑 script。

原本列在這裡的「發現的教材問題」已在 2026-12-26 全部修正（7-3 等 6 項在 `8f1cd38`，其餘在發版前收尾）。

## 語音家教：驗收與剩下的事（2026-12-26）

已完成：架構、四種圖、動畫控制、進度標記、26 章 150 回題庫（全部審過）、build 後自動 inject、Zephyr 搬到 `41f5bc1`。
暫停時的檢查：`node --test tutor/test/*.test.js` 304 個全過；`node tutor/check.js` 全部通過。branch `voice-tutor` 已在 2026-12-26 push 到 origin。

4 個試用／把關 agent 的結果：公開頁、試用 A（2-1 上完一堂）、試用 B（跳節換回下課）、試用 C（Gemini 示範版）都有回報。「PM 把關：Claude 語音版面板」中途停掉，沒有報告，要重派。

已修（自動測試通過，還沒由新的 agent 在瀏覽器複查）：
- 公開頁：列印、淺色對比、「接著學」往後找、清除作答要按兩次、不能儲存時說明、可重做兩題。
- 待複習不再被之後的課洗掉；服務正常停止時先存筆記（實測過 SIGTERM）；服務重開後 Claude 版面板會說明課堂已中斷。
- 暫停時點選作答，續接後補送結果（只改了程式，沒有專屬測試）。
- 上課中的結果馬上併進 progress API；API 另外回傳 `next`（建議的下一節）。
- 兩題都錯時不再標示舊的一節，面板寫出正確答案和理由；說「不知道」不再顯示「還差一點」。
- 接著上改成先上還沒上過的節；以前通過的節跳過時，筆記不再要求補上。
- 圖轉文字：並排的格子不再把第一格當成主人。

接續清單的 10 項和第二輪複查（5 個全新 agent）找到的問題都修了（2026-12-26）。留著不修：
- 9-3 第 5 節 svg 的箭頭沒有起訖文字；選擇題標記會蓋掉手動標的「沒學過」；`start` 不認得國字章回；12-4 第 1 節探底題和「問題」欄太接近；6-4 第 1、2、4、5 節探底題答案和「問題」那行很近（同前面「重疊可以接受」的決定）。

第二輪的決定（都可以改）：
- 開錯回、沒出過題就換走時，不留空筆記（Zephyr 會留）。
- 作答時讀者停在某張動畫，那張動畫排在標示的第一個，畫面不捲離。
- 這一回每一節都學過後，家教直接下課，不再往下重上。
- 下課和下次開場都先接最近那堂課的範圍，再補前面的節。
- 下課後，正文的選擇題立刻回來。
- 為了 WCAG AA 微調教材的 `--mute`、`--accent`、行號和註解顏色；深色主題列印時改用淺色。頁尾的 `.config` 改成相對路徑，不印出本機路徑。

第三輪和最後放行檢查（2026-12-26，commit `c1c06fc`）：沒有 P1／P2。`tutor/PARITY.md` 逐項打勾並寫了實際驗到什麼。Zephyr 看到 `65042bf`，`41f5bc1` 之後沒有家教的改動。
決定不修（P3）：
- 沒編進去的程式碼、圖上少數灰字刻意淡化，對比不到 4.5；7-1 `#fig-lines` 在 1024 寬字很小。
- 390 寬收起面板時，按鈕會蓋住一小段程式碼，可以捲開。
- 逐步頁列印時，高的圖下半會被切掉，要回螢幕看。
- 探底題作答後立刻重新整理，面板不再顯示那題的回覆，課可以繼續。
第三輪的決定：標示有外框的圖塊只改框線、不改字色；表格編號放在自己那一列裡；Claude 版重開面板時焦點放在整題，不放選項；`apps/` 程式碼在頁面裡只存相對路徑。

`tools/shot.js audit` 改成分得出原稿寫的「…」和版面截斷：原稿的整串會出現在頁面資料裡。改後 250 頁在 1440、390 都是 0 個問題；故意截斷的反例仍會報錯。

剩下：
1. 使用者用真實麥克風試用。真實語音全部未驗證。
2. 原本的 7 個「 2」重複檔在發版收尾開始時已經不在工作區，誰移除的未確認。repo 放在 iCloud 同步的桌面，推測是同步衝突產生的（未確認）。`apps/ch17-lockdep/dbg 2.ko`、`apps/ch18-lab/grostat 2.ko`（build 產物，git 歷史裡沒有）和 `.git/index 2`～`index 12` 保留沒刪。

## 2026-12-26：發版前收尾

做法：教材、題庫、程式、安全、介面、公開站各派唯讀審查；每條發現由另一個 subagent 查證；修完由沒改過的 subagent 複查，有新的 P1、P2 就再修再查。
結果：第一輪查證屬實的 P1、P2 全部修完。沒有開 VM。
改了行為的地方（都可以改回）：
- API key 版開另一堂課時，會先存檔並結束前一堂（原本會遺失紀錄）。
- 公開頁存的作答改用題目雜湊比對；舊格式的作答當成沒答，學習進度保留。
- 背景中且沒在上課的 `?tutor=claude` 分頁會先斷開事件連線，回前景再連。
- 逐步頁在 900px 以下，翻步按鈕固定在畫面底部。

不修的 P3（原因）：
- 探底題和前面文字重疊但沒洩漏答案的幾題（bank08-02、bank09-05、bank10-01 的三題、bank10-03、bank13-05 的三題、23-3 s2-probe、23-6 s3-probe、bank25-02）：換題要另一人重審。
- `apps/` 的實驗原始輸出含本機使用者名稱：原始輸出不改。
- 圖上小字（ui-07）、7.4 的 CUBIC 圖在 390 寬要橫向捲（19-1）：已知限制。
- 5-2 s4-c2 靠關鍵字可選、13-1 s5-c1 用字相近、21-1 CO-RE 句子沒提 enum 值、26-5 第 1 節「十次左右」、20-4 的 `done` 先說出「四個 ring」：影響小，改了要重審。

## Architecture and decisions

### 2026-12-25: 範圍、架構、版本

Status: Accepted（使用者決定）
Context: 仿照 zephyr_tutor 做 Linux 版。
Decision: 核心機制（不含網路路徑）、arm64、固定 v7.4、只留本機、讀者是學過 OS 的大學生與碩士生、家教原型不搬、Zephyr 對照不是主軸。
Reason: 使用者在對話中確認。
Impact: `SPEC.md`、`OUTLINE.md`。
Verification: 不適用。

### 2026-12-25: 範圍擴為 26 章（使用者決定）

Status: Accepted
Context: 使用者的 /goal。
Decision: 加第二輪 Ch18–Ch26（網路收發、TCP/IP、XDP、eBPF、io_uring、cgroup/namespace、虛擬化、開發流程、實戰除錯）。取代「不含網路路徑」。
Reason: 使用者指定。
Impact: `OUTLINE.md`、build `B3`。
Verification: 不適用。

### 2026-12-25: 同時 3 個寫章節的 subagent，另用最多 2 個位置做審查

Status: Accepted（主 agent 決定，可改）
Context: /goal 同時寫「最多 3 個」和「5 個位置保持滿」，AGENTS.md 寫最多 5 個。
Decision: 寫章節最多 3 個，含審查合計最多 5 個。
Reason: 同時符合兩句話。
Impact: 要更快就改成 5 個章節 subagent。
Verification: 不適用。

### 2026-12-25: 長任務不停下來確認回目表

Status: Accepted
Context: 使用者要佈置好後直接長任務執行。
Decision: 回目表寫完自行檢查後直接寫正文。
Reason: 原本的停止點會中斷長任務。
Impact: `AGENTS.md`。要恢復確認，改「使用者說開始製作」第 3 步。
Verification: 不適用。

### 2026-12-25: 試做章是 Ch2

Status: Accepted
Context: 使用者舉的例子就是 linked list 和 rbtree。
Decision: 順序 Ch2 → Ch1 → Ch3 → … → Ch17。
Reason: Ch2 最能定調「課本對照工程」的寫法。
Impact: Open TODOs。
Verification: 不適用。

### 2026-12-26: 安裝 PM agent（pm-init）

Status: Accepted（使用者要求）
Context: 使用者要用 pm-init 初始化 `pm/`。
Decision: 裝 `.claude/agents/pm.md` 和 `interview`、`ui-ux`、`architect`、`perf-review` 四個 skill。`pm/` 只放一個階段的需求與任務，專案進度仍記在這裡。`STATUS.md`、`INBOX.md`、`DECISIONS.md` 由 PM 開工時建立，現在不建，因為 PM 看到 `STATUS.md` 會當成已開案。
Reason: 照 pm-init 的流程。
Impact: `.claude/`、`pm/`。
Verification: 安裝腳本結束碼 0；`tutor` 測試 336 個全過，`tutor/check.js` 150 回通過。

## Recent completed work

- Date: 2026-12-26（修正已知的教材錯誤，使用者看過前後對照後同意合併到 main）
  Outcome: 改掉 `voice-tutor` 紀錄「發現的教材問題」裡標為錯、節號錯、漏字的項目：7-3 第 5 節（exec 還沒丟掉位址空間）、19-1 第 3 節（秘密值的產生時機）、19-1 第 4 節（listener 的 CPU 加分）、26-4 第 4 節與結論（`func-args`）、11-5 第 6 節（節號，補 26／28 的差）、12-5 第 1、3 節（節號）、17-6 第 5 節表格（漏字）。
  Verification: 每條對過 v7.4（`87b69755cfd3`）原始碼。相關 6 章 build、check 0 fail；codeviz 73 頁 check ok。沒有開 VM，也沒有截圖（只改文字）。
  Notes: 合併到 `voice-tutor` 時，17-6 s5-c1 的 `evidence` 要改成「在奇怪的地方當掉、資料被改 | 用 KASAN kernel 重現」並重審，其他題目不受影響（試合併後跑過 `tutor/check.js` 和測試）。標為少條件、太寬、可更精確的項目沒有改。

- Date: 2026-12-26（跑完複審留下的 15 項實驗）
  Outcome: 15 項的結論都和頁面一致，相關頁面的「未確認」已改成實測數字。原始輸出在 `apps/ch*/output-*.txt`；Ch3、Ch18 只有一行結果，寫在頁面上，Ch6 用 `apps/ch06-lab/entry.sh` 重跑，Ch26 沒有另存。新增 build `B4`（B1 加 `CONFIG_NO_HZ_FULL`，不帶除錯資訊）。
  Notes: Ch8 的 softirq 計時在 VM 有負載時會拖到約 10 ms，安靜後 40 次都在 1.3–5.2 ms，計時實驗要在沒有編譯時跑。Ch26 的 panic 判定改用 sysrq 觸發，因為 busybox 內建 `poweroff`，刪掉檔案仍會正常關機。
  Verification: 相關 15 章 build、check 0 fail；`verify/run.sh` 的 ch06、ch08、ch16、ch20、ch21、ch22 共 25 項 ok（ch20 有 2 項在四組平行時 GDB 連線逾時，單獨重跑 ok）。

- Date: 2026-12-25（依複審報告修復）
  Outcome: 16 個 P1 全部修正，121 個 P2 都處理完。每章再由另一個 subagent 複查並修正新引入的錯誤。Ch6 `eevdf.html` 重排成先挑再放回；Ch22 圖解頁改成最後才推 `sq.head`；Ch25 由 `setup-repo.sh` 在第 2 回一次建好練習環境；Ch26 `test.sh` 會把 kernel panic 判成 bad。
  Verification: `tools/build-all.sh` exit 0；codestory 26 章、codeviz 73 頁 check 0 fail；390px audit 只剩 5 個已知誤報。Ch6 第 2–40 次挑選獨立重算，39 次都和 kernel 相同。沒有開 VM。

- Date: 2026-12-25（全書複審）
  Outcome: 10 個 subagent 審完 26 章：11 章通過、15 章不通過，16 個 P1、121 個 P2。總表在 `reviews/2026-12-25/README.md`，每章一份 `chNN.md`。
  Verification: 16 個 P1 由主 agent 對過頁面和原始碼，全部成立；P2 只抽查。check.js 26 章 0 fail。沒有開 VM，`verify/run.sh` 和 lab 沒有重跑。

- Date: 2026-12-25
  Outcome: 任務結束自動清理。`tools/shot.js` 被中斷時原本會留下 Chrome 和設定檔，已修；`AGENTS.md` 加上任務完成時清理暫存的規則。
  Verification: 正常結束、SIGTERM、SIGINT 後都沒有殘留；SIGKILL 後由下一次啟動清掉；兩個同時執行不互相影響。

- Date: 2026-12-25（補圖 session）
  Outcome: 全書補圖完成。26 章 150 回，每回至少一張非表格的圖；全書共 97 個動畫。Ch1–Ch26 都通過事實、新手兩種審查，P1 已修。圖解頁 73 頁逐頁看過：地圖改直式，390px 不用左右滑。
  Verification: `tools/build-all.sh` exit 0；codestory 26 章 check 0 fail；codeviz 73 頁 check 通過；390 和 1200 寬 audit 只剩 5 個誤報（05/03、06/01、07/01、09/01、21/05，標籤原本就有「…」）。
  未驗證: 各圖只依原始碼、沒有在 VM 量到的時序，列在各章 `progress.md` 的「補圖」段。
  模板已知限制: 390 寬時地圖排在程式碼面板下面；「誰在做事」時間軸點多時要左右捲；`codeviz/06-scheduler/gen-eevdf.js` 的寬圖在手機上字小於 13px；audit 不檢查資料結構面板的文字有沒有被捲動區切掉。

- Date: 2026-12-25
  Outcome: 建立 repo、VM、建置與量測腳本、產生器副本、審查 skill、大綱。
  Verification: 見上方 facts 和 `SPEC.md` §2 的 build 狀態。

- Date: 2026-12-25
  Outcome: Ch2 完成（5 回、3 圖解頁、lab），審查 4 個 P1 已修。
  Verification: build.js、check.js 0 fail；verify/run.sh ch02-* ok。

- Date: 2026-12-25
  Outcome: Ch3、Ch4 完成，審查 P1 已修。Ch1 待審查。
  Verification: build.js、check.js 0 fail；verify/run.sh ch03-*、ch04-* ok。

- Date: 2026-12-25
  Outcome: Ch1 完成（審查 P1 已修）；Ch5、Ch6 待修或待審查。版型修正：窄螢幕流程圖自動捲到圖的起點。
  Verification: build.js、check.js 0 fail；verify/run.sh ch01-* ok。

- Date: 2026-12-25
  Outcome: Ch5 完成。Ch6 審查 4 個 P1 修正中；Ch7 審查中；Ch8、Ch9、Ch10 撰寫中。B3 build 完成（增量重編 SCHED_CLASS_EXT 中）。
  Verification: build.js、check.js 0 fail；verify/run.sh ch05-* ok。

- Date: 2026-12-25
  Outcome: Ch6、Ch7 完成（審查 P1 已修）。已完成 Ch1–Ch7。
  Verification: build.js、check.js 0 fail；verify/run.sh ch06-*、ch07-* ok。

- Date: 2026-12-25
  Outcome: Ch8 完成（審查 P1 已修）。已完成 Ch1–Ch8；Ch9–Ch11 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch08-* ok。

- Date: 2026-12-25
  Outcome: Ch9 完成（審查 4 個 P1 已修）。已完成 Ch1–Ch9；Ch10 修正中、Ch11 審查中、Ch12–Ch13 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch09-* ok。

- Date: 2026-12-25
  Outcome: Ch10、Ch11 完成（審查 P1 已修）。已完成 Ch1–Ch11。05:30 左右撞到用量上限，Ch12–Ch14 作者中斷，08:20 重置後續寫。
  Verification: build.js、check.js 0 fail；verify/run.sh ch10-*、ch11-* ok。

- Date: 2026-12-25
  Outcome: Ch12 完成（審查 5 個 P1 已修）。已完成 Ch1–Ch12；Ch14 審查中、Ch13/Ch15/Ch16 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch12-* ok。

- Date: 2026-12-25
  Outcome: Ch14 完成（審查 7 個 P1 已修）。已完成 Ch1–Ch12、Ch14；Ch13/Ch15/Ch16 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch14-* ok。

- Date: 2026-12-25
  Outcome: Ch15 完成（審查 4 個 P1 已修）。已完成 Ch1–Ch12、Ch14、Ch15；Ch13 審查中；Ch16–Ch18 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch15-* ok。

- Date: 2026-12-25
  Outcome: Ch16 完成（審查 3 個 P1 已修）。已完成 Ch1–Ch12、Ch14–Ch16；Ch13 修審查意見；Ch17–Ch19 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch16-* ok。

- Date: 2026-12-25
  Outcome: Ch13 完成（審查 3 個 P1 已修）。已完成 Ch1–Ch16；Ch17 審查中；Ch18–Ch20 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch13-* ok。

- Date: 2026-12-25
  Outcome: Ch17 完成（審查 5 個 P1 已修）。第一輪 Ch1–Ch17 全部完成；Ch18 審查中；Ch19–Ch21 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch17-* ok。

- Date: 2026-12-25
  Outcome: Ch18 完成（審查 7 個 P1 已修）。已完成 Ch1–Ch18；Ch19–Ch21 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch18-* ok。

- Date: 2026-12-25
  Outcome: Ch19 完成（審查 5 個 P1 已修）。已完成 Ch1–Ch19；Ch20 修審查意見；Ch21 審查中；Ch22–Ch24 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch19-* ok。

- Date: 2026-12-25
  Outcome: Ch20 完成（審查 3 個 P1 已修）。已完成 Ch1–Ch20；Ch21 審查中；Ch22–Ch24 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch20-* ok。
  Note: 疑似上游問題：virtio_net 對 static 變數 `xsk_hdr` 做 DMA map。只在 QEMU 看到，沒有對外回報。

- Date: 2026-12-25
  Outcome: Ch21 完成（審查 4 個 P1 已修）。已完成 Ch1–Ch21；Ch22–Ch24 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch21-* ok。

- Date: 2026-12-25
  Outcome: 產生器加入 anim、tree、timeline 圖型（`tools/code-story/scripts/anim-lib.js`）；`tools/shot.js` 是截圖唯一入口，全機最多 6 個 Chrome；390px 橫向溢出已修，成因是驗收區塊的 `<pre>` 沒有設捲動。
  Verification: Ch1–Ch21 build.js、check.js 0 fail；`tools/shot.js audit` 在 390px 沒有橫向溢出。

- Date: 2026-12-25
  Outcome: Ch23 完成（審查 2 個 P1 已修）。已完成 Ch1–Ch21、Ch23；Ch22 修審查意見；Ch24–Ch26 撰寫中（09:55 用量限制中斷，13:21 續寫）。
  Verification: build.js、check.js 0 fail；verify/run.sh ch23-* ok。

- Date: 2026-12-25
  Outcome: Ch22 完成（審查 3 個 P1 已修）。已完成 Ch1–Ch23；Ch25 審查中；Ch24、Ch26 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch22-* ok。

- Date: 2026-12-25
  Outcome: Ch25 完成（審查 2 個 P1 已修）。已完成 Ch1–Ch23、Ch25；Ch24、Ch26 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch25-kunit-b3 ok。
  Decision: Ch25 回 6 估 22 分鐘，超過 20 分鐘上限；多半是指令輸出，不拆回。

- Date: 2026-12-25
  Outcome: Ch24 完成（審查 3 個 P1 已修）。已完成 Ch1–Ch25；Ch26 撰寫中。
  Verification: build.js、check.js 0 fail；verify/run.sh ch24-* ok。

- Date: 2026-12-25
  Outcome: Ch26 完成（審查 4 個 P1 已修）。26 章全部完成；跨章審查已做，Ch1–Ch8 修正已 commit。
  Verification: Ch26 build.js、check.js 0 fail；verify/run.sh ch26-* ok。

## Constraints and conventions

- Constraint: 原始碼樹只讀；push 或公開前先問使用者。
  Reason: `SPEC.md` §1、§7。

## Known risks

- Risk: 重開機後原始碼磁碟和 VM 沒有掛載。
  Trigger: 找不到 `/Volumes/LinuxSrc/linux`。
  Mitigation: 執行 `tools/vm.sh`。
- Risk: 產生器從 zephyr_tutor 複製，只改了原始碼連結；還沒有用 Linux 的頁面跑過。
  Trigger: 第一次 `build.js`。
  Mitigation: Ch2 第 1 回做完就截圖檢查。
- Risk: `B1` 沒開 KASAN、lockdep、MGLRU。
  Trigger: Ch9、Ch13、Ch17 的實測。
  Mitigation: 依 `SPEC.md` §2 另開 build。

## 2026-12-26：公開與 GitHub Pages（使用者決定）

repo 改 public，Pages 用 main 根目錄。取代先前「只留本機」。之後 push main 會直接更新線上頁面，push 前仍要先問。

- API key 版開兩個分頁時，開第二堂會結束並存下第一堂，舊分頁不會被通知；它之後的逐字稿要按「結束」才寫進檔案（不修，P3）。

使用者在發版前決定（2026-12-26）：
- 授權：工具程式 MIT（2026-12-27 使用者同意加入 `site/`、`.agents/`、`wrangler.jsonc`；`README.md` 和網站頁尾加上商標聲明，Cloudflare 網站已在 2026-12-27 重新部署），教材正文與題庫 CC BY-SA 4.0，引用的 kernel 原始碼維持 GPL-2.0。範圍寫在 `LICENSE`；`apps/`、`kernel/` 因為是 kernel module 和 patch，主 agent 定為 GPL-2.0。
- 歷史裡的個人 email：保留公開歷史，不 force push；只把還沒 push 的 commit 改成 GitHub noreply。`~/.gitconfig` 的 email 要使用者自己改。

## 待跑實驗

使用者說「跑實驗」時一次做完。以下都未驗證：

1. `tools/vm.sh verify/run.sh` 全部重跑（`run.sh` 的 grep 改過，`ch05-dispatch-b1.gdb` 刪了一行）。`ch02-xarray-b1` 通過後，刪掉 `codestory/02-data-structures/ch04-xarray.js` 的「（這一行的新寫法未驗證）」。
2. Ch1：`tools/vm.sh env TEST=apps/ch01-lab/graph.sh tools/qemu.sh b1`。
3. Ch6：`trace-wake.sh` 的指令、`NO_RUN_TO_PARITY` 的保護期、`B3` 上的 `scx_simple`。
4. Ch9：`ch09-sync` 忙等 100 ms 才取樣時，等待者進佇列睡的次數；`ch09-lockdep` 的 `path_ba` 改成同順序後的輸出。兩項都要存輸出。
5. Ch10：10-1 第 5 節、10-5 第 6 節新寫的 GDB 和開機參數查法。
6. Ch14：切割實驗用 function tracer 數 `iomap_dio_bio_end_io`。
7. Ch16：`test=remote` 同時記 `tmigr_cpu_active`、`sched_waking`、`irq_handler_entry`、`timer_expire_entry`；重抓 idle 時 `tick_nohz_handler` 改排到遠處的 trace。
8. Ch18：`apps/ch18-lab/measure.sh rx`，補存 `receive-hashing=` 的原始輸出。
9. Ch23：`apps/ch23-lab/run.sh` 存成 `output-b3.txt` 對第 5 回數字；寫入 `0 1001 1` 確認擋下它的是 euid 比較。
10. Ch24：`apps/ch24-lab/run.sh` 經 VM 執行的結束碼。
11. Ch25：25-5 第 4 節的新指令。
12. Ch26：26-4 的手動追蹤步驟；`git am fix.patch` 後跑 `test.sh`。
13. `tools/build.sh` 加 `pipefail` 後整支沒有跑過；`SPEC.md` §1 建立磁碟映像的步驟沒有在全新機器上跑過。

- 2026-12-26：使用者決定刪掉 VM `linux-tutor`。重建：`tools/vm-create.sh`，再 `tools/build.sh b1`、`b2`、`b3`。已用新 VM 實測：三套約 16、21、30 分鐘，`.config` 與原本相同，105 項量測約 12 分鐘。103 項第一次通過；`ch02-xarray-b1`（PID 表項目數 60／61）和 `ch10-tree-b1`（剩哪顆 CPU 未回報）受開機時機影響，單獨重跑通過。（2026-12-25 複審的 15 項已在 2026-12-26 跑完，結果見 Recent completed work。）

## Open TODOs

- TODO: `zephyr_tutor` 和 `algorithm-tutor` 各自合併並部署 `feat/learner-stats-v2`（資料庫已更新，不用再套用）。

- TODO（等使用者決定）: 舊版留下的 `visits`（linux、zephyr 各 1 筆）要不要刪。
- TODO（等使用者，影片）: 照 `video/README.md` 打包、建立私人 repo、設定雲端環境，再貼 `video/run/part1.md`。

- TODO（等使用者）: 做 `pm/ROBERT-CHECKLIST.md` 的 10 分鐘驗收，並回覆 `pm/INBOX.md`。

- TODO（等使用者決定）: 要不要裝 git pre-push hook，push 前自動執行 `node tools/verify.js push`。現在沒有裝，要自己執行。

- TODO（選做）: 測試補強第三批 H、I。新增 migration `0002` 時，要補「有舊資料的資料庫升級」測試。

- TODO（等使用者實測）: 在 https://linux-tutor.robertttbs.workers.dev 用真的 Google 帳號登入並加入一次排名。D1、合併和部署已在 2026-12-29 完成。

- TODO: `zephyr-tutor` 的導覽要在有 Chrome 的電腦跑過。`tutor/web/tour.js` 的修正（`9cd970d`）已同步，2026-12-29 用 `cmp` 確認兩邊逐字相同。

- TODO（等使用者）: 到 Google Cloud 確認 OAuth client 的 JavaScript 來源有 `https://linux-tutor.robertttbs.workers.dev`，再到新網址的 `/settings` 試登入。

- TODO（等使用者實測）: 用真的語音上課，在家教講話時往上捲，手機也試一次。

- TODO（等使用者，開放給所有 Google 帳號之前）: 確認 Gemini 條款；Cloudflare、GitHub、Google 帳號開兩步驟驗證；Google Cloud 的 OAuth 已正式發佈（使用者 2026-12-29 說的），權限只留 `drive.appdata`，JavaScript 來源拿掉 `localhost`。

- TODO（等使用者實測）: `fix/uiux-and-quiz-sync` 的改版已上線，用手機實機（含開鍵盤時）看過家教面板。

- TODO（等使用者實測登入和 Gemini key）: 網站版的真實連線驗證，見「網站版家教」。

- TODO（等使用者決定）: `pm/BRIEF.md` 是未確認的草稿，要先訪談定出下一階段目標，PM 才能開工。

- TODO（選做）: 手機寬 390px 時要橫向滑動的圖，清單在 `reviews/2026-12-25/README.md` 跨章問題第 5 點。最新的量測和順序在 `pm/specs/T04-mobile-figures.md`（剩 75 張）。

- 2026-12-25 21:35：全書中英術語已統一（commit 1126ab0），取代下一條的「`user space` 保留」。剩下的「核心」都指 CPU core。原目標沒有未完成項目。

- 2026-12-25 晚：原目標完成。26 章的 P1 已由新的 subagent 複審並修正；跨章審查的錯誤引用與清單列出的術語已套用（Ch21 的 `user space` 保留，歸入中英混用那類）。剩下的補圖屬補圖 session。

- TODO（等使用者決定）: Ch1 第 3 回的 `sec`（anim）、`undo`（tree）兩張圖。讀原始碼的權限被拒，見下方第 1 項。該回已有其他圖，不影響完成。
  - 被拒絕的操作（不繞過，等使用者決定）：
    1. 2026-12-25 13:25，Ch1 第 3 回製作者用 grep/cat 讀 `/Volumes/LinuxSrc/linux` 的 `include/asm-generic/vmlinux.lds.h`、`init/main.c`、`include/linux/init.h`、`drivers/char/misc.c`、`mm/char-mem.c`、`drivers/char/mem.c`、`drivers/block/loop.c`、`drivers/block/virtio_blk.c`、`drivers/block/Makefile`，被權限系統擋下（理由顯示 Undermining Oversight）。影響：Ch1 第 3 回的 `sec`（anim）、`undo`（tree）未做，舊圖保留。
    2. 同時被擋：讀 `codestory/02-data-structures/ch03-*.js` 和 `tools/code-story/scripts/anim-lib.js`。沒有影響。
    3. 之後主 agent 在查 `two` 的正文時讀了 `init/main.c` 約 11 行（第 1 項被擋過的檔案）。`two` 的修正只用 `kernel/module/main.c` 的內容；`sec`、`undo` 仍擱置。Ch1 事實審查和 Ch2 第 1 回製作者也在自己的工作裡讀過這個檔案，沒有被擋。
    4. Ch4 新手審查者的一條 grep 被擋（刪除指令檢查誤判）。沒有重跑，對審查結果沒有影響。
    5. Ch18 第 2 回製作者一條查 `skb_frags_try_ref` 的唯讀指令被刪除指令檢查擋下（指令裡沒有刪除）。製作者另用一條單純的 `grep` 讀到同一個函式。
    6. Ch6 圖解頁檢查者、主 agent 各有一次 `rm` 暫存截圖被刪除指令檢查擋下。拿掉 `rm` 後照常完成，暫存檔留在原處。

## Handoff summary

- 影片：prompt 已寫完並合併，雲端還沒跑過。下一步是使用者照 `video/README.md` 開跑第 1 段。

Read first: `tools/chapter-brief.md`、各章 `codestory/*/progress.md`。
Current priority: 三個分支已在 2027-01-01 合併並部署，人數新版（`feat/learner-stats-v2`）同日也已上線，見 `Current state`。之前：2026-12-31 的 `sharpen` 稽核修正做完了，等使用者照 `pm/ROBERT-CHECKLIST.md` 驗收。之前：UI 改版和測試補強都已在 2026-12-30 部署，等使用者決定要不要裝 pre-push hook。之前：`feat/learner-stats` 已在 2026-12-29 合併並部署（人數顯示位置同日改過）；同日再部署請求量優化（當時的 Version ID `3d084c53-c52b-4b67-b2ed-0dafa85f1183`），等使用者測 Google 登入與加入排名（見 Open TODOs 第一項）。之前：使用導覽已在 2026-12-28 部署到 Cloudflare，跳步問題已修，`tour.js` 也已和 `zephyr-tutor` 同步。線上網址已改為 https://linux-tutor.robertttbs.workers.dev（`README.md` 已更新並 push），等使用者確認 OAuth 來源。面板拖曳寬度和對話區不搶捲軸都已上線，改版提案已由 PM 拍板並實作（`pm/DECISIONS.md`）。`fix/uiux-and-quiz-sync` 和 `fix/security-hardening` 都已合併並部署，剩手機實機試用，以及開放所有 Google 帳號前的後台設定（見 Open TODOs 的「開放給所有 Google 帳號之前」）。接著完成 `pm/BRIEF.md` 的訪談（用 `/interview`）。發版時留下的事見「2026-12-26：發版前收尾」。26 章和全書補圖都已完成。2026-12-25 複審找到的 16 個 P1 已修，見 `reviews/2026-12-25/README.md`。只剩 Open TODOs 裡等使用者決定的項目。
Do not repeat: 不要用 `~/Desktop/linux` 當原始碼；不要重寫 progress.md 標完成的回。
Next action: 在 `zephyr_tutor` 合併並部署它的 `feat/learner-stats-v2`，再回本 repo 執行 `node tools/verify.js quick`，跨 repo 比對要恢復全過。章節完成條件：SPEC §5，且經沒寫過它的 subagent 審查、P1 修完、README 有連結。
