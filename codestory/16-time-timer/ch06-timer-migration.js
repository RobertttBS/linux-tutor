'use strict';
const { P, r, series } = require('./lib');
const TM = 'kernel/time/timer.c';
const MG = 'kernel/time/timer_migration.c';

P.chapter({ series, n: 6 })
.recall('上回看了 idle CPU 停 tick：它睡到自己的下一支 timer。很多逾時其實誰來執行都可以。如果讓醒著的 CPU 代勞，睡的人就能睡更久。')

.section('把能搬家和不能搬家的 timer 分開放', {
  goal: '一眼就知道哪些 timer 可以交給別人跑。',
  problem: '有些 callback 處理本 CPU 的 per-CPU 資料，一定要在原地跑。有些只是「連線逾時」，在哪跑都行。還有些只是定期整理，根本不值得把 CPU 叫醒。' })
.p('每顆 CPU 有三個 <code>timer_base</code>，各是一整組 576 格的 wheel。用 <code>flags</code> 決定放哪一個：')
.code({ file: TM, fn: 'static inline struct timer_base *get_timer_this_cpu_base(u32 tflags)', focus: { p: 'int index = tflags & TIMER_PINNED ? BASE_LOCAL : BASE_GLOBAL;', d: 'index = BASE_DEF;' } })
.fig({ type: 'table', id: 'base', cols: ['base', '什麼 timer', 'CPU idle 時'], rows: [
  { cells: ['LOCAL', '<code>TIMER_PINNED</code>', '自己醒來跑'] }, { cells: ['GLOBAL', '一般的 <code>mod_timer()</code>／<code>add_timer()</code>', '可能由別的 CPU 代跑'], cls: 'hot' }, { cells: ['DEF', '<code>TIMER_DEFERRABLE</code>', '不叫醒；等這顆因別的事醒來'] } ] })
.p('注意預設值：<b>沒指定就是 GLOBAL</b>。<code>mod_timer()</code> 排在呼叫端的 CPU 上，但<b>不保證在那顆執行</b>。')
.aside('<p><code>add_timer_on(timer, cpu)</code> 會替你加上 <code>TIMER_PINNED</code>。之後想讓同一支 timer 恢復可搬，要用 <code>add_timer_global()</code> 清掉。</p>', { kind: 'deep' })
.p('<code>delayed_work</code> 裡面也是一支 <code>timer_list</code>。<code>queue_delayed_work()</code> 不指定 CPU 時用 <code>add_timer_global()</code> 排它（沒有設定 timer 隔離的系統上），所以它的 timer 同樣可能在別顆 CPU 到期。', { cite: ['kernel/workqueue.c', 'add_timer_global(timer);'] })
.conclude('<b>手法：把「可否搬移」做成插入時就決定的屬性</b>，之後的路徑不用逐支判斷。',
  { proof: 'GDB：每顆 CPU <code>timer_bases</code> 有 3 個元素。', cite: [TM, 'static DEFINE_PER_CPU(struct timer_base, timer_bases[NR_BASES]);'] })

.section('用一棵樹讓值班的人找到睡著的人', {
  goal: '成千顆 CPU 時，找「誰有到期的 timer」不必掃過每一顆。',
  problem: '另一種做法是在排入時就把 timer 推到某顆忙碌的 CPU 上（hrtimer 仍這樣做，見最後一節）。排入時忙的，到期時可能已經睡了；而且大多數 timer 根本不會到期，搬了白搬。' })
.p('現在的做法是 <b>pull</b>：timer 留在原 CPU 的 GLOBAL base。CPU 要睡時，只把「我最早的一支」登記到階層樹。每組最多 8 個成員，組裡指定一個醒著的當 <b>migrator</b>。')
.code({ file: 'kernel/time/timer_migration.h', fn: 'struct tmigr_group {', from: 'raw_spinlock_t		lock;', to: 'atomic_t		migr_state;', focus: { parent: 'struct tmigr_group	*parent;', ev: 'struct tmigr_event	groupevt;', q: 'struct timerqueue_head	events;', st: 'atomic_t		migr_state;' } })
.p('<code>migr_state</code> 是一個 32 位元值：哪些子成員醒著、誰是 migrator、一個序號。整組一起用 <code>cmpxchg</code> 換。')
.fig({ type: 'flow', id: 'hier', title: '兩層的例子', nodes: [
  { id: 'top', label: '上層 group', sub: '子群組的最早事件', kind: 'mem', col: 2, row: 1 },
  { id: 'g0', label: 'group 0', sub: 'migrator = CPU 0', kind: 'mem', col: 1, row: 2 }, { id: 'g1', label: 'group 1', sub: '全部 idle', kind: 'note', col: 3, row: 2 },
  { id: 'c0', label: 'CPU 0', sub: '醒著', kind: 'ok', col: 1, row: 3 }, { id: 'c1', label: 'CPU 1', sub: 'idle', kind: 'note', col: 2, row: 3 }, { id: 'c8', label: 'CPU 8–15', sub: 'idle', kind: 'note', col: 3, row: 3 } ],
  edges: [ { from: 'c1', to: 'g0', kind: 'data', label: '登記事件' }, { from: 'c8', to: 'g1', kind: 'data' }, { from: 'g1', to: 'top', kind: 'data' }, { from: 'g0', to: 'top', kind: 'pass' } ],
  caption: '本 build 在 2 核 QEMU 上只有一層。' })
.p('原始碼開頭的長註解把競爭情形逐步畫出來：一顆要睡、同時另一顆醒來，兩邊往上傳的順序可能相反。序號讓晚到的舊更新 <code>cmpxchg</code> 失敗。')
.conclude('<b>手法：分層 + 每層只保留最早事件 + 值班者</b>。查詢成本跟層數成正比。',
  { proof: 'dmesg：<code>Timer migration: 1 hierarchy levels; 8 children per group; 1 crossnode level</code>。', cite: [MG, 'atomic_try_cmpxchg(&group->migr_state, &curstate.state, newstate.state)', 1330] })

.section('睡前登記最早的一支', {
  goal: 'CPU 停 tick 時，它的 GLOBAL 到期時間有人接手。',
  problem: '如果本 CPU 反正要為了 pinned timer 在更早的時間醒來，就不必麻煩別人。' })
.p('停 tick 前算下一個事件時（上一回的 <code>get_next_timer_interrupt()</code> 路徑），分別取 LOCAL 和 GLOBAL 的最早值：')
.code({ file: TM, fn: 'static unsigned long fetch_next_timer_interrupt(unsigned long basej, u64 basem,', from: 'if (!local_first && base_global->timers_pending)', to: 'tevt->local = basem + (u64)(nextevt_local - basej) * TICK_NSEC;', focus: {
  g: 'if (!local_first && base_global->timers_pending)', gv: 'tevt->global = basem + (u64)(nextevt_global - basej) * TICK_NSEC;', l: 'tevt->local = basem + (u64)(nextevt_local - basej) * TICK_NSEC;' }, title: 'fetch_next_timer_interrupt()（節錄：結尾）' })
.p('<b>只有 GLOBAL 比 LOCAL 早時，才填 <code>tevt-&gt;global</code></b>。相等也算 LOCAL 先。交給樹的就是這個值。')
.code({ file: MG, fn: 'u64 tmigr_cpu_deactivate(u64 nextexp)', focus: { up: 'ret = __tmigr_cpu_deactivate(tmc, nextexp);', idle: 'tmc->idle = true;', wk: 'WRITE_ONCE(tmc->wakeup, ret);' } })
.p('回傳值 <code>ret</code> 平常是 <code>KTIME_MAX</code>：有人值班。如果自己是最後一個睡的，回傳整棵樹最早的事件，<b>這顆 CPU 得把硬體排到那時</b>。全系統睡著也不會漏掉 timer。')
.fig({ type: 'table', id: 'case', cols: ['睡前狀況', '登記到樹', '誰叫醒'], rows: [
  { cells: ['GLOBAL 100、LOCAL 200，別人醒著', 'GLOBAL 100', 'migrator 在 100 代跑'], cls: 'ok' }, { cells: ['GLOBAL 100、LOCAL 100', '不登記', '自己在 100 醒來兩支一起跑'] }, { cells: ['自己是最後一個睡', 'GLOBAL', '自己的硬體排到全系統最早'] } ] })
.conclude('<b>手法：委託出去之前，先確認自己是不是本來就要醒。</b>',
  { proof: '<code>test=remote</code>：GLOBAL 排在 100 jiffies 後、PINNED 排在 200 jiffies 後，一般那支在 CPU 0 執行。GLOBAL 較早，才會交給樹。', cite: [TM, 'local_first = time_before_eq(nextevt_local, nextevt_global);'] })

.section('值班的 CPU 代跑', {
  goal: 'migrator 在自己的 timer softirq 裡把別人到期的 timer 跑掉。',
  problem: '代跑時原 CPU 可能剛好醒來。兩邊不能同時跑同一批，也不能漏掉。' })
.p('<code>run_timer_softirq()</code> 跑完自己的三個 base，再呼叫 <code>tmigr_handle_remote()</code>。它沿著自己值班的各層找到期事件：')
.code({ file: MG, fn: 'static void tmigr_handle_remote_cpu(unsigned int cpu, u64 now,', from: 'if (!tmc->available || tmc->remote || tmc->cpuevt.ignore ||', to: 'timer_expire_remote(cpu);', focus: {
  chk: 'if (!tmc->available || tmc->remote || tmc->cpuevt.ignore ||', mark: 'tmc->remote = true;', drop: 'raw_spin_unlock_irq(&tmc->lock);', run: 'timer_expire_remote(cpu);' }, title: 'tmigr_handle_remote_cpu()（節錄）' })
.p('<code>ignore</code> 表示原 CPU 已經醒了，自己會處理。<code>remote</code> 表示已經有人在代跑。標記完放掉鎖才執行，讓原 CPU 隨時能離開 idle。')
.p('跑完後把原 CPU 的下一支 GLOBAL timer 重新登記回樹上。')
.fig({ type: 'chain', id: 'rem', items: [ { id: 'm1', fn: 'run_timer_softirq()', depth: 0, note: 'migrator 上' }, { id: 'm2', fn: 'tmigr_handle_remote()', depth: 1 }, { id: 'm3', fn: 'tmigr_handle_remote_cpu(1)', depth: 2, cls: 'hot' }, { id: 'm4', fn: 'timer_expire_remote(1)', depth: 3, note: '跑 CPU 1 的 GLOBAL base' } ] })
.conclude('<b>callback 裡的 <code>smp_processor_id()</code> 是代跑者，不是排入者。</b>',
  { proof: '<code>test=remote</code>：一般 timer <code>armed on cpu1, ran on cpu0</code>，pinned 的 <code>ran on cpu1</code>，五輪都一樣。trace 看到 <code>tmigr_handle_remote_cpu: cpu=1</code> 在 CPU 0 上。' })

.section('醒來時不必去樹上刪事件', {
  goal: 'CPU 離開 idle 的路徑很短。',
  problem: 'idle 進出非常頻繁。每次醒來都拿上層的鎖、從排序佇列刪事件，會讓所有 CPU 搶同幾把鎖。' })
.p('醒來只做兩件事：把自己的事件標成「可忽略」，再沿路把 active 位元設回去：')
.code({ file: MG, fn: 'static void __tmigr_cpu_activate(struct tmigr_cpu *tmc)', focus: { ig: 'WRITE_ONCE(tmc->cpuevt.ignore, true);', wk: 'WRITE_ONCE(tmc->wakeup, KTIME_MAX);', walk: 'walk_groups(&tmigr_active_up, &data, tmc);' } })
.p('事件還留在佇列裡。下次有人碰那個佇列時才真的移除。原始碼開頭的註解說明：這樣省掉 active 路徑上的鎖，因為鎖只保護事件資訊。')
.fig({ type: 'memory', id: 'lazy', title: '惰性刪除', states: [
  { name: 'idle', note: '事件有效', regions: [ { id: 'e1', label: 'CPU 1 的事件', sub: 'ignore = false', w: 1, cls: 'hot' }, { id: 'e2', label: 'CPU 8 的事件', w: 1, cls: 'data' } ] },
  { name: '醒來', note: '只改一個旗標', regions: [ { id: 'e1', label: 'CPU 1 的事件', sub: 'ignore = true', w: 1, cls: 'dim' }, { id: 'e2', label: 'CPU 8 的事件', w: 1, cls: 'data' } ] } ] })
.p('鎖的順序也寫死在同一段註解：先拿 <code>timer_base</code> 的鎖，再拿 tmigr 的鎖；group 之間由下往上。改這裡的程式必須守住。')
.conclude('<b>手法：快路徑只做標記，清理留給下一個本來就要拿鎖的人。</b>',
  { proof: '原始碼：<code>tmigr_cpu_activate()</code> 只拿本 CPU 的 <code>tmc->lock</code>。', cite: [MG, 'WRITE_ONCE(tmc->cpuevt.ignore, true);'] })

.section('值班的人怎麼知道該動手',  {
  goal: 'migrator 每個 tick 用很低的成本知道有沒有別人的事到期。',
  problem: 'migrator 本身可能一支 timer 都沒有。如果只看自己的 base，永遠不會舉起 softirq。' })
.p('tick 裡的 <code>run_local_timers()</code> 在檢查第三個 base 時多問一句：')
.code({ file: TM, fn: 'static void run_local_timers(void)', from: 'for (int i = 0; i < NR_BASES; i++, base++) {', to: 'raise_timer_softirq(TIMER_SOFTIRQ);', focus: {
  q: '(i == BASE_DEF && tmigr_requires_handle_remote())) {', r: 'raise_timer_softirq(TIMER_SOFTIRQ);' }, title: 'run_local_timers()（節錄）' })
.p('<code>tmigr_requires_handle_remote()</code> 只讀不拿鎖：醒著的 CPU 沿自己值班的層比較各組的 <code>next_expiry</code>；idle 中的最後一個 CPU 比較 <code>wakeup</code>。')
.fig({ type: 'flow', id: 'req', title: '每個 tick 的判斷', nodes: [
  { id: 't', label: 'tick', kind: 'hw', col: 1, row: 1 }, { id: 'own', label: '自己的 base 到期？', kind: 'note', col: 2, row: 1 }, { id: 'oth', label: '值班的組有到期事件？', kind: 'note', col: 2, row: 2 }, { id: 's', label: 'raise TIMER_SOFTIRQ', kind: 'code', col: 3, row: 1 } ],
  edges: [ { from: 't', to: 'own', kind: 'call' }, { from: 'own', to: 's', kind: 'data', label: '是' }, { from: 'own', to: 'oth', kind: 'pass', label: '否' }, { from: 'oth', to: 's', kind: 'data', label: '是', route: 'hv' } ] })
.conclude('<b>手法：便宜的無鎖檢查決定要不要進昂貴的路徑</b>，進去後拿鎖再確認一次。',
  { proof: 'trace 中代跑都發生在 <code>d.s1.</code>（softirq）脈絡。', cite: [TM, '(i == BASE_DEF && tmigr_requires_handle_remote())) {'] })

.section('寫 timer 時不踩雷', {
  goal: '選對 flag，不依賴沒有保證的行為。',
  problem: '單核心或忙碌系統上測試，timer 通常在原 CPU 執行。上線後 CPU 一 idle，callback 換了地方跑，per-CPU 資料就錯了。' })
.p('hrtimer 走另一條路。它不掛在這棵樹上，而是在<b>啟動的那一刻</b>決定放哪顆 CPU：')
.code({ file: 'kernel/time/hrtimer.c', fn: 'static inline struct hrtimer_cpu_base *get_target_base(struct hrtimer_cpu_base *base, bool pinned)', focus: { mig: 'if (static_branch_likely(&timers_migration_enabled) && !pinned)', t: 'return &per_cpu(hrtimer_bases, get_nohz_timer_target());' } })
.p('<code>switch_hrtimer_base()</code> 還會加上限制：本來就在本 CPU、而且是最早的或 pinned 的，通常留在本地。需要固定 CPU 就用 <code>HRTIMER_MODE_*_PINNED</code>。')
.fig({ type: 'table', id: 'rules', cols: ['你的 callback', '怎麼寫'], rows: [
  { cells: ['用 per-CPU 資料，一定要本 CPU', '<code>TIMER_PINNED</code> 或 <code>add_timer_on()</code>；hrtimer 用 <code>_PINNED</code>'] }, { cells: ['哪顆都行', '預設即可，不要用 <code>smp_processor_id()</code> 推斷來源'] },
  { cells: ['晚很久也沒關係（統計、回收）', '<code>TIMER_DEFERRABLE</code>'] }, { cells: ['CPU 隔離環境', '留意預設 timer 可能被搬走，pinned 的會打擾該 CPU'] } ] })
.aside('<p>別被名字騙了。<code>/proc/sys/kernel/timer_migration</code> 寫 0 <b>只影響 hrtimer</b>：它控制的 <code>timers_migration_enabled</code> 只有 <code>hrtimer.c</code> 在看。<code>timer_list</code> 的代跑看的是 <code>is_timers_nohz_active()</code>，寫 0 之後照樣發生。要排除 <code>timer_list</code> 代跑是不是 bug 成因，用 <code>TIMER_PINNED</code>，或開機加 <code>nohz=off</code>。</p>', { kind: 'warn' })
.p('CPU 下線時，它的 timer 由 <code>timers_dead_cpu()</code> 搬走，pinned 的也不例外。所以 pinned 保證的是「不因省電搬走」，不是「永遠在這顆」。', { cite: [TM, 'int timers_dead_cpu(unsigned int cpu)'] })
.conclude('<b>手法：需要位置保證就明講</b>，不要靠觀察到的行為。',
  { proof: '實測 <code>test=remote</code>：寫 <code>timer_migration=0</code> 後，一般 timer 仍是 5 輪都 <code>ran on cpu0</code>；改用 <code>nohz=off</code> 後在 CPU 1 執行。', cite: [[TM, 'if (is_timers_nohz_active())'], ['kernel/time/hrtimer.c', 'if (static_branch_likely(&timers_migration_enabled) && !pinned)']] })

.verify('<p><code>tools/vm.sh env MODS=apps/ch16-lab/lab.ko TEST=apps/ch16-lab/run.sh tools/qemu.sh b1</code>（<code>test=remote</code>：CPU 0 跑忙迴圈，CPU 1 排完 timer 就睡）：</p><pre>ch16 remote plain  armed on cpu1, ran on cpu0, late=4\nch16 remote pinned armed on cpu1, ran on cpu1, late=8</pre><p>可以搬的 timer 沒有叫醒 CPU 1。釘住的把它叫醒了。整章的結構到齊：硬體、讀時間、wheel、hrtimer、停 tick、代跑。</p>')
.emit();
