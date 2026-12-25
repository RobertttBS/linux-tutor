# Ch26 進度

## 完成
- series.json（含 lab，lab 步驟在 shell-b2 映像跑過，答案與輸出一致）、第 1～6 回
- codeviz/26-debug-cases：intro、overview、uaf（detail）
- apps/ch26-{oops,kasan,lockdep,ftrace,bisect,lab}；輸出存在各目錄 output-*.txt
- verify/ch26-{oops,kasan,lockdep,ftrace}-b2（ok）

## 剩下
- 主 agent：README 連結、章節審查、commit

## 未確認
- ftrace 案例裡 kmemleak 掃 4 次沒報出洩漏的原因。查法：對 lab 映像用 kmemleak=scan 多掃幾次，或在 mm/kmemleak.c 的 scan_block 追是誰還指著物件。
2026-12-25：審查 4 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch26-*`、`apps/ch26-*` 的程式與輸出、`codeviz/26-debug-cases/` 的產生器，以及 `kernel/locking/mutex.c`、`kernel/exit.c`、`mm/kasan/shadow.c`。
codeviz 已逐步演過，這裡不重做：`uaf.html`、`overview.html` 演 KASAN 怎麼標記、扣住、判讀和印回報。
17 張草稿在主 agent 暫存目錄的 `plan/26-figs.js`，全部通過 `validate()` 和程式碼行比對（`node plan/26-check.js`）。每張都看過寬 390 淺色和寬 358 深色（`plan/26-shots/`）。還沒放進頁面看。
寬度一律 390。舊的 `memory`、`flow` 在手機上要左右捲，這是多張圖被取代的共同理由。
ref：全章只有 `ch01-oops.js:70` 的兩個 `data-ref`（`m-stats`、`m-x19`）要改，見第 1 回圖 2。沒有 `refs:`、`data-state`。
行號是各 `chNN-*.js` 補圖前的行號。

引用不重畫：
- 影子的比較規則（格內序號和影子比）：Ch17 第 5 回 `obj`。加在第 2 回 :39「每 8 個位元組對應 1 個影子位元組」那段後面。
- 釋放後先扣住：Ch17 第 5 回 `qr`。加在第 2 回 :60 講 quarantine 那句後面。
- lockdep 怎麼加邊、怎麼找到環：Ch9 第 5 回 `ring`。加在第 3 回 :37 講 `check_prev_add()` 的那段後面。
- 從等鎖的人找持有者：Ch17 第 6 回 `wait`。加在第 3 回 :16 後面。
- `Code:` 的五個字對回函式：Ch17 第 2 回 `words`。加在第 1 回 :55 後面。

### 第 1 回 oops
- 最難懂的一點：紀錄裡的位址不是程式的指標，要倒推兩次才到 `t->stats`；第二份回報是第一份的後遺症。

#### 圖 1：inl（tree，取代 flow `pipe`）
- 看完會懂：trace 上只有 show_show，但出錯的那段機器碼來自被併進來的 tally_line。
- 位置：第 2 節，`tally_line()` 程式碼（:37）之後。舊 `pipe`（:41–47）整張拿掉。
- 內容草稿：show_show 的機器碼分三段：+0x00 到 +0x47（第 128、129 行）、+0x48 到 +0x9f（tally_line 第 121 行）、從 +0xa0 開始（第 129、131 行）。pc 的 +0x88 落在中間。
- 依據：B2 的 `~/build/ch26-lab/b2/bug/tally.ko` 用 `objdump -dl` 看過。show_show 起點 0x78，中間段是 0xc0 到 0x117。
- 舊 caption 的資訊移到圖後一句：重編過一次，偏移就可能對到別的指令。每一版都要留下 `vmlinux` 和 `.ko`，核心的行查前者，module 的行查後者。

#### 圖 2：obj（tree，取代 memory `obj`）
- 看完會懂：從出錯的位址倒著走，影子位址 → 0x10 → `x1` 是 0 → 它讀自 `t->stats`；`t` 本身正常。
- 位置：第 3 節，舊 `obj` 的位置（:62–67）。
- 內容草稿：左邊由上往下是 `dfff800000000002`、`x0 = 0x10`、`x1 = 0`。右邊是 `x19 = ffff000011f47f00` 指著 `struct tally`，`x1` 接到 `stats` 欄位（偏移 16）。
- 舊 caption 已畫進圖。舊圖的 `x2` 指著 name，不畫。
- ref：`:70` 的 `m-stats` 改 `obj-st`，`m-x19` 改 `obj-x19`。
- 依據：`apps/ch26-oops/output-oops-b2.txt` 的暫存器，以及 :61 的 pahole 輸出。

#### 圖 3：fallout（anim，取代 chain `fallout`）
- 看完會懂：cat 死了，鎖還記著它。後來的人沿著 owner 讀到已釋放的 task_struct，然後永遠睡著。
- 位置：第 4 節，舊 `fallout` 的位置（:81–86）。
- 步驟草稿：
  1. cat 拿鎖，owner 記下它的 task_struct。`show_show()`
  2. 印到 rx 時 oops，cat 被結束，沒執行解鎖。`make_task_dead()`
  3. 沒有人替它解鎖，owner 也沒清。`do_exit()`
  4. shell 收走 cat，task_struct 經 RCU 釋放。`release_task()`、`__put_task_struct_rcu_cb()`
  5. echo 要同一把鎖，先找持有者。`mutex_can_spin_on_owner()`
  6. 讀持有者在不在跑，讀到已釋放的記憶體，KASAN 印第二份。`owner_on_cpu()`
  7. echo 睡著等，沒有人會叫醒它。`__mutex_lock()`
- 要讀的原始碼：上面的函式，在 `kernel/locking/mutex.c`、`kernel/exit.c`、`kernel/fork.c`。

#### 不改的舊圖
- head、fix：查值與比較表。

### 第 2 回 KASAN
- 最難懂的一點：同一塊記憶體換了主人而指標不知道；影子的數字怎麼換回「多寫了哪一個位元組」。

#### 圖 1：reuse（anim，取代 memory `reuse`）
- 看完會懂：刪除只斷了串列那條路，last 沒動，所以讀到下一個主人的內容。
- 位置：第 1 節，舊 `reuse` 的位置（:17–20）。
- 和 Ch17 `qr` 的分工：`qr` 教扣住多久抓得到；這張教這個案例的兩條路斷了哪一條，環境是沒開 KASAN 的 B1。
- 步驟草稿：
  1. alice、bob 都在串列上。`note_add()`
  2. open alice，last 也指著它。`cmd_write()`
  3. del：從串列拿掉。`note_del()`
  4. 釋放，last 沒清。`note_del()`
  5. add carol，拿到同一塊。`note_add()`
  6. carol 接上串列，沒有任何報錯。`note_add()`
  7. cat last 印出 carol 的內容。`last_show()`
- 依據：`output-kasan-b1.txt` 的 `opens=0 name=carol text=secret-pin-4711`。

#### 圖 2：row（tree，取代 memory `sh`）
- 看完會懂：從回報那一列算出每格管哪 8 個位元組，再看出第 14 個寫到哪裡。
- 位置：第 3 節，舊 `sh` 的位置（:42–48）。
- 內容草稿：列首 `…3900`，第 8 格是 `…3940`。四格是 00 05 fc fc。配置 13 個到 `394c`，寫 14 個到 `394d`，那是 05 那格的第 6 個。
- 依據：`output-kasan-b2.txt` 的 `>ffff0000127b3900:` 那一列和 13-byte region。箭頭的欄位對在 05 那格。
- **要和正文修正 1 一起改**，否則圖和正文的位址不同。
- 舊 caption 的資訊已畫進圖。比較規則引用 Ch17 `obj`。

#### 圖 3：life（timeline，取代 table `three`）
- 看完會懂：三段 stack 是同一塊記憶體的配置、釋放、使用三個時刻；last 比物件多活一段，錯在 note_del 沒收掉它。
- 位置：第 4 節，舊 `three` 的位置（:68–71）。
- 內容草稿：三列是記憶體、串列、last。三條直線是 note_add、note_del、last_show，標上回報裡的段名。
- 圖後一句，保留舊表：第一段回答誰在用，`Allocated by` 回答它原本是什麼，`Freed by` 回答什麼時候失效；修法通常在最後這裡。

#### 不加圖的地方
- 「只報第一份」：一句話加 `report_enabled()` 就夠，`uaf.html` 也演過。

### 第 3 回 lockdep
- 最難懂的一點：沒卡住也能報；拆鎖時漏看它順便保護的東西。

#### 圖 1：abba（timeline，取代 flow `abba`）
- 看完會懂：依序跑永遠沒事，兩段重疊才會卡住，所以靠撞到很難重現。
- 位置：第 1 節，舊 `abba` 的位置（:19–22）。
- 內容草稿：上半依序跑，兩邊都拿得到。下半同時跑，各拿一把後等對方。
- 依據：`output-lockdep-b1.txt`，兩個 pid 都是 D。

#### 圖 2：splat（tree，取代 table `read`）
- 看完會懂：回報的 trying、holding、`#1` 三段，拼起來是一個圈；`#1` 是早就跑完的另一條路。
- 位置：第 2 節，舊 `read` 的位置（:33–36）。
- 內容草稿：account_lock → do_deposit+0x4c → audit_lock → do_audit+0x48 → account_lock。
- 圖後一句，保留舊表：現在這條的起點是 `do_audit+0x34` 拿到的 audit_lock。
- 和 Ch9 `ring` 的分工：`ring` 教 lockdep 怎麼找到環；這張教回報的文字對到環的哪一段。

#### 圖 3：race（anim，取代 table `race`）
- 看完會懂：兩個 flush 都在鎖外動 last_line，舊字串放了兩次，新字串掉了一個。
- 位置：第 3 節，舊 `race` 的位置（:60–64）。
- 步驟草稿，全部在 `record_line()` 的 NAIVE 版：
  1. 兩邊都已解鎖，共用 last_line。
  2. A 放掉 X，last_line 還指著 X。
  3. B 又放一次 X，KASAN 報 double-free。
  4. A 存入 Y。
  5. B 存入 Z，蓋掉 Y。
  6. 沒有人指著 Y，洩漏。
- 依據：double-free 有實測（`output-race-naive-b2.txt`）。洩漏由程式碼推得，圖例已註明。

#### 圖 4：splice（timeline，取代 table `splice`）
- 看完會懂：配置可以重疊；交換在鎖內一前一後，所以每個舊字串只有一個人拿到。
- 位置：第 3 節，舊 `splice` 的位置（:69–73）。
- 內容草稿：A 是搬串列、配置 Y、交換、放掉 X。B 晚一步，是搬串列、配置 Z、交換、放掉 Y。下面一條是 last_line 指著 X、Y、Z。
- 圖後一句，保留舊表：鎖內只改指標，所以很快也不會睡；`kfree(p)` 也在鎖外。
- 要讀的原始碼：`do_flush()`、`record_line()` 的 FIXED 版。

#### 不改的舊圖
- owns：查「每把鎖保護什麼」的表，是這一節的手法本身。
- quiet：四種開機順序的比較表。

### 第 4 回 ftrace
- 最難懂的一點：沒有東西報錯時，怎麼從「數字不對」走到分支。
- 不加動畫：重點是並排比較，不是順序。

#### 圖 1：paths（tree，取代 flow `paths`）
- 看完會懂：拿正常的 `w 64` 當對照，`s 64` 多一次 flush，`w 0` 少了歸還。
- 位置：第 3 節，舊 `paths` 的位置（:40–46），在 `batch_handle()` 程式碼之後。
- 內容草稿：三欄對齊 batch_get、batch_fill、batch_commit、兩次 flush、batch_put。
- :37 三棵樹的原始輸出保留，那是證據。

#### 圖 2：pair（tree，新增）
- 看完會懂：用 ptr 配對 kmalloc 和 kfree，剩下的兩筆都是 `w 0`。
- 位置：第 5 節，:71 的輸出之後、:72 之前。
- 內容草稿：四列依時間排，`5128df20`、`d2420c08` 有配對，`2ee71dbd`、`a5306c27` 沒有。
- 依據：`output-ftrace-b2.txt` 的 tracepoint 段。**要和正文修正 2 一起改**。

#### 不改的舊圖
- tools：兩種工具的比較表。

### 第 5 回 bisect
- 最難懂的一點：一個判定錯了，後面每一步都往錯的那邊找；遮罩為什麼印出那個順序。

#### 圖 1：judge（tree，取代 table `rc`）
- 看完會懂：四個問題要照順序問，每個出口回哪個結束碼、git 會做什麼。
- 位置：第 2 節，舊 `rc` 的位置（:28–32）。
- 內容草稿：編不過 → 125 跳過；核心報錯 → 1；沒印 done → 255 停下；沒印 PASS → 1；都過 → 0。
- 舊表的範圍（1–127、128 以上）移到圖例。
- 要讀的原始碼：`apps/ch26-bisect/test.sh`。

#### 圖 2：hist（timeline，取代 chain `hist`）
- 看完會懂：第 8 版算 bad 就往左縮到第 8 版；跳過就往右縮到第 11 版。
- 位置：第 3 節，舊 `hist` 的位置（:47–53）。
- 內容草稿：16 格版本，下面兩組長條是每一步之後剩下的範圍。順序是 8、4、6、7 和 8、9、13、11、10。
- 圖後一句，保留舊圖：第 4 版 `fd07d30` 把容量改 6，單獨沒問題。
- 依據：`output-bisect.txt` 兩次 `git bisect run`。

#### 圖 3：mask（anim，取代 table `mask`）
- 看完會懂：編號遮掉中間那一位，只剩第 0、1、4、5 格，所以同一格被讀兩次，印出 `m7 m8 m7 m8 m9 m10`。
- 位置：第 4 節，舊 `mask` 的位置（:64–66）。
- 步驟草稿，1–6 在 `push_write()`，7–8 在 dump 的 show 函式，都經過 `ring_slot()`：
  1. 容量 6，遮罩 5。
  2. m1、m2 進第 0、1 格。
  3. m3、m4 又進第 0、1 格，蓋掉前兩則。
  4. m5、m6 進第 4、5 格。
  5. m7、m8 又進第 4、5 格。
  6. m9、m10 進第 0、1 格；第 2、3 格還空著。
  7. 讀編號 4、5，得到 m7、m8。
  8. 讀編號 6 到 9，得到 m7、m8、m9、m10。
- 圖後一句，保留舊表：用 `% 6` 時編號 0 到 7 會對到 0、1、2、3、4、5、0、1。
- 要讀的原始碼：`patches/0011-*.patch`，加 `patches/0001-*.patch` 的讀取迴圈。

#### 不改的舊圖
- kp：查值表。

### 第 6 回 修正與測試
- 最難懂的一點：修好後的綠燈本身不是證據；看到問題的地方通常不是要改的地方。
- 不加動畫：兩件事都是比較。

#### 圖 1：red（tree，新增）
- 看完會懂：只看修好之後，好測試和壞測試一樣是綠的；修之前也跑一次才分得出來。
- 位置：第 1 節，:18 之後、conclude 之前。
- 內容草稿：三列是 regress.sh（FAIL → PASS，實測）、假設迴圈沒跑到、假設檢查已關掉（都是 PASS → PASS）。
- 要讀的原始碼：`apps/ch26-bisect/regress.sh`、`output-fix.txt`。

#### 圖 2：src（tree，新增）
- 看完會懂：五個案例裡，看到問題的地方都不是要改的地方，所以拿到現場後要往回找。
- 位置：第 5 節，:88「共同的骨架是四步」之後。
- 內容草稿：show_show → tally_reset；last_show → note_del；mm.h:322 → do_flush；outstanding=2 → batch_handle；dump 順序 → 容量 6 加遮罩兩個 commit。

#### 不改的舊圖
- cand、tempt、msg、all、entry：比較與查值表。

### 跨章分工（新增的主題）
- 除錯案例：從影子位址倒推到壞的欄位 Ch26 第 1 回 `obj`；併進來的函式不在 trace 上 Ch26 第 1 回 `inl`；持鎖的 task 死掉、鎖還記著它 Ch26 第 1 回 `fallout`；同一塊記憶體換主人（沒開 KASAN）Ch26 第 2 回 `reuse`；從回報那一列算出越界的位元組 Ch26 第 2 回 `row`；指標比物件多活一段 Ch26 第 2 回 `life`；兩個 task 各拿一把鎖互等的時間軸 Ch26 第 3 回 `abba`；splat 文字對到環的哪一段 Ch26 第 3 回 `splat`；拆鎖後兩邊搶同一個指標 Ch26 第 3 回 `race`、`splice`；用 ptr 配對找洩漏 Ch26 第 4 回 `pair`；bisect 判錯一步 Ch26 第 5 回 `hist`；容量不是 2 的次方卻用遮罩 Ch26 第 5 回 `mask`；測試先紅再綠 Ch26 第 6 回 `red`。

### 正文修正
沒有找到 P1。
1. P2 `ch02-kasan.js:27、:32、:40、:41`：位址 `ffff00000adc08e0` 來自另一次開機，`apps/ch26-kasan/` 的輸出檔裡找不到，讀者無法對照。:86 卻說完整輸出在那裡。改成 `output-kasan-b2.txt` 的值：
   - :27、:32：`ffff0000127b3940`，範圍 `[ffff0000127b3940, ffff0000127b394d)`。
   - :40：`>ffff0000127b3900: fc fc fc fc fc fc fc fc 00 05 fc fc 00 04 fc fc`，`^` 移到 05 下面。
   - :41：「最後四格」改成「第 8 到 11 格（從 0 數）」。
2. P2 `ch04-ftrace.js:71、:72`：ptr `29d1dce2`、`de8f817e`、`b558e6ff`、`267be986` 也不在輸出檔。改成 `output-ftrace-b2.txt` 的 `5128df20`、`2ee71dbd`、`d2420c08`、`a5306c27`。:72 說「位址可能馬上被重用」，可以補依據：`output-ftrace-b3.txt` 的 `1db63f46` 釋放後，下一次 kmalloc 就拿到它。
3. P2 `ch04-ftrace.js:13`：「所以任何時候都要 `outstanding == 0`」。請求處理到一半時是 1，而且 `stats_show()`（`batch.c:109`）讀的時候沒拿 `batch_lock`。改成「沒有請求正在處理時」。
4. P2 `ch01-oops.js:89`：「前一節看到的 `die()`」。`die()` 在第 1 節，這裡是第 4 節。改成「第 1 節看到的」。
5. 用詞 `ch02-kasan.js:81`：「reference count」改「引用計數」。
6. 用詞：「第一回」（`ch03-lockdep.js:90`）、「第三回」（`ch05-bisect.js:76`、`ch06-fix-and-test.js:35`）、「第二回」（`ch06-fix-and-test.js:56`）改成「第 N 回」的阿拉伯數字寫法。
7. 引用 `ch03-lockdep.js:9`：「原理在 Ch9、用法在 Ch17」改成「Ch9 第 5 回、Ch17 第 6 回」。
- 「搶占」「死鎖」「對映」「描述符」0 處。
- CROSS-REVIEW.md 裡本章要改的只有 B5（`ch03-lockdep.js:39`），已經改好。

### 主 agent 定案（2026-12-25）
- 做 17 張：第 1 回 inl、obj、fallout（動畫）；第 2 回 reuse（動畫）、row、life；第 3 回 abba、splat、race（動畫）、splice；第 4 回 paths、pair；第 5 回 judge、hist、mask（動畫）；第 6 回 red、src。
- 正文修正全部採用，由該回製作者改；`series.json` 由主 agent 改。
- 行號以引文重新定位：全書用詞統一會改到正文。

### 審查紀錄（補圖）
- 事實審查：圖 0 P1；正文 1 P1 已修（第 4 版只在第一次 bisect 測過）；7 P2 已改。
- 新手審查：2 P1 已修（splat 的小字改成 do_audit 想拿／握著；obj 標出兩個 16 只是巧合、箭頭加「讀自」「指向」）。P2 多數已改。
- 製作時發現的正文錯誤：B2 那次 alice 的 `note` 由 KFENCE 扣著，不是 KASAN quarantine，已改。
- 未驗證：沒有重跑 VM；race 第 5 步的洩漏、hist 第 2、3、5、12、14、15 版的顏色由程式碼推得；KFENCE 物件在 multi_shot 下不會有 KASAN 回報，只依原始碼。
