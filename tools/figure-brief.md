# 補圖 subagent 共用說明

repo：`/Users/robert/Desktop/linux-tutor`。原始碼：`/Volumes/LinuxSrc/linux`（v7.4，只讀）。
讀者：修過作業系統課、沒讀過 Linux 原始碼的大學生和碩士生。目標：每個真正難懂的地方都有一張好圖，不湊數。

## 所有角色的限制
- 主 agent 和 subagent 都不用 agy、Gemini、`delegate-agy`。
- 不得再派 subagent。不執行 git。不 push、不公開、不發佈 Artifact。
- 不刪除不是你建立的東西。不停掉不是你啟動的程式。
- 指令被權限系統拒絕時不繞過，寫在回報裡。同一問題兩種做法都失敗：停下來，標「未確認」，寫在回報裡。
- 開 Chrome 一律經過 `tools/shot.js`（用法在檔案開頭）。暫存檔放主 agent 給你的暫存目錄。
- 截圖用 Read 工具親眼看，不能只看指令成功。`--full` 的長圖縮小後看不清楚，改用 `--sel` 截單一元素。
- 不貼檔案內容。回報用繁體中文、短句，40 行以內，最後三行是 `VERIFIED:`、`NOT VERIFIED:`、`SURPRISES:`。

## 選圖規則
| 讀者的困難 | 圖型 |
|---|---|
| 順序，或東西移動到哪裡 | `anim`，每回最多 1 個 |
| 形狀，或誰指向誰 | `tree`、`flow` 或 `memory` |
| 時間重疊 | `timeline` |
| 比較屬性、查值 | 保留 `table` |
| 表格其實在描述形狀或過程 | 用圖取代，不要兩個都留 |

- 先寫完「看完這張圖，讀者會懂＿＿」。寫不出來就不加圖。
- 一張圖只教一件事。圖要比旁邊的文字好懂，不是把文字放進方塊。
- 圖型的資料格式：`tools/code-story/references/api.md` 的「Figures」。範本：`codestory/02-data-structures/ch03-*.js` 的 `rot`、`codestory/04-process/ch03-*.js` 的 `cow`、`codestory/10-rcu-percpu/ch02-*.js` 的 `gp`。

## 跨章分工
下列主題已分配，不要重畫，需要時在正文引用「ChN 第 M 回」（產生器會變成連結）：
- sp/x0 交換檢查 stack 溢出：Ch4 r4 `swap`（anim）
- seqcount 讀寫重疊：Ch5 r5 `ov`（timeline）。Ch14 r2、Ch16 r2 引用
- pick_eevdf 剪枝：Ch2 r3 `prune` 教「摘要能跳過子樹」；Ch6 r3 `tree` 教實測數字與 `curr` 不在樹裡
- filemap_get_entry「為什麼要再讀一次」：放 Ch13（timeline）；Ch2 r4 不做
- RCU 刪除串列節點：Ch10 r1 重點是「讀者正站在被刪的節點上」；一般插入在 Ch2 r1 `ins`
- lock_vma_under_rcu 細節：Ch12 r2；Ch2 r5 只教 maple tree 節點 `mn`
- initcall 登記收集：Ch1 r3 `sec`；Ch3 r5 `l` 只講兩個迴圈分段
- exec/fork 回到 user：Ch4 r2 `first`（抄父的現場）、Ch3 r5 `exec`（execve 填現場）
- 開機換 page table：Ch3 r2 `ttbr`；Ch12 避開
- 一般檔案 i_fop → f_op：codeviz/01-overview；字元裝置換手：Ch1 r4 `hop`
- 系統呼叫與訊號：Ch5 r4 `sig`、`lost`；例外表 fixup：Ch5 r3 `fix`（Ch12、Ch17 引用）
- static key 改指令：Ch1 r5 `flip`、`wait`；ftrace 函式入口：Ch17 r3 `site`
- lazy mm：Ch4 r5 `lazy`；on_cpu 等待：Ch4 r5 `oncpu`（Ch6 r4 避開）
- 讀者與寬限期：Ch10 r2 `gp`
- full／lazy 搶佔時機：Ch6 第 5 回 `when`；`preempt_count` 與 need_resched 反著存：Ch6 第 5 回 `pc`。
- 「先檢查再宣告會漏叫」：Ch7 第 2 回 `miss`（只教程式順序，barrier 在 Ch9）；鎖住 rq 後要再比一次：Ch7 第 1 回 `again`。
- seqcount 讀寫重疊：Ch5 第 5 回 `ov` 已完成，可以引用。
- IRQ stack 切換：Ch8 第 1 回 `stk`；`preempt_count` 分欄（看現在是哪種脈絡）：Ch8 第 1 回 `pc`。
- 先清空待辦再開中斷：Ch8 第 3 回 `take`；softirq 等鎖的死鎖：Ch8 第 3 回 `dead`（Ch9 引用）；旗標只有一格、多次合併成一次：Ch8 第 4 回 `merge`。
- store buffer（兩邊都讀到舊值）：Ch9 第 2 回 `sb`；lockdep 的鎖順序成環：Ch9 第 5 回 `ring`（Ch17、Ch26 引用）；RT 的鎖等級：Ch9 第 6 回 `nest`。同一顆 CPU 等自己手上的鎖只畫在 Ch8 第 3 回 `dead`。
- RCU：釋出指標的順序 Ch10 第 1 回 `pub`；葉節點往上回報 Ch10 第 3 回 `up`；被搶走的讀者 Ch10 第 4 回 `blk`；SRCU 兩組計數 Ch10 第 5 回 `flip`；per-CPU 位址換算 Ch10 第 6 回 `pa`。
- 記憶體配置：水位高低 Ch11 第 1 回 `wm`；pcp 只試鎖 Ch11 第 3 回 `re`；叫醒 kswapd 後不等 Ch11 第 4 回 `k`；搬頁 Ch11 第 4 回 `cp`；slab 各層換陣列 Ch11 第 5 回 `barnf`；固定庫存 Ch11 第 6 回 `mp`；`fs_reclaim` 當成鎖 Ch11 第 6 回 `dd`（Ch17 第 6 回可引用）。
- 虛擬記憶體：VMA 寫鎖一次全解 Ch12 第 1 回 `wl`；加計數後再比號碼 Ch12 第 2 回 `door`；兩人補同一頁 Ch12 第 3 回 `race`；換頁先清 PTE Ch12 第 4 回 `ord`；anon_vma 反查 Ch12 第 5 回 `av`；ASID 換世代 Ch12 第 6 回 `asid`；先失效再釋放頁 Ch12 第 6 回 `early`。
- 記憶體回收：加引用後再讀一次格子 Ch13 第 1 回 `again`；預讀記號 Ch13 第 1 回 `win`；寫回前改唯讀 Ch13 第 2 回 `mk`；low／high 遲滯 Ch13 第 3 回 `wm`；refault distance Ch13 第 4 回 `rd`；換出換入 Ch13 第 5 回 `swp`；OOM 分母 Ch13 第 6 回 `score`。
- VFS 與區塊層：file／dentry／inode 誰共用誰 Ch14 第 1 回 `share`；共用目錄的計數誰在寫 Ch14 第 2 回 `hot`；等一頁的內容 Ch14 第 3 回 `wait`；丟快取和釋放區塊的競爭 Ch14 第 3 回 `inv`；切割共用片段清單 Ch14 第 4 回 `sp`；plug 合併 Ch14 第 4 回 `plug`；tag Ch14 第 5 回 `tag`；停佇列和重啟 Ch14 第 5 回 `stop`（Ch24 引用）。
- 裝置模型：先登記再掃 Ch15 第 3 回 `cross`；移除時等讀者走完 Ch15 第 1 回 `drain`；失敗從哪一格退 Ch15 第 4 回 `ladder`；延後重試 Ch15 第 5 回 `q`；`__free`、devm、引用計數各管多久 Ch15 第 6 回 `span`（Ch23–Ch25 引用）。
- 時間與 timer：中斷訊號一直拉著、先遮再改 Ch16 第 1 回 `lvl`；計數器繞回用相減比較 Ch16 第 2 回 `turn`；兩份資料輪流改 Ch16 第 2 回 `latch`；拆 timer 要等 callback Ch16 第 3 回 `gone`；期限不漂移 Ch16 第 4 回 `fwd`；負責人放下與接手 Ch16 第 5 回 `duty`；替睡著的 CPU 代跑 Ch16 第 6 回 `pull`。
- 除錯工具：先佔格子再填、讀者停在沒定稿的格子 Ch17 第 1 回 `nmi`；沿 fp 回溯、葉函式少一層 Ch17 第 2 回 `leaf`；從返回位址找到 ops Ch17 第 3 回 `tramp`；原指令搬去別處執行 Ch17 第 4 回 `xol`、`rel`；KASAN 影子怎麼比 Ch17 第 5 回 `obj`；釋放後先扣住 Ch17 第 5 回 `qr`；從等鎖的人找到持有者 Ch17 第 6 回 `wait`。
- 網路收送：加 header 只移 `data` Ch18 第 1 回 `push`；clone 與寫之前複製 Ch18 第 2 回 `cow`；所有權位元與「漏掉再輪一次」Ch18 第 3 回 `own`、`who`；併包只搬指標 Ch18 第 4 回 `merge`；停佇列後再看一次（不拿鎖）Ch18 第 5 回 `race`；一批只通知一次 Ch18 第 6 回 `hand`。
- TCP：節點被重用、跟著走錯串列 Ch19 第 1 回 `nulls`；半開連線到 accept 的物件 Ch19 第 1 回 `hs`；放手前清欠帳、長度最後才歸零 Ch19 第 2 回 `drain`；補洞與 SACK Ch19 第 3 回 `ofo`；分身送出、本尊等確認 Ch19 第 4 回 `move`；TLP 與 RTO Ch19 第 4 回 `tail`；PRR Ch19 第 5 回 `prr`；callback 比 init 早 Ch19 第 5 回 `early`；三層記帳 Ch19 第 6 回 `tiers`。
- XDP：描述資訊抄進 buffer 的 headroom Ch20 第 2 回 `frm`；page pool 兩層 Ch20 第 2 回 `pp`；先排入、poll 結束前沿 flush list 送 Ch20 第 3 回 `bulk`；poll 本身就是保護範圍 Ch20 第 3 回 `safe`；ring 索引一直加、相減分滿和空 Ch20 第 4 回 `idx`；先要歸還的名額再送 Ch20 第 4 回 `cq`；換 buffer 來源前先清空 ring Ch20 第 5 回 `swap`；arm64 核心映像在 vmalloc 區間 Ch20 第 5 回 `kimg`；送出中的頁留一份引用 Ch20 第 6 回 `hold`。
- eBPF：用名字改位移 Ch21 第 1 回 `relo`；沒有持有者後還要等正在跑的 CPU Ch21 第 1 回 `hold`；借一筆記一筆 Ch21 第 2 回 `bill`；舊狀態裝得下新狀態 Ch21 第 3 回 `cover`；事後往回補標記 Ch21 第 3 回 `mp`；放寬迴圈變數 Ch21 第 4 回 `wd`；JIT 三趟 Ch21 第 5 回 `jit`；換下的元素馬上重用 Ch21 第 6 回 `upd`；資料頁接兩次 Ch21 第 6 回 `mm`。
- io_uring：核心抄一次再檢查 Ch22 第 2 回 `fetch`；做完、寫入、公開分三步 Ch22 第 2 回 `batch`；喚醒和取消搶所有權 Ch22 第 3 回 `own`；CQ 滿了保住順序 Ch22 第 4 回 `ovf`；取消不等於可以釋放 Ch22 第 4 回 `free`；multishot 與緩衝區環 Ch22 第 5 回 `br`；zero-copy 兩個 CQE Ch22 第 6 回 `zc`。
- cgroup 與 namespace：一個行程多個號碼 Ch23 第 1 回 `pid`；先關入口再清場 Ch23 第 1 回 `zap`；掛載傳播 Ch23 第 2 回 `peer`；自己持有自己所在的容器形成環 Ch23 第 2 回 `loop`；capability 往上找 Ch23 第 3 回 `walk`；共用指標組合 Ch23 第 4 回 `set`；fork 和搬組互斥 Ch23 第 4 回 `fk`；中介指標一次過繼 Ch23 第 4 回 `die`；`cpu.max` 延後節流 Ch23 第 5 回 `th`；OOM 掃描範圍 Ch23 第 5 回 `scope`；疊層查找 Ch23 第 6 回 `ov`；open 時整檔複製 Ch23 第 6 回 `cu`；換根 Ch23 第 6 回 `pr`。
- KVM 與 virtio：讀一次裝置要兩次 `KVM_RUN` Ch24 第 1 回 `proto`；存 host、載 guest Ch24 第 2 回 `rt`；檢查後才到的要求靠 IPI 拉出 Ch24 第 3 回 `kick`；兩段位址轉換 Ch24 第 4 回 `two`；拿頁不上鎖、寫入前比序號 Ch24 第 4 回 `race`；LR 分批裝填 Ch24 第 5 回 `lr`；vCPU 睡著由 hrtimer 代班 Ch24 第 5 回 `bg`；門檻落在新放的範圍才通知 Ch24 第 6 回 `need`。
- 開發流程：linux-next 是旁路 Ch25 第 1 回 `next`；修正先進 mainline 再抄回 Ch25 第 1 回 `back`；收件人名單怎麼來 Ch25 第 2 回 `list`；留一格分辨空和滿 Ch25 第 3 回 `ring`；中間的 commit 編不過 Ch25 第 3 回 `mid`；測試 thread 死掉、呼叫端還在 Ch25 第 5 回 `tc`；amend 與 range-diff Ch25 第 6 回 `v2`。
- 除錯案例：從影子位址倒推到壞的欄位 Ch26 第 1 回 `obj`；併進來的函式不在 trace 上 Ch26 第 1 回 `inl`；持鎖的 task 死掉、鎖還記著它 Ch26 第 1 回 `fallout`；同一塊記憶體換主人（沒開 KASAN）Ch26 第 2 回 `reuse`；從回報那一列算出越界的位元組 Ch26 第 2 回 `row`；指標比物件多活一段 Ch26 第 2 回 `life`；兩個 task 各拿一把鎖互等的時間軸 Ch26 第 3 回 `abba`；splat 文字對到環的哪一段 Ch26 第 3 回 `splat`；拆鎖後兩邊搶同一個指標 Ch26 第 3 回 `race`、`splice`；用 ptr 配對找洩漏 Ch26 第 4 回 `pair`；bisect 判錯一步 Ch26 第 5 回 `hist`；容量不是 2 的次方卻用遮罩 Ch26 第 5 回 `mask`；測試先紅再綠 Ch26 第 6 回 `red`。

## 規劃者（只讀不改專案檔案）
1. 讀完整章：`series.json`、每一個 `chNN-*.js`、`progress.md`，並看 `codeviz/<章>/` 有哪些逐步頁（不要做一樣的東西）。
2. 先看上面的「跨章分工」。每一回認真檢查每一節和每一張舊圖。對照原始碼確認步驟草稿是對的。
3. 把計畫寫到主 agent 指定的檔案，格式如下。這份會直接貼進 `progress.md`，製作者只看它和正文，所以要能獨立讀懂。

```
### 第 N 回 <回名>
- 最難懂的一點：…
#### 圖 1：<圖 id>（<圖型>，新增｜取代 <舊圖 id>｜修改 <舊圖 id>）
- 看完會懂：…
- 位置：第 x 節，在哪一段之後
- 步驟或內容草稿：…（anim 逐步寫：這一步變了什麼、為什麼）
- 要讀的原始碼：`路徑` 的 `函式()`
#### 不改的舊圖：<id>：一句理由
```
   不加圖的回寫「不加圖：<理由>」。通常每回 1–3 張。

## 製作者（一回一個）
1. 讀 `codestory/<章>/progress.md` 的「補圖」段中你那一回、整個 `chNN-*.js`、api.md 的「anim、tree、timeline」。
2. 只能改自己那一回的 `chNN-*.js`。不改 `series.json`、`progress.md`、HTML、`tools/`。不跑 `build.js`。
3. 每一步先讀原始碼再畫。程式碼行照抄。省略、簡化、不按比例的地方寫進 `legend`。`legend` 最多三句，其餘移到圖後正文。程式碼框的幾行來自不同函式時，在 `legend` 寫「程式碼節錄自 N 個函式」。節錄 `if (…) {` 時，裡面的 `return`／`break`／`goto` 不能省略（縮排 4 格列在下一行），否則讀者會把下一行當成條件成立時執行，意思正好相反。有條件才執行的行，也要把條件那一行列出來。計畫和原始碼不同時，以原始碼為準並回報。
4. 先在暫存目錄寫 `fig.js`（`module.exports = {type:…}`），用 `node tools/shot.js fig fig.js fig.png` 反覆看到滿意，再寫進 `chNN-*.js`。
5. `width` 盡量不超過 390。標籤用日常用語，程式碼行用真名。圖和正文對同一個東西用同一個名稱。
6. 圖前用一句 `.p()` 說要看什麼，圖後一句接上結論。取代舊圖時，把指向舊圖的 `r()`、`data-ref`、`refs` 改指新圖或移除。其他正文不改；發現正文有錯就寫在回報裡。
7. 驗收，全部做完才回報：
   - `node --check` 通過。`tools/try-chapter.sh codestory/<章>/chNN-….js <暫存目錄>` 成功。
   - 對試建出的 HTML 用 `tools/shot.js page <html> out.png --sel '#fig-<圖id>'` 看桌機、`--width 390`、`--theme dark`。手機版面以這個為準。
   - 用 `tools/shot.js fig <html>#<圖id>` 逐步看：標籤完整、箭頭指對、不重疊、程式碼行和變化相符、一步只變一件事。`flow`、`memory`、`table` 用 `page --sel` 看。
8. 回報：加了什麼、取代什麼、讀了哪些原始碼函式、未確認的事項、正文的錯誤（檔案:行）。

## 事實審查（只讀不改，沒參與製作）
- 範圍：這一章「補圖」段列出的每一張圖。逐步、逐個標籤、逐個箭頭對原始碼。注意順序、鎖、條件與 config、「一律／只有」這類全稱說法。
- 每個問題寫：圖 id、第幾步、圖說什麼、原始碼實際是什麼（檔案:行）、建議改法。
- P1：讀者會學到錯的東西。P2：不精確但不會誤導。沒有問題的圖也要列出你核對了什麼。

## 新手審查（只讀不改，沒參與製作）
- 扮演修過 OS 課、沒讀過 Linux 原始碼的學生。
- 先只看圖：用 `tools/shot.js` 截每一張圖，**還沒讀正文和計畫之前**，把「我從這張圖理解到什麼」逐張寫進暫存檔。
- 再讀 `progress.md` 的「看完會懂」和圖前後的正文，逐張比對。
- P1：理解和「看完會懂」不相符，或圖沒有比文字好懂。P2：看懂了但有小阻礙（標籤、顏色、位置、手機上字太小）。每項寫圖 id、步驟、哪裡卡住、建議改法。

## codeviz 版面檢查（一章一個）
1. 先跑 `node tools/shot.js audit codeviz/<章>/*.html --width 390`，再跑一次 `--width 1200`。
2. 每一頁都截圖親眼看，桌機和 390px，逐步的頁每一步都看（`--eval` 可以換步）。找：箭頭穿過文字、標籤截斷、元素重疊、390px 橫向溢出。
3. 只能改該章的 `codeviz/<章>/` 裡的 `gen-*.js`、`layout.js` 這類來源檔，不直接改 HTML。用 `node tools/code-walkthrough/scripts/build.js codeviz/<章>` 重建，要 0 fail。不改技術內容。
4. 成因在共用模板 `tools/code-walkthrough/` 時不改，寫進回報：哪一段、怎麼改、影響哪些頁。
