# 網站版：建置與部署

規格看 [tutor/SPEC.md](../tutor/SPEC.md) §13。需要 Node 22.12 以上，不用安裝套件。

## 建置和檢查

```bash
node tools/build-site.js           # 產生 dist/，並檢查有沒有不該發佈的東西
node tools/check-site.js           # 用 Chrome 打開每一頁（約 20 秒）
node tools/build-site.js --serve   # 預覽：http://localhost:4180/
```

平常用這一支就好，它會跑完該跑的檢查。有測試被略過、或一項都沒跑到，也算失敗：

```bash
node tools/verify.js quick     # 改程式時、commit 前：不開瀏覽器
node tools/verify.js push      # push main 前：全部測試、重建 dist/、打開每一頁
node tools/verify.js deploy    # 部署前：再加上工作目錄要乾淨，並用 wrangler dev 檢查 Worker
```

預覽時貼上真的 key，就會真的連到 Google 並計費。

## 視覺風格

網站版用「路線圖」風格。`tools/build-site.js` 的 `SKIN` 決定用哪一個，設成 `''` 就回到原本的樣子。

- 顏色：改 `site/skins/metro/palette.json`，再執行 `node tools/skin-tokens.js`。
- 首頁的路線圖：改 `tools/home-map.py`，再執行 `python3 tools/home-map.py`。
- 其他樣式：直接改 `site/skins/metro/skin.css`。

## 部署前要準備

1. **Cloudflare 帳號和網域**。網域的 DNS 要由 Cloudflare 管理。
2. **Gemini 測試 key**。只貼在網頁的表單，不要寫進檔案。
3. **Google OAuth client ID**（要開放同步才需要）：
   - 在 Google Cloud 建立專案，啟用 Google Drive API。
   - 建立「網頁應用程式」類型的 client。JavaScript 來源填正式網址；要在本機試就加上 `http://localhost:4180`。不需要重新導向 URI，也不需要 client secret。
   - 權限只加 `https://www.googleapis.com/auth/drive.appdata`。
   - 同意畫面的隱私權政策填 `https://<網域>/privacy`。
   - 測試狀態最多 100 位測試者，授權 7 天過期。
   - 把 client ID 填進 `tutor/web/static/site-config.mjs`。它會公開，不是機密。

## 人數和排名的資料庫（只做一次）

兩個網站共用一個資料庫。沒建好之前，`wrangler deploy` 會失敗，不會弄壞線上的版本。

```bash
npx wrangler@4.177.0 login
npx wrangler@4.177.0 d1 create tutor-stats --location apac
```

把印出來的 `database_id` 填進 `zephyr-tutor` 和 `linux-tutor` 的 `wrangler.jsonc`，取代 `REPLACE_WITH_DATABASE_ID`。ID 不是密碼，可以 commit。再建立資料表（在其中一個 repo 執行就好）：

```bash
npx wrangler@4.177.0 d1 migrations apply tutor-stats --remote
```

想先在自己的電腦試，不碰線上的資料庫：

```bash
node tools/build-site.js
npx wrangler@4.177.0 d1 migrations apply tutor-stats --local
npx wrangler@4.177.0 dev
```

- 在本機試 Google 登入，要在 Google Cloud 的 client 加上 `http://localhost` 和 `http://localhost:8787` 兩個 JavaScript 來源。
- 不要升級成付費方案來解決額度用完：免費方案會停下來，付費方案會收錢。

## 部署

```bash
node tools/verify.js deploy     # 全部檢查。要全過才往下
npx wrangler@4.177.0 login
npx wrangler@4.177.0 deploy     # 會公開到網路上。記下印出來的 Version ID
node tools/smoke.js https://linux-tutor.robertttbs.workers.dev
```

`smoke.js` 只讀不寫，把線上和 `dist/` 逐檔比對。部署後約 1 分鐘內新舊版本會交錯，它最多重試 3 分鐘。有問題就照下面的步驟回滾。

也可以讓 push 到 `main` 就自動部署，設定和回滾看 [docs/auto-deploy.md](../docs/auto-deploy.md)。

設定在根目錄的 `wrangler.jsonc`。自訂網域在 Cloudflare 後台的 Worker 設定加上。第一次建議先用預覽網址，並用 Cloudflare Access 限制誰能看。

## 回滾

1. 找出上一個正常的 Version ID：`npx wrangler@4.177.0 deployments list`（`.ai/RECORD.md` 也有記）。
2. 退回那一版：`npx wrangler@4.177.0 rollback <Version ID>`。
3. 切到那一版的 commit 重新建置，再執行 `smoke.js` 確認線上已經退回。
4. 在 main 上 `git revert` 出問題的 commit。不然下次部署會再放上去，GitHub Pages 也還是壞的。

- 資料庫不會跟著退。新增 migration 時只加欄位或資料表，讓舊版程式照樣能用。
- 現在只有 `0001_init.sql`。新增 `0002` 時，要補一項「有舊資料的資料庫升級後還能用」的測試。
- JS 和 CSS 在瀏覽器留 10 分鐘。退回後，讀者最多 10 分鐘才會全部換回舊版。

## 部署後要親自確認

- 用真的 key 上完一節：聽得到聲音、說話有反應、題目和標示會出現。
- 關掉分頁再打開，能「接著上次」。
- 用兩個瀏覽器登入同一個 Google 帳號，進度會合併。
- 設定頁的主控台沒有 CSP 錯誤。
- 停在一回 30 秒，標題下面會出現「1 人上過」。
- 在設定頁加入排名，看得到自己的名次；按「退出排名」後消失。
