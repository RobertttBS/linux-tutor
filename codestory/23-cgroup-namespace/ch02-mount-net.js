'use strict';
const { r, chapter } = require('./_common');
const NS = 'fs/namespace.c', NET = 'net/core/net_namespace.c', NH = 'include/net/net_namespace.h';

chapter(2)
.recall('<p>容器沒有對應的 kernel 物件，只有幾種 namespace。指標在 <code>nsproxy</code>，user 在 <code>cred</code>，PID 看 <code>struct pid</code>。上回子行程有了自己的主機名稱和 PID 1。這回看狀態多很多的兩種：mount 和 network。</p>')

.section('讓子行程有一份可以亂改的掛載表', {
  goal: '子行程在自己的 mount namespace 裡掛載和卸載，不改到父行程的表。',
  problem: '主機名稱是一個字串，複製很便宜。掛載表是一棵掛載點的樹，每個行程的根目錄和工作目錄還指著樹上的節點。複製樹以後，這些指標得一起搬過去。' })
.p('沒給 <code>CLONE_NEWNS</code> 時只加引用計數。給了就用 <code>copy_tree()</code> 把整棵掛載樹複製一份（另外指定 <code>CLONE_EMPTY_MNTNS</code> 時例外，不複製整棵）。檔案系統本身（superblock）不複製，新舊掛載點指著同一份內容。')
.code({ title: 'copy_mnt_ns()（節錄）', file: NS, fn: 'struct mnt_namespace *copy_mnt_ns(u64 flags, struct mnt_namespace *ns,', from: 'old = ns->root;', to: 'new_ns->root = new;', toNear: 4495,
  focus: { g: 'guard(namespace_excl)();', s: 'copy_flags |= CL_SLAVE;', c: 'new = copy_tree(old, old->mnt.mnt_root, copy_flags);', l: 'lock_mnt_tree(new);' } })
.p('<code>guard(namespace_excl)</code> 拿全域的 <code>namespace_sem</code>（寫端），離開函式自動放掉。掛載表的結構修改全部靠它排隊。複製完之後，走訪新舊兩棵樹，把子行程的 <code>fs-&gt;root</code>、<code>fs-&gt;pwd</code> 換到對應的新掛載點。')
.p('看下圖中間那一欄：左右兩邊的掛載點各有自己的方塊，指到的檔案系統卻只有一份。')
.fig({ type: 'tree', id: 'tree', title: '掛載點各有一份，檔案系統還是同一個', alt: '父和子各有自己的 / 和 /data 掛載點，但對應的掛載點指到同一個檔案系統。子多掛的 /tmp 只在子的掛載表裡',
  width: 390, height: 290, legend: '藍色是複製出來的掛載點，綠色是子後來自己掛的。假設子掛的東西不會傳給父，下一節會講什麼時候會傳。',
  items: { h1: { shape: 'text', x: 62, y: 18, label: '父的掛載表', size: 14 }, h2: { shape: 'text', x: 195, y: 18, label: '檔案系統', size: 14 }, h3: { shape: 'text', x: 328, y: 18, label: '子的掛載表', size: 14 },
    p1: { shape: 'box', x: 62, y: 66, w: 92, h: 44, label: '/' }, p2: { shape: 'box', x: 62, y: 146, w: 92, h: 44, label: '/data' },
    s1: { shape: 'box', x: 195, y: 66, w: 100, h: 48, label: '根', sub: '只有一份' }, s2: { shape: 'box', x: 195, y: 146, w: 100, h: 48, label: '資料碟', sub: '只有一份' }, s3: { shape: 'box', x: 195, y: 226, w: 100, h: 48, label: 'tmpfs', sub: '子新掛的', tone: 'ok' },
    c1: { shape: 'box', x: 328, y: 66, w: 92, h: 44, label: '/', tone: 'accent' }, c2: { shape: 'box', x: 328, y: 146, w: 92, h: 44, label: '/data', tone: 'accent' }, c3: { shape: 'box', x: 328, y: 226, w: 92, h: 44, label: '/tmp', tone: 'ok' },
    n: { shape: 'text', x: 8, y: 274, label: '父的表裡沒有 /tmp 這一列，所以看不到 tmpfs', size: 14, anchor: 'start' } },
  edges: { a: { from: 'p1', to: 's1' }, b: { from: 'p2', to: 's2' }, c: { from: 'c1', to: 's1' }, d: { from: 'c2', to: 's2' }, e: { from: 'c3', to: 's3' } }, hot: ['c3', 'e'] })
.p('<code>copy_tree()</code> 複製的是左右兩欄的 <code>struct mount</code>。中間那一欄是 superblock 和檔案內容，沒有複製。')
.conclude('<b>mount namespace 隔離的是「哪裡掛了什麼」，不是檔案內容。</b>在同一個檔案系統上建的檔案，雙方都看得到。', { proof: '<code>ns</code> 項目：子行程在自己掛的 tmpfs 建 <code>/tmp/only-in-child</code>，父行程 <code>access()</code> 回 <code>ENOENT</code>。如果建在共用的根檔案系統上就會看到。', cite: [NS, 'new = copy_tree(old, old->mnt.mnt_root, copy_flags);'] })

.section('阻止掛載事件沿著傳播關係跑回主機', {
  goal: '知道什麼時候「子行程掛的東西」會出現在父行程，以及怎麼關掉。',
  problem: '有些掛載應該大家都看到：主機插了隨身碟，容器裡也想看到。有些絕不能傳：容器自己掛的 <code>/proc</code> 蓋掉主機的就出事了。複製掛載樹的當下，兩邊的關係是什麼？' })
.p('每個掛載點有一個<b>傳播屬性</b>。<code>shared</code> 的掛載點屬於一個 peer group，group 裡任何一個底下的掛載和卸載會複製到其他成員。<code>private</code> 不傳也不收。<code>slave</code> 只收不傳。')
.p('<code>copy_tree()</code> 出來的副本，對 shared 的來源仍然在<b>同一個 peer group</b>。所以 <code>unshare(CLONE_NEWNS)</code> 之後立刻 <code>mount</code>，只要那個點是 shared，主機一樣看得到。man page <code>mount_namespaces(7)</code> 說 <code>systemd</code> 開機時會把掛載點全部改成 shared，所以多數系統實際上就是 shared。')
.p('下圖照實驗的順序走：第一個子行程直接掛，第二個先改成 private 再掛，父子都在同一個 user namespace。看父的那一欄什麼時候會多出東西。')
.fig({ type: 'anim', id: 'peer', title: '複製掛載表之後，兩邊還連著', alt: '父的 /shared 是 shared。子複製掛載表後，副本和它在同一組。子在底下掛 tmpfs，父也多一份。換成先改 private 再掛，父就看不到',
  width: 390, height: 262, legend: '藍色是複製來的，綠色是子自己掛的或改的，黃色是傳過來的。第 1、3、5 步不在這幾行裡，所以沒有亮行。程式碼節錄自 3 個函式，省略鎖和錯誤處理。',
  code: { cite: 'fs/namespace.c', lines: ['// 複製：mnt 是副本，組號已照抄 old', 'if (peers(mnt, old))', '    list_add(&mnt->mnt_share, …);', '// 改 private：m 是子的每個掛載點', 'change_mnt_propagation(m, type);', '// 掛載：dest_mnt 是子的 /shared', 'if (IS_MNT_SHARED(dest_mnt)) {', '    err = propagate_mnt(dest_mnt, …);', '}'],
    src: [[], null, 'list_add(&mnt->mnt_share, &old->mnt_share);', [], null, [], null, 'err = propagate_mnt(dest_mnt, dest_mp, source_mnt, &tree_list);', null] },
  items: { h1: { shape: 'text', x: 80, y: 18, label: '父的掛載表', size: 14 }, h2: { shape: 'text', x: 310, y: 18, label: '第一個子的掛載表', size: 14 },
    a: { shape: 'box', x: 80, y: 66, w: 132, h: 48, label: '/shared', sub: 'shared' }, b: { shape: 'box', x: 310, y: 66, w: 132, h: 48, label: '/shared', sub: 'shared', tone: 'accent' }, g: { shape: 'text', x: 195, y: 66, label: '同一組', size: 14, tone: 'accent' },
    a0: { shape: 'box', x: 80, y: 152, w: 132, h: 44, label: 'd0：tmpfs', tone: 'warn' }, b0: { shape: 'box', x: 310, y: 152, w: 132, h: 44, label: 'd0：tmpfs', tone: 'ok' },
    a1: { shape: 'text', x: 80, y: 224, label: 'd1：沒有掛載', size: 14 }, b1: { shape: 'box', x: 310, y: 224, w: 132, h: 44, label: 'd1：tmpfs', tone: 'ok' } },
  edges: { m: { from: 'b0', to: 'a0', label: '複製' } },
  hidden: ['h2', 'b', 'g', 'a0', 'b0', 'b1', 'a1', 'm'],
  steps: [
    { say: '父的 /shared 是 shared：底下有新的掛載時，同一組的成員都會得到一份。', hot: ['a'] },
    { say: '第一個子行程 unshare。副本和來源留在同一組，關係沒有斷。', line: 2, show: ['h2', 'b', 'g'], hot: ['b', 'g'] },
    { say: '它直接在 /shared/d0 掛一個 tmpfs。', show: ['b0'], hot: ['b0'] },
    { say: '/shared 是 shared，所以同組的父也得到一份。父看得到子剛掛的東西。', line: 7, show: ['a0', 'm'], hot: ['a0', 'm'] },
    { say: '第一個子行程結束，它的掛載表跟著消失。父的 d0 還在。', hide: ['m', 'b', 'g', 'b0', 'h2'], hot: ['a0'] },
    { say: '第二個子行程 unshare，也複製一份，一樣先在同一組。', line: 2, show: ['h2', 'b', 'g', 'b0'], set: { h2: { label: '第二個子的掛載表' }, b0: { tone: 'accent' } }, hot: ['h2', 'b', 'g'] },
    { say: '這次先把自己的掛載點全部改成 private，離開那一組。', line: 4, hide: ['g'], set: { b: { sub: 'private', tone: 'ok' } }, hot: ['b'] },
    { say: '再掛 d1。/shared 已經不是 shared，條件不成立，不複製。父的 d1 沒有掛載。', line: 6, show: ['b1', 'a1'], hot: ['b1', 'a1'] } ] })
.p('實測相符：直接 <code>mount</code>，父行程看得到 <code>/shared/d0/mark</code>。先 <code>mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)</code> 再掛，父行程找 <code>/shared/d1/mark</code> 得到 <code>ENOENT</code>。')
.p('所以建隔離環境時，<code>unshare</code> 之後要先把 <code>/</code> 遞迴改成 private 或 slave。<code>unshare(1)</code> 這個工具預設就做 <code>mount --make-rprivate /</code>。kernel 只有一種情況自動幫你做：新的 mount namespace 屬於<b>不同的 user namespace</b> 時加 <code>CL_SLAVE</code>，非特權者掛的東西不會傳回去。')
.conclude('<b>常見錯法：以為 <code>CLONE_NEWNS</code> 等於隔離。</b>它只給你一份表，傳播關係是照抄的。', { proof: '<code>prop</code> 項目：<code>mount only: parent sees /shared/d0/mark -> ok</code>；<code>MS_REC|MS_PRIVATE then mount: ... -> ENOENT</code>。', cite: ['Documentation/filesystems/sharedsubtree.rst', 'can be replicated to as many mountpoints and all the', 37] })

.section('防止低權限者揭開蓋住的目錄', {
  goal: '一般使用者建 mount namespace 後，看不到管理者用掛載蓋住的東西。',
  problem: '管理者可能在敏感目錄上掛一個空的 tmpfs 遮住它。一般使用者現在能用 user namespace 拿到一份掛載表的副本，而且在裡面是「root」。如果能卸載那個 tmpfs，底下的東西就露出來了。' })
.p('複製到別的 user namespace 時，<code>lock_mnt_tree()</code> 把整棵樹上鎖：')
.code({ file: NS, fn: 'static void lock_mnt_tree(struct mount *mnt)', focus: { ro: 'flags |= MNT_LOCK_READONLY;', nd: 'flags |= MNT_LOCK_NODEV;', lk: 'flags |= MNT_LOCKED;' } })
.p('<code>MNT_LOCKED</code> 的掛載點不能單獨卸載。<code>MNT_LOCK_*</code> 讓原本的 <code>ro</code>、<code>nosuid</code>、<code>nodev</code>、<code>noexec</code> 不能被 remount 拿掉。根節點（<code>p == mnt</code>）不鎖 <code>MNT_LOCKED</code>，因為整棵一起丟不會露出任何東西。')
.aside('<p>這是「新機制讓舊假設失效」的典型。「只有 root 能掛載」原本保證遮蔽有效；user namespace 讓一般使用者在副本裡成為 root 之後，這個保證要另外用旗標補回來。改 VFS 掛載相關程式時，任何「複製掛載」的新路徑都要處理這幾個 lock bit。</p>', { kind: 'note' })
.conclude('<b>手法：把權限邊界記在物件本身的旗標上</b>，複製跨越邊界時設定，之後每個修改操作檢查它。', { proof: '<code>user</code> 項目：uid 1000 在自己的 user+mount namespace 裡，<code>umount</code> 繼承來的 <code>/proc</code> 回 <code>EINVAL</code>；卸自己掛的 tmpfs 成功。' })

.section('讓每個網路 stack 實例都有自己的全域狀態', {
  goal: '新的 net namespace 一建好就有 loopback、空的路由表和自己的 sysctl。',
  problem: '網路 stack 是幾百個 module 拼起來的。每個都有「全域」變數：路由表、連線追蹤、proc 檔案。kernel 不可能在一個函式裡列出所有 module，module 還能動態載入。' })
.p('<code>struct net</code> 是一個網路 stack 實例。建立它的 <code>copy_net_ns()</code> 主要就是呼叫 <code>setup_net()</code>，逐一執行<b>註冊過的</b>初始化函式：')
.code({ file: NET, fn: 'static __net_init int setup_net(struct net *net)', from: 'list_for_each_entry(ops, &pernet_list, list) {', to: 'goto out;',
  focus: { loop: 'list_for_each_entry(ops, &pernet_list, list) {', init: 'error = ops_init(ops, net);', add: 'list_add_tail_rcu(&net->list, &net_namespace_list);', undo: 'ops_undo_list(&pernet_list, ops, &net_exit_list, false);' } })
.p('子系統用 <code>struct pernet_operations</code> 註冊：')
.code({ file: NH, fn: 'struct pernet_operations {', from: 'int (*init)(struct net *net);', to: 'const size_t size;', focus: { i: 'int (*init)(struct net *net);', e: 'void (*exit)(struct net *net);', eb: 'void (*exit_batch)(struct list_head *net_exit_list);', id: 'unsigned int * const id;' } })
.p('給了 <code>id</code> 和 <code>size</code>，<code>ops_init()</code> 會替每個 net 配一塊私有資料，之後用 <code>net_generic(net, id)</code> 取回。子系統不必在 <code>struct net</code> 裡加欄位。註冊時，已經存在的 namespace 也會各補跑一次 <code>init</code>，所以 module 晚載入也沒問題。')
.p('下圖把 namespace 排成欄、module 排成列。看新建一個 namespace 和晚載入一個 module 各補了哪些格子。')
.fig({ type: 'tree', id: 'grid', title: '每個 module，在每個網路 namespace 都有一份', alt: '橫向是三個網路 namespace，縱向是四個 module。新建 namespace B 時由上往下補滿一欄，之後載入 ipip 時橫著補滿一列',
  width: 390, height: 310, legend: '一格是跑一次那個 module 的 init。只畫 4 個有 init 的例子，順序和註冊清單相同。藍色是建 B 時補的，黃色是之後載入 ipip 時補的。',
  items: { h1: { shape: 'text', x: 150, y: 18, label: '主機', size: 14 }, h2: { shape: 'text', x: 240, y: 18, label: 'A', size: 14 }, h3: { shape: 'text', x: 334, y: 18, label: 'B（新建）', size: 14, tone: 'accent' },
    r1: { shape: 'text', x: 8, y: 60, label: 'netfilter', size: 14, anchor: 'start' }, r2: { shape: 'text', x: 8, y: 118, label: 'IPv4', size: 14, anchor: 'start' }, r3: { shape: 'text', x: 8, y: 176, label: 'loopback', size: 14, anchor: 'start' }, r4: { shape: 'text', x: 8, y: 233, label: 'ipip', size: 14, anchor: 'start', tone: 'warn' }, r5: { shape: 'text', x: 8, y: 251, label: '（晚載入）', size: 14, anchor: 'start', tone: 'warn' },
    a1: { shape: 'box', x: 150, y: 60, w: 62, h: 34, label: 'init' }, a2: { shape: 'box', x: 150, y: 118, w: 62, h: 34, label: 'init' }, a3: { shape: 'box', x: 150, y: 176, w: 62, h: 34, label: 'init' },
    b1: { shape: 'box', x: 240, y: 60, w: 62, h: 34, label: 'init' }, b2: { shape: 'box', x: 240, y: 118, w: 62, h: 34, label: 'init' }, b3: { shape: 'box', x: 240, y: 176, w: 62, h: 34, label: 'init' },
    c1: { shape: 'box', x: 334, y: 60, w: 62, h: 34, label: 'init', tone: 'accent' }, c2: { shape: 'box', x: 334, y: 118, w: 62, h: 34, label: 'init', tone: 'accent' }, c3: { shape: 'box', x: 334, y: 176, w: 62, h: 34, label: 'init', tone: 'accent' },
    d1: { shape: 'box', x: 150, y: 242, w: 62, h: 34, label: 'init', tone: 'warn' }, d2: { shape: 'box', x: 240, y: 242, w: 62, h: 34, label: 'init', tone: 'warn' }, d3: { shape: 'box', x: 334, y: 242, w: 62, h: 34, label: 'init', tone: 'warn' },
    n: { shape: 'text', x: 8, y: 292, label: '建 B：往下跑一欄。載入 ipip：橫著補一列', size: 14, anchor: 'start' } },
  edges: { a: { from: 'c1', to: 'c2' }, b: { from: 'c2', to: 'c3' }, c: { from: 'd1', to: 'd2' }, d: { from: 'd2', to: 'd3' } }, hot: ['a', 'b', 'c', 'd'] })
.p('補一欄的是 <code>setup_net()</code>，補一列的是 <code>__register_pernet_operations()</code>。兩邊都呼叫 <code>ops_init()</code>，所以誰先誰後，格子最後都會填滿。')
.fig({ type: 'struct', id: 'pn', name: 'struct net 和私有資料', fields: [
  { id: 'f1', name: 'user_ns', type: 'struct user_namespace *', note: '誰擁有這個網路 stack', cls: 'hot' }, { id: 'f2', name: 'list', type: 'list_head', note: '掛在 net_namespace_list' },
  { gap: '內建協定的欄位（ipv4、ipv6…）' }, { id: 'f3', name: 'gen', type: 'struct net_generic *', note: 'ptr[id] → 各 module 的私有資料', cls: 'meta' } ] })
.p('給要寫網路 module 的人三條不變量。第一，任何「全域」的表都要想清楚是不是該 per-net。第二，<code>exit</code> 要能在 <code>init</code> 成功後任何時間被呼叫，因為 namespace 隨時會消失。第三，需要 <code>synchronize_rcu()</code> 時用 <code>exit_batch</code>：一批 namespace 只等一次。')
.conclude('<b>手法：用「註冊 init／exit callback」取代中央清單</b>，新增一種每實例狀態不用改 kernel 結構。', { proof: '<code>ns</code> 項目：子行程的 <code>/proc/net/dev</code> 只有 1 個介面，父行程有 2 個。', cite: [NH, 'using blocking RCU primitives'] })

.section('讓網路 stack 活到沒人用它為止', {
  goal: '知道誰讓一個 net namespace 繼續存在，以及它消失時裡面的介面去哪裡。',
  problem: 'net namespace 不只被行程指著。一個 socket 可以用 fd 傳給別的行程。kernel 自己也會在 namespace 裡開 socket。最後一個行程走了，這些怎麼辦？' })
.p('每個 socket 記著自己屬於哪個 <code>net</code>。要不要持有引用，看它是不是 kernel 自己開的：')
.code({ title: 'sk_alloc()（節錄）', file: 'net/core/sock.c', fn: 'struct sock *sk_alloc(struct net *net, int family, gfp_t priority,', from: 'sk->sk_net_refcnt = kern ? 0 : 1;', to: 'sock_net_set(sk, net);',
  focus: { k: 'sk->sk_net_refcnt = kern ? 0 : 1;', u: { has: 'get_net_track(net, &sk->ns_tracker, priority);', refs: ['n-user'] }, p: { has: 'net_passive_inc(net);', refs: ['n-kern'] } } })
.p('使用者的 socket 持有引用：就算建它的行程結束，只要 fd 還在別人手上，整個網路 stack 就還在。kernel socket 預設<b>不持有</b>，只讓 <code>struct net</code> 的記憶體暫時不被釋放（<code>net_passive_inc</code>）。否則子系統在 <code>init</code> 裡開的 socket 會讓 namespace 永遠拆不掉。代價是子系統一定要在自己的 <code>exit</code> callback 裡關掉它。引用計數和 <code>__free</code>、devm 各管多久，比較見 Ch15 第 6 回。')
.p('下圖上半假設 kernel socket 也持有引用，三件事會互相等。下半是實際的做法。')
.fig({ type: 'tree', id: 'loop', title: 'kernel 自己開的 socket 不能讓 namespace 活著', alt: '假設 kernel socket 持有引用，計數不會歸零，exit 不會被呼叫，socket 不會關，繞成一圈。實際上它不持有，使用者都離開後計數歸零，呼叫 exit，關掉 socket，最後釋放 struct net',
  width: 390, height: 366, legend: '只畫子系統在 init 裡開的 kernel socket。箭頭是「所以」。',
  items: { t1: { shape: 'text', x: 8, y: 18, label: '假設：kernel socket 也持有引用', size: 14, anchor: 'start' }, a: { shape: 'box', x: 195, y: 58, w: 190, h: 44, label: '引用計數不會歸零', tone: 'red' }, b: { shape: 'box', x: 300, y: 142, w: 160, h: 44, label: 'exit 不會被呼叫', tone: 'red' }, c: { shape: 'box', x: 90, y: 142, w: 160, h: 44, label: 'socket 不會關', tone: 'red' },
    t2: { shape: 'text', x: 8, y: 200, label: '實際：只保住 struct net 的記憶體', size: 14, anchor: 'start' }, d: { shape: 'box', x: 90, y: 246, w: 160, h: 48, label: '引用計數歸零', sub: '使用者都離開了', tone: 'ok' }, e: { shape: 'box', x: 300, y: 246, w: 160, h: 48, label: '呼叫子系統的 exit', tone: 'ok' },
    f: { shape: 'box', x: 300, y: 330, w: 160, h: 48, label: '關掉這個 socket', tone: 'ok' }, g: { shape: 'box', x: 90, y: 330, w: 160, h: 48, label: '釋放 struct net', tone: 'ok' } },
  edges: { x: { from: 'a', to: 'b' }, y: { from: 'b', to: 'c' }, z: { from: 'c', to: 'a' }, p: { from: 'd', to: 'e' }, q: { from: 'e', to: 'f' }, r: { from: 'f', to: 'g' } }, hot: ['z', 'p'] })
.p('上半的圈裡，每一件事都在等另一件，所以沒有人能先動。拿掉 socket 那份引用，圈就斷了。')
.fig({ type: 'table', id: 'life', title: 'namespace 拆掉時，裡面的東西去哪裡', cols: ['東西', '結果'], rows: [
  { id: 'n-user', cells: ['使用者 socket', '持有引用，所以它存在時不會開始拆'] },
  { id: 'n-kern', cells: ['kernel socket', '擁有它的子系統在 <code>exit</code> 裡關'] },
  { cells: ['loopback', '跟著消失'] },
  { cells: ['veth 這類虛擬介面', '由通用清理刪除'] },
  { cells: ['實體網卡', '搬回 <code>init_net</code>'] } ] })
.p('實體網卡那一列在 <code>default_device_exit_net()</code>：硬體不能憑空刪掉。')
.code({ title: 'default_device_exit_net()（節錄）', file: 'net/core/dev.c', fn: 'static void __net_exit default_device_exit_net(struct net *net)', from: 'for_each_netdev_safe(net, dev, aux) {', to: 'err = dev_change_net_namespace(dev, &init_net, fb_name);',
  focus: { a: 'if (dev->netns_immutable)', b: 'if (dev->rtnl_link_ops && !dev->rtnl_link_ops->netns_refund)', m: 'err = dev_change_net_namespace(dev, &init_net, fb_name);' } })
.conclude('<b>手法：區分「讓物件活著」的引用和「只讓記憶體不被回收」的引用</b>，避免子系統持有自己所在容器而形成環。', { proof: '未確認：在子 namespace 開一個 TCP socket，用 <code>SCM_RIGHTS</code> 傳給父行程後結束子行程，用 <code>cleanup_net</code> 的 ftrace 確認要等父行程關掉 fd 才發生。', cite: ['net/core/sock.c', 'sk->sk_net_refcnt = kern ? 0 : 1;'] })

.section('把拆除網路 stack 的成本移到背景', {
  goal: '最後一個行程離開時不必等整個網路 stack 拆完。',
  problem: '拆一個 net namespace 要拆掉所有介面、等所有 RCU 讀者離開。在行程結束路徑上同步做，大量容器同時退出會很慢。' })
.p('使用者引用歸零時只把 <code>net</code> 放上一條無鎖串列，交給 workqueue。<code>cleanup_net()</code> 一次領走整串：')
.code({ title: 'cleanup_net()（節錄）', file: NET, fn: 'static void cleanup_net(struct work_struct *work)', from: 'net_kill_list = llist_del_all(&cleanup_list);', to: 'net->is_dying = true;',
  focus: { take: 'net_kill_list = llist_del_all(&cleanup_list);', hide: 'list_del_rcu(&net->list);' } })
.p('先從全域串列拿掉（沒人能再找到它），再對整批呼叫各 module 的 <code>exit</code>，最後 <code>rcu_barrier()</code> 等掛起的 RCU callback 跑完。')
.aside('<p>寫使用者空間工具或測試時要知道：行程結束不代表它的 veth 已經消失。緊接著用同名建立介面可能撞到舊的。等待的方式是觀察介面真的不見，而不是假設同步。</p>', { kind: 'deep' })
.conclude('<b>手法：批次延遲回收</b>。先讓物件不可見，再一起付一次昂貴的等待。', { proof: '未確認：用 ftrace 的 <code>function</code> tracer 只追 <code>cleanup_net</code>，建立並結束一批 net namespace，看它在 kworker 上只被呼叫少數幾次。', cite: [NET, 'Atomically snapshot the list of namespaces to cleanup'] })

.verify('<p><code>apps/ch23-lab/run.sh prop ns</code>：</p><pre>child did mount only: parent sees /shared/d0/mark -> ok\nchild did MS_REC|MS_PRIVATE then mount: parent sees /shared/d1/mark -> ENOENT\nchild : interfaces in /proc/net/dev=1\nparent: hostname=(none) /tmp/only-in-child: ENOENT</pre><p>掛載要先切斷傳播才真的分開；網路 stack 一建立就是空的。</p>')
.next('到目前為止，建 namespace 都需要 <code>CAP_SYS_ADMIN</code>。那一般使用者怎麼跑容器？下回看 user namespace。')
.emit();
