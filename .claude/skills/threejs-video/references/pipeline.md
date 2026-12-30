# 渲染管線

## 前置需求

- Node.js 22+、Google Chrome；第一次使用先在 skill 根目錄跑 `npm install`
- ffmpeg（`brew install ffmpeg` / `apt install ffmpeg`）。燒字幕需要 libass，Homebrew 的 `ffmpeg` 沒有，要另裝 `ffmpeg-full`，`mux.sh` 會自動找到它
- 場景的 importmap 固定寫 `https://unpkg.com/three@0.170.0/…`：`render.mjs` 會改用本機 `node_modules/three`，不需連網。換版本時 `package.json` 要一起改，否則會走網路

## 逐格渲染

場景 HTML 必須暴露全域函數：

```js
window.CONFIG = { width: 1080, height: 1920, fps: 30, duration: 8 };
window.renderFrame = (t) => { /* t 為秒數，畫出該時刻畫面 */ };
window.ready = true; // 字體與材質載入完成後設 true
```

`scripts/render.mjs` 用 Puppeteer 開啟場景，逐格呼叫 `renderFrame(i / fps)` 並截圖為 PNG 序列，再以 ffmpeg 串成 MP4：

```bash
node scripts/render.mjs templates/node-graph.html out.mp4
node scripts/render.mjs templates/node-graph.html --frames-only                  # 預設抽 5 張關鍵格
node scripts/render.mjs templates/promo-cards.html --frames-only kf --count 12 --sheet  # 長片抽 12 格並拼總覽圖
```

等效 ffmpeg 指令（手動串接時）：

```bash
ffmpeg -framerate 30 -i frames/%05d.png -c:v libx264 -pix_fmt yuv420p -crf 18 out.mp4
```

## 配音、背景音樂與字幕

```bash
# 合併配音（aac）與燒錄字幕
bash scripts/mux.sh out.mp4 voice.m4a subs.srt final.mp4

# 同時混入背景音樂（自動循環、淡入淡出，預設音量 0.12）
BGM=music.mp3 BGM_VOL=0.12 BGM_FADE=1.5 bash scripts/mux.sh out.mp4 voice.m4a subs.srt final.mp4

# 只有背景音樂（無配音、無字幕）
BGM=music.mp3 BGM_VOL=0.2 bash scripts/mux.sh out.mp4 - - final.mp4
```

若需要中文 AI 旁白，先用 `gemini-tts-zh` skill 產生 WAV，再轉檔後交給 `mux.sh`：

```bash
ffmpeg -y -i voice.wav -c:a aac -b:a 192k voice.m4a
BGM=music.mp3 bash scripts/mux.sh out.mp4 voice.m4a subs.srt final.mp4
```

字幕位置：直式在畫面中下（範本標題上方），橫式貼近底部；跟畫面文字重疊時用 `MARGINV=<0–288>` 調整，燒完抽一格看圖。

字幕燒錄需要支援中文的字體，ffmpeg 的 subtitles 濾鏡指定 `FontName=PingFang TC`（macOS）或 `Noto Sans TC`（Linux）。

## 驗證

```bash
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,duration -of default=noprint_wrappers=1 final.mp4
ffmpeg -i final.mp4 -vf "select='eq(n\,90)'" -vframes 1 check.png  # 抽第 90 格比對
```

## 批量產出

同一場景換參數（標題、數據、語言）時，用 `PARAMS='{"title":"…","subtitle":"…"}' node scripts/render.mjs …` 注入 `window.PARAMS`，迴圈呼叫。程式只寫一次，後續每支影片零 token。
