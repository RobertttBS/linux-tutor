---
name: threejs-video
description: 用 Three.js 程式渲染影片片段（3D 動畫、節點圖譜、聲波、標題卡、圖表動畫），逐格輸出後以 ffmpeg 串成 MP4。只在使用者要求做程式渲染影片、動畫片段、Shorts 素材或標題卡時使用；真人寫實畫面、一般剪輯、圖片生成不要觸發。
---

# Three.js 程式渲染影片

核心原則：創作只花一次 token 寫程式，渲染在本地跑、零生成額度。品質靠範本和規則累積，不靠每次 prompt 的靈感。

## 工作流程

1. **先定分鏡**：寫出秒數、比例、畫面內容、逐字文字、配音有無。使用者沒講的用預設補上（直式 1080×1920、30fps、8 秒、無配音），用一段話列出後直接做。只有畫面主題或要顯示的文字無從判斷時才停下來問，一次問完。
2. **範本先行**：現有兩個範本：
   - `templates/node-graph.html`（節點圖譜＋聲波＋標題，Talk to Vault 開場型）
   - `templates/promo-cards.html`（60 秒多段分鏡＋3D 卡片＋聲波＋CTA，產品推廣型）
   場景接近就複製到工作目錄再改，不要直接改範本；只換文字或顏色時用 `PARAMS` 環境變數，不用改檔。都不接近才新寫。
3. **寫場景程式**：先讀 `references/pitfalls.md`，再遵守下方硬規則。
4. **渲染關鍵格檢查**：跑 `scripts/render.mjs --frames-only` 抽關鍵格截圖（長片或多段分鏡加 `--count 12 --sheet` 產出總覽圖），自己看圖確認構圖、文字、顏色正確。錯了自己改，不要把未檢查的成品交給使用者。
5. **輸出 MP4**：跑 `scripts/render.mjs` 逐格渲染並串接；需要配音、背景音樂或字幕時用 `scripts/mux.sh` 合併（中文配音可搭配 `gemini-tts-zh`）。
6. **累積規則**：每踩一個坑，把教訓寫進 `references/pitfalls.md`；能寫成腳本檢查的，改 `scripts/`，不加文字。

## 硬規則

- **時間由參數決定**：每一格畫面是 `renderFrame(t)` 的純函數，t 為秒數。禁止用 `Date.now()`、`performance.now()` 或 requestAnimationFrame 的即時計時驅動動畫——渲染結果必須可重現、可逐格重跑。
- **文字用程式畫**：標題、字幕、標籤一律用 CanvasTexture 或 HTML overlay 渲染，禁止用 AI 生成文字。中文用系統字體（"PingFang TC", "Noto Sans TC", sans-serif），先等字體載入完成再渲染第一格。
- **固定規格**：預設 1080×1920、30fps；橫式 1920×1080 需使用者明說。解析度寫在場景檔的 CONFIG，不要散落各處。
- **隨機要種子化**：粒子、節點位置等隨機元素用固定種子的偽隨機（mulberry32），同參數每次渲染結果一致。
- **顏色空間**：`renderer.outputColorSpace = THREE.SRGBColorSpace`，材質顏色用 sRGB 值，避免輸出偏灰。
- **效能上限**：單格渲染超過 2 秒就簡化場景（減粒子、降陰影品質），批量產出時這是瓶頸。

## 驗證（不可跳過）

- 渲染前：抽 3–5 張關鍵格（開頭、中段、結尾）截圖，逐張看：文字有沒有截斷、物件有沒有出框、動畫節奏對不對。
- 渲染後：`render.mjs` 會自動比對解析度、fps、格數，不符就以非零結束碼退出；看到「規格通過」才算過。再抽一格看圖。
- 驗證失敗就修。回報時附「規格通過」那一行和看過的關鍵格路徑；沒做的檢查寫「未驗證」。

## 參考文件

- `references/pipeline.md`：渲染管線、ffmpeg 指令、配音字幕合併
- `references/pitfalls.md`：踩坑清單（開工先讀，踩坑就補）
- `templates/node-graph.html`：節點圖譜＋聲波範本（Talk to Vault 開場型）
- `templates/promo-cards.html`：60 秒多段分鏡＋3D 卡片＋CTA 範本（產品推廣型，支援 `PARAMS`）
- `scripts/render.mjs`：逐格渲染腳本（puppeteer-core + 系統 Chrome + ffmpeg；支援 `--count N --sheet`）
- `scripts/mux.sh`：配音／背景音樂（`BGM`/`BGM_VOL`/`BGM_FADE`）／字幕合併
