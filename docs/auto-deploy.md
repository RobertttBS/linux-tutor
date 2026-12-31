# 自動部署（選用）

把 repo 接上 Cloudflare Workers Builds 之後，**push 到 `main` 就會上線**，合併也算。沒有接上時，這一頁和 `tools/cloud-deploy.js` 都不會有作用，照 README 手動部署。

## 每次 push 到 main 會做什麼

1. **核對**：只有 `main` 可以上線，而且 repo 要接在同名的 Worker。
2. **資料庫**：`worker/migrations/` 的每個檔案都要已經套用到線上的資料庫。只查詢，不更新。沒有資料庫的網站略過這一步。
3. **測試**：不用 Chrome 的測試和題庫檢查。
4. **建置**：產生 `dist/`。產生的檔案和 commit 不同也會停。
5. **部署**：再核對一次分支和資料庫，然後 `wrangler deploy`。

任何一步沒過，或沒辦法確認（連不到、權限不對、少了設定），都會停下來，線上維持原狀。原因在建置記錄的最後一行。

## 沒有擋住部署的檢查

Cloudflare 的建置環境沒有 Chrome，也沒有教材引用的原始碼。這些檢查不會擋住部署，合併前要在有 Chrome 的電腦跑完整的檢查：

- 需要 Chrome 的測試。建置記錄會列出 `tutor/test/` 裡沒跑的每一項。
- 打開每一頁、版面、圖的每一步，以及用 `wrangler dev` 檢查 Worker。
- 引用的原始碼有沒有變、量測和範例程式。
- 部署之後的線上檢查。上線後要自己跑一次。

## Cloudflare 上的設定

Worker 的 **Settings > Build**：

| 欄位 | 值 |
| --- | --- |
| Git branch | `main` |
| Build command | `node tools/cloud-deploy.js check` |
| Deploy command | `node tools/cloud-deploy.js deploy` |
| Enable Preview Builds | 不勾 |
| Root directory | 不填 |

有資料庫的網站，在 **Build variables and secrets** 加兩個：

| 名稱 | 內容 |
| --- | --- |
| `D1_ACCOUNT_ID` | Cloudflare 的 account ID |
| `D1_READ_TOKEN` | 只有 Account > D1 > Read 權限的 API token，存成 secret |

- 部署用的 token 由 Cloudflare 自動產生，不要加上 D1 權限，建置環境才改不了資料庫。
- 預覽建置要關著：預覽可能用線上的設定，會寫進真的資料庫。就算打開，`cloud-deploy.js` 也只讓 `main` 部署；但不要把 Preview command 改成別的部署指令。
- 想在上線前自己按一次，把 Deploy command 改成 `node tools/cloud-deploy.js upload`。這樣只會上傳，到 **Deployments** 按 **Promote deployment** 才上線。排程（cron）有改時，這種方式不會更新，要另外執行 `wrangler triggers deploy`。

## 要更新資料庫時

自動部署不會套用 migration。先照 README 手動套用，再 push。已經 push 而停下來的，套用之後對那次建置按 **Retry build**。只能對最新的那次建置按：重跑舊的建置，會把舊的 commit 放上線。

## 回滾

1. 到 **Deployments**，在正常的那一版按選單裡的 **Rollback**，或執行 `npx wrangler@4.177.0 rollback <Version ID>`。
2. 馬上在 `main` 上 `git revert` 出問題的 commit 並 push。**只做第 1 步不夠**：下一次 push 到 `main` 會重新部署 `main` 的內容，把問題帶回來。
3. 資料庫不會跟著退。

要暫停自動部署，在 **Settings > Builds** 按 **Disconnect**。網站照常運作，回到手動部署。
