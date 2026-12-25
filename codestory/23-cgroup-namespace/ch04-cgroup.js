'use strict';
const { r, chapter } = require('./_common');
const DEF = 'include/linux/cgroup-defs.h', CG = 'kernel/cgroup/cgroup.c', PIDS = 'kernel/cgroup/pids.c', MC = 'mm/memcontrol.c', DOC = 'Documentation/admin-guide/cgroup-v2.rst';

chapter(4)
.recall('<p>namespace 決定行程看得到什麼，不限制用量。容器裡跑一個 <code>while(1) fork()</code>，主機一樣遭殃。限制用量靠 cgroup。</p>')

.section('讓一群行程成為一個記帳單位', {
  goal: '知道 cgroup、控制器、控制器狀態三個東西各是什麼。',
  problem: '限制一個行程容易，在 <code>task_struct</code> 放個欄位就好。容器要的是「這整群，包括以後生出來的，一共只能用這麼多」。群組還要能巢狀：機器分給服務，服務再分給工作。' })
.p('<b>cgroup</b> 是一棵樹上的節點。cgroup v2 整個系統只有一棵樹，掛成 <code>cgroup2</code> 檔案系統：<code>mkdir</code> 建節點，寫 <code>cgroup.procs</code> 搬行程。')
.p('<b>控制器</b>（subsystem）是管一種資源的 module：cpu、memory、pids、io。每個控制器在每個啟用它的 cgroup 上有自己的狀態物件。共同的開頭是 <code>struct cgroup_subsys_state</code>（下面叫 css）：')
.code({ file: DEF, fn: 'struct cgroup_subsys_state {', from: 'struct cgroup *cgroup;', to: 'struct percpu_ref refcnt;', focus: { c: { has: 'struct cgroup *cgroup;', refs: ['cg'] }, ss: 'struct cgroup_subsys *ss;', ref: 'struct percpu_ref refcnt;' } })
.p('控制器把 css 嵌在自己的大結構開頭附近，用 Ch2 的 <code>container_of</code> 走回去。記憶體控制器的是 <code>struct mem_cgroup</code>，CPU 的是 <code>struct task_group</code>。引用計數用 <code>percpu_ref</code>：平常各 CPU 加自己的計數，不搶同一條 cache line，要銷毀時才切成一般的原子計數。')
.fig({ type: 'flow', id: 'obj', title: '一個 cgroup 和它的控制器狀態', nodes: [
  { id: 'cg', label: 'struct cgroup', sub: '樹上的節點', kind: 'mem', col: 2, row: 1 }, { id: 'mc', label: 'mem_cgroup', sub: '內含 css', kind: 'mem', col: 1, row: 2 },
  { id: 'tg', label: 'task_group', sub: '內含 css', kind: 'mem', col: 2, row: 2 }, { id: 'pc', label: 'pids_cgroup', sub: '內含 css', kind: 'mem', col: 3, row: 2 } ],
  edges: [ { from: 'cg', to: 'mc', kind: 'data', label: 'subsys[]' }, { from: 'cg', to: 'tg', kind: 'data' }, { from: 'cg', to: 'pc', kind: 'data' } ] })
.conclude('<b>手法：框架定義一個小的共同結構，各 module 嵌進自己的物件</b>，框架管樹和生命週期，module 管資源語意。', { proof: '<code>cg</code> 項目：<code>root subtree_control: cpu memory pids</code>，子節點的 <code>cgroup.controllers</code> 同樣三個。', cite: [DEF, 'struct cgroup_subsys_state {'] })

.section('讓幾千個行程共用同一組指標', {
  goal: '<code>task_struct</code> 只用一個指標就能找到每個控制器的狀態。',
  problem: '有十幾種控制器，每個 task 放十幾個指標很浪費，<code>fork</code> 和 <code>exit</code> 要改十幾個引用計數。而大量 task 的組合其實一模一樣。' })
.p('把「每個控制器一個 css 指標」抽成 <code>struct css_set</code>，相同組合的 task 指到同一個：')
.code({ file: DEF, fn: 'struct css_set {', from: 'struct cgroup_subsys_state *subsys[CGROUP_SUBSYS_COUNT];', to: 'struct list_head dying_tasks;',
  focus: { s: { has: 'struct cgroup_subsys_state *subsys[CGROUP_SUBSYS_COUNT];', refs: ['cs'] }, rc: 'refcount_t refcount;', t: { has: 'struct list_head tasks;', refs: ['t1', 't2'] }, d: 'struct cgroup *dfl_cgrp;' } })
.p('<code>task_struct-&gt;cgroups</code> 指向它。熱路徑要找自己的 memcg，就是兩次解參考：<code>task-&gt;cgroups-&gt;subsys[memory_cgrp_id]</code>，用 RCU 保護。')
.fig({ type: 'flow', id: 'set', title: '兩個 task 共用一個 css_set', nodes: [
  { id: 't1', label: 'task A', kind: 'mem', col: 1, row: 1 }, { id: 't2', label: 'task B', kind: 'mem', col: 1, row: 2 }, { id: 'cs', label: 'css_set', sub: '不可變的指標陣列', kind: 'hook', col: 2, row: 1 },
  { id: 'm', label: 'memory css', kind: 'mem', col: 3, row: 1 }, { id: 'c', label: 'cpu css', kind: 'mem', col: 3, row: 2 } ],
  edges: [ { from: 't1', to: 'cs', kind: 'data' }, { from: 't2', to: 'cs', kind: 'data' }, { from: 'cs', to: 'm', kind: 'data' }, { from: 'cs', to: 'c', kind: 'data' } ] })
.p('<code>subsys[]</code> 建好後不改。要換組合時不是改它，而是找或建另一個 <code>css_set</code>，再把 task 指過去。所有 <code>css_set</code> 放在一個以指標陣列為鍵的 hash table：')
.code({ title: 'find_css_set()（前半）', file: CG, fn: 'static struct css_set *find_css_set(struct css_set *old_cset,', near: 1222, from: 'spin_lock_irq(&css_set_lock);', to: 'return cset;', toNear: 1246,
  focus: { f: 'cset = find_existing_css_set(old_cset, cgrp, template);', g: 'get_css_set(cset);' } })
.conclude('<b>手法：把很多物件重複的指標組合做成不可變、共享、可查找的物件</b>（interning）。', { proof: '<code>verify/ch23-cg-b3</code>：fork 後 <code>child-&gt;cgroups == parent-&gt;cgroups</code>。', cite: [DEF, 'struct css_set {'] })

.section('讓新行程一出生就在組裡', {
  goal: 'fork 不會產生逃出限制的行程，超過上限的 fork 直接失敗。',
  problem: 'fork 和「別人正在把父行程搬到另一個 cgroup」可能同時發生。控制器（例如 pids）要能拒絕這次 fork，而拒絕必須在子行程被任何人看到之前。' })
.p('<code>copy_process()</code> 分三步呼叫 cgroup：')
.fig({ type: 'flow', id: 'fk', title: 'fork 路徑上的三個點（第三步不會失敗）', nodes: [
  { id: 'a', label: 'cgroup_fork', sub: '先指向 init_css_set', kind: 'code', col: 1, row: 1 }, { id: 'b', label: 'cgroup_can_fork', sub: '取鎖、可拒絕', kind: 'hook', col: 2, row: 1 },
  { id: 'c', label: 'cgroup_post_fork', sub: '掛進 css_set、放鎖', kind: 'code', col: 3, row: 1 } ], edges: [ { from: 'a', to: 'b', kind: 'call' }, { from: 'b', to: 'c', kind: 'pass' } ] })
.code({ title: 'cgroup_can_fork()（節錄）', file: CG, fn: 'int cgroup_can_fork(struct task_struct *child, struct kernel_clone_args *kargs)', from: 'ret = cgroup_css_set_fork(kargs);', to: '} while_each_subsys_mask();',
  focus: { l: 'ret = cgroup_css_set_fork(kargs);', c: 'ret = ss->can_fork(child, kargs->cset);' } })
.p('<code>cgroup_css_set_fork()</code> 拿 <code>cgroup_threadgroup_rwsem</code> 的讀端，一直到 <code>post_fork</code> 才放。搬行程的一方拿寫端，所以兩者不會交錯。這個鎖是 <code>percpu_rw_semaphore</code>：讀端（fork、exit，非常頻繁）幾乎免費，寫端（搬行程，很少）很貴。')
.p('pids 控制器的拒絕就在 <code>can_fork</code>：')
.code({ file: PIDS, fn: 'static int pids_can_fork(struct task_struct *task, struct css_set *cset)', focus: { t: 'err = pids_try_charge(pids, 1, &pids_over_limit);', r: 'return err;' } })
.p('<code>clone3()</code> 的 <code>CLONE_INTO_CGROUP</code> 讓子行程直接出生在指定 cgroup，省掉「先生出來再搬」的寫端鎖，也沒有中間那段不受限的時間。')
.conclude('<b>手法：可拒絕的步驟全部放在「公開」之前，公開之後的步驟不准失敗。</b>', { proof: '<code>cg</code> 項目：<code>pids.max=3: fork #3=EAGAIN after 2 children</code>；<code>verify/ch23-cg-b3</code>：<code>pids_can_fork=-11</code>。' })

.section('讓說不清的資源分配不能出現', {
  goal: '知道哪些控制器要求「有行程的 cgroup 不能再往下分」，哪些不要求。',
  problem: '假設 cgroup A 裡有行程，也有子 cgroup B。A 裡的那些行程跟 B 要怎麼分資源？行程沒有 cgroup 的設定，B 有。課本的樹狀配額沒說內部節點的成員算什麼。' })
.p('v2 把控制器分成兩種。<b>domain controller</b>（例如 memory、io）以整個行程為單位管資源。<b>threaded controller</b>（<code>.threaded = true</code>，例如 cpu、pids）能處理成員跟子群組的競爭。')
.p('對 domain controller 的答案是不讓這種情況出現：<b>非 root 的 cgroup，要把它開給子節點（寫 <code>subtree_control</code>），自己就不能有行程</b>。threaded controller 有例外。開控制器時的檢查：')
.code({ file: CG, fn: 'static int cgroup_vet_subtree_control_enable(struct cgroup *cgrp, u32 enable)',
  focus: { de: 'u32 domain_enable = enable & ~cgrp_dfl_threaded_ss_mask;', m: 'if (cgroup_is_mixable(cgrp))', th: 'if (cgroup_can_be_thread_root(cgrp) || cgroup_is_threaded(cgrp))', t: 'if (cgroup_has_tasks(cgrp))' } })
.p('要開的全是 threaded controller（<code>domain_enable</code> 是 0），而且這個 cgroup 可以當 thread root，函式在走到 <code>cgroup_has_tasks()</code> 之前就回 0。可以當 thread root 的條件是：沒有住著行程的 domain 子節點，也沒有開任何 domain controller。')
.fig({ type: 'table', id: 'kind', title: '非 root、有行程的普通 cgroup 寫 subtree_control（實測）', cols: ['控制器', '種類', '結果', '之後的 cgroup.type'], rows: [
  { cells: ['<code>+pids</code>', 'threaded', '成功', '<code>domain threaded</code>'], cls: 'ok' },
  { cells: ['<code>+cpu</code>', 'threaded', '成功', '<code>domain threaded</code>'], cls: 'ok' },
  { cells: ['<code>+memory</code>', 'domain', '<code>EBUSY</code>', '<code>domain</code>'], cls: 'bad' } ] })
.p('開了 threaded controller 的那兩個 cgroup 變成 thread root。之後在同一個 cgroup 再寫 <code>+memory</code>，回的是 <code>EOPNOTSUPP</code>：thread 子樹裡不能開 domain controller。')
.p('搬行程進來時有對應的檢查。可以當 thread root 或本身是 threaded 的目的地直接放行：')
.code({ file: CG, fn: 'int cgroup_migrate_vet_dst(struct cgroup *dst_cgrp)', from: 'if (cgroup_can_be_thread_root(dst_cgrp) || cgroup_is_threaded(dst_cgrp))', to: 'return -EBUSY;', focus: { th: 'if (cgroup_can_be_thread_root(dst_cgrp) || cgroup_is_threaded(dst_cgrp))', sc: 'if (dst_cgrp->subtree_control)' } })
.p('另一個例外是 root（<code>mixable</code>）。threaded 模式讓同一個行程的 thread 分在不同組。memory 這類以整個行程的位址空間記帳的控制器做不到。')
.fig({ type: 'table', id: 'ni', title: 'memory 的實測順序', cols: ['動作', '結果'], rows: [
  { cells: ['a 裡有行程，寫 <code>a/cgroup.subtree_control +memory</code>', '<code>EBUSY</code>'], cls: 'bad' }, { cells: ['行程搬到 <code>a/leaf</code>，再寫一次', '成功'], cls: 'ok' },
  { cells: ['把行程搬回 <code>a</code>', '<code>EBUSY</code>'], cls: 'bad' }, { cells: ['看 <code>a/leaf/cpu.max</code>（a 沒開 cpu）', '<code>ENOENT</code>'] } ] })
.conclude('<b>手法：用結構限制消掉定義不清的情況，只放行能定義清楚的控制器。</b>寫控制器時，<code>threaded</code> 旗標就是在宣告「我能處理內部競爭」。', { proof: '<code>cg</code> 項目的 <code>t-pids</code>、<code>t-cpu</code>、<code>t-memory</code>；<code>verify/ch23-cg-b3</code>：<code>vet_dst dst=a subtree_control!=0=1 ret=-16</code>（a 開了 memory）。', cite: [DOC, 'Non-root cgroups can distribute domain resources to their children'] })

.section('讓搬行程可以被每個控制器否決', {
  goal: '寫一次 <code>cgroup.procs</code>，要嘛所有控制器都換過去，要嘛一個都沒換。',
  problem: '一次寫入會搬整個行程的所有 thread。某個控制器可能不接受（目的地不合格、資源不足）。已經通知過的控制器要能反悔。' })
.p('又是兩段式。先逐一問 <code>can_attach</code>，任何一個失敗就對問過的呼叫 <code>cancel_attach</code>。全部通過後，在 <code>css_set_lock</code> 下換指標：')
.code({ title: 'cgroup_migrate_execute()（節錄：提交點）', file: CG, fn: 'static int cgroup_migrate_execute(struct cgroup_mgctx *mgctx)', from: '* Now that we\'re guaranteed success, proceed to move all tasks to', to: 'spin_unlock_irq(&css_set_lock);',
  skip: [['* If the source or destination cgroup is frozen,', 'to_cset->dfl_cgrp);']], focus: { m: 'css_set_move_task(task, from_cset, to_cset, true);', p: 'put_css_set_locked(from_cset);' } })
.p('需要的 <code>css_set</code> 在提交前就先找好或配好（preload），提交段裡不配置記憶體。')
.aside('<p>記憶體控制器搬行程時<b>不搬已經記帳的頁</b>（v2）。先前配置的頁仍記在原本的 cgroup。所以容器啟動的正確順序是先把行程放進 cgroup，再讓它配置記憶體。</p>', { kind: 'warn' })
.conclude('<b>手法：跨多個 module 的狀態改動，用 can／cancel／commit 三個 callback。</b>', { proof: '未確認：寫一個 task 先配 24 MiB 再搬進新 cgroup，看新 cgroup 的 <code>memory.current</code> 是否接近 0。', cite: [DOC, 'Migrating a process across cgroups is a relatively expensive operation'] })

.section('讓刪掉的群組能真的消失', {
  goal: '<code>rmdir</code> 之後，不會因為它留下的資源而永遠占著記憶體。',
  problem: '<code>rmdir</code> 要求 cgroup 裡沒有活的行程。但它配過的東西還在：讀過的檔案留在 page cache，kernel 物件還活著，各 CPU 上可能有人正拿著 css 的引用。' })
.p('刪除分幾段，每段等一種人離開。<code>percpu_ref_kill_and_confirm()</code> 讓各 CPU 都看到「已死」，之後 <code>tryget_online</code> 會失敗。再經一個 RCU 寬限期後呼叫控制器的 <code>css_offline</code>。最後引用歸零才 <code>css_free</code>。')
.fig({ type: 'flow', id: 'die', title: '一個 css 的下場', nodes: [
  { id: 'k', label: 'kill', sub: '不再發新引用', kind: 'code', col: 1, row: 1 }, { id: 'o', label: 'css_offline', sub: '把資源交給父層', kind: 'hook', col: 2, row: 1 },
  { id: 'r', label: 'css_released', sub: '引用歸零', kind: 'code', col: 3, row: 1 }, { id: 'f', label: 'css_free', sub: 'RCU 之後', kind: 'ok', col: 4, row: 1 } ],
  edges: [ { from: 'k', to: 'o', kind: 'pass' }, { from: 'o', to: 'r', kind: 'pass' }, { from: 'r', to: 'f', kind: 'pass' } ] })
.p('<b>offline 不是 free。</b>記憶體控制器在 offline 時把保護量（<code>min</code>、<code>low</code>）歸零、<code>high</code> 和 <code>swap.high</code> 設成不限，並把記帳物件過繼給父 cgroup。<code>memory.max</code> 沒有動：')
.code({ title: 'mem_cgroup_css_offline()（節錄）', file: MC, fn: 'static void mem_cgroup_css_offline(struct cgroup_subsys_state *css)', from: 'page_counter_set_min(&memcg->memory, 0);', to: 'memcg_reparent_objcgs(memcg);',
  focus: { h: 'page_counter_set_high(&memcg->memory, PAGE_COUNTER_MAX);', r: 'memcg_reparent_objcgs(memcg);' } })
.p('folio 上記的不是 <code>mem_cgroup</code> 指標，而是一個中介的 <code>obj_cgroup</code>。過繼時只要把中介物件改指父層，再把 LRU 串列接過去，不用逐頁改寫。留下來的 page cache 於是記在父層，之後照常回收。')
.aside('<p><code>cgroup.stat</code> 的 <code>nr_dying_descendants</code> 是已經 <code>rmdir</code> 但還沒完全銷毀的數量。長期只增不減時，代表有人抓著引用沒放。寫程式拿 css 引用時，要分清楚用的是 <code>css_tryget_online()</code>（死了就失敗）還是 <code>css_get()</code>（只保證記憶體還在）。</p>', { kind: 'note' })
.conclude('<b>手法：中介一層指標，讓大量物件的歸屬可以一次改掉。</b>', { proof: '未確認：在一個 cgroup 裡讀大檔後 <code>rmdir</code>，比較父層 <code>memory.stat</code> 的 <code>file</code> 前後值。', cite: [MC, 'The reparenting of objcg must be after the reparenting of'] })

.section('讓檔案介面跟著控制器自動長出來', {
  goal: '知道 <code>memory.max</code> 這個檔案從哪裡來，要新增一個旋鈕該寫什麼。',
  problem: '每個 cgroup 目錄裡有幾十個檔案。控制器啟用時要出現，停用時要消失。不能讓每個控制器自己管檔案系統。' })
.p('控制器交一張 <code>struct cftype</code> 表：名字、旗標、讀寫函式。框架在建 css 時照表建 kernfs 節點：')
.code({ title: '記憶體控制器的表（節錄）', file: MC, fn: 'static struct cftype memory_files[] = {', from: '.name = "high",', to: '.write = memory_max_write,',
  focus: { n: '.name = "max",', f: { has: '.flags = CFTYPE_NOT_ON_ROOT,', near: 5255 }, w: '.write = memory_max_write,' } })
.p('檔名前面自動加控制器名稱。<code>CFTYPE_NOT_ON_ROOT</code> 表示 root 上不出現。介面的慣例寫在文件裡，新增旋鈕要照著做：單一值或「key value」格式、用 <code>max</code> 表示不限、權重範圍 1 到 10000。')
.p('容器另外需要「看不到外面的樹」。<code>unshare(CLONE_NEWCGROUP)</code> 把呼叫當下所在的 cgroup 當成自己看到的根。它只改路徑的呈現，不改任何限制。')
.conclude('<b>手法：宣告式的表格產生介面</b>，格式和生命週期由框架統一。', { proof: '<code>cg</code> 項目：<code>unshare(NEWCGROUP)=ok /proc/self/cgroup: 0::/</code>，之前是 <code>0::/a</code>。', cite: [DOC, 'Interface Files', 741] })

.verify('<p><code>apps/ch23-lab/run.sh cg</code>：</p><pre>root subtree_control: cpu memory pids\nchild /proc/self/cgroup: 0::/a\na has a process; enable +memory on a=EBUSY\nmoved to a/leaf; enable +memory on a=ok\nmove a process back into a=EBUSY\nunshare(NEWCGROUP)=ok /proc/self/cgroup: 0::/\npids.max=3: fork #3=EAGAIN after 2 children\nt-pids with a process: enable +pids=ok cgroup.type=domain threaded\nt-pids then enable +memory=EOPNOTSUPP\nt-cpu with a process: enable +cpu=ok cgroup.type=domain threaded\nt-cpu then enable +memory=EOPNOTSUPP\nt-memory with a process: enable +memory=EBUSY cgroup.type=domain</pre><p>行程分組、內部節點限制和 fork 時的檢查都看到了。</p>')
.next('組分好了。下回看 cpu 和 memory 兩個控制器在超額時，實際在哪一行擋住你。')
.emit();
