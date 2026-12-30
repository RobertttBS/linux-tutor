# 教材製作 skills

放在 repo 裡，雲端 session 不需要 `~/.claude/skills/` 也能用。同名時，本機的個人版會優先。
專案規則（`AGENTS.md`、`SPEC.md`、`tools/figure-brief.md`）優先於這些 skill。

## 要做什麼，用哪一個

| 要做的東西 | skill | 注意 |
|---|---|---|
| 連載課文 | `code-story` | 連到 `tools/code-story/`，是本專案修改版 |
| 逐步圖解頁 | `code-walkthrough` | 連到 `tools/code-walkthrough/`，是本專案修改版。說明裡的 `examples/` 沒有收進來，改看 `codeviz/02-data-structures/` |
| 課文裡的動畫和靜態圖 | `code-story` 的 `anim`、`tree`、`timeline` | 寫法看 `tools/figure-brief.md`。不要把 `anim-figure` 的播放器貼進課文 |
| 判斷要不要做動畫；獨立的 GIF、MP4 | `anim-figure` | 給 README、投影片用 |
| 規劃教學影片的分鏡 | `manim-composer` | 先規劃，再用下一項實作 |
| 用 Manim 做教學影片 | `manimce-best-practices` | 適合公式、圖表、資料結構變化 |
| 3D 片段、標題卡、短片 | `threejs-video` | `promo-cards.html` 是 StepTutor 廣告，題目和文案多半寫死。只參考做法，複製後改寫內容；`PARAMS` 只能換品牌和少數文字 |
| 中文配音 | `gemini-tts-zh` | 會計費，台詞會傳給 Google |
| 報告插圖、硬體剖面 | `research-visuals` | 不用 AI 生圖畫技術圖，標籤和箭頭無法核對。放進課文時沿用本專案配色，不用它的白底規則 |
| 網頁版面檢查 | `gemini-frontend-design` | 只採用 `CLAUDE.md`「介面修改」列的項目 |

## 雲端環境要先裝

| skill | 需要 |
|---|---|
| `anim-figure` | Node 22+、Chrome 或 Chromium；輸出 GIF、MP4 和總覽圖要 ffmpeg |
| `threejs-video` | 同上，另外在 skill 資料夾執行 `npm ci`（`node_modules/` 不進 git） |
| `manimce-best-practices` | Python、`pip install manim`、ffmpeg；用 `MathTex` 才要 LaTeX |
| `gemini-tts-zh`、`research-visuals` 的生圖 | 環境變數 `GEMINI_API_KEY`，由使用者在雲端環境設定，不寫進檔案 |

Chrome 不在預設位置時，設環境變數 `CHROME`。中文字要裝 Noto Sans CJK。
`research-visuals` 說明裡的 Chrome 路徑是 macOS 的，雲端改成實際位置。

## 來源與修改

來源是 my-skills 的 commit `ed15a11`（2026-12-30）。更新時重新複製，再套回這些修改：

- `anim-figure/SKILL.md`：腳本路徑改成 repo 內的位置。
- `threejs-video/scripts/render.mjs`：支援 `CHROME`；用 root 執行時加 `--no-sandbox`。
- `manimce-best-practices`：不收 `examples/attention/` 和 `examples/lorenz_attractor.py`。兩者改寫自 3b1b/videos，原作是 CC BY-NC-SA 4.0，不能放進這個公開 repo 當 MIT。

沒有收 `video-director-zh`，理由在 `pm/DECISIONS.md`。
