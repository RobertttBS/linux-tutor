# 網站版：建置與部署

規格看 [tutor/SPEC.md](../tutor/SPEC.md) §13。需要 Node 22.12 以上，不用安裝套件。

## 建置和檢查

```bash
node tools/build-site.js           # 產生 dist/，並檢查有沒有不該發佈的東西
node tools/check-site.js           # 用 Chrome 打開每一頁（約 20 秒）
node --test tutor/test/site.test.js tutor/test/site-browser.test.js
node tools/build-site.js --serve   # 預覽：http://localhost:4180/
```

預覽時貼上真的 key，就會真的連到 Google 並計費。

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

## 部署

```bash
node tools/build-site.js && node tools/check-site.js
npx wrangler@4.177.0 login
npx wrangler@4.177.0 deploy     # 會公開到網路上
```

設定在根目錄的 `wrangler.jsonc`。自訂網域在 Cloudflare 後台的 Worker 設定加上。第一次建議先用預覽網址，並用 Cloudflare Access 限制誰能看。

## 部署後要親自確認

- 用真的 key 上完一節：聽得到聲音、說話有反應、題目和標示會出現。
- 關掉分頁再打開，能「接著上次」。
- 用兩個瀏覽器登入同一個 Google 帳號，進度會合併。
- 設定頁的主控台沒有 CSP 錯誤。
