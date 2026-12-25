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
.p('第二種是<b>區間</b>。這一版 kernel 用「環狀的弧」表示：')
.code({ file: 'include/linux/cnum.h', fn: 'struct cnum64 {', focus: { b: 'u64 base;', s: 'u64 size;' } })
.p('把 2^64 個值排成一圈，<code>base</code> 是起點，<code>size</code> 是順時針延伸多少。一段弧可以同時表示無號區間和有號區間。例如 -1 到 1：<code>base</code> 是 2^64 − 1（就是 -1），<code>size</code> 是 2，往前走兩格，經過 0 到 1。很多舊資料寫 <code>umin/umax/smin/smax</code> 四個欄位；這版改成 64 bit 和 32 bit 各一段弧，四個值由它算出。')
.fig({ type: 'struct', id: 'reg', name: 'struct bpf_reg_state（節錄）', fields: [
    { id: 'f-type', name: 'type', note: 'scalar、pkt、map_value…', cls: 'info' },
    { id: 'f-off', name: 'var_off', type: 'tnum', note: '可變部分的已知 bit', cls: 'hot' },
    { id: 'f-r64', name: 'r64 / r32', type: 'cnum64 / cnum32', note: '64 和 32 bit 的區間', cls: 'hot' },
    { id: 'f-step', name: 'base, step', note: '值一定是 base + k × step（第 4 回）', cls: 'meta' },
    { id: 'f-id', name: 'id', note: '同一個 id 的暫存器一起更新（3.3）', cls: 'data' },
    { id: 'f-prec', name: 'precise', note: '這個值影響過安全判斷（3.6）', cls: 'bad' } ] })
.p('這一節只看 <code>var_off</code> 和區間，其他欄位用到時再講。')
.p('兩種描述會互相收緊。<code>reg_bounds_sync()</code> 在運算和比較之後，把區間和 bit 資訊交叉推導，任一邊知道的事傳給另一邊。用 <code>x &amp;= 8; if (x &gt; 0)</code> 走一遍：')
.fig({ type: 'table', id: 'walk', title: 'x 的兩種描述怎麼互相收緊', cols: ['走到', 'bit 資訊', '區間', '學到什麼'], rows: [
    { cells: ['一開始', '全部未知', '0～2^64−1', '什麼都不知道'] },
    { cells: ['<code>x &amp;= 8</code> 之後', '只有 bit 3 未知', '0～8', '其他 bit 都是 0，所以最大是 8'] },
    { cells: ['走進 <code>x &gt; 0</code>', '只有 bit 3 未知', '1～8', '比較只改了區間'] },
    { cells: ['互相收緊之後', '全部已知', '8～8', 'bit 資訊只准 0 或 8，區間又排除 0，所以 x 就是 8'], cls: 'hot' } ],
  caption: '沒走進 if 的那一邊，x 就是 0。第三列的中間狀態是照原始碼推算的，log 不會印。最後一列有實測：分支裡印的是 R0=8，另一邊是 R0=0（apps/ch21-lab/run.sh tnum）。' })
.p('單看 bit 資訊，x 可能是 0。單看區間，x 可能是 5。合起來才知道是 8。')
.p('log 裡看到的就是這兩種描述。<code>x &amp;= 8</code> 之後是：<code>R2=scalar(smin=smin32=0,smax=umax=smax32=umax32=8,var_off=(0x0; 0x8))</code>。意思是值在 0～8，而且只有 bit 3 可能是 1。')
.conclude('<b>手法：用固定大小的摘要代表任意多個值，而且寧可寬，不可窄。</b>寬只會讓安全的程式被拒絕；窄會放過不安全的程式。',
  { proof: '<code>r2 &amp;= 8</code> 之後 log 顯示 <code>umax=8,var_off=(0x0; 0x8)</code>，見 <code>loop.bpf.c</code> 的 <code>branches</code>。', cite: [[V, 'static void reg_bounds_sync(struct bpf_reg_state *reg)', 2375], [V, '/* The u64 range and the tnum only overlap in the maximum value']] })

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
.p('連結只在「兩個值的關係仍然已知」時保留。<code>mov</code> 保留；加減常數可以保留一次，再加減第二次就拆掉。<code>&amp;=</code> 這類其他運算會呼叫 <code>clear_scalar_id()</code> 拆掉連結：<code>r2 = r0; r2 &amp;= 1</code> 之後比較 <code>r2</code>，<code>r0</code> 什麼也學不到。下圖是兩支小程式（<code>run.sh linked</code>）的結果，看 <code>r0</code> 有沒有跟著收窄。')
.fig({ type: 'tree', id: 'lk', title: '比較 r2，r0 跟著知道；關係斷了就不知道',
    alt: '左邊 r2 是 r0 的複製品，有同一個 id，比較 r2 之後兩個都是 0 到 15。右邊 r2 先和 1 做 and，id 拿掉，比較後 r0 仍然未知',
    width: 390,
    height: 306,
    legend: '取自 linked_mov 和 linked_and 兩支實驗程式，畫的是條件成立的那一邊。',
    items: {
      h1: { shape: 'text', x: 98, y: 18, label: 'r2 = r0', size: 14, tone: 'accent' },
      a0: { shape: 'box', x: 52, y: 66, w: 84, h: 50, label: 'r0', sub: 'id 1' },
      a2: { shape: 'box', x: 148, y: 66, w: 84, h: 50, label: 'r2', sub: 'id 1' },
      aq: { shape: 'box', x: 98, y: 150, w: 160, h: 40, label: 'if r2 < 16', tone: 'accent' },
      b0: { shape: 'box', x: 52, y: 234, w: 84, h: 50, label: 'r0', sub: '0 ～ 15', tone: 'ok' },
      b2: { shape: 'box', x: 148, y: 234, w: 84, h: 50, label: 'r2', sub: '0 ～ 15', tone: 'ok' },
      at: { shape: 'text', x: 98, y: 284, label: 'id 相同，一起收窄', size: 13 },
      h2: { shape: 'text', x: 292, y: 18, label: 'r2 = r0，r2 &= 1', size: 14, tone: 'accent' },
      c0: { shape: 'box', x: 246, y: 66, w: 84, h: 50, label: 'r0', sub: 'id 1' },
      c2: { shape: 'box', x: 342, y: 66, w: 84, h: 50, label: 'r2', sub: '沒有 id' },
      cq: { shape: 'box', x: 292, y: 150, w: 160, h: 40, label: 'if r2 == 0', tone: 'accent' },
      d0: { shape: 'box', x: 246, y: 234, w: 84, h: 50, label: 'r0', sub: '還是未知', tone: 'warn' },
      d2: { shape: 'box', x: 342, y: 234, w: 84, h: 50, label: 'r2', sub: '0', tone: 'ok' },
      ct: { shape: 'text', x: 292, y: 284, label: '關係斷了，r0 沒學到', size: 13 } },
    edges: {
      a: { from: 'a2', to: 'aq' }, b: { from: 'aq', to: 'b0' }, c: { from: 'aq', to: 'b2' }, d: { from: 'c2', to: 'cq' },
      e: { from: 'cq', to: 'd2' } },
    hot: ['b0', 'd0'] })
.p('log 裡，<code>linked_mov</code> 的 R0 變成 <code>scalar(id=1,…umax=15)</code>。<code>linked_and</code> 的 R0 還是 <code>scalar(id=1)</code>，沒有範圍。')
.p('<code>BPF_ADD_CONST</code> 是另一個細節。<code>r2 = r1; r2 += 4</code> 之後兩者差固定值 4，仍然連著，只是抄範圍時要加上差值 <code>delta</code>。stack 上 spill 的值也在清單裡。')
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
.p('下圖把純量的兩個判斷畫在同一把尺上。看新的範圍有沒有超出舊的。')
.fig({ type: 'tree', id: 'cover', title: '舊的範圍裝得下新的，就不用再走',
    alt: '舊狀態的 r1 是 0 到 15，走到結束都安全。新狀態 3 到 7 在裡面，可以停；0 到 20 超出，要繼續走。r1 沒標 precise 時不比範圍',
    width: 390,
    height: 292,
    legend: '只畫一個純量暫存器，真正比較時所有暫存器、stack、引用和鎖都要通過。迴圈裡的比較更嚴，下一回講。',
    items: {
      h1: { shape: 'text', x: 8, y: 18, label: '舊狀態的 r1 標了 precise', size: 14, anchor: 'start', tone: 'accent' },
      l0: { shape: 'text', x: 8, y: 50, label: '舊：走過了', size: 14, anchor: 'start' },
      o: { shape: 'bar', x: 120, y: 50, w: 189, h: 28, label: '0 ～ 15，安全', tone: 'ok' },
      l1: { shape: 'text', x: 8, y: 92, label: '新 A', size: 14, anchor: 'start' },
      a: { shape: 'bar', x: 157.8, y: 92, w: 50.4, h: 28, label: '3～7', tone: 'accent' },
      r1: { shape: 'text', x: 220.8, y: 92, label: '裝得下，停', size: 14, anchor: 'start', tone: 'ok' },
      l2: { shape: 'text', x: 8, y: 134, label: '新 B', size: 14, anchor: 'start' },
      b: { shape: 'bar', x: 120, y: 134, w: 252, h: 28, label: '0 ～ 20', tone: 'warn' },
      r2: { shape: 'text', x: 120, y: 164, label: '16 ～ 20 沒證明過，繼續走', size: 14, anchor: 'start' },
      h2: { shape: 'text', x: 8, y: 208, label: '舊狀態的 r1 沒標 precise', size: 14, anchor: 'start', tone: 'accent' },
      l3: { shape: 'text', x: 8, y: 240, label: '新 A、新 B', size: 14, anchor: 'start' },
      c: { shape: 'bar', x: 120, y: 240, w: 252, h: 28, label: '不比範圍，都算裝得下', tone: 'ok' },
      r3: { shape: 'text', x: 8, y: 274, label: '沒標，代表那條路的安全沒有靠 r1 的值。', size: 14, anchor: 'start' } },
    edges: {},
    hot: ['o'] })
.p('所以舊狀態越寬、標了 precise 的暫存器越少，就越容易停。')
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
  { proof: '原始碼：<code>regsafe()</code> 對 <code>rold-&gt;type == NOT_INIT</code> 回 <code>true</code>。清理對 processed insns 的影響未量測：需要改 kernel 才能關掉。', cite: [ST, 'if (rold->type == NOT_INIT)'] })

.section('只對影響安全的數字斤斤計較', {
  goal: '多數數值當成「不重要」以便合併；重要的那些事後補記。',
  problem: '一開始就把所有純量當精確，路徑合不起來。全部當不精確，又會誤放：某條路徑的索引 8 能過，另一條的索引 800 不能。verifier 事先不知道哪個數字重要。' })
.p('解法是<b>先樂觀</b>。所有純量預設不精確。當某條指令的安全性真的取決於一個值（當指標偏移、當長度、決定分支一定跳不跳），才往回追「這個值從哪裡來」，沿途把父狀態（前一個存檔）裡的相關暫存器標成 precise。')
.p('可以這樣想：存檔先只記值。等到有人真的靠這個值通過檢查，才回頭在存檔上註明「它不能忽略」。')
.p('這個回溯是 <code>bpf_mark_chain_precision()</code>。它沿著記下來的跳躍歷史倒著走指令，遇到 <code>r1 = r2</code> 就改追 <code>r2</code>。下圖用 <code>branches_precise</code> 走一次，看標記什麼時候補上、補在哪裡。')
.fig({ type: 'anim', id: 'mp', title: '用到 r1 的值，才回頭把它標成重要',
    alt: '第 43 條用 r1 當偏移，verifier 往回走，把兩個存檔裡的 r1 標成 precise，追到 r1 = 1 才停。之後別條路到同一個存檔點，就要比範圍',
    width: 390,
    height: 338,
    legend: '數字取自 branches_precise 的 log，4 個存檔只畫 2 個，P 是 precise 的記號。程式碼有省略，reg 是存檔裡正在追的暫存器，早就標過就不用再追。第 1 步和最後 2 步不在這段程式碼裡，所以沒有標行。',
    code: { cite: 'kernel/bpf/backtrack.c', lines: ['// 倒退一條指令', 'err = backtrack_insn(env, i, …);', 'if (bt_empty(bt))   // 沒有要追的了', '    return 0;', '// 這一段倒退完，換到前一個存檔', 'st = st->parent;', 'if (reg->precise) {', '    bt_clear_frame_reg(bt, fr, …);', '} else {', '    reg->precise = true;', '    *changed = true;', '}'], src: [[], 'err = backtrack_insn(env, i, subseq_idx, hist, bt);', 'if (bt_empty(bt))', null, [], null, null, 'bt_clear_frame_reg(bt, fr, i);', null, null, null, null] },
    items: {
      h1: { shape: 'text', x: 100, y: 16, label: '指令（往下走）', size: 13 },
      h2: { shape: 'text', x: 296, y: 16, label: '狀態（上兩個是存檔）', size: 13 },
      i1: { shape: 'box', x: 100, y: 50, w: 184, h: 38, label: '15：r1 = 1' },
      i2: { shape: 'box', x: 100, y: 128, w: 184, h: 38, label: '19～31：加 1，4 次' },
      i3: { shape: 'box', x: 100, y: 206, w: 184, h: 38, label: '35～42：加 1，3 次' },
      i4: { shape: 'box', x: 100, y: 290, w: 184, h: 44, label: '43：r0 += r1' },
      s1: { shape: 'box', x: 296, y: 89, w: 160, h: 46, label: '18 之前：r1 = 1', sub: '沒有標記' },
      s2: { shape: 'box', x: 296, y: 167, w: 160, h: 46, label: '34 之前：r1 = 5', sub: '沒有標記' },
      me: { shape: 'box', x: 296, y: 290, w: 160, h: 44, label: '現在：r1 = 8', tone: 'accent' },
      nw: { shape: 'box', x: 296, y: 270, w: 160, h: 46, label: '另一條路到 34 之前', sub: 'r1 = 4', tone: 'warn' } },
    edges: {
      d1: { from: 'i1', to: 'i2' }, d2: { from: 'i2', to: 'i3' }, d3: { from: 'i3', to: 'i4' }, c: { from: 'nw', to: 's2', label: '比範圍' } },
    hidden: ['me', 'nw', 'c'],
    steps: [
      { say: '第 43 條把 r1 加到 map value 的指標上。下一條要用它讀記憶體，value 只有 16 bytes，讀不讀得到全看 r1。', set: { i4: { tone: 'accent' } }, show: ['me'], hot: ['i4', 'me'] },
      { say: '所以在這裡就往回追 r1。前面 3 次都是加法，值還是從 r1 來，繼續追。', line: 1, set: { i4: { tone: 'plain' }, i3: { tone: 'accent' } }, hot: ['i3'] },
      { say: '退到存檔。那裡的 r1 補上 P，表示它的值很重要。', line: 9, set: { i3: { tone: 'plain' }, s2: { sub: 'P：重要', tone: 'ok' } }, hot: ['s2'] },
      { say: '再往前 4 次加法，值還是從 r1 來。', line: 1, set: { i2: { tone: 'accent' } }, hot: ['i2'] },
      { say: '更早的存檔也補上 P。', line: 9, set: { i2: { tone: 'plain' }, s1: { sub: 'P：重要', tone: 'ok' } }, hot: ['s1'] },
      { say: '第 15 條把常數 1 放進 r1。值的來源找到了，沒有要追的，停。', line: 3, set: { i1: { tone: 'accent' } }, hot: ['i1'] },
      { say: '之後，另一條少加一次的路也走到第 34 條之前，r1 是 4。', set: { i1: { tone: 'plain' } }, hide: ['me'], show: ['nw'], hot: ['nw'] },
      { say: '舊的有 P，所以要比範圍。5 裝不下 4，這條路要自己走下去。沒有 P 的話，在這裡就停了。', show: ['c'], hot: ['c', 's2'] } ] })
.p('log 裡看得到同樣的過程。<code>regs=r1 … before 42: (07) r1 += 1</code> 是倒退一條指令，<code>parent state … R1=P5</code> 是父狀態的 R1 補上 P。')
.code({ file: BT, fn: 'int bpf_mark_chain_precision(struct bpf_verifier_env *env,', from: 'if (!env->bpf_capable)', to: 'if (regno >= 0) {', focus: { cap: 'if (!env->bpf_capable)' }, title: 'bpf_mark_chain_precision() 開頭（節錄）' })
.p('沒有 <code>CAP_BPF</code> 時整個機制關掉，函式直接回傳。這時狀態裡的純量從一開始就是精確的，pruning 效果差很多。')
.p('實驗比三支程式，都有 8 個獨立分支：')
.fig({ type: 'table', id: 'cnt', title: '誰需要知道 acc', cols: ['程式', 'acc 的用途', 'processed insns'], rows: [
    { cells: ['<code>branches_free</code>', '只當回傳值', '<b>60</b>'], cls: 'ok' },
    { cells: ['<code>branches</code>', '和 100 比較（分支要知道它）', '276'] },
    { cells: ['<code>branches_precise</code>', '當 map value 的索引', '322'] } ],
  caption: '三支程式的長度差不多，差在有多少狀態能合併。' })
.p('第二、三列比第一列多，因為 acc 被標成 precise 後，acc 不同的路徑不能合併。好在 acc 的可能值只有「前 k 個 bit 中有幾個 1」，也就是 k+1 種，不是 2^k 種。所以仍然遠低於 256 條路徑各走一遍。')
.p('下圖比較兩種情形，看每過一個 if，要分開走的狀態多了幾種。')
.fig({ type: 'tree', id: 'lat', title: '路徑會合，要分開走的只剩 acc 的不同值',
    alt: '三個 if 有八條路徑。acc 要精確時，三個 if 之後只剩 0、1、2、3 四種狀態；acc 不重要時，每個會合點只剩一種',
    width: 390,
    height: 356,
    legend: '圈裡的數字是 acc 的值，「任意」表示值不同也當成同一種。只畫 3 個 if。實際上不是每個會合點都會存狀態，所以會多走一些指令。',
    items: {
      h1: { shape: 'text', x: 118, y: 18, label: 'acc 的值重要', size: 14, tone: 'accent' },
      h2: { shape: 'text', x: 322, y: 18, label: 'acc 的值不重要', size: 14, tone: 'ok' },
      k: { shape: 'text', x: 118, y: 42, label: '每個 if 可能讓 acc 加 1', size: 12 },
      n00: { shape: 'circle', x: 118, y: 78, r: 17, label: '0', tone: 'accent' },
      m0: { shape: 'circle', x: 322, y: 78, r: 21, label: '0', tone: 'ok' },
      n10: { shape: 'circle', x: 92, y: 144, r: 17, label: '0', tone: 'accent' },
      n11: { shape: 'circle', x: 144, y: 144, r: 17, label: '1', tone: 'accent' },
      m1: { shape: 'circle', x: 322, y: 144, r: 21, label: '任意', tone: 'ok' },
      n20: { shape: 'circle', x: 66, y: 210, r: 17, label: '0', tone: 'accent' },
      n21: { shape: 'circle', x: 118, y: 210, r: 17, label: '1', tone: 'accent' },
      n22: { shape: 'circle', x: 170, y: 210, r: 17, label: '2', tone: 'accent' },
      m2: { shape: 'circle', x: 322, y: 210, r: 21, label: '任意', tone: 'ok' },
      n30: { shape: 'circle', x: 40, y: 276, r: 17, label: '0', tone: 'accent' },
      n31: { shape: 'circle', x: 92, y: 276, r: 17, label: '1', tone: 'accent' },
      n32: { shape: 'circle', x: 144, y: 276, r: 17, label: '2', tone: 'accent' },
      n33: { shape: 'circle', x: 196, y: 276, r: 17, label: '3', tone: 'accent' },
      m3: { shape: 'circle', x: 322, y: 276, r: 21, label: '任意', tone: 'ok' },
      f1: { shape: 'text', x: 118, y: 316, label: '8 條路徑，剩 4 種', size: 14 },
      f2: { shape: 'text', x: 322, y: 316, label: '8 條路徑，剩 1 種', size: 14 },
      g1: { shape: 'text', x: 118, y: 340, label: 'k 個 if 是 k + 1 種', size: 13 },
      g2: { shape: 'text', x: 322, y: 340, label: 'k 個 if 還是 1 種', size: 13 } },
    edges: {
      s00: { from: 'n00', to: 'n10' }, t00: { from: 'n00', to: 'n11' }, s10: { from: 'n10', to: 'n20' }, t10: { from: 'n10', to: 'n21' },
      s11: { from: 'n11', to: 'n21' }, t11: { from: 'n11', to: 'n22' }, u1: { from: 'm0', to: 'm1' }, s20: { from: 'n20', to: 'n30' },
      t20: { from: 'n20', to: 'n31' }, s21: { from: 'n21', to: 'n31' }, t21: { from: 'n21', to: 'n32' }, s22: { from: 'n22', to: 'n32' },
      t22: { from: 'n22', to: 'n33' }, u2: { from: 'm1', to: 'm2' }, u3: { from: 'm2', to: 'm3' } },
    hot: ['n30', 'n31', 'n32', 'n33', 'm3'] })
.p('左邊每層只多一種，右邊一直是一種。所以前面表裡的 276 和 322 都比 60 多。')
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
