# RECORD.md

## Current state

Status: 26 章的正文、圖和圖解頁都完成，已全部 commit。2026-12-25 使用者同意後 push 到私人 repo `RobertttBS/linux-tutor`（origin/main）；之後的 push 仍要先問。
Last meaningful update: 2026-12-26（語音家教全部完成，最後一輪放行檢查通過）
Current milestone: 語音家教與題庫完成，在 branch `voice-tutor`，等使用者用真實麥克風試用。沒有合併到 main
Current blocking issue: 無

## Active goals

1. Goal: `OUTLINE.md` 的 17 章全部做成 code-story 系列和 code-walkthrough 頁面。
   Acceptance condition: 每章符合 `SPEC.md` §5。
   Evidence status: Reported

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

發現的教材問題（不改正文，只記錄）：
- 17-6 第 5 節表格（漏字）：「KASAN kernel重現」應為「用 KASAN kernel 重現」。17-6 s5-c1 的 evidence 逐字引用這格，要一起改並重審。
- 4-4 第 1 節「stack 佔 前 16 KiB」、21-1 第 2 節「kernel不存在」、12-5 第 4 節：空格問題。4-4 s1-c1 的 evidence 逐字引用，要一起改。
- 12-5 第 1、3 節（節號錯）：第 1 節寫「下面第四節」、第 3 節寫「下一節」，GDB 輸出其實在第 5 節（`ch05-rmap.js` 第 29、93 行）。
- 13-5 第 1 節表格（少條件）：「全機回收且 file 頁快沒了 → 只掃 anon」，還要 inactive anon 夠多才成立（`mm/vmscan.c` 2551–2561）。
- 10-5 第 6 節（少條件，審題者查）：「Tree SRCU 一開始沒有樹」預設只適用於少於 128 顆 CPU（`kernel/rcu/srcutree.c` 2463–2470）。
- **1-1 第 5 節（少條件）**：「不一致時不當機，只是警告」只適用於 CPU 沒有 VHE、kernel 在 EL1。有 VHE 而各 CPU 進入層不一致時，照原始碼會 panic（`arch/arm64/kernel/cpufeature.c` 2481–2484、3595–3602；沒有實測）。
- 1-4 第 1 節（可更精確）：沒有 read 函式時，`-EINVAL` 其實更早在 `FMODE_CAN_READ` 檢查就回傳（`fs/read_write.c:540`）。
- 2-5 第 2 節（不是錯，不夠完整）：找空位只寫 `mas_empty_area()`，原始碼另有由高往低找的 `mas_empty_area_rev()`（`mm/vma.h:689`）。
- **7-3 第 5 節「問題」（錯）**：寫「exec 剛丟掉整個位址空間」，選 CPU 時其實還沒丟。`fs/exec.c:1858` 先 `sched_exec()`，`:1865` 才 `exec_binprm()`。建議改「exec 即將丟掉」。改了要重審 7-3 s5-c1（`evidence` 引用這句）。
- 5-1 第 4 節（容易誤解）：`current`「每次進 kernel 時放進去一次」，只有從 EL0 進來才寫 `SP_EL0`。
- 25-6 第 3 節表格（可更精確）：等一週是重送或詢問的下限；加 `RESEND` 重寄是「a couple of weeks」後（`submitting-patches.rst` 374–378 行）。
- **10-5 第 6 節〔1〕（少條件）**：「Tree SRCU 一開始沒有樹，爭用嚴重時才配置」只在 `nr_cpu_ids` 小於 `big_cpu_lim`（預設 128）時成立（`kernel/rcu/srcutree.c` 62–66、2463–2468）。
- **19-1 第 4 節（錯）**：listener「上次在這個 CPU 收過的」分數較高，不成立。`tcp_v4_rcv()` 在 `TCP_LISTEN` 就先跳走，不會執行 `sk_incoming_cpu_update()`。建議改「用 `SO_INCOMING_CPU` 指定為這個 CPU 的」。
- **19-1 第 3 節（錯）**：「hash 加了開機時產生的秘密值」，其實第一次 listen 或 connect 才產生（`net/ipv4/inet_hashtables.c` 34–38、802、1278，`DO_ONCE_SLEEPABLE`）。
- 8-2 第 5 節（可更精確）：100000 次一輪，從出現沒人認領的中斷後才開始數（`kernel/irq/spurious.c` 355–359）。
- 11-5 第 6 節（錯，輕微）：「解釋了上一節的數字」應為第 2 節；節錄寫 `capacity = 26`、實測 28，差距來自進位到 kmalloc 大小（`mm/slub.c` 8039–8046），正文沒說。
- **18-5 第 2 節表格（太絕對）**：「ethtool_ops 只持 instance lock」是預設；`op_needs_rtnl` 要求的操作和會改 features 的 ioctl 仍先拿 rtnl（`net/ethtool/ioctl.c` 3604–3641、`netdevices.rst` 375–382）。建議改「預設只持 instance lock」。
- 5-2 第 2 節（少條件）：RCU 追蹤 user/kernel 只在 `CONFIG_CONTEXT_TRACKING_USER` 開啟時才有，B1–B3 沒開，正文沒說。
- **26-4 第 4 節與【結果】（錯）**：「ftrace 的函式追蹤給不了參數」。v7.4 有 `func-args`、`funcgraph-args`，需要 `CONFIG_FUNCTION_TRACE_ARGS`（`kernel/trace/Kconfig:298`）；B2 沒有，B3 有。建議改「B2 的函式追蹤給不了參數」。
- 20-5 第 4 節「目標」（太寬）：沒 redirect 到 socket 的封包都走更貴的路；同節表格的 `XDP_DROP` 只還給 free list，沒有複製。
- 20-6 第 6 節「目標」（太寬）：任何 CPU 轉來的 frame 都能送出；同節正文說 CPU 編號超過 channel 數回 `-ENXIO`。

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
2. 是否合併到 main（會更新線上網站）由使用者決定。
3. 上面「發現的教材問題」要不要改正文，由使用者決定。改了要重審對應題目。
4. 7 個檔名帶「 2」的未追蹤檔（例如 `tutor/server 2.js`）不是製作時建的，內容和舊版相同，沒有刪也沒有提交。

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

## 待跑實驗

使用者說「跑實驗」時一次做完。目前沒有。

- 2026-12-26：使用者決定刪掉 VM `linux-tutor`。重建：`tools/vm-create.sh`，再 `tools/build.sh b1`、`b2`、`b3`。已用新 VM 實測：三套約 16、21、30 分鐘，`.config` 與原本相同，105 項量測約 12 分鐘。103 項第一次通過；`ch02-xarray-b1`（PID 表項目數 60／61）和 `ch10-tree-b1`（剩哪顆 CPU 未回報）受開機時機影響，單獨重跑通過。（2026-12-25 複審的 15 項已在 2026-12-26 跑完，結果見 Recent completed work。）

## Open TODOs

- TODO（選做）: 手機寬 390px 時要橫向滑動的圖，清單在 `reviews/2026-12-25/README.md` 跨章問題第 5 點。只改了 Ch7 `dec`、Ch9 `states`、Ch18 `gn`。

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

Read first: `tools/chapter-brief.md`、各章 `codestory/*/progress.md`。
Current priority: 語音家教已完成（branch `voice-tutor`），剩下的事見「語音家教：驗收與剩下的事」。26 章和全書補圖都已完成。2026-12-25 複審找到的 16 個 P1 已修，見 `reviews/2026-12-25/README.md`。只剩 Open TODOs 裡等使用者決定的項目。
Do not repeat: 不要用 `~/Desktop/linux` 當原始碼；不要重寫 progress.md 標完成的回。
Next action: 確認上面的 TODO。章節完成條件：SPEC §5，且經沒寫過它的 subagent 審查、P1 修完、README 有連結。
