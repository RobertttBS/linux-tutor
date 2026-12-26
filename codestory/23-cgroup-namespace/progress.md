# Ch23 進度

- 回 1–6 完成；series.json 含整章 lab。
- codeviz/23-cgroup-namespace：intro、overview、charge（detail）完成。
- lab：apps/ch23-lab（build.sh、run.sh）。
- 量測：verify/ch23-{ns,pidns,user,cg,cpu,mem,high,ovl,seccomp}-b3（build b3）。

## 未確認
- 回 2：socket fd 傳出後 netns 不拆；cleanup_net 批次處理。
- 回 4：搬 cgroup 後舊頁不重新記帳；rmdir 後 page cache 過繼給父層。
- 回 6：set_active_memcg() 的歸帳差異。

## 待主 agent
- 審查、commit、README 連結。
2026-12-25：審查 2 個 P1 與 P2 已修。本章完成。

## 補圖

規劃時讀過：第 1–6 回全部、`series.json`、`progress.md`、`verify/ch23-*` 的預期輸出、`apps/ch23-lab/box.c`、`codeviz/23-cgroup-namespace/` 的產生器，以及下面列出的原始碼函式。
codeviz 已逐步演過，這裡不重做：`charge.html` 演 `try_charge_memcg()` 的 stock、超限、回收、drain、重試、memcg OOM；`overview.html` 演缺頁到記帳、挑人、`memory.high` 欠帳的全程。
24 張草稿在主 agent 暫存目錄的 `plan/23-figs.js`，全部通過 `validate()` 和程式碼行比對（`node plan/23-check.js`）。每張都看過寬 390 淺色和寬 358 深色（`plan/23-shots/`、`plan/23-shots/dark/`）。還沒放進頁面看。
寬度一律 390。舊的 `flow`、`memory` 在手機上最少 680px，要左右捲，這是多張圖被取代的共同理由。
行號是各 `chNN-*.js` 補圖前的行號。沒有 `r()` 呼叫，也沒有 `data-state`；要改的 `refs:` 逐回列出。
如果要減量，先不做：第 3 回 `cred`、第 4 回 `obj`、第 6 回 `sec`。

引用不重畫：
- 失敗時從哪一格退：Ch15 第 4 回 `ladder`（第 1 回第 2 節用）。
- `__free`、devm、引用計數各管多久：Ch15 第 6 回 `span`。可在第 2 回 :61 後加一句引用。
- 回收和 OOM 分數：Ch13 第 3 回、第 6 回 `score`（第 5 回正文已有 Ch13 連結）。
- Ch6 第 4 回的 `pl`、`dq` 是放置和延後移出，**不是** `cpu.max` 頻寬限制。Ch6 沒有畫頻寬限制，所以第 5 回 `th` 要自己畫。

### 第 1 回 換一組指標，就換一個世界
- 最難懂的一點：一個行程可以同時有兩個號碼；以及「換一種 namespace」時其他種類怎麼繼續共用。

#### 圖 1：ref（tree，新增）
- 看完會懂：換一種 namespace 時多一個 nsproxy，但沒換的種類仍然指到同一份。
- 位置：第 1 節，:15 之後、`t` 表之前。
- 內容草稿：A、B → nsproxy 甲（count 2）；C → 乙（count 1）。甲、乙各有自己的主機名稱，IPC 指到同一份。
- 要讀的原始碼：`include/linux/nsproxy.h` 的 `struct nsproxy`；`kernel/nsproxy.c` 的 `create_new_namespaces()`、`copy_namespaces()`。

#### 移除 flow `u`（不畫新圖）
- 理由：和 Ch15 第 4 回 `ladder` 教同一件事，四格橫排在手機要捲。
- :40 句尾接：「後面還有 cgroup、net、time，規則一樣。同樣的退法見 Ch15 第 4 回。」（舊 caption 的資訊移到這裡）

#### 圖 2：pid（tree，取代 memory `pid`）
- 看完會懂：只有一個 struct pid，裡面每層一格號碼；每層各有一張對照表，用自己的號碼找到同一個東西。
- 位置：第 3 節，舊 `pid` 的位置（:60–62）。
- 內容草稿：左邊兩張對照表（主機查 207、新 namespace 查 1），右邊同一個 struct pid 的 `numbers[0]`、`numbers[1]`。
- 圖後一句，保留舊 caption：每一層 PID namespace 有自己的 slab cache，大小剛好。
- 要改的 ref：:55 `refs: ['n0', 'n1']` → `['pid-n0', 'pid-n1']`；:59 `refs: ['n1']` → `['pid-n1']`。
- 要讀的原始碼：`kernel/pid.c` 的 `alloc_pid()`、`pid_nr_ns()`。

#### 圖 3：zap（anim，新增）
- 看完會懂：先關入口再清場，才不會漏掉外面的行程 fork 進來的新行程。
- 位置：第 4 節，:80 之後。
- 步驟草稿：
  1. init 要結束，裡面還有 2、3 號。
  2. 關入口，不再配號碼。`disable_pid_allocation()`
  3. 3 號這時 fork，失敗。`alloc_pid()`，回 `-ENOMEM`
  4. 從 2 號起逐一送 SIGKILL。`zap_pid_ns_processes()`
  5. init 等它們結束、收屍。`kernel_wait4()`
  6. 只剩 init 自己，才能結束。`zap_pid_ns_processes()`
- 注意：第 3 步的函式不在圖的程式碼框（另一個檔案），所以不亮行。

#### 圖 4：two（tree，取代 flow `two`）
- 看完會懂：準備期間行程一直指著舊的那份，所以失敗時不用還原。
- 位置：第 5 節，舊 `two` 的位置（:94–97）。
- 內容草稿：上半準備，行程 → 舊的，草稿沒人指。下半提交，行程 → 原本的草稿。
- 圖後一句，保留舊圖的函式名：`prepare_nsset()` 建草稿，`validate_ns()` 檢查，`commit_nsset()` 提交，失敗走 `put_nsset()`。
- 要讀的原始碼：`kernel/nsproxy.c` 上面四個函式和 `switch_task_namespaces()`。

#### 不改的舊圖
- t：八種 namespace 的查值表。

### 第 2 回 掛載表和網路堆疊各一份
- 最難懂的一點：掛載表已經各有一份，掛載卻還會傳回主機。

#### 圖 1：tree（tree，取代 flow `tree`）
- 看完會懂：複製的是掛載點，檔案系統仍是同一個；子多掛的那一列只在子的表裡。
- 位置：第 1 節，舊 `tree` 的位置（:15–18）。
- 內容草稿：左父、右子，各有 `/`、`/data`，指到中間同一個檔案系統；子多一列 `/tmp`。
- 要讀的原始碼：`fs/namespace.c` 的 `copy_mnt_ns()`、`clone_mnt()`。

#### 圖 2：peer（anim，取代 table `prop`）
- 看完會懂：複製後兩邊還在同一組，所以會傳回去；先改 private 才真的分開。
- 位置：第 2 節，舊 `prop` 的位置（:26–27）。舊表其實在描述過程。
- 步驟草稿：
  1. 父的 `/shared` 是 shared。
  2. 子 unshare，副本留在同一組。`clone_mnt()`
  3. 子在 d0 掛 tmpfs。
  4. 掛載被複製給同組，父也看到。`attach_recursive_mnt()` → `propagate_mnt()`
  5. 第二個子行程先改成 private。
  6. 掛 d1，不複製。`attach_recursive_mnt()`
- 圖後一句，保留舊表的實測：直接 `mount`，父看得到 `/shared/d0/mark`；先 `mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)` 再掛，父得到 `ENOENT`。
- 第一個子行程結束後 d0 仍在父的表裡，和 `do_prop()` 的實測順序相符（先 `reap` 再 `access`）。

#### 圖 3：grid（tree，新增）
- 看完會懂：新 namespace 補一欄，新模組補一列，所以載入先後都沒關係。
- 位置：第 4 節，:48 之後、`pn` 之前。
- 內容草稿：三欄 namespace、三列模組，加一欄藍色（新建）、一列黃色（晚載入）。
- 要讀的原始碼：`net/core/net_namespace.c` 的 `setup_net()`、`__register_pernet_operations()`、`ops_init()`。

#### 圖 4：loop（tree，新增）
- 看完會懂：核心 socket 如果持有引用，就會繞成一圈，namespace 永遠拆不掉。
- 位置：第 5 節，:61 之後、`life` 表之前。
- 內容草稿：上半「假設」三格成環。下半實際：歸零 → exit → 關 socket → 釋放。
- 要讀的原始碼：`net/core/sock.c` 的 `sk_alloc()`；`cleanup_net()`。

#### 不改的舊圖
- pn：只講私有資料從哪個欄位取，是欄位清單。
- life：查值表，`refs` n-user、n-kern 不動。
- 第 3 節不加圖：「蓋住的 tmpfs 不能單獨卸」一句話就懂。第 6 節不加圖：批次等待已在 Ch10。

### 第 3 回 在自己的世界裡當 root
- 最難懂的一點：capability 全滿仍然被拒，因為要從資源的主人往上找。

#### 圖 1：walk（anim，取代 flow `walk`）
- 看完會懂：檢查從資源的主人開始往上走，遇到自己這層才看 capability；主人在上層就永遠遇不到。
- 位置：第 2 節，舊 `walk` 的位置（:26–29）。
- 步驟草稿（全部是 `cap_capable_helper()`）：
  1. 行程在 level 1，capability 全滿。
  2. 要改 C，從 level 2 開始。
  3. 往上走到 level 1。
  4. 是自己這層，有 capability，准。
  5. 要改 A，從 level 0 開始。
  6. 已經比自己高，拒絕。
- 圖後兩句：`t3` 的第二列就是第 5、6 步。另有一個例外：建立者站在父層，對自己建的 namespace 直接通過，不看 `cap_effective`。
- 圖中 level 2 由別的 uid 建立，否則第 2 步就會走那個例外。

#### 圖 2：ord（tree，取代 flow `ord`）
- 看完會懂：先建 user namespace，後建的網路才會歸它，新的 root 才管得到。
- 位置：第 3 節，舊 `ord` 的位置（:42–45）。
- 內容草稿：上半「假設」先建網路，主人是主機。下半實際，主人是新的 userns。
- 圖後一句，保留舊圖：最後才 `commit_creds()` 換身分。
- 要改的 ref：:40 `['o-u']` → `['ord-e']`；`['o-n']` → `['ord-d']`。
- 要讀的原始碼：`kernel/fork.c` 的 `ksys_unshare()`；`copy_net_ns()`。

#### 圖 3：map（tree，取代 memory `map`）
- 看完會懂：有對應就換算；沒對應時，看別人是 65534，指定它會失敗。
- 位置：第 5 節，舊 `map` 的位置（:70–71）。
- 內容草稿：三列。0 → 1000；主機的 0 → 65534；裡面的 1 → 沒有對應，`EINVAL`。
- 要讀的原始碼：`kernel/user_namespace.c` 的 `make_kuid()`、`from_kuid_munged()`。

#### 圖 4：cred（timeline，新增，可減）
- 看完會懂：開好檔案再騙特權程式代寫，也過不了，因為開檔的人也要有權限。
- 位置：第 6 節，:82 之後。
- 內容草稿：上半「假設」只看寫的人。下半也看開檔的人，`EPERM`。
- 要讀的原始碼：`map_write()`、`new_idmap_permitted()`。

#### 不改的舊圖
- t3：實測查值。t4：比較兩種檢查。

### 第 4 回 把行程分組，讓控制器掛上去
- 最難懂的一點：task、css_set、cgroup、控制器狀態四層指標；以及 rmdir 之後留下的頁怎麼辦。

#### 圖 1：obj（tree，取代 flow `obj`，可減）
- 看完會懂：指標指到的是 css 那一塊，後面才是各控制器自己的欄位。
- 位置：第 1 節，舊 `obj` 的位置（:15–18）。
- 要改的 ref：:13 `['cg']` → `['obj-g']`。
- 要讀的原始碼：`struct mem_cgroup`、`struct task_group`、`struct pids_cgroup`，三個的第一個欄位都是 css。

#### 圖 2：set（tree，取代 flow `set`）
- 看完會懂：task 只有一個指標；換組合是改指另一個 css_set；沒開的控制器沿用祖先那份。
- 位置：第 2 節，舊 `set` 的位置（:28–31）。
- 內容草稿：A、B → 甲，C → 乙。記憶體各指 a、b，CPU 都指 root 那份。
- 要改的 ref：:26 `['cs']` → `['set-x']`；`['t1', 't2']` → `['set-a', 'set-b']`。
- 要讀的原始碼：`kernel/cgroup/cgroup.c` 的 `find_existing_css_set()`、`cgroup_e_css_by_mask()`。

#### 圖 3：fk（timeline，取代 flow `fk`）
- 看完會懂：fork 途中不讓人搬家，否則父搬走了，子還留在原組。
- 位置：第 3 節，舊 `fk` 的位置（:41–43）。
- 內容草稿：上半「假設」沒有鎖。下半搬家等寫鎖，等 fork 走完再搬父子兩個。
- 圖後一句，保留舊圖：`cgroup_fork()` 先指向 `init_css_set`，`cgroup_can_fork()` 取鎖且可以拒絕，`cgroup_post_fork()` 掛上並放鎖，這步不會失敗。
- 要讀的原始碼：`cgroup_css_set_fork()`、`cgroup_post_fork()`、`cgroup_attach_lock()`。

#### 圖 4：mix（tree，新增）
- 看完會懂：行程和子群組混放時沒有設定可以比；把行程搬到葉子，就變成群組和群組比。
- 位置：第 4 節，:55 之前（problem 之後）。
- 要讀的原始碼：`cgroup_vet_subtree_control_enable()`；cgroup-v2.rst 的 No Internal Process Constraint。

#### 圖 5：die（anim，取代 flow `die`）
- 看完會懂：頁指到中間的 obj_cgroup，所以改一個指標就能把全部的頁過繼給父層。
- 位置：第 6 節，從 :87–90 移到 :94 之後（讀者先看過 obj_cgroup 的說明）。
- 步驟草稿：
  1. 三頁 → obj_cgroup → 群組 a。
  2. rmdir，不再發新引用。`kill_css_finish()`
  3. offline，保護量歸零。`mem_cgroup_css_offline()`
  4. LRU 串列接到父層。`memcg_reparent_objcgs()`
  5. 改 obj_cgroup 的指標。`__memcg_reparent_objcgs()`
  6. 引用歸零，釋放 a。`mem_cgroup_css_free()`
- 圖後一句，保留舊圖：引用歸零先呼叫 `css_released`，再過一個 RCU 寬限期才 `css_free`。
- 圖後再一句：父層的 `memory.current` 本來就包含 a 的用量，過繼不會讓它增加。

#### 不改的舊圖
- kind、ni：實測查值。第 5 節不加圖：can／commit 兩段式在第 1 回 `two` 看過。

### 第 5 回 限制能用多少 CPU 和記憶體
- 最難懂的一點：發現超額和真正處罰在不同時間、不同地方。

#### 圖 1：th（anim，取代 flow `th`）
- 看完會懂：額度用完只掛記號，放掉鎖、要回使用者空間時才停；多用的下一期先還。
- 位置：第 3 節，舊 `th` 的位置（:35–37）。
- 步驟草稿：
  1. 行程在核心裡拿著 mutex，只剩 1 ms。
  2. 用完，池子也沒有。`__account_cfs_rq_runtime()`
  3. 掛記號。`throttle_cfs_rq()`
  4. 繼續跑到放鎖，欠 2 ms。`__account_cfs_rq_runtime()`
  5. 回使用者空間前，再檢查一次，移出 runqueue。`throttle_cfs_rq_work()`
  6. 下一期補額度，先還欠的。`distribute_cfs_runtime()`
  7. 放回 runqueue。`tg_unthrottle_up()`
- 要改的 ref：:33 `['q']` → `['th-q']`；`['lim']` → `['th-lim']`。
- 圖後一句，保留舊圖：清單的真名是 `throttled_limbo_list`，補額度的是 period timer。

#### 圖 2：hm（timeline，新增）
- 看完會懂：high 照樣給，回去前才罰；max 當場擋，真的不行就殺。
- 位置：第 6 節，:74 之後、`mx` 表之前。
- 內容草稿：上排 high：配到、記欠帳、回收、睡。下排 max：配不到、回收重試、組內殺一個。
- 要讀的原始碼：`mm/memcontrol.c` 的 `try_charge_memcg()`、`__mem_cgroup_handle_over_high()`。

#### 圖 3：scope（tree，新增）
- 看完會懂：掃描範圍是超限的那一層底下；最大的行程在別組也不會被選。
- 位置：第 7 節，:88 之後。
- 內容草稿：root → a（超限）、b。a1 設 oom.group，P1、P2 一起死；b 的 P4 最大但沒事。
- 要讀的原始碼：`select_bad_process()`、`oom_kill_process()`、`mem_cgroup_get_oom_group()`。

#### 不改的舊圖
- w、mx：實測查值。第 4 節不加圖：stock 和父指標鏈在 `charge.html` 逐步演過，可在 :50 加連結。

### 第 6 回 把零件組成一個容器
- 最難懂的一點：唯讀的底怎麼「改」和「刪」；換根和 chroot 差在哪。

#### 圖 1：ov（tree，新增）
- 看完會懂：從上往下，先遇到的算數；刪除是上層多一筆記號，下層檔案還在。
- 位置：第 1 節，:16 之後。
- 內容草稿：三欄：改過的 a、刪掉的 b、沒動過的 c。三列：容器看到、upper、lower。第 3 節可引用。
- 要讀的原始碼：`fs/overlayfs/namei.c` 的 `ovl_lookup_layers()`、`ovl_lookup_single()`。

#### 圖 2：cu（anim，取代 flow `cu`）
- 看完會懂：還沒寫任何 byte，open 就把整個檔案複製好；別人看不到半成品。
- 位置：第 2 節，舊 `cu` 的位置（:26–28）。
- 步驟草稿：
  1. a 只在 lower。
  2. workdir 建沒有名字的暫存檔。`ovl_copy_up_tmpfile()`
  3. 複製全部內容。`ovl_copy_up_file()`
  4. 複製擁有者和屬性。`ovl_copy_up_metadata()`
  5. 接到 upper。`ovl_do_link()`
  6. open 打開 upper 的 a。`ovl_open()`
- 要改的 ref：:24 `['cu-b']` → `['cu-tmp']`；`['cu-c']` → `['cu-ua']`。
- 一定要同時改 :29（見正文修正），否則圖和正文相反。

#### 圖 3：pr（tree，新增）
- 看完會懂：pivot_root 讓新舊根對調位置，再卸掉舊根；chroot 沒有做這兩件事。
- 位置：第 4 節，:47 之後。
- 內容草稿：三欄：原本、pivot_root 後、卸掉舊根。
- 要讀的原始碼：`fs/namespace.c` 的 `path_pivot_root()`。

#### 圖 4：sec（tree，新增，可減）
- 看完會懂：所有過濾器都執行，取最嚴的，所以後加的不能解禁。
- 位置：第 5 節，:58 之後。
- 要讀的原始碼：`kernel/seccomp.c` 的 `seccomp_run_filters()`；`include/uapi/linux/seccomp.h` 的 `SECCOMP_RET_*`。

#### 不改的舊圖
- who：查值表。ord：雖然是順序，重點在「為什麼放這裡」，表格比較好讀。第 4 列要改內容（見正文修正）。

### 跨章分工（新增的主題）
- 換一種 namespace、其餘共用 Ch23 第 1 回 `ref`；一個行程多個號碼 Ch23 第 1 回 `pid`；先關入口再清場 Ch23 第 1 回 `zap`；準備好才換指標 Ch23 第 1 回 `two`。
- 掛載傳播 Ch23 第 2 回 `peer`；模組 × net namespace Ch23 第 2 回 `grid`；自己持有自己所在的容器形成環 Ch23 第 2 回 `loop`。
- capability 往上找 Ch23 第 3 回 `walk`；先有主人才有財產 Ch23 第 3 回 `ord`；uid 換算 Ch23 第 3 回 `map`；看開檔者的身分 Ch23 第 3 回 `cred`。
- 共用指標組合 Ch23 第 4 回 `set`；fork 和搬組互斥 Ch23 第 4 回 `fk`；中介指標一次過繼 Ch23 第 4 回 `die`。
- `cpu.max` 延後節流 Ch23 第 5 回 `th`；high 和 max 的處罰時機 Ch23 第 5 回 `hm`；OOM 掃描範圍 Ch23 第 5 回 `scope`（分數在 Ch13 第 6 回 `score`）。
- 疊層查找 Ch23 第 6 回 `ov`；open 時整檔複製 Ch23 第 6 回 `cu`（以頁為單位的 COW 在 Ch4 第 3 回、Ch12 第 4 回）；換根 Ch23 第 6 回 `pr`；多個過濾器取最嚴 Ch23 第 6 回 `sec`。

### 正文修正
- **P1** `ch06-container.js:92–93`（連帶 :89 表格第 4 列）：「`clone` 進行中的 `current` 是父行程，所以根會是父行程的 cgroup」。用了 `CLONE_INTO_CGROUP` 時不對。`copy_cgroup_ns()` 雖然先取 `current` 的 css_set，`cgroup_post_fork()`（`kernel/cgroup/cgroup.c:7226–7231`，註解 "Make the new cset the root_cset of the new cgroup namespace."）會把 `root_cset` 換成子行程的 css_set，也就是目標 cgroup。改成：「`clone3()` 同時帶 `CLONE_INTO_CGROUP` 和 `CLONE_NEWCGROUP` 時，根就是目標 cgroup。先 clone、之後才搬 cgroup 的做法，才要等搬完再 `unshare`。」依據是原始碼，沒有實測。
- **P1** `ch06-container.js:29`：「再用一次 rename 放到定位」。一般檔在 upper 支援 `O_TMPFILE` 時（ext4、xfs、tmpfs，本節實驗也是 tmpfs）走 `ovl_copy_up_tmpfile()`，用沒有名字的暫存檔加 `ovl_do_link()`。目錄等特殊情形或不支援時才走 `ovl_copy_up_workdir()` 的 rename。依據：`fs/overlayfs/copy_up.c` 的 `ovl_do_copy_up()`（"Should we copyup with O_TMPFILE or with workdir?"）、`fs/overlayfs/super.c:748–749`。改成「再一次接到定位（硬連結或 rename）」。
- P2 `ch06-container.js:30`：「複製後已經開著的唯讀 fd 和新開的 fd 可能指到不同的底層檔案」。7.4 的 `read()` 經 `ovl_real_file_path()`（`fs/overlayfs/file.c:122`）會改開 upper 那份，看得到新內容。真正留在舊檔的是已經 `mmap` 的區域（`ovl_mmap()` 用 `of->realfile`，:476；文件 Non-standard behavior 的 b 項）。改成講 `mmap`。
- P2 `ch03-userns.js:82`：「檢查用的是 `file->f_cred`，不是寫入當時」。對應一段範圍的那條路兩個都查：`ns_capable(ns->parent, …)` 查現在的行程，`file_ns_capable(file, …)` 查開檔者（`kernel/user_namespace.c:1239–1240`）。改成「開檔者的身分也要通過」。同一行「所有 `/proc`、`/sys` 寫入介面的通則」太滿，改成「寫這類介面時應該遵守的做法」。
- P2 `ch04-cgroup.js:94`：「先改指父層，再把 LRU 串列接過去」。順序相反：`memcg_reparent_objcgs()`（`mm/memcontrol.c:294`）先接 LRU 再改 objcg，兩步在同一組鎖裡。同段補一句：每個 NUMA 節點各有一個 obj_cgroup。
- P2 `ch04-cgroup.js:46`：「搬行程的一方拿寫端」。這是預設（build B3 沒開 `CONFIG_CGROUP_FAVOR_DYNMODS`）。開了 `favordynmods` 改用每個行程自己的 rwsem；用 `cgroup.threads` 搬自己這一個 thread 時不拿（`cgroup_attach_lock()`、`cgroup_procs_write_start()`）。加一句「預設情況下」。
- 用詞 `ch05-cpu-memory.js:38`：「回 user」改「回使用者空間」。:37 的「回 user 前」隨舊 `th` 移除。
- 用詞 `ch05-cpu-memory.js:69`「佔著」和其他回的「占」字形不一（`ch04-cgroup.js:84`、`ch06-container.js:10,20` 用「占」）。統一用「佔」。
- `CROSS-REVIEW.md` E7 列的 `ch05-cpu-memory.js:27`：**不用改**。命中的 "exit to userspace" 在 `cite` 裡，是比對原始碼用的原文，改了 `check.js` 會失敗。
- `CROSS-REVIEW.md` 的分布表：Ch23 用「堆疊」「syscall」「模組」「頁表」，和其他章的 stack、system call、module、page table 混用。全書決定前不動。
- 「搶占」「死鎖」「對映」「參考計數」「描述符」「回 N」指別回：0 處。

### 給主 agent 的選擇
- 24 張比 Ch22 的 17 張多。推薦全做；要減就先拿掉 `cred`、`obj`、`sec`。拿掉 `obj` 時保留舊 flow 和它的 ref。

### 主 agent 定案（2026-12-25）
- 做 22 張：第 1 回 ref、pid、zap（動畫）、two，移除 `u`；第 2 回 tree、peer（動畫）、grid、loop；第 3 回 walk（動畫）、ord、map；第 4 回 obj、set、fk、mix、die（動畫）；第 5 回 th（動畫）、hm、scope；第 6 回 ov、cu（動畫）、pr。
- 不做 `cred`、`sec`：重點一句話就講完，正文已有（`cred` 那段照正文修正改寫即可）。
- 兩個 P1 主 agent 已對過原始碼（`cgroup_post_fork()`、`ovl_do_copy_up()`），成立。第 6 回第 92–93 行改完後，要檢查表格第 4 列「為什麼先 clone 再 unshare」的理由還說得通。
- 正文修正由該回製作者改；`series.json` 由主 agent 改。「占／佔」統一用「佔」。
- 行號以引文重新定位：全書用詞統一會改到正文。
- `fk` 內容更正（製作時發現計畫不成立）：寫 `cgroup.procs` 只搬一個行程的所有 thread，fork 出來的子行程不會跟著搬。改用「建 thread 途中搬行程」為例。看完會懂：建 thread 途中不讓人搬家，否則新 thread 留在原組，一個行程被拆在兩組。
- `die`：LRU 那步列 `lru_gen_enabled()` 的兩條路，重點行放 MGLRU。

### 審查紀錄（補圖）
- 事實審查：0 P1、6 P2，全部已改（mix 的 threaded 例外、die 的 `css_tryget_online()`、th 第 5 步、pr 省略 `/ovl`、舊目錄 fd、「目標本身或祖先」）。
- 新手審查：2 P1 已修。th 第 5 步寫明條件不成立、不 return；walk 說明 `cred_ns`，第 6 步改亮判斷那行。P2 多數已改；peer 拆成 8 步，紅色只留給出錯。
- 未驗證：clone3 同時帶 `CLONE_INTO_CGROUP` 和 `CLONE_NEWCGROUP`、舊唯讀 fd 的 read／mmap、fk 的假設情形、die 的過繼，都只依原始碼；第 5 回 `max=49`、`current=14 MiB`、8195 ms 在 `verify/` 沒有存檔。
