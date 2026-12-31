# 00：把影片工具搬到雲端，並做一支樣片

目標：把 Mac 版工具 `$W/kit-mac` 移植成能在雲端 Linux 跑的 `$W/kit`，並用它做出一支 60–90 秒的樣片，證明「配音 → 對時 → 畫面 → 合成」整條路走得通。

先完整讀 `$W/video/COMMON.md`（路徑代號也在那裡）和 `$W/kit-mac/README.md`。只有你可以寫 `$K`。

**移植，不要重寫。** 先把 `kit-mac` 複製成 `kit`（不含 `pilot-e1/`、`gallery.png`），再只改下面列的地方。`kit-mac` 保持不動。

## 第 1 步：先查環境（10 分鐘內）

逐項實測，結果寫進 `$K/CLOUD.md`。有一項必要的不通，就停下來回報，不要繞過網路限制：

| 要查的 | 怎麼查 | 不通時 |
|---|---|---|
| Gemini | `GEMINI_API_KEY` 有沒有設定（只印有或沒有）；對 `https://generativelanguage.googleapis.com/` 送一次不帶 key 的請求，看有沒有被 proxy 擋 | 必要。請使用者設定環境變數或允許的網域 |
| 辨識模型 | 從 `huggingface.co/ggerganov/whisper.cpp` 下載 `ggml-small.bin` | 必要。請使用者把 `huggingface.co` 和實際被擋的下載網域加進允許清單 |
| apt、npm、PyPI | 安裝下面的套件 | 必要 |
| Chrome | `/usr/bin/google-chrome`，或環境變數 `CHROME_PATH` | 用 `$CHROME_PATH` 指到能用的 Chrome |
| 原始檔 | 用 raw.githubusercontent.com 下載 `torvalds/linux` tag `v7.4` 的 `kernel/sched/core.c`，和 `$L` 那份比對，要完全相同 | 記下來，`fetch_src.py` 停用 |
| 核心數、記憶體、磁碟 | `nproc`、`free -h`、`df -h` | 照結果調整並行數 |

## 第 2 步：移植

| Mac 版的問題 | 雲端要改成 |
|---|---|
| `common.py`、`browser.mjs` 寫死 `~/orca/projects/zephyr_tutor`、`~/zephyrproject`、`~/.claude/skills` | `R = $W/ref`、`L = $W/src`；`code()` 的 `file` 相對於 `$L`，`apps/` 開頭的相對於 `$R`。skill 用 `$W/.claude/skills`，`npm ci` 裝在那裡 |
| `browser.mjs` 用 `channel: 'chrome'`、`--use-angle=metal` | 用上面查到的執行檔；沒有顯示卡，用 SwiftShader 軟體渲染 WebGL；root 執行時加 `--no-sandbox` |
| `timing.py` 用 macOS 的 `osascript` 轉拼音 | 用 Python 的 `pypinyin`，不分聲調。不能默默退回字面比對 |
| `whisper-cli` 不存在 | 安裝 whisper.cpp。先找現成套件，沒有才編譯。要保留 `-ojf` 的逐字時間 |
| 字型是 PingFang、Menlo | 裝 Noto Sans CJK TC 和一套等寬字型，加進 `kit.js` 的 `FONT`、`MONO`。檢查出來要是台灣字形，不能是日文字形或方框 |
| `say.py` 找 `~/.claude/skills/gemini-tts-zh/scripts/tts.py` | 用 `kit-mac/tts.py` 的副本，key 只從環境變數讀 |
| 提示詞 `TERMS` 是 Zephyr 用語 | 改成 kernel 用語，保留 `chNN/terms.txt` 補充 |
| `CAPS`、`EPISODES`、`TOTAL_CAP` 是 Zephyr 的 | 用 `video/chapters.json` 的 `cap`、`episodes`；樣片 10 次；總上限是全部加起來 |
| `SLOTS`：3 個 TTS、2 個 whisper、6 個 Chrome | TTS 1、whisper 1、Chrome 依實測決定（記憶體不能用超過八成） |
| `kit.js` 的 `code()` 蓋掉 `.to()`（Zephyr 第 10 章回報過） | 改名，讓 `K.code({...}).to(g)` 能用 |

**新增**

- `tools/setup.sh`：雲端 VM 可能被回收，裝過的東西會不見。這支要能在全新的 VM 上一次裝好所有套件、模型和 `npm ci`，重跑時跳過已有的。最後印出每個工具的版本。
- `tools/fetch_src.py <路徑>`：從 raw.githubusercontent.com 下載 `torvalds/linux` `v7.4` 的單一檔案到 `$L`。
- `tools/save.py <chNN|pilot|kit> "<訊息>"`：在鎖裡面只 `git add` 那一個資料夾加上 `tts-log.csv`、`tts-errors.log`、`tts-wait.txt`、`STOP-TTS`、`STATUS.md`、`DECISIONS.md`、`day-cap.txt` 和 `src/`（不存在的跳過），然後 commit 並 push 到目前的 branch。遠端比較新時先 rebase；不 force push。沒有通過驗收的 `final.mp4` 不加入。加入前掃描 API key，單檔超過 95 MB 就報錯。
- **WAV 用 FLAC 存進 git**：`.gitignore` 排除 `*.wav`。`say.py` 錄完立刻另存無損的 `voice/<id>.flac`；其他工具發現只有 FLAC 時先還原成 WAV。「已存在就跳過」要看兩者任一。
- **每日上限**：`say.py` 讀 `$W/day-cap.txt`（只有一個數字，沒有這個檔就拒絕配音）。用 `tts-log.csv` 算今天已送出幾次，以太平洋時間的日期為準（Gemini 的每日額度是否在那時重置，**未確認**，在 `CLOUD.md` 註明）。到上限就印「今天的次數用完」並以結束碼 3 結束，不寫 `STOP-TTS`。
- **429 要分兩種**：訊息含 `per day` 時，寫 `$W/tts-wait.txt`（現在時間加上訊息裡的 `retry in`），在那之前不再送請求，同樣以結束碼 3 結束。每分鐘上限才等 60 秒重試。402 或帳務錯誤才寫 `STOP-TTS`。實際看過的原文：`Rate limit exceeded for model … (limit: 100 requests per day on Tier 1). Please retry in 6h38m48s`。

**合併配音（要試）**：每日次數是最大的瓶頸，全書約 1,700 段。讓 `say.py` 可以把同一集相鄰的 2–4 段放進同一次請求（合計不超過約 90 秒的台詞），錄完用 whisper 對時找出段落交界的停頓，切回每段一個檔案。

- 切點必須落在實際量到的靜音裡，切完每段各自對時，相似度都要 0.85 以上，否則整批算失敗，改成一段一次重錄。
- 在樣片上試：同樣的台詞，合併和不合併各錄一次，比較相似度、音量和語速。差異寫進 `CLOUD.md`。
- 三項都接近就設成預設，否則關掉。

## 第 3 步：樣片

內容：第 6 章第 2 回「用虛擬時間記帳」的第 2 節「讓權重小的錶走得比較快」。讀 `$R/codestory/06-scheduler/ch02-virtual-time.js`、`$R/tutor/bank/06-scheduler/02-virtual-time.json`、`$R/codestory/06-scheduler/progress.md`。

放在 `$W/pilot/e1/`，照 COMMON §3 的一個完整循環做：猜題（停 4 秒）、過程動畫、一段程式碼、誤解、確認題（停 5 秒）。請求上限 10 次，寫進 `$W/pilot/budget.txt`，合併配音的試錄也算在內。

`kit-mac/pilot-e1/` 是 Mac 版樣片的腳本和場景，風格照它。`kit-mac/gallery.png` 是元件的標準長相。

## 驗收

1. 在樣片上實際跑過每支工具，並記下時間：渲染 1 分鐘影片要幾分鐘。用它推估一集 10 分鐘要多久，寫進 `CLOUD.md`。
2. 故意弄壞各一次，確認會報錯：程式碼行號不存在、文字出框、超過章的上限、超過每日上限、每日 429（用假回應測，不花錢）。
3. 刪掉所有 WAV，確認能從 FLAC 還原並重新合成。
4. 每個元件重畫成 `$K/gallery.png`，和 `kit-mac/gallery.png` 並排看過：版面相同、中文字正常、沒有變成方框。
5. 樣片通過 COMMON §8 B。
6. `grep` 整個 repo，確認沒有 API key，也沒有殘留的 Mac 路徑（`kit-mac/` 除外）。
7. 更新 `$K/README.md`：章節 agent 只靠這份就能開工。

用 COMMON §11 的格式回報，附上樣片、`gallery.png`、`CLOUD.md` 的路徑。**不要接著做章節。**
