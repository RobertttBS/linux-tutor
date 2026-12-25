'use strict';
const { P, r, series } = require('./_common.js');
const V = 'kernel/bpf/verifier.c';
const ST = 'kernel/bpf/states.c';
const BT = 'kernel/bpf/backtrack.c';

P.chapter({ series, n: 3 })
.recall('上回說到，verifier 替每個暫存器記型別和範圍，沿著每條路徑模擬。比較指令會複製狀態，兩邊各走一次。8 個連續的 if 就是 256 條路徑。')

.section('用幾個數字描述一堆可能的值', {
  goal: '不知道確切的值，也能算出「它最多是多少、哪些 bit 一定是 0」。',
  problem: '暫存器裡常是執行期才知道的值。一個一個列出來不可能。但索引陣列、算指標時，又必須知道上下界。' })
.p('verifier 同時保存兩種描述。第一種是<b>逐 bit</b> 的：<code>struct tnum</code>。')
.code({ file: 'include/linux/tnum.h', fn: 'struct tnum {', focus: { v: 'u64 value;', m: 'u64 mask;' } })
.p('<code>mask</code> 為 1 的 bit 是未知。為 0 的 bit，值就是 <code>value</code> 那一格。<code>x &amp; 8</code> 之後是「只有 bit 3 未知」，可能值只有 0 和 8。')
.p('第二種是<b>區間</b>。這一版核心用「環狀的弧」表示：')
.code({ file: 'include/linux/cnum.h', fn: 'struct cnum64 {', focus: { b: 'u64 base;', s: 'u64 size;' } })
.p('把 2^64 個值排成一圈，<code>base</code> 是起點，<code>size</code> 是順時針延伸多少。一段弧可以同時表示無號區間和有號區間（例如 -1 到 1 是一段跨過 0 的弧）。很多舊資料寫 <code>umin/umax/smin/smax</code> 四個欄位；這版改成 64 bit 和 32 bit 各一段弧，四個值由它算出。')
.fig({ type: 'struct', id: 'reg', name: 'struct bpf_reg_state（節錄）', fields: [
    { id: 'f-type', name: 'type', note: 'scalar、pkt、map_value…', cls: 'info' },
    { id: 'f-off', name: 'var_off', type: 'tnum', note: '可變部分的已知 bit', cls: 'hot' },
    { id: 'f-r64', name: 'r64 / r32', type: 'cnum64 / cnum32', note: '64 和 32 bit 的區間', cls: 'hot' },
    { id: 'f-step', name: 'base, step', note: '值一定是 base + k × step', cls: 'meta' },
    { id: 'f-id', name: 'id', note: '同一個 id 的暫存器一起更新', cls: 'data' },
    { id: 'f-prec', name: 'precise', note: '這個值影響過安全判斷', cls: 'bad' } ] })
.p('兩種描述會互相收緊。<code>reg_bounds_sync()</code> 在每次運算後把區間和 bit 資訊交叉推導，任一邊知道的事傳給另一邊。')
.p('log 裡看到的就是它們：<code>R2=scalar(smin=smin32=0,smax=umax=smax32=umax32=8,var_off=(0x0; 0x8))</code>。意思是值在 0～8，而且只有 bit 3 可能是 1。')
.conclude('<b>手法：用固定大小的摘要代表任意多個值，而且寧可寬，不可窄。</b>寬只會讓安全的程式被拒絕；窄會放過不安全的程式。',
  { proof: '<code>r2 &amp;= 8</code> 之後 log 顯示 <code>umax=8,var_off=(0x0; 0x8)</code>，見 <code>loop.bpf.c</code> 的 <code>branches</code>。', cite: [V, 'static void reg_bounds_sync(struct bpf_reg_state *reg)', 2375] })

.section('用比較結果把範圍收窄，也順便丟掉不可能的分支', {
  goal: '每個分支帶著「比較成立」或「不成立」的知識往下走。',
  problem: '<code>if (x &lt; 16)</code> 之後的 <code>arr[x]</code> 是安全的。但只有走進 if 的那一邊是。另一邊的 x 是 16 以上。' })
.p('<code>check_cond_jmp_op()</code> 先問：現有的範圍能不能直接決定這個比較？如果不能，才分成兩個狀態，各自收窄。收窄之後若範圍自相矛盾，那一邊就是死路：')
.code({ file: V, fn: 'static int simulate_both_branches_taken(struct bpf_verifier_env *env, u8 opcode, bool is_jmp32)', focus: { f: 'regs_refine_cond_op(&env->false_reg1, &env->false_reg2, bpf_rev_opcode(opcode), is_jmp32);', t: 'regs_refine_cond_op(&env->true_reg1, &env->true_reg2, opcode, is_jmp32);', fd: 'return 1;', td: 'return 0;' } })
.p('<code>return 1</code> 表示「一定跳」，<code>0</code> 表示「一定不跳」，<code>-1</code> 表示兩邊都走。不成立的那一邊用<b>相反的</b>比較碼（<code>bpf_rev_opcode</code>）。')
.p('死路不模擬，有兩個效果。省時間。而且死路上的指令不受檢查，第 1 回「下毒」的 CO-RE 指令靠這一點存活。這些死指令最後還會被改掉，不會進 JIT。')
.fig({ type: 'flow', id: 'br', title: '一個比較產生兩份知識', nodes: [
    { id: 's', label: 'x = scalar()', sub: '0 ～ 2^64-1', kind: 'mem', col: 2, row: 1 },
    { id: 'j', label: 'if x < 16', sub: '', kind: 'note', col: 2, row: 2 },
    { id: 't', label: 'x 在 0..15', sub: '可以當索引', kind: 'ok', col: 1, row: 3 },
    { id: 'f', label: 'x 在 16..max', sub: '不行', kind: 'bad', col: 3, row: 3 } ],
  edges: [ { from: 's', to: 'j', kind: 'call' }, { from: 'j', to: 't', kind: 'pass', label: 'true' }, { from: 'j', to: 'f', kind: 'pass', label: 'false' } ] })
.conclude('範圍是<b>每條路徑自己的</b>。同一個暫存器在兩條路徑上有不同的描述。',
  { proof: '<code>ok_check</code> 的 log：<code>if r3 &gt; r2</code> 之後，往下的那一邊印 <code>R3=pkt(r=14,…)</code>，跳走的那一邊直接到 <code>exit</code>，印 <code>from 5 to 10: safe</code>。' })

.section('讓值相同的暫存器一起收窄', {
  goal: '比較了複製品，原本那個暫存器也知道結果。',
  problem: '編譯器常把索引搬到另一個暫存器做檢查：<code>r2 = r0; if r2 &lt; 16</code>，之後卻用原本的 <code>r0</code> 做存取。只收窄被比較的那一個，安全的程式會被拒絕。' })
.p('64 bit 的暫存器複製（<code>mov</code>）時，verifier 讓兩邊共用同一個 <code>id</code>。log 裡的 <code>R0=scalar(id=1) R2=scalar(id=1)</code> 就是這個。比較其中一個之後，把新範圍抄給同 id 的其他成員：')
.code({ file: V, fn: 'static void sync_linked_regs(struct bpf_verifier_env *env, struct bpf_verifier_state *vstate,', from: 'for (i = 0; i < linked_regs->cnt; ++i) {', to: '*reg = *known_reg;', toNear: 18921, title: 'sync_linked_regs()（節錄）',
  focus: { t: 'if (reg->type != SCALAR_VALUE || reg == known_reg)', id: 'if ((reg->id & ~BPF_ADD_CONST) != (known_reg->id & ~BPF_ADD_CONST))', cp: { has: '*reg = *known_reg;', near: 18921 } } })
.p('連結只在「兩個值的關係仍然已知」時保留。<code>mov</code> 和加減常數保留。<code>&amp;=</code> 這類其他運算會呼叫 <code>clear_scalar_id()</code> 拆掉連結：<code>r2 = r0; r2 &amp;= 1</code> 之後比較 <code>r2</code>，<code>r0</code> 什麼也學不到。兩支小程式（<code>run.sh linked</code>）的 log：')
.fig({ type: 'table', id: 'ml', title: '比較 r2 之後，r0 知道什麼', cols: ['程式', '比較', '另一條路上的 R0'], rows: [
    { cells: ['<code>linked_mov</code>', '<code>r2 = r0; if r2 &lt; 16</code>', '<code>scalar(id=1,…umax=15)</code>'], cls: 'ok' },
    { cells: ['<code>linked_and</code>', '<code>r2 = r0; r2 &amp;= 1; if r2 == 0</code>', '<code>scalar(id=1)</code>，沒有範圍'], cls: 'bad' } ] })
.p('<code>BPF_ADD_CONST</code> 是另一個細節。<code>r2 = r1; r2 += 4</code> 之後兩者差固定值 4，仍然連著，只是抄範圍時要加上差值 <code>delta</code>。stack 上 spill 的值也在清單裡。')
.fig({ type: 'flow', id: 'lk', title: '一次比較，兩個暫存器受益', nodes: [
    { id: 'a', label: 'r1 = scalar(id=7)', kind: 'mem', col: 1, row: 1 },
    { id: 'b', label: 'r2 = scalar(id=7)', sub: 'r2 = r1', kind: 'mem', col: 2, row: 1 },
    { id: 'c', label: 'if r2 < 16', kind: 'note', col: 2, row: 2 },
    { id: 'd', label: 'r1, r2 都在 0..15', kind: 'ok', col: 1, row: 3, span: 2 } ],
  edges: [ { from: 'b', to: 'c', kind: 'call' }, { from: 'c', to: 'd', kind: 'data' } ] })
.aside('<p>這也影響 pruning。<code>regsafe()</code> 用 <code>check_scalar_ids()</code> 要求：舊狀態裡兩個暫存器有連結，新狀態裡對應的兩個也要有一樣的連結。否則舊路徑靠「一起收窄」才安全的推理，在新路徑上不成立。</p>', { kind: 'deep' })
.conclude('<b>手法：追蹤「這兩個值的關係」，而不只各自的範圍。</b>',
  { proof: '<code>linked_mov</code>：<code>if r2 &lt; 0x10</code> 之後 <code>R0=scalar(id=1,…umax=15)</code>。<code>linked_and</code>：<code>r2 &amp;= 1</code> 之後 <code>R2</code> 沒有 <code>id</code>。', cite: [V, 'static void sync_linked_regs(struct bpf_verifier_env *env, struct bpf_verifier_state *vstate,', 18897] })

.section('走到看過的地方就停下來', {
  goal: '同一個程式位置，若現在的狀態比已經證明安全的狀態「更嚴格」，就不必再走。',
  problem: '8 個獨立分支是 256 條路徑。20 個是一百萬條。但很多路徑在會合點之後的行為完全一樣。' })
.p('在跳躍目標等「修剪點」，verifier 呼叫 <code>bpf_is_state_visited()</code>。它拿目前狀態和這個指令上存過的舊狀態逐一比：')
.code({ file: ST, fn: 'static bool states_equal(struct bpf_verifier_env *env,', from: 'if (old->speculative && !cur->speculative)', to: 'return true;', toNear: 1069,
  focus: { spec: 'if (old->speculative && !cur->speculative)', ref: 'if (!refsafe(old, cur, &env->idmap_scratch))', fr: 'if (!func_states_equal(env, old->frame[i], cur->frame[i], insn_idx, exact))' } })
.p('比的不是「相等」，是「舊的涵蓋新的」。舊狀態假設得越寬，而它走到結束都沒出事，新狀態就一定也沒事。每個暫存器由 <code>regsafe()</code> 判斷。純量的部分：')
.code({ file: ST, fn: 'static bool regsafe(struct bpf_verifier_env *env, struct bpf_reg_state *rold,', from: 'if (!rold->precise && exact == NOT_EXACT)', to: 'return range_within(rold, rcur) && tnum_in(rold->var_off, rcur->var_off);', skip: [['Linked register tracking uses rold->id to detect', 'Also verify that new value satisfies old value range knowledge.']],
  title: 'regsafe() 的 SCALAR_VALUE 部分（節錄）',
  focus: { imp: 'if (!rold->precise && exact == NOT_EXACT)', rng: 'return range_within(rold, rcur) && tnum_in(rold->var_off, rcur->var_off);' } })
.p('第一個判斷是整個效能的關鍵：舊狀態裡<b>不精確</b>（<code>precise</code> 沒設）的純量，不管新值是什麼都算相容。第二行才比範圍。指標類另有規則，例如封包指標要求舊的 <code>range</code> 不大於新的。')
.aside('<p>新狀態不是每個指令都存。要自上次存檔以來至少 2 次跳躍和 8 條指令，省記憶體。很少命中的舊狀態會被淘汰（<code>miss_cnt &gt; hit_cnt * n + n</code>）。沒有 <code>CAP_BPF</code> 時，每個指令最多留 64 個。</p><p>比較前，<code>clean_verifier_state()</code> 先用靜態的 liveness 分析把之後不會再讀的暫存器和 stack 標成不存在。死掉的值不會讓兩個狀態看起來不同。</p>', { kind: 'deep' })
.conclude('<b>手法：記住「已經證明過的前置條件」，新問題被它蓋住就不重算。</b>這就是記憶化，加上子集合判斷。',
  { proof: '<code>ok_check</code> 的兩個分支會合時 log 印 <code>from 8 to 10: safe</code>。<code>run.sh safe</code> 的輸出裡，<code>branches</code> 有 45 行含 <code>safe</code>，<code>branches_precise</code> 有 57 行。' })

.section('把之後用不到的東西抹掉', {
  goal: '讓只有死值不同的兩個狀態看起來一樣。',
  problem: '每條路徑會在暫存器和 stack 留下不同的殘渣。殘渣永遠不會再被讀，卻讓 <code>regsafe()</code> 判定兩個狀態不相容。' })
.p('載入時先做一次一般編譯器的 liveness 分析：某個暫存器在某條指令之後是否還會被讀。比較前依結果清掉：')
.code({ file: ST, fn: 'static void __clean_func_state(struct bpf_verifier_env *env,', from: 'for (i = 0; i < BPF_REG_FP; i++) {', to: 'bpf_mark_reg_not_init(env, &st->regs[i]);', title: '__clean_func_state() 的暫存器部分（節錄）',
  focus: { l: 'if (!(live_regs & BIT(i)))', c: 'bpf_mark_reg_not_init(env, &st->regs[i]);' } })
.p('R10 不在迴圈裡，因為它是唯讀的 frame 指標。stack slot 也用同樣的想法處理，細到 4 byte 一半；死掉的 byte 標成 <code>STACK_POISON</code>。')
.fig({ type: 'memory', id: 'dead', title: '兩條路徑的暫存器', states: [
    { name: '清理前', note: 'r2 的值不同，狀態不相容', regions: [ { id: 'r1', label: 'r1 = 5', w: 3, cls: 'hot' }, { id: 'r2', label: 'r2 = 32 / 64', sub: '之後不再讀', w: 4, cls: 'bad' }, { id: 'r6', label: 'r0', w: 3 } ] },
    { name: '清理後', note: 'r2 變 NOT_INIT，只剩要緊的值', regions: [ { id: 'r1', label: 'r1 = 5', w: 3, cls: 'hot' }, { id: 'r2', label: 'r2: not init', w: 4, cls: 'dim' }, { id: 'r6', label: 'r0', w: 3 } ] } ],
  caption: '示意。舊狀態裡 NOT_INIT 的暫存器，regsafe() 一律放行。' })
.conclude('<b>手法：比較快取鍵之前，先把不影響結果的部分正規化掉。</b>',
  { proof: '原始碼：<code>regsafe()</code> 對 <code>rold-&gt;type == NOT_INIT</code> 回 <code>true</code>。清理對 processed insns 的影響未量測：需要改核心才能關掉。', cite: [ST, 'if (rold->type == NOT_INIT)'] })

.section('只對影響安全的數字斤斤計較', {
  goal: '多數數值當成「不重要」以便合併；重要的那些事後補記。',
  problem: '一開始就把所有純量當精確，路徑合不起來。全部當不精確，又會誤放：某條路徑的索引 8 能過，另一條的索引 800 不能。verifier 事先不知道哪個數字重要。' })
.p('解法是<b>先樂觀</b>。所有純量預設不精確。當某條指令的安全性真的取決於一個值（當指標偏移、當長度、決定分支一定跳不跳），才往回追「這個值從哪裡來」，沿途把父狀態裡的相關暫存器標成 precise。')
.p('這個回溯是 <code>bpf_mark_chain_precision()</code>。它沿著記下來的跳躍歷史倒著走指令，遇到 <code>r1 = r2</code> 就改追 <code>r2</code>。log 裡看得到：')
.fig({ type: 'table', id: 'mp', title: 'r0 += r1 需要知道 r1（branches_precise）', cols: ['回溯步驟（log）', '意思'], rows: [
    { cells: ['<code>43: (0f) r0 += r1</code>', 'r1 拿來當 map value 偏移，必須精確'] },
    { cells: ['<code>regs=r1 … before 42: (07) r1 += 1</code>', 'r1 是由加法算出來的'] },
    { cells: ['<code>parent state … R1=P5</code>', '父狀態的 R1 被補上 P（precise）'] },
    { cells: ['<code>before 15: (b7) r1 = 1</code>', '一路追到給定常數的地方'] } ] })
.code({ file: BT, fn: 'int bpf_mark_chain_precision(struct bpf_verifier_env *env,', from: 'if (!env->bpf_capable)', to: 'if (regno >= 0) {', focus: { cap: 'if (!env->bpf_capable)' }, title: 'bpf_mark_chain_precision() 開頭（節錄）' })
.p('沒有 <code>CAP_BPF</code> 時整個機制關掉，函式直接回傳。這時狀態裡的純量從一開始就是精確的，pruning 效果差很多，換來實作面積小。')
.p('實驗比三支程式，都有 8 個獨立分支：')
.fig({ type: 'table', id: 'cnt', title: '誰需要知道 acc', cols: ['程式', 'acc 的用途', 'processed insns'], rows: [
    { cells: ['<code>branches_free</code>', '只當回傳值', '<b>60</b>'], cls: 'ok' },
    { cells: ['<code>branches</code>', '和 100 比較（分支要知道它）', '276'] },
    { cells: ['<code>branches_precise</code>', '當 map value 的索引', '322'] } ],
  caption: '三支程式的長度差不多，差在有多少狀態能合併。' })
.p('第二、三列比第一列多，因為 acc 被標成 precise 後，acc 不同的路徑不能合併。好在 acc 的可能值只有「前 k 個 bit 中有幾個 1」，也就是 k+1 種，不是 2^k 種。所以仍然遠低於 256 條路徑各走一遍。')
.aside('<p>backtrack 註解有一個微妙處：precise 標記只在「已經存檔的舊狀態」上有意義。目前狀態隨時可能被丟掉，所以在它身上不記。存檔前還會主動把繼承來的 precise 清掉（<code>mark_all_scalars_imprecise</code>），讓舊狀態更寬、更容易命中。子路徑需要時，回溯會再補上。</p>', { kind: 'deep' })
.conclude('<b>手法：延後決定「哪些細節重要」。</b>先用最寬的假設，被實際用到時才回頭收緊。',
  { proof: '<code>run.sh loop</code>：60、276、322。', cite: [BT, 'if (!env->bpf_capable)', 858] })

.section('分清三個常混在一起的機制', {
  goal: '看到 log 或被拒絕時，知道是哪一個在起作用。',
  problem: 'precise、linked id、pruning 都和「純量」有關，名字又常一起出現。' })
.fig({ type: 'table', id: 'cmp', title: 'precise、linked id、pruning', cols: ['', '回答什麼問題', '何時動作', 'log 裡的樣子', '影響'], rows: [
    { cells: ['<b>linked id</b>', '哪些暫存器的值有已知關係', '模擬時往前：mov、加減常數建立連結，比較時同步', '<code>scalar(id=1)</code>', '讓範圍變窄，安全程式才過得了'] },
    { cells: ['<b>precise</b>', '哪些純量的值影響過安全判斷', '模擬後往回：用到值時回溯父狀態', '<code>mark_precise:</code>、<code>R1=P5</code>', '比較時必須比範圍，合併變少'] },
    { cells: ['<b>pruning</b>', '現在的狀態是否被舊狀態涵蓋', '走到修剪點時', '<code>safe</code>', '省掉路徑；上面兩者決定它多容易成功'] } ] })
.conclude('linked id 傳遞知識，precise 決定哪些知識算數，pruning 依此決定能不能停。',
  { proof: '<code>run.sh linked</code> 和 <code>run.sh loop</code> 的輸出。', cite: [ST, 'if (!rold->precise && exact == NOT_EXACT)'] })

.verify('<p><code>apps/ch21-lab/run.sh loop</code> 的分支部分：</p><pre>processed 276 insns ... total_states 30   branches\nprocessed 322 insns ... total_states 32   branches_precise\nprocessed 60 insns  ... total_states 6    branches_free</pre><p>對照目標：8 個分支沒有走 256 次。改 <code>acc</code> 的用途，處理量跟著變。</p>')
.next('分支會合，狀態可以比。迴圈不一樣：同一條指令會以「稍微不同」的狀態一再出現。下回看 verifier 怎麼判斷它會不會結束。')
.emit();
