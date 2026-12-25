# Ch25 進度：完成

- 回 1–6、index、整章 lab：完成；審查意見（P1 兩項、P2）已修；check 0 fail 0 warn。回 6 估 22 分鐘。
- codeviz/25-dev-process：intro（5 步）、overview（11 步）；check ok。
- 實測：apps/ch25-lab（KUnit、練習 repo、checkpatch、get_maintainer、send-email --dry-run、b4 --no-sign、kselftest core、kunit.py parse/exec、W=1、sparse 被跳過）、apps/ch25-abort、verify/ch25-kunit-b3。
- 未確認：sparse 的 __user 訊息；真的寄信與郵件服務改寫內容；b4 需要網路的功能；kunit.py run。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。

2026-12-25：練習 repo 改成第 2 回用 `setup-repo.sh` 一次建好（分支 `fix-ring-space`、`out/`、`bad/`、`demo/`），各回沿用。git、checkpatch、get_maintainer、send-email --dry-run 在 Mac 上重跑過。未確認：第 4 回的 make 指令配新的 `demo.c`（要 VM）；`setup-repo.sh` 在 VM 的 GNU sed 上。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch25-*`、`apps/ch25-lab`、`apps/ch25-abort`、`codeviz/25-dev-process/` 的產生器，以及下面列出的文件和原始碼。
codeviz 已逐步演過，這裡不重做：`intro.html` 介紹角色，`overview.html` 演一個 bug fix 從本機到 stable，每一站加了哪一行。
16 張草稿在主 agent 暫存目錄的 `plan/25-figs.js`，全部通過 `validate()` 和程式碼行比對（`node plan/25-check.js`）。每張都看過寬 390 淺色和寬 358 深色（`plan/25-shots/`）。還沒放進頁面看。
寬度一律 390。舊的 `flow` 在手機上要左右捲，這是 `chain`、`src`、`tc` 被取代的共同理由。
本章是流程，只有第 2 回有一個動畫（名單真的一步一步變多）。其餘是 tree 和 timeline。
ref：全章只有第 1 回 :38 的 `r('r-mw', …)` 指向舊圖，要改。沒有 `refs:`、`data-state`。
行號是各 `chNN-*.js` 補圖前的行號。

### 第 1 回 一個修改要進哪一棵樹
- 最難懂的一點：新功能為什麼要提早一輪寄；linux-next 到底在不在往 mainline 的路上。

#### 圖 1：fan（tree，取代 flow `chain`）
- 看完會懂：每層負責人只看自己懂的 patch，往上交的是整批，所以 Linus 不必逐個看。
- 位置：第 1 節，舊 `chain` 的位置（:14–21）。
- 內容草稿：三個作者用 patch 寄給樹；wireless 的樹被網路的樹 pull；網路和記憶體管理的樹被 mainline pull。
- 舊圖的資訊：「層數不固定」進圖例。「patch 用信傳，樹之間用 git pull」寫成圖後一句。mailing list 由 :22 的正文講。
- 依據：`Documentation/process/2.Process.rst`「How patches get into the Kernel」。

#### 圖 2：cycle（timeline，取代 table `cycle`）
- 看完會懂：要趕 7.6 的新功能，得在 7.5 的 rc 期間就被負責人收下。修正隨時可以寄。
- 位置：第 2 節，舊 `cycle` 的位置（:33–37）。
- 內容草稿：四排。mainline 收什麼、負責人的樹、你的新功能、你的修正。7.6 的 merge window 才寄，標「等 7.7」。
- 舊圖的資訊：週數進圖例。caption 的例外（新硬體的 driver）寫成圖後一句。
- ref：:38 的 `r('r-mw', '「事先」')` 改成 `r('cycle-b1', '「事先」')`。
- 依據：`2.Process.rst`「The big picture」。

#### 圖 3：next（tree，新增）
- 看完會懂：linux-next 只是把大家的樹先合起來試。進 mainline 時，Linus 是從各棵樹拉，不經過 linux-next。
- 位置：第 3 節，:53 之後、`trees` 表之前。
- 內容草稿：A 樹改了參數，B 樹用舊參數。往上合進 linux-next，編不過；往下各自被 mainline 拉走。
- 圖後一句：衝突提早幾週出現，負責人有時間先處理好。
- 依據：`2.Process.rst`「Next trees」、「How patches get into the Kernel」。

#### 圖 4：back（timeline，新增）
- 看完會懂：只修舊版，下一個版本又會帶著同一個 bug。所以修正要先進 mainline。
- 位置：第 4 節，:71 之前（講「第一條最重要」的那段要接在圖後）。
- 內容草稿：上半「假設」只修 7.4.1，7.5 又壞。下半先修 mainline，再抄回 7.4.1。
- 依據：`Documentation/process/stable-kernel-rules.rst` 第一條規則。

#### 不改的舊圖
- trees：比較各樹用途，查值表。
- base：只有兩個選項的判斷，字少，看得懂。`net` 和 `net-next` 的時間關係已由 `cycle` 教過，不再畫。

### 第 2 回 把信寄給對的人
- 最難懂的一點：`lib/*` 為什麼比不到 `lib/tests/` 裡的檔案；名單裡每個人是哪一步加進來的。

#### 圖 1：pat（tree，新增）
- 看完會懂：`lib/*` 只包到第一層，結尾是斜線的 `lib/` 才包到底。
- 位置：第 3 節，:52 之後、THE REST 的程式碼（:53）之前。
- 內容草稿：外框是假設寫 `lib/` 的範圍，內框是實際 `lib/*` 的範圍；兩個檔案各在一格。
- 圖後一句：MAINTAINERS 另有一節指名 `lib/tests/list-test.c`，所以它有自己的收件人。
- 要讀的原始碼：`scripts/get_maintainer.pl` 的 `file_match_pattern()`。

#### 圖 2：list（anim，取代 flow `src`）
- 看完會懂：名單先由改到的檔案決定，保底的那節被丟掉，最後再加上寫出 bug 的人。
- 位置：第 4 節，舊 `src` 的位置（:79–84）。
- 步驟草稿：
  1. 手上只有 patch。
  2. 讀出檔案路徑和 `Fixes:` 的 ID。主程式讀 patch 的迴圈
  3. 路徑比中 LIBRARY CODE 和 THE REST。`get_maintainers()`、`file_match_pattern()`
  4. 有別的節提供 list，THE REST 丟掉。`get_maintainers()`、`section_has_list()`
  5. 留下的那一節給出 Andrew Morton 和 linux-kernel。`add_categories()`
  6. `Fixes:` 指的 commit 給出 Bob。`vcs_add_commit_signers()`
- 結果和 :72–76 的實測一致。
- 舊圖的第三個來源（近期 git 簽名者）：:78 已經寫了，圖例也說沒畫。

#### 不改的舊圖
- sec：MAINTAINERS 一節的欄位，正好是這個圖型的用途。
- match：三個實測結果，查值表。

### 第 3 回 寫一個審得下去的 patch
- 最難懂的一點：那個 `- 1` 到底是做什麼的。沒看懂它，後面整個例子都是空的。

#### 圖 1：ring（tree，新增）
- 看完會懂：留一格不用，才分得出空和滿。少了 `- 1`，空的回 0、滿的回 1，剛好都錯。
- 位置：第 1 節，:12 之前（problem 之後第一個元素），前面加一句「先看這個函式原本要算什麼」。
- 內容草稿：三排 8 格。空、滿（放 7 筆）、假設第 8 格也放。第三排的 head 和 tail 跟空的一樣。
- 圖後一句：io_uring 用另一種做法，index 一直加、不先繞回，見 Ch22 第 1 回。
- 要讀的原始碼：`apps/ch25-lab/ch25_ring.c` 的 `ch25_ring_space()`。

#### 圖 2：hist（tree，取代 chain `hist`）
- 看完會懂：`Fixes:` 指向弄壞它的那個 commit，不是最近的那個。
- 位置：第 1 節，舊 `hist` 的位置（:24–28）。
- 內容草稿：三個舊 commit 由上往下，你的修正接在最後，虛線指回 `fa845bf9e880`。
- 舊圖的標題文字：:15–16 的輸出已經有。
- 依據：`apps/ch25-lab/setup-repo.sh`。

#### 圖 3：mid（tree，新增）
- 看完會懂：一組 patch 中間有一個編不過，`git bisect` 停在那裡時就判斷不出好壞。
- 位置：第 2 節，:39 之後、`split` 表之前。
- 內容草稿：上排「假設」第 2 個編不過；下排每一個都編得過。
- 依據：`Documentation/process/submitting-patches.rst`「Separate your changes」。bisect 的步驟在 Ch26 第 5 回，這裡不演。

#### 不改的舊圖
- split、msg、tags：查值表。第 5 節講責任歸屬，沒有形狀或過程，不加圖。

### 第 4 回 寄出前讓工具先挑毛病
- 最難懂的一點：工具有報不一定是錯，沒報也不一定有檢查。

#### 圖 1：where（tree，新增）
- 看完會懂：先看行號落在信的哪一段。落在 range-diff 的是在引用舊版，不是你這次寫的。
- 位置：第 3 節，:71 之後。
- 內容草稿：左邊信的三段（說明、diff、range-diff），右邊第 14 行真的要改，第 53、55 行是誤報（共三個警告）。
- 依據：:55–70 的實測輸出。

#### 圖 2：skip（tree，新增）
- 看完會懂：sparse 不能用時，檢查被關掉，編譯照樣成功。差別只有那一行警告。
- 位置：第 5 節，:110 之後。
- 內容草稿：先試 sparse，左邊能用就邊編邊查，右邊不能用就印警告並關掉；兩邊都到 `LD [M]` 成功。
- 要讀的原始碼：頂層 `Makefile` 的 `# Validate the checker is available and functional`、`scripts/checker-valid.sh`。

#### 不改的舊圖
- lv：查值表。第 2 節的 80 和 100 兩個數字一句話就講完，不加圖。第 4 節比較兩段輸出，不加圖。

### 第 5 回 用測試證明它修好了
- 最難懂的一點：測試在 kernel 裡 oops，為什麼後面的 case 還能跑。

#### 圖 1：tc（timeline，取代 flow `tc`）
- 看完會懂：死掉的是跑測試的那條 thread。呼叫端一直在，清理和下一個 case 照常進行。
- 位置：第 3 節，舊 `tc` 的位置（:75–81）。
- 內容草稿：最上面一條是呼叫端。下面四排是 `apps/ch25-abort` 的四個 case，各有本體、清理、結果。
- 取代理由：舊圖把 `ok / not ok` 接在本體後面，看不出清理先做、結果後印，也看不出四種結束方式的差別。
- 舊圖的資訊：清理做 suite 的 `exit` 和受管資源，:83 已寫。逾時也會回到呼叫端，寫成圖後一句。
- 要讀的原始碼：`lib/kunit/test.c` 的 `kunit_run_one_test()`、`kunit_run_case_catch_errors()`；`lib/kunit/try-catch.c` 的 `kunit_try_catch_run()`、`kunit_try_catch_throw()`。

#### 不改的舊圖
- pick：比較兩個框架，查值表。
- 第 2 節不加圖：測試登記到 section 的方式和 Ch1 第 3 回 `sec` 同一招，加一句引用。
- 第 4 節是指令輸出，不加圖。第 5 節的 fork 隔離和 `tc` 是同一個想法，:118 已經指出，不重畫。

### 第 6 回 寄出去，改到被收下
- 最難懂的一點：v2 不是把 v1 改掉，而是另外做一份，再和 v1 比。

#### 圖 1：cut（tree，新增）
- 看完會懂：信的說明和 diff 進 commit，`---` 以下的附註被丟掉，負責人再加自己的簽名。
- 位置：第 1 節，:24 那段之後。
- 內容草稿：左邊信的三段，右邊 commit 的三段。
- 依據：:19–24 的實測、`submitting-patches.rst` 講 `---` 的段落。

#### 圖 2：v2（tree，新增）
- 看完會懂：amend 做出新的 commit，所以要先用分支 `v1` 記住舊的，range-diff 才有東西可比。
- 位置：第 4 節，填好的 cover letter（:120–139）之後、解釋 `!` 和 `>` 的那段（:140）之前。
- 內容草稿：`main` 分出兩條，左邊 v1 的修正，右邊新的修正加測試。`!` 是內容有變，`>` 是新增。

#### 圖 3：thread（tree，取代 chain `thread`）
- 看完會懂：1/2 和 2/2 都直接掛在 0/2 下面；第二版是新的一串，只在內文放第一版的連結。
- 位置：第 5 節，舊 `thread` 的位置（:166–169）。
- 內容草稿：左邊第一版的串和 Rita 的回信，右邊第二版的串。
- 依據：dry-run 的實測、`Documentation/process/maintainer-netdev.rst`「The new version of patches should be posted as a separate thread」。

#### 圖 4：life（tree，取代 chain `life`）
- 看完會懂：修正從負責人的樹直接進 mainline，linux-next 只是旁邊的試合。
- 位置：第 6 節，舊 `life` 的位置（:178–185）。
- 內容草稿：五站由上往下，linux-next 放在旁邊，用虛線。
- 取代理由：舊圖把 linux-next 畫成進 mainline 之前的一站，是錯的（見正文修正 P1）。
- 舊圖的資訊：每一站加的那一行放在小字。`Cc: stable` 的條件寫成圖後一句。

#### 不改的舊圖
- wait：查值表。第 2 節的收件人用兩段實測輸出對照就夠，不加圖。

### 跨章分工（新增的主題）
- 新功能要提早一個週期被收下 Ch25 第 1 回 `cycle`；linux-next 是旁路 Ch25 第 1 回 `next`（第 6 回 `life` 引用）；修正先進 mainline 再抄回 Ch25 第 1 回 `back`。
- 樣式只包一層 Ch25 第 2 回 `pat`；收件人名單怎麼來 Ch25 第 2 回 `list`。
- 留一格分辨空和滿 Ch25 第 3 回 `ring`（index 一直加的做法在 Ch20 第 4 回 `idx`、Ch22 第 1 回 `wrap`）；中間的 commit 編不過 Ch25 第 3 回 `mid`（bisect 的過程在 Ch26 第 5 回）。
- 測試 thread 死掉、呼叫端還在 Ch25 第 5 回 `tc`；amend 與 range-diff Ch25 第 6 回 `v2`。

### 正文修正
CROSS-REVIEW.md 沒有列出 `25-dev-process` 的檔案。下面都是這次找到的，還沒改。

P1
- `ch06-send.js:182`：`life` 圖把 `linux-next` 畫在 `maintainer 的樹` 和 `mainline` 之間。原始碼依據：`2.Process.rst` 說負責人「will ask Linus to "pull" the patches … from their repositories」，linux-next 是「a snapshot of what the mainline is expected to look like」。換成新圖 `life` 就修好。

P2
- `ch05-testing.js:79–80`：`tc` 圖的 `ok / not ok` 接在 try thread 後面。實際是清理做完才印：`lib/kunit/test.c` 的 `kunit_run_one_test()` 先呼叫 `kunit_run_case_catch_errors()`（含清理），再呼叫 `kunit_print_ok_not_ok()`。換成新圖就修好。
- `ch06-send.js:17`：「照 6.4 時間軸的第 1 步做」→「照第 4 節的第 1 步做」。
- `ch06-send.js:97`：「貼上第三回那份訊息」→「貼上第 3 回那份訊息」。
- `ch04-checks.js:112`：「第 17 章的 lockdep、KASAN」→「Ch17 第 6 回的 lockdep、Ch17 第 5 回的 KASAN」。
- `ch05-testing.js:16,17,114`：`syscall` 和 :13 的「系統呼叫」混用 → 敘述統一用「系統呼叫」。英文引文不動。
- `ch05-testing.js:85` 和 `series.json` 第 5 回結論：「執行緒」→「thread」。兩處要一起改，結論才會一致。
- 搶佔、死結、映射、引用計數、描述子：全章沒有寫錯的地方。

### 主 agent 定案（2026-12-25）
- 做 16 張：第 1 回 fan、cycle、next、back；第 2 回 pat、list（動畫）；第 3 回 ring、hist、mid；第 4 回 where、skip；第 5 回 tc；第 6 回 cut、v2、thread、life。
- 正文修正全部採用，由該回製作者改；`series.json` 由主 agent 改。

### 審查與修正（2026-12-25）
- 事實審查：1 個 P1（第 3 回示範 commit message 說「會蓋掉還沒讀的資料」，實際是滿的 ring 看起來像空的），已改；在 VM 重跑 commit、checkpatch、range-diff，第 4、6 回換成新的 commit ID 和行號。4 個 P2 已修。
- 新手審查：1 個 P1（`list` 第 5 步節錄省掉 `$_ != $the_rest`，會讀反），已修。9 個 P2 修了 8 個半；`tc` 沒加「依序」箭頭，圖例和編號已說明。
- 未驗證：`skip` 左邊「sparse 能用」的路；KUnit 逾時的情形；真的寄信。
