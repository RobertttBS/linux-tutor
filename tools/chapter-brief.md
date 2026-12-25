# 章節 subagent 共用說明

你寫 linux-tutor 的一章。repo：`/Users/robert/Desktop/linux-tutor`。原始碼：`/Volumes/LinuxSrc/linux`（v7.4，只讀）。
讀者：學過 OS 的碩士生。目標：讀完能實際參與 Linux kernel 開發。

## 開工前讀
1. `SPEC.md` 全部。`OUTLINE.md` 中你的章節。`AGENTS.md` 的「用 subagent 平行寫章節」。
2. `codestory/<你的章>/progress.md`（有的話）。已完成的回不重寫。
3. 範本：`codestory/02-data-structures/series.json` 和 `ch01-intrusive-list.js`。
4. 用 Skill 工具載入 `code-story`，之後載入 `code-walkthrough`。產生器和參考文件用 repo 裡的副本 `tools/code-story/`、`tools/code-walkthrough/`（這份有 Linux 的修改），不用 `~/.claude/skills/` 的。

## 要交的東西
- `codestory/<NN>-<slug>/`：`series.json`（4～6 回，每回有 `predict`；整章有 `lab`；`map`）、每回一個 `chNN-*.js`、HTML。
- `codeviz/<NN>-<slug>/`：OUTLINE 列的 CW 候選（intro + overview；標 detail 才做 detail，最多 2 個）。
- 量測：`verify/ch<NN>-*.gdb` + `.expected`。實驗程式：`apps/ch<NN>-*/`。
- `codestory/<NN>-<slug>/progress.md`：每寫完一回就更新（完成的回、跑過的實測、未確認項目、剩下的事）。

## 內容要求
- 每回閱讀時間目標 12～20 分鐘（`build.js` 會估）。不夠時補深度（不變量、錯誤路徑、實測），不灌水。
- 每一回回答 `SPEC.md` §4 的四個問題。重點：真實 kernel 跟課本差在哪、為什麼、可以帶走什麼工程手法。
- 對要參與開發的人有用的東西要講：改這段程式時要守的不變量、鎖的規則、常見錯法、怎麼觀察它。
- 寫之前重讀原始碼。`OUTLINE.md` 的描述只是線索，跟原始碼不同時以原始碼為準，並回報要改哪一行。
- 沒實際跑過的不寫成已驗證，寫「未確認：<怎麼查>」。QEMU（TCG）量不到的效能數字不寫。
- 每章的 `lab` 是讀者能自己動手的實驗。寫進去前自己照步驟跑過一次，`answer` 用實際輸出。
- 設計原因只有註解、`Documentation/`、commit message 寫了才當事實，加 `cite`。
- 前幾章審查的 P1 多半出在：圖、表、proof、predict、「給開發者的建議」這些摘要處，和「一律／只有／不會」這類全稱說法。寫完把這些逐條對原始碼再查一次，含例外情況與 config 條件。
- 正文不寫製作過程。繁體中文，短句，一句一件事。code、路徑、符號用原文。
- 不做成別人文章的複本。用自己的話和自己的圖。

## 工具
- 建置與檢查：`node tools/code-story/scripts/build.js codestory/<章>`、`node tools/code-walkthrough/scripts/build.js codeviz/<章>`。兩者都要 0 fail，warn 要處理或在回報裡說明。
- 量測：`verify/run.sh <名稱>`（可多人同時跑）。`UPDATE=1` 存 expected 前先看輸出合理。
- 編出來的執行檔不要留在 `apps/`（主 agent 會 commit 整個資料夾）。`.ko` 兩個 build 寫到同一路徑，換 build 前重編。
- 開機：`tools/vm.sh tools/qemu.sh <build>`（互動 shell；自動化用 `TEST=`）。module：`tools/module.sh apps/<dir> [build]`。
  使用者空間程式在 VM 用 `gcc -static` 編（`tools/vm.sh gcc -static -o ... ...`）。VM 裡缺工具可以 `sudo apt-get install`。
  QEMU 參數可接在 build ID 後面（例如網卡、`-M virt,virtualization=on -cpu max`）。
- 截圖放 scratchpad 下你自己的子目錄（各 agent 共用 scratchpad）。流程圖的 `hook` 節點要加角標時用 `badge: 'eBPF'`。
- 截圖：`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1300,3000 --screenshot=<scratchpad>/x.png "file://<絕對路徑>.html?only=s1"`。
  每一回至少看一次桌機寬度，每章抽一回看手機寬度（500px）。檢查：標籤沒截斷、箭頭不壓節點、元素不重疊。

- codeviz 的 anchor 子字串常抓到第一個出現處（多半是錯誤路徑）。build 後逐步核對每一步反白的行號是不是你要講的那一行。

## build
- `B1`（`kernel/b1.config`）：一般用。
- `B2`（`kernel/b2.config`）：KASAN、lockdep 等除錯選項。
- `B3`（`kernel/b3.config`）：MGLRU、BPF/BTF、網路、KVM、cgroup 等功能。
- 你不自己編 kernel。需要的 build 還不存在（`builds/<id>/.config` 沒有）時，先寫不依賴它的部分。需要新的選項時，回報要加哪個 `CONFIG_*`。
- `project({config})` 指向你量測用的那個 `builds/<id>/.config`，`variant` 寫 build ID 和 commit。

## 限制
- 只能寫：`codestory/<NN>-*/`、`codeviz/<NN>-*/`、`verify/ch<NN>-*`、`apps/ch<NN>-*`。
- 不執行 git。不改 `.ai/`、`OUTLINE.md`、`SPEC.md`、`README.md`、`tools/`（要改就寫在回報裡）。
- 不 push、不公開、不發佈 Artifact。不刪別人建立的檔案。指令被權限系統拒絕時不繞過，寫在回報裡。
- 同一個問題兩種做法都失敗：該處標「未確認」，寫在回報裡，繼續其他部分。
- 不要自己再開 subagent。
- 寫完整章才回報。中途不要停下來等人確認。

## 回報格式（40 行以內）
- 完成的回與頁面、跑過的指令與結果。
- 「未確認」項目清單。
- 要主 agent 改的東西（OUTLINE 修正、tools、build 選項）。
- 最後三行：`VERIFIED:`、`NOT VERIFIED:`、`SURPRISES:`。

截圖與窄版檢查一律用 `tools/shot.js`（用法見檔案開頭；`audit --width 390` 要沒有橫向溢出）。
