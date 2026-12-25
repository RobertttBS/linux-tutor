'use strict';
const { P, r, series } = require('./_common.js');
const V = 'kernel/bpf/verifier.c';
const ST = 'kernel/bpf/states.c';
const CFG = 'kernel/bpf/cfg.c';
const SC = 'kernel/bpf/scev.c';

P.chapter({ series, n: 4 })
.recall('上回說到，verifier 在會合點比較狀態，被舊狀態蓋住就停。沒有迴圈時，這保證走得完。有迴圈時，同一條指令會帶著一直在變的值重複出現。')

.section('只在有權限時允許往回跳', {
  goal: '迴圈可以寫，但「能寫迴圈」不是人人都有的權利。',
  problem: '最簡單的保證是禁止往回跳：程式長度就是執行上限。早期的 BPF 就是這樣。代價是連 <code>for (i = 0; i < 16; i++)</code> 都要靠編譯器展開。' })
.p('<code>bpf_check_cfg()</code> 的 DFS 遇到指向「還在堆疊上的節點」的邊，就是 back-edge：')
.code({ file: CFG, fn: 'static int push_insn(int t, int w, int e, struct bpf_verifier_env *env)', from: '} else if ((insn_state[w] & 0xF0) == DISCOVERED) {', to: '} else if (insn_state[w] == EXPLORED) {',
  focus: { cap: 'if (env->bpf_capable)', msg: 'verbose(env, "back-edge from insn %d to %d\\n", t, w);' }, title: 'push_insn() 的 back-edge 分支（節錄）' })
.p('有 <code>CAP_BPF</code> 時接受。這一關只檢查圖的形狀。「會不會結束」留給後面的模擬判斷。沒有權限才在這裡直接拒絕。所以「verifier 不准迴圈」這句話只對無特權程式成立。')
.p('另外，<code>do_check()</code> 對模擬過的指令數設上限 1,000,000。不管迴圈長什麼樣，verifier 本身一定停得下來。')
.conclude('「會不會停」是不可判定的。verifier 的做法是<b>設預算</b>：在預算內證不出來就拒絕。',
  { proof: '<code>run.sh loop</code>：<code>bounded</code>（100 圈）載入成功。', cite: [V, 'if (env->insn_processed > BPF_COMPLEXITY_LIMIT_INSNS) {'] })

.section('照實一圈一圈走', {
  goal: '理解最基本的做法，以及它什麼時候不夠。',
  problem: '迴圈每一圈的狀態不同：<code>i</code> 是 0、1、2……它們互相不被蓋住，pruning 幫不上忙。' })
.p('基本做法就是模擬到迴圈條件變成假。<code>bounded</code> 每圈 <code>sum += i</code>，100 圈：')
.fig({ type: 'table', id: 'un', title: 'bounded 的處理量', cols: ['圈數', 'processed insns', '結果'], rows: [
    { cells: ['100', '403', '通過'], cls: 'ok' },
    { cells: ['1,000,000', '1,000,001（超過上限）', '<code>BPF program is too large</code>'], cls: 'bad' } ],
  caption: '程式本身只有 8 條指令。上限算的是模擬次數。實測失敗那次 verifier 花了約 3 秒（QEMU TCG，只看數量級）。' })
.p('每圈大約 4 條指令，所以 100 圈是 400 出頭。<code>total_states</code> 有 12 個：迴圈裡存的狀態彼此不能互相涵蓋，只能堆著。')
.conclude('逐圈模擬的成本和圈數成正比。圈數大就超出預算，即使迴圈明顯會結束。',
  { proof: '<code>loopbig.bpf.o bounded</code>：<code>processed 1000001 insns</code>，<code>total_states 25001</code>。', cite: [V, '"BPF program is too large. Processed %d insn\\n",'] })

.section('早一點認出走不完的迴圈', {
  goal: '狀態完全沒有前進時，立刻拒絕，不要燒完預算。',
  problem: '<code>while (x != 1)</code> 如果 x 不變，verifier 會一直看到一模一樣的狀態。這時「被舊狀態蓋住」不能當成安全：舊狀態自己還沒走到結束。' })
.p('每個存下的狀態記著 <code>branches</code>：它底下還有幾條路沒走完。大於 0 表示「我還在這個狀態的子路徑裡」。這時又回到同一個指令，而且狀態<b>完全相同</b>，就是無窮迴圈：')
.code({ file: ST, fn: 'int bpf_is_state_visited(struct bpf_verifier_env *env, int insn_idx)', from: 'if (states_maybe_looping(&sl->state, cur) &&', to: 'return -EINVAL;', toNear: 1591,
  focus: { eq: 'states_equal(env, &sl->state, cur, EXACT) &&', msg: 'verbose(env, "infinite loop detected at insn %d\\n", insn_idx);' }, title: '迴圈偵測（節錄）' })
.p('用 <code>EXACT</code> 比較是必要的。平常的「舊的涵蓋新的」在這裡是錯的推理：它假設舊狀態已經證明安全。')
.p('如果每一圈值都在變，這個檢查抓不到。實驗的 <code>unbounded</code> 是一個沒有上界的迴圈，最後撞到另一個上限：待走的分支太多。')
.code({ file: V, fn: 'static struct bpf_verifier_state *push_stack(struct bpf_verifier_env *env,', near: 1900, from: 'if (env->stack_size > BPF_COMPLEXITY_LIMIT_JMP_SEQ) {', to: 'return ERR_PTR(-E2BIG);', toNear: 1925, title: 'push_stack()（節錄）',
  focus: { c: 'if (env->stack_size > BPF_COMPLEXITY_LIMIT_JMP_SEQ) {' } })
.p('每個「另一邊還沒走」的分支都排進一個堆疊。上限 8192。迴圈每一圈多排一個，所以在指令預算用完之前就先爆了。')
.conclude('拒絕的訊息告訴你撞到哪一道牆：<code>infinite loop detected</code>、<code>sequence of N jumps is too complex</code>、<code>BPF program is too large</code>。',
  { proof: '<code>unbounded</code>：<code>The sequence of 8193 jumps is too complex.</code>，此時 <code>processed 114678 insns</code>。<code>infinite loop detected</code> 本章未實測：寫一個值不變的迴圈可確認。', cite: [V, 'verbose(env, "The sequence of %d jumps is too complex.\\n",'] })

.section('算出圈數，把整個迴圈一次看完', {
  goal: '能看出規律的迴圈，不管跑幾圈，驗證成本都一樣。',
  problem: '<code>for (i = 0; i < 1000000; i++) sum += 3;</code> 的行為一眼就能看完：i 從 0 到上限，sum 是 3 的倍數。為什麼要模擬一百萬次？' })
.p('這個版本的 verifier 在載入時先做 <b>scalar evolution</b>（SCEV）分析：找出哪些暫存器是「起點 + 固定步長 × 圈數」。模擬走到迴圈頭時：')
.code({ file: V, fn: 'static int handle_loop_entry_exit(struct bpf_verifier_env *env)', from: 'err = bpf_compute_loop_iters(env, env->cur_state, &iters);', to: 'err = bpf_widen_scev_regs(env, cur, cur->parent, &iters);',
  focus: { it: 'err = bpf_compute_loop_iters(env, env->cur_state, &iters);', t: 'if (!terminates)', sp: 'err = bpf_split_cur_state(env);', w: 'err = bpf_widen_scev_regs(env, cur, cur->parent, &iters);' }, title: 'handle_loop_entry_exit()（節錄）' })
.p('三步。先算圈數。算不出來就照舊逐圈走。算得出來，存一個檢查點，然後把會變的暫存器<b>放寬</b>成整個迴圈可能出現的範圍。放寬後的狀態走一圈，再回到迴圈頭時就被檢查點蓋住。')
.fig({ type: 'memory', id: 'wd', title: 'sum 在迴圈頭的描述', states: [
    { name: '逐圈', note: '每圈一個新的常數，一百萬個狀態', regions: [ { id: 's0', label: '0', w: 2 }, { id: 's3', label: '3', w: 2 }, { id: 's6', label: '6', w: 2 }, { id: 'sn', label: '…', w: 6, cls: 'dim' } ] },
    { name: '放寬後', note: 'log：widening r0 to 0..0x2dc6bd step 3', regions: [ { id: 'all', label: '0 .. 2999997，step 3', sub: '一個狀態', w: 12, cls: 'ok' } ] } ] })
.p('log 裡的字是 <code>loop header at 2, header_count is 1000000</code>，接著 <code>widening r0 to 0..0x2dc6bd step 3</code>。0x2dc6bd 就是 3 × 999999。<code>bpf_reg_state</code> 的 <code>step</code> 欄位在這裡派上用場：範圍之外還記得「一定是 3 的倍數」。')
.p('放棄的情況要知道。不可約迴圈、多條 back-edge、找不到線性的離開條件、有暫存器的變化不是線性的，都回到逐圈模擬。<code>bounded</code> 就是最後一種：')
.code({ file: SC, fn: 'int bpf_compute_loop_iters(struct bpf_verifier_env *env, struct bpf_verifier_state *st,', from: 'cant_widen:', to: 'return 0;', toNear: 2750, title: 'bpf_compute_loop_iters() 的 cant_widen（節錄）',
  focus: { m: 'bpf_log(log, "loop header at %d, can\'t widen ", insn_idx);' } })
.p('<code>log_level=2</code> 時會印 <code>can\'t widen r0, expr is (zext32 (+ r0 r1))</code>。r0 是 sum，r1 是 i：加數每圈在變，不是固定步長。想讓迴圈好驗證，<b>讓每個跨圈的變數都是固定步長</b>。')
.code({ file: SC, fn: 'int bpf_compute_loop_iters(struct bpf_verifier_env *env, struct bpf_verifier_state *st,', from: 'if (!env->allow_uninit_stack)', to: 'return 0;', toNear: 2603, title: 'bpf_compute_loop_iters() 的第一個檢查',
  focus: { a: 'if (!env->allow_uninit_stack)' } })
.p('還有一個前提：<code>allow_uninit_stack</code> 就是「有 <code>CAP_PERFMON</code>」。沒有的話完全不做放寬。')
.conclude('<b>手法：能推出封閉形式就不要逐步模擬。</b>代價是分析器變複雜，而且寫法稍微不同就退回慢路徑。',
  { proof: '<code>linear</code>，100 圈和一百萬圈都是 <code>processed 9 insns</code>。GDB <code>verify/run.sh ch21-loop-b3</code>：<code>widen: header=2 min_header_count=1000000 max_header_count=1000000</code>。' })

.section('圈數不知道時，把終止交給核心保證', {
  goal: '走訪長度執行期才知道的東西，verifier 仍能收斂。',
  problem: '圈數來自封包、來自走訪核心資料結構，SCEV 算不出上限。但我們知道一件事：某些走訪<b>一定會走完</b>。讓核心函式背書，verifier 就不用自己證明終止。' })
.p('這叫 open-coded iterator。程式呼叫三個 kfunc：<code>_new</code>、<code>_next</code>、<code>_destroy</code>。<code>_next</code> 最後一定回 NULL。verifier 依賴的合約寫在原始碼註解裡：')
.code({ file: V, fn: 'static int process_iter_next_call(struct bpf_verifier_env *env, int insn_idx,', from: 'if (cur_iter->iter.state == BPF_ITER_STATE_ACTIVE) {', to: 'cur_iter->iter.state = BPF_ITER_STATE_DRAINED;', near: 8994,
  title: 'process_iter_next_call()（節錄）',
  focus: { q: 'queued_st = push_stack(env, insn_idx + 1, insn_idx, false);', a: 'queued_iter->iter.state = BPF_ITER_STATE_ACTIVE;', w: 'widen_imprecise_scalars(env, prev_st, queued_st);', d: 'cur_iter->iter.state = BPF_ITER_STATE_DRAINED;' } })
.p('每次遇到 <code>_next</code>，狀態分成兩個。目前這個當作「回了 NULL」，走向出口。另一個排進堆疊，當作「還有元素」，深度加一。回到 <code>_next</code> 時如果狀態收斂，就停。')
.p('收斂靠 <code>widen_imprecise_scalars()</code>：和上一圈比，沒被標 precise 又變了的純量，直接放寬成未知。所以迴圈裡的 <code>i++</code> 不會讓每圈都不同。代價寫在註解裡：第一圈造出的值，第二圈才拿來當索引的寫法，安全但會被拒絕。')
.p('使用端通常用 libbpf 的 <code>bpf_for(i, start, end)</code> 巨集，它建在 <code>bpf_iter_num_*</code> 上。')
.fig({ type: 'flow', id: 'iter', title: '_next 呼叫在 verifier 裡分成兩條', nodes: [
    { id: 'n', label: 'bpf_iter_num_next()', kind: 'code', col: 2, row: 1 },
    { id: 'd', label: 'DRAINED', sub: '回 NULL，離開迴圈', kind: 'ok', col: 1, row: 2 },
    { id: 'a', label: 'ACTIVE', sub: '回非 NULL，跑迴圈本體', kind: 'note', col: 3, row: 2 } ],
  edges: [ { from: 'n', to: 'd', kind: 'pass' }, { from: 'n', to: 'a', kind: 'pass' }, { from: 'a', to: 'n', kind: 'back', label: '收斂才停', route: 'vh' } ] })
.aside('<p>同類工具還有 <code>bpf_loop()</code> helper（迴圈本體寫成 callback）和 <code>may_goto</code> 指令（一個有內建次數上限的跳躍）。兩者都不展開。</p>', { kind: 'deep' })
.conclude('<b>手法：分析器證不出來的性質，改由受信任的介面用合約保證。</b>分析器只需要驗合約的用法。',
  { proof: '未確認：本章沒有跑 iterator 的實驗。用 <code>bpf_for</code> 寫一個上限來自 <code>ctx</code> 的迴圈，看 processed insns 即可確認。', cite: ['kernel/bpf/helpers.c', 'BTF_ID_FLAGS(func, bpf_iter_num_next, KF_ITER_NEXT | KF_RET_NULL | KF_SPINLOCK_SAFE)'] })

.section('限制每個程式能用多少 stack', {
  goal: '載入時就知道最壞情況的 stack 用量。',
  problem: '核心堆疊只有十幾 KB。BPF 程式可能在中斷、在很深的呼叫鏈底部執行。執行期沒有辦法「長出更多堆疊」。' })
.p('verifier 追蹤每個子程式用到的最深位置，沿呼叫圖加總。上限由這個函式決定：')
.code({ file: 'include/linux/bpf_verifier.h', fn: 'static inline u32 bpf_prog_stack_limit(const struct bpf_prog *prog)', focus: { j: 'bpf_jit_supports_large_stack() && bpf_jit_supports_subprog_tailcalls())', big: 'return MAX_BPF_STACK_JIT;', sm: 'return MAX_BPF_STACK;' } })
.p('<code>MAX_BPF_STACK</code> 是 512，<code>MAX_BPF_STACK_JIT</code> 是 2048。大上限只給會 JIT、而且 JIT 支援大 frame 的程式。arm64 支援。直譯器用固定 512 的陣列。')
.fig({ type: 'table', id: 'st', title: '768 byte 的區域陣列', cols: ['bpf_jit_enable', '上限', '結果'], rows: [
    { cells: ['1', '2048', '載入成功，<code>stack depth 768</code>'], cls: 'ok' },
    { cells: ['0（走直譯器）', '512', '<code>invalid write to stack R1 off=-768 size=768</code>'], cls: 'bad' } ],
  caption: '同一個 .o 檔。clang 要加 -mllvm -bpf-stack-size=1024 才肯編出超過 512 的 frame。' })
.p('呼叫深度另有上限 <code>MAX_CALL_FRAMES</code>（16）。遞迴直接拒絕。')
.aside('<p>還有一個例外：會從資料路徑內部再次進入的程式（<code>bpf_prog_reenters_datapath()</code>），即使 JIT 支援也只給 512。有些追蹤類程式在 JIT 支援時改用 per-CPU 的私有 stack，避免吃掉核心堆疊。</p>', { kind: 'deep', })
.conclude('stack 上限是「執行環境給的」，不是指令集固定的。同一支程式可能因為 JIT 開關而載入失敗。',
  { proof: '<code>run.sh stack</code> 的兩次結果如上表。', cite: [V, 'env->stack_limit = bpf_prog_stack_limit(env->prog);'] })

.verify('<p><code>apps/ch21-lab/run.sh loop stack</code>（節錄）：</p><pre>loop.bpf.o    bounded  : processed 403 insns      成功\nloopbig.bpf.o bounded  : processed 1000001 insns  太大\nloop.bpf.o    linear   : processed 9 insns        成功\nloopbig.bpf.o linear   : processed 9 insns        成功\nloop.bpf.o    unbounded: sequence of 8193 jumps   太複雜\nstack768 (jit=1) 成功；(jit=0) invalid write to stack</pre><p>三種結局都可以從迴圈的寫法預測。</p>')
.next('程式通過了。但它還是虛擬指令，裡面的 context 欄位和 helper 編號都還是抽象的。下回看核心怎麼改寫並翻成 arm64。')
.emit();
