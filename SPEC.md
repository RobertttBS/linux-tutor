# linux-tutor — Spec

來源：tutor-init v1（2026-12-04）的共用規則，加上 `zephyr_tutor` 後來新增的做法。本檔的專案值在 2026-12-25 確認。

## 1. Source root

- source root：`/Volumes/LinuxSrc/linux`，固定在 `v7.4`（commit `87b69755cfd3`），`--depth 1` clone。
- 它在區分大小寫的磁碟映像 `~/LinuxStudy/linux-src.sparseimage` 裡。掛載方式：`tools/vm.sh`。
- 第一次使用時建立映像（Apple 晶片的 Mac，先裝好 Lima 2.0 以上，repo 放在 `~/Desktop/linux-tutor`）。下面的 `hdiutil` 參數實測可用；整套步驟沒有在全新的機器上從頭跑過（未驗證）：

  ```bash
  mkdir -p ~/LinuxStudy
  hdiutil create -size 20g -type SPARSE -fs 'Case-sensitive APFS' -volname LinuxSrc ~/LinuxStudy/linux-src
  hdiutil attach ~/LinuxStudy/linux-src.sparseimage
  git clone --depth 1 --branch v7.4 https://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git /Volumes/LinuxSrc/linux
  tools/vm-create.sh
  tools/build.sh b1    # 再跑 b2、b3，三個合計約 67 分鐘；Ch16 數 tick 的實驗另外要 b4
  ```
- 原因：macOS 預設磁碟不分大小寫，kernel 有只差大小寫的檔名。`~/Desktop/linux` 是另一份，教材不引用它。
- Mac 和 VM 看到同一個路徑。原始碼樹只讀不寫。
- shallow clone 沒有歷史。需要引用 commit message 時，查 `https://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git`，或在 `/Volumes/LinuxSrc` 另外 fetch。git.kernel.org 擋自動抓取（403）時改看 GitHub 的 `torvalds/linux` 同一個 commit，並在頁面標明是轉述。
- 換版本前必須先問使用者。換版本後：記錄新 commit、對所有章節跑 `check.js`、修正過期頁面。

## 2. Build 設定

- 架構 arm64。VM 是 Lima 的 `linux-tutor`（Ubuntu，aarch64）。
- build 輸出在 VM 的 `~/build/<id>`。`.config` 複製回 `builds/<id>/.config`。
- 新增 build：加 `kernel/<id>.config`（在 defconfig 之上的選項），加進下表，再跑 `tools/build.sh <id>`。
- KASAN、lockdep 這類會改變行為的選項另開 build，不加進 `B1`。

| ID | 設定 | 用於 | 狀態 |
|---|---|---|---|
| `B1` | `kernel/b1.config` | 全部章節 | 已驗證（2026-12-25） |
| `B2` | `kernel/b2.config` | 除錯章節（KASAN、lockdep） | 已驗證（2026-12-25） |
| `B3` | `kernel/b3.config` | MGLRU、BPF、網路、KVM、cgroup | 已驗證（2026-12-25） |
| `B4` | `kernel/b4.config` | B1 加 `NO_HZ_FULL`，不帶除錯資訊（只給 Ch16 數 tick） | 已驗證（2026-12-26） |

```bash
tools/build.sh b1                          # 編譯
tools/vm.sh tools/qemu.sh b1               # 開機進 shell（離開：Ctrl-A X）
verify/run.sh [名稱]                        # GDB 量測
tools/build-all.sh                         # 重建全部頁面
```

- QEMU 在 VM 裡用軟體模擬（TCG），`-M virt -cpu cortex-a57`，預設 2 核。時間與效能數字不能代表實機。
- 使用者空間的實驗程式放 `apps/<名稱>`，在 VM 用 `gcc -static` 編譯，再用 `TEST=<執行檔> tools/qemu.sh` 在開機後執行。
- kernel module 實驗放 `apps/<名稱>/`（含 `Makefile`），用 `tools/module.sh apps/<名稱> [build]` 編，用 `MODS=<.ko> TEST=<腳本> tools/qemu.sh` 帶進 initramfs（busybox `insmod`）。
- 一個 build 要編譯成功、開機印出 `linux-tutor boot ok`、`verify/run.sh boot` 通過，才能標成「已驗證」。

## 3. 產出與目錄

```text
linux-tutor/
  OUTLINE.md  SPEC.md  CLAUDE.md  AGENTS.md  README.md  .ai/{RECORD,DEBUG}.md
  codestory/<NN>-<slug>/   # series.json、chNN-*.js、*.html、measurements.md
  codeviz/<NN>-<slug>/     # layout.js、build.json、*.js、*.html
  apps/  verify/  kernel/  builds/
  tools/                   # 兩個產生器的副本（頁面只用這一份建置）和腳本
```

- 一章對應一個 code-story 系列，4～6 回，每回回答一個小問題，閱讀 15～20 分鐘。
- code-walkthrough：
  1. 一章的 code-story 完成後，為每個「CW 候選」做 intro 和 overview 頁。
  2. 標「（detail 頁）」的再做 detail 頁。
  3. 某一步會跨好幾步改變資料結構、暫存器或 stack，而且靜態圖看不出結果時，可再加 detail 頁。原因記進 `.ai/RECORD.md`。
  4. 每章 detail 頁最多 2 個，超過的列進 `Open TODOs`。
- generator 的 project 設定（`codestory/<章>/` 和 `codeviz/<章>/` 底下的 js）：

```js
project({ root: '/Volumes/LinuxSrc/linux',
          config: require('path').resolve(__dirname, '../../builds/b1/.config') })
```

- `variant` 欄位寫 build ID 和 commit。

## 4. 內容規則

### 讀者與寫法
- 讀者：修過 OS 課的大學生或碩士生。會 C、知道 process、page table、lock 的課本定義，沒讀過 Linux 原始碼。
- 目標：讀完有足夠的工程知識面對 Linux 開發。
- 每一回回答四個問題：
  1. 課本怎麼說？
  2. Linux 實際怎麼做？
  3. 為什麼要多這些複雜度（cache、多核、鎖、規模、相容性）？
  4. 可以帶走什麼工程手法？
- 細度：講清楚資料結構、關鍵路徑和取捨。不逐行拆解；也不能只講概念而沒有真實的函式和欄位。
- 課本已經教過的定義用一兩句喚起即可。Linux 特有的名詞第一次出現時用白話解釋。
- 不以 Zephyr 對照為主軸；對照能幫助理解時提一句。

### 正確性
- 語言使用繁體中文，依照全域 STE-ZHT 規則。code、路徑和符號維持原文。
- 每個關於程式行為的說法都必須來自本 session 讀過的原始碼。依據的程式碼沒出現在 code block 時加 `cite`。
- 設計原因只有原始碼註解、`Documentation/` 或 commit message 有寫的才當事實，並加 `cite`。
- 能用 GDB、ftrace 或 `/proc` 檢查的說法，附上實際跑過的指令和輸出摘要。量測寫成 `verify/<章>-<build>.gdb`。跑不了的寫「未確認」和確認方法。
- 一般說法跟原始碼不同時以原始碼為準，並在文中說明差異（OUTLINE 的 ⚠）。
- code block 要精確設定起止範圍。正文提到的條件編譯反灰，要確認頁面有渲染。
- 正文不寫製作過程。

### 每回與每章
- `series.json` 每一回要有 `predict: {q, a}`：一題能憑前文猜的問題和白話答案。
- `series.json` 每一章要有 `lab: {title, html, answer}`：改一個地方就看得到結果的小實驗（`apps/` 的程式、ftrace 指令或改一行 kernel 設定）。寫進去前必須實際跑過。

## 5. 一章的完成條件

1. `series.json` 回目表涵蓋 `OUTLINE.md` 該章的內容。
2. `tools/build-all.sh` 沒有錯誤。
3. `check.js` 沒有過期的頁面。
4. 每一回用 headless 瀏覽器截圖看過：標籤沒截斷、指標指對、元素不重疊。
5. 正文提到的執行期檢查都實際跑過，`verify/run.sh` 全部 ok。
6. chapter-review 沒有 P1。
7. `.ai/RECORD.md` 已更新。

## 6. 章節審查

步驟、分級和回報格式在 `.claude/skills/chapter-review/SKILL.md`。5 個維度：技術正確性、新手可讀性（讀者設定見 §4）、確認錯誤（P1）、精確度（P2）、最大卡關點。

## 7. Git

- 只用本機 repo，沒有 remote。每一回、每一頁各自 commit。
- push 到任何遠端或公開之前，必須先問使用者。
- generator、`series.json` 和產生的 HTML 都要 commit。
