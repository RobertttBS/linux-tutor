'use strict';
const { P, r, series } = require('./_common.js');
const V = 'kernel/bpf/verifier.c';
const CFG = 'kernel/bpf/cfg.c';

const W = { href: '../../codeviz/21-ebpf/verifier.html', label: '逐步看：verifier 逐條走 ok_check，再走拿掉檢查的版本' };

P.chapter({ series, n: 2 })
.recall('上回說到，程式的指令和 program type 都交進 kernel 了。<code>bpf_prog_load()</code> 在給出 fd 之前呼叫 <code>bpf_check()</code>。它就是 verifier。')

.section('先確認控制流是一張走得完的圖', {
  goal: '在模擬任何一條指令之前，確定每條指令都走得到，跳躍都落在程式裡。',
  problem: '後面要沿著跳躍一路模擬。跳到程式外面、跳到 16 byte 指令的後半段、或有永遠走不到的指令，分析器的前提就不成立。' })
.p('<code>bpf_check_cfg()</code> 用自己的 stack 做 DFS（kernel stack 很小，不能用遞迴）。走完之後逐條檢查：')
.code({ file: CFG, fn: 'int bpf_check_cfg(struct bpf_verifier_env *env)', from: 'for (i = 0; i < insn_cnt; i++) {', to: 'ret = 0; /* cfg looks good */',
  skip: [['bpf_diag_program_structure(', 'program entry point.", i);', 740, 743], ['bpf_diag_program_structure(', 'i);', 750, 754]],
  focus: { un: 'if (insn_state[i] != EXPLORED) {', mid: 'if (insn_state[i + 1] != 0) {' }, title: 'bpf_check_cfg()（節錄）' })
.p('<code>ldimm64</code> 是唯一佔兩格的指令：載入 64 bit 常數，例如 map 的指標。跳到它第二格等於把半個常數當指令解。')
.p('跳躍目標同時被標成「修剪點」。第 3 回的 pruning 只在這些點比較狀態。')
.fig({ type: 'flow', id: 'pipe', title: 'bpf_check() 的主要階段', nodes: [
    { id: 'a', label: '解析 map fd、子程式、kfunc', sub: 'check_and_resolve_insns', kind: 'code', col: 1, row: 1 },
    { id: 'b', label: '控制流', sub: 'bpf_check_cfg', kind: 'code', col: 1, row: 2 },
    { id: 'c', label: '靜態分析', sub: '常數、活著的暫存器、迴圈、SCEV', kind: 'code', col: 1, row: 3 },
    { id: 'd', label: '逐路徑模擬', sub: 'do_check_main', kind: 'code', col: 2, row: 3 },
    { id: 'e', label: 'stack 深度', sub: 'check_max_stack_depth', kind: 'code', col: 2, row: 2 },
    { id: 'f', label: '改寫與 JIT', sub: 'convert_ctx_accesses 等', kind: 'code', col: 2, row: 1 } ],
  edges: [ { from: 'a', to: 'b', kind: 'call' }, { from: 'b', to: 'c', kind: 'call' }, { from: 'c', to: 'd', kind: 'call' }, { from: 'd', to: 'e', kind: 'call' }, { from: 'e', to: 'f', kind: 'call' } ],
  caption: '本回和第 3、4 回在講「逐路徑模擬」。第 5 回講右上角。' })
.conclude('控制流有問題的程式在模擬開始前就被擋掉。模擬器可以假設圖是完好的。',
  { proof: '原始碼：不可達指令回 <code>-EINVAL</code> 並印 <code>unreachable insn N</code>。這個錯誤本章未實測：手寫一條 <code>goto</code> 跳過一條指令即可確認。', cite: [CFG, 'verbose(env, "unreachable insn %d\\n", i);'] })

.section('替每個暫存器記住它是什麼東西', {
  goal: '不執行程式，也能知道每條指令讀寫的是哪一類記憶體。',
  problem: '一條 <code>r1 = *(u8 *)(r2 + 12)</code> 安不安全，完全取決於 <code>r2</code> 裡是什麼。指令本身沒有型別。' })
.p('verifier 幫 R0～R10 和每個 stack slot 各維護一個 <code>struct bpf_reg_state</code>。主要是型別，加上數值範圍。程式進入點只有兩個暫存器有值：R1 是 context 指標，R10 是 frame 指標。')
.p('然後它像 CPU 一樣一條一條「執行」，但只更新這些描述：')
.code({ file: V, fn: 'static int do_check(struct bpf_verifier_env *env)', from: 'insn = &insns[env->insn_idx];', to: 'return -E2BIG;', toNear: 20690, title: 'do_check() 主迴圈（節錄）',
  focus: { n: 'account_processed_insn(env);', lim: 'if (env->insn_processed > BPF_COMPLEXITY_LIMIT_INSNS) {' } })
.p('注意上限算的是<b>模擬過的指令次數</b>，不是程式長度。同一條指令在 10 條路徑上被模擬就算 10 次。')
.p('下面是 <code>ok_check</code> 的 log（<code>log_level=2</code>）。原始 C 只有三行：檢查 14 byte，讀第 13 個 byte，回傳。')
.fig({ type: 'table', id: 'log', title: 'ok_check 的暫存器描述怎麼變', cols: ['指令', '之後的狀態'], rows: [
    { cells: ['<code>0: w0 = 1</code>', 'R0=1'] },
    { id: 'l1', cells: ['<code>1: r2 = *(u32 *)(r1 +4)</code>', 'R1=ctx()　R2=pkt_end()'] },
    { id: 'l2', cells: ['<code>2: r1 = *(u32 *)(r1 +0)</code>', 'R1=pkt(r=0)'] },
    { cells: ['<code>3: r3 = r1</code>', 'R3=pkt(r=0)'] },
    { cells: ['<code>4: r3 += 14</code>', 'R3=pkt(r=0,imm=14)'] },
    { id: 'l5', cells: ['<code>5: if r3 &gt; r2 goto pc+4</code>', 'R3=pkt(<b>r=14</b>,imm=14)'], cls: 'hot' },
    { id: 'l6', cells: ['<code>6: r1 = *(u8 *)(r1 +12)</code>', 'R1=scalar(…umax=255)'] } ],
  caption: 'pkt_end() 是「封包結尾」指標。imm=14 是固定偏移。r 是「保證讀得到的 byte 數」。第 1、2 行原本是 xdp_md 的 __u32 欄位，讀出來卻是指標型別，這是由 XDP 的 is_valid_access 宣告的。' })
.conclude('<b>型別跟著資料流走。</b>指標加常數還是指標；讀出來的封包 byte 是 0～255 的純量。',
  { proof: '<code>ok_check</code> 通過，log 印 <code>processed 13 insns</code>。程式有 11 條指令，多出來的 2 次是兩個分支會合後再到 <code>exit</code>。' })

.section('從一次比較推出可讀的長度', {
  goal: '程式寫了邊界檢查之後，verifier 能記住哪幾個 byte 是安全的。',
  problem: '封包長度在載入時不知道。verifier 不能要求「長度夠」。它只能從程式自己做的比較裡學到東西。' })
.p('遇到條件跳躍時，verifier 先複製一份狀態，兩邊分別走。如果比較的一邊是封包指標、另一邊是 <code>pkt_end</code>，就進 <code>try_match_pkt_pointers()</code>。<code>if (data + 14 &gt; data_end)</code> 走這個分支：')
.code({ walk: W, file: V, fn: 'static bool try_match_pkt_pointers(const struct bpf_insn *insn,', from: 'case BPF_JGT:', to: 'mark_pkt_end(this_branch, insn->src_reg, false);', toNear: 18760,
  title: 'try_match_pkt_pointers() 的 JGT 分支（節錄）',
  focus: { f: 'find_good_pkt_pointers(this_branch, dst_reg,', m: 'mark_pkt_end(other_branch, insn->dst_reg, true);' } })
.p('<code>JGT</code> 成立代表 <code>data+14 &gt; data_end</code>，跳到丟包那邊。所以「好消息」屬於<b>沒跳</b>的那邊。跳走的那邊也記一件事：<code>mark_pkt_end()</code> 把<b>被比較的那個指標</b>（這裡是 <code>r3</code>）的 <code>range</code> 設成 <code>BEYOND_PKT_END</code>，表示它超過封包結尾。之後再比同一個指標，verifier 能直接判定結果。同 id 的其他指標不受影響。接著看「沒跳」那邊怎麼記：')
.code({ file: V, fn: 'static void find_good_pkt_pointers(struct bpf_verifier_state *vstate,', from: 'if (reg_umax(dst_reg) == 0 && range_right_open)', to: 'reg->range = max(reg->range, new_range);',
  skip: [['/* Examples for register markings:', 'bpf_for_each_reg_in_vstate(vstate, state, reg, ({']],
  focus: { o: 'if (reg_umax(dst_reg) > MAX_PACKET_OFF)', n: 'new_range = reg_umax(dst_reg);', p: 'new_range++;', a: 'reg->range = max(reg->range, new_range);' }, title: 'find_good_pkt_pointers()（節錄）' })
.p('重點有兩個。第一，<code>range</code> 不只寫給比較用的那個暫存器。略過的迴圈走過<b>所有</b>暫存器和 stack slot，<code>id</code> 相同的封包指標全部拿到。上表第 5 步之後，<code>r1</code> 也有 <code>r=14</code>。第二，<code>MAX_PACKET_OFF</code> 那一行擋的是指標溢位：很大的偏移加上去可能繞回來，讓比較看起來成立。')
.p('下圖把兩邊並排。看左邊有幾個暫存器變了，右邊又變了幾個。')
.fig({ type: 'tree', id: 'fork', title: '同一次比較，兩邊學到的東西不同',
  alt: 'r3 等於 r1 加 14。r3 大於 r2 不成立的一邊，r1 和 r3 的 range 都變成 14；成立的一邊，r1 仍然是 0，r3 被標成超過封包結尾',
  width: 390, height: 300, legend: 'r1 是封包開頭，r3 是 r1 + 14，r2 是封包結尾。比較前，r1 和 r3 的 range 都是 0。range 從封包開頭算，14 代表前 14 bytes 保證讀得到。',
  items: {
    q: { shape: 'box', x: 195, y: 36, w: 200, h: 50, label: 'if r3 > r2', sub: '封包不到 14 bytes 嗎' },
    y: { shape: 'text', x: 98, y: 104, size: 14, label: '不成立：繼續往下', tone: 'ok' },
    n: { shape: 'text', x: 292, y: 104, size: 14, label: '成立：跳去丟包' },
    yb: { shape: 'box', x: 98, y: 204, w: 184, h: 176 }, nb: { shape: 'box', x: 292, y: 204, w: 184, h: 176 },
    y1: { shape: 'box', x: 98, y: 156, w: 160, h: 52, label: 'r1', sub: 'range 14', tone: 'ok' },
    y3: { shape: 'box', x: 98, y: 224, w: 160, h: 52, label: 'r3', sub: 'range 14', tone: 'ok' },
    yt: { shape: 'text', x: 98, y: 274, size: 13, label: 'id 相同，一起更新' },
    n1: { shape: 'box', x: 292, y: 156, w: 160, h: 52, label: 'r1', sub: 'range 0' },
    n3: { shape: 'box', x: 292, y: 224, w: 160, h: 52, label: 'r3', sub: '已超過封包結尾' },
    nt: { shape: 'text', x: 292, y: 274, size: 13, label: '只改被比較的 r3' } },
  edges: { a: { from: 'q', to: 'y' }, b: { from: 'q', to: 'n' } }, hot: ['y1', 'y3'] })
.p('所以往下走的那邊可以用 <code>r1</code> 讀前 14 bytes。跳走的那邊只知道封包太短，用 <code>r1</code> 讀任何一個 byte 都會被拒絕。')
.aside('<p>16 種組合（4 種比較，指標在左或右，兩個分支）完整寫在 <code>try_match_pkt_pointers()</code> 的 switch。<code>find_good_pkt_pointers()</code> 裡的註解只舉 4 個例子。<code>&gt;</code> 和 <code>&gt;=</code> 的差別就是 <code>range_right_open</code> 多加的 1。</p><p>所以邊界檢查要寫成指標和 <code>data_end</code> 的比較。把它改寫成 <code>len = data_end - data; if (len &lt; 14)</code> 的形式，走的是純量比較，不會更新任何指標的 <code>range</code>。這一點本章未實測：改 <code>ok_check</code> 重編即可確認。</p>', { kind: 'deep' })
.conclude('比較指令是程式給 verifier 的證明。<b>證明只在其中一邊有效：確定封包夠長的那一邊。</b>',
  { proof: 'GDB <code>verify/run.sh ch21-check-b3</code>：<code>find_good_pkt_pointers: umax=14 right_open=0</code>。' })

.section('在讀取的那一刻核對長度', {
  goal: '任何超出已證明範圍的存取都在載入時被拒絕。',
  problem: '有了 <code>range</code>，還要在每次記憶體存取用它。固定偏移、指令偏移、可變偏移都要算進去。' })
.code({ file: V, fn: 'static int check_packet_access(struct bpf_verifier_env *env, struct bpf_reg_state *reg, argno_t argno, int off,', from: 'if (reg->range < 0) {', to: 'err = check_mem_region_access(env, reg, argno, off, size, reg->range, zero_size_allowed);',
  focus: { n: 'err = check_mem_region_access(env, reg, argno, off, size, reg->range, zero_size_allowed);' }, title: 'check_packet_access()（前半）' })
.p('關鍵是把 <code>reg-&gt;range</code> 當成記憶體區域的大小。之後的檢查和 map value、stack 是同一個函式。最後落到一行判斷：')
.code({ file: V, fn: 'static int __check_mem_access(struct bpf_verifier_env *env, struct bpf_reg_state *reg, argno_t argno,', from: 'if (off >= 0 && size_ok && (u64)off + size <= mem_size)', to: 'return 0;', toNear: 4792, title: '__check_mem_access() 的判斷式（節錄）',
  focus: { c: 'if (off >= 0 && size_ok && (u64)off + size <= mem_size)' } })
.p('拿三個版本比一下。')
.fig({ type: 'table', id: 'three', title: '同一支程式的三種寫法', cols: ['寫法', 'off + size 對 range', '結果'], rows: [
    { cells: ['有檢查，讀 <code>p[12]</code>', '12 + 1 ≤ 14', '通過'], cls: 'ok' },
    { cells: ['沒檢查，讀 <code>p[12]</code>', '12 + 1 &gt; 0', '<code>off=12 size=1, R1(…r=0)</code>'], cls: 'bad' },
    { cells: ['檢查 14，讀 <code>p[14]</code>', '14 + 1 &gt; 14', '<code>off=14 size=1, R2(…r=14)</code>'], cls: 'bad' } ] })
.p('錯誤 log 很直接。下面是 <code>off_by_one</code> 的前幾行：')
.p('<code>5: (71) r1 = *(u8 *)(r2 +0)</code><br><code>invalid access to packet, off=14 size=1, R2(id=0,off=14,r=14)</code><br>這個版本的 kernel 後面還會附上分類（<code>Memory Safety</code>）、原因、原始碼行，和一條「Causal path」列出 R2 在哪幾條指令變成現在的值。先看第一行的 <code>off</code>、<code>size</code>、<code>r</code> 三個數字就夠了。')
.conclude('<b>手法：把「安全」化成一條能對每次存取重複套用的不等式。</b>',
  { proof: '<code>apps/ch21-lab/run.sh verify</code>：<code>ok_check</code> 載入成功，<code>no_check</code> 和 <code>off_by_one</code> 得到 <code>Permission denied</code>。', cite: [V, 'verbose(env, "invalid access to packet, off=%d size=%d, %s(id=%d,off=%d,r=%d)\\n",'] })

.section('逼程式處理每一個可能的失敗和每一份借來的資源', {
  goal: '沒判斷 NULL 就解參考、借了不還，都在載入時被拒絕。',
  problem: '<code>bpf_map_lookup_elem()</code> 查不到時回 NULL。kfunc 拿到的 task 引用要還。kernel 程式沒有例外處理，這些錯誤一旦發生就是 oops 或洩漏。' })
.p('helper 回傳「可能是 NULL」的指標時，verifier 給它 <code>map_value_or_null</code> 這種型別。這種型別不能解參考。直到遇到和 0 的比較，才分成兩邊：')
.code({ file: V, fn: 'static void mark_ptr_or_null_regs(struct bpf_verifier_state *vstate, u32 regno,', focus: { ref: 'WARN_ON_ONCE(__release_reference_nomark(vstate, id));', all: 'mark_ptr_or_null_reg(state, reg, id, is_null);' } })
.p('同樣靠 <code>id</code>：複製到別的暫存器的指標一起升級。NULL 那一邊還順便把引用記錄刪掉，因為沒拿到東西就不用還。')
.p('這裡有一個例外。實驗裡的 <code>no_null</code> 沒判斷 NULL，卻<b>通過</b>了：')
.code({ file: V, fn: 'static bool can_elide_value_nullness(const struct bpf_map *map)', near: 12611, focus: { a: 'case BPF_MAP_TYPE_ARRAY:', p: 'case BPF_MAP_TYPE_PERCPU_ARRAY:' } })
.p('array map 的元素在建立時就全部存在。key 是編譯期就看得出來的常數、而且小於 <code>max_entries</code> 時，查找不可能失敗。把 key 換成執行期的值（<code>no_null_var</code>），同一段程式就被拒絕：<code>R0 invalid mem access \'map_value_or_null\'</code>。')
.p('引用的部分在程式結束時對帳：')
.code({ file: V, fn: 'static int check_reference_leak(struct bpf_verifier_env *env, bool exception_exit)', from: 'for (i = 0; i < state->acquired_refs; i++) {', to: 'return refs_lingering ? -EINVAL : 0;',
  focus: { msg: 'verbose(env, "Unreleased reference id=%d alloc_insn=%d\\n",' } })
.p('<code>leak</code> 那支只是少呼叫 <code>bpf_task_release()</code>，得到 <code>Unreleased reference id=2 alloc_insn=1</code>。lock 也用類似的帳本：持有 <code>bpf_spin_lock</code> 時不能結束。')
.p('下圖沿著每條路看帳上還欠幾筆。')
.fig({ type: 'tree', id: 'bill', title: '借一次記一筆，每條路結束時帳上都要是空的',
  alt: '取得 task 引用時帳上欠一筆。t 是 NULL 的那條路自動清空；t 不是 NULL 時，有還就通過，忘了還就被拒絕',
  width: 390, height: 342, legend: '綠色是帳上沒有欠，黃色是還欠一筆，紅色是被拒絕。「有還」是 paired，「忘了還」是 leak，兩支程式畫在一起。',
  items: {
    g: { shape: 'box', x: 195, y: 36, w: 236, h: 50, label: 't = bpf_task_acquire()', sub: '帳上：欠 1 筆', tone: 'warn' },
    z: { shape: 'box', x: 68, y: 146, w: 120, h: 50, label: 't 是 NULL', sub: '帳上：自動清空', tone: 'ok' },
    nz: { shape: 'box', x: 261, y: 146, w: 150, h: 50, label: 't 不是 NULL', sub: '帳上：欠 1 筆', tone: 'warn' },
    rel: { shape: 'box', x: 196, y: 232, w: 116, h: 50, label: '有還', sub: '帳上：空', tone: 'ok' },
    no: { shape: 'box', x: 326, y: 232, w: 116, h: 50, label: '忘了還', sub: '帳上：欠 1 筆', tone: 'warn' },
    e0: { shape: 'box', x: 68, y: 312, w: 120, h: 40, label: '結束：通過', tone: 'ok' },
    e1: { shape: 'box', x: 196, y: 312, w: 116, h: 40, label: '結束：通過', tone: 'ok' },
    e2: { shape: 'box', x: 326, y: 312, w: 116, h: 40, label: '結束：拒絕', tone: 'red' } },
  edges: { a: { from: 'g', to: 'z' }, b: { from: 'g', to: 'nz' }, c: { from: 'nz', to: 'rel' }, d: { from: 'nz', to: 'no' },
    f: { from: 'z', to: 'e0' }, h: { from: 'rel', to: 'e1' }, i: { from: 'no', to: 'e2' } }, hot: ['e2'] })
.p('只要有一條路結束時還欠著，整支程式就不能載入。')
.conclude('<b>手法：把「必須做的事」記成狀態裡的一筆帳，結束時帳本要是空的。</b>',
  { proof: '<code>run.sh ref</code>：<code>paired</code> 載入成功，<code>leak</code> 得到 <code>Invalid argument</code> 和上面那行訊息。', cite: [V, 'bpf_diag_leak(env, state->refs[i].id, state->refs[i].insn_idx, env->insn_idx);'] })

.section('讓過期的指標在型別上失效', {
  goal: '呼叫過會搬動封包的 helper 之後，舊的封包指標不能再用。',
  problem: '<code>bpf_skb_pull_data()</code> 之類的 helper 可能重新配置封包緩衝區。之前算好的指標和 <code>range</code> 都指向舊記憶體。' })
.code({ file: V, fn: 'static void clear_all_pkt_pointers(struct bpf_verifier_env *env)', focus: { x: 'mark_reg_invalid(env, reg);' } })
.p('下圖的 <code>r6</code> 存著呼叫前讀到的 <code>ctx-&gt;data</code>。看呼叫之後它指向哪裡。')
.fig({ type: 'tree', id: 'stale', title: '封包搬家後，暫存器裡還是舊位址',
  alt: '呼叫前 ctx->data 和 r6 都指向舊緩衝區。假設呼叫時搬了家，ctx->data 改指新緩衝區，r6 仍是舊位址，指向已釋放的記憶體，verifier 把 r6 作廢',
  width: 390, height: 222, legend: '灰色是不能再用的。圖中假設舊緩衝區沒有別人在用，所以搬完就釋放。',
  items: {
    t1: { shape: 'text', x: 98, y: 18, size: 14, label: '呼叫前', tone: 'accent' },
    a: { shape: 'box', x: 53, y: 72, w: 94, h: 48, label: 'ctx->data' },
    r: { shape: 'box', x: 148, y: 72, w: 80, h: 48, label: 'r6', sub: '之前讀的', tone: 'ok' },
    o: { shape: 'box', x: 98, y: 184, w: 150, h: 50, label: '舊緩衝區' },
    t2: { shape: 'text', x: 293, y: 18, size: 14, label: '呼叫後（假設有搬）', tone: 'accent' },
    a2: { shape: 'box', x: 247, y: 72, w: 94, h: 48, label: 'ctx->data' },
    r2: { shape: 'box', x: 343, y: 72, w: 80, h: 48, label: 'r6', sub: '作廢', tone: 'mute' },
    n: { shape: 'box', x: 247, y: 184, w: 94, h: 50, label: '新緩衝區', tone: 'ok' },
    o2: { shape: 'box', x: 343, y: 184, w: 86, h: 50, label: '舊緩衝區', sub: '已釋放', tone: 'mute' } },
  edges: { e1: { from: 'a', to: 'o' }, e2: { from: 'r', to: 'o' }, e3: { from: 'a2', to: 'n' }, e4: { from: 'r2', to: 'o2', dashed: true } }, hot: ['r2'] })
.p('verifier 只知道這個 helper 可能搬，不知道這次有沒有搬。所以就算沒搬，封包指標也一樣全部作廢。')
.p('哪些 helper 會搬，寫在一個清單函式裡：')
.code({ file: 'net/core/filter.c', fn: 'bool bpf_helper_changes_pkt_data(enum bpf_func_id func_id)', from: 'switch (func_id) {', to: 'case BPF_FUNC_skb_vlan_push:', title: 'bpf_helper_changes_pkt_data()（節錄）',
  focus: { p: 'case BPF_FUNC_skb_pull_data:' } })
.p('如果你在 kernel 加一個會動到封包緩衝區的 helper 或 kfunc，<b>忘了登記就是一個 use-after-free 的洞</b>。程式拿舊指標讀寫，verifier 認為它仍然合法。子程式也一樣：<code>bpf_check_cfg()</code> 沿呼叫圖把「會改封包」往上傳給呼叫者。')
.conclude('指標失效不是執行期檢查，是型別系統把那些暫存器改成不能拿來讀寫記憶體。重新讀 <code>ctx-&gt;data</code> 並重做邊界檢查才能繼續。',
  { proof: '未確認：XDP 程式在 <code>bpf_xdp_adjust_head()</code> 之後沿用舊的 <code>data</code> 指標，預期被拒絕。在 <code>verif.bpf.c</code> 加一支即可確認。', cite: [CFG, 'static void mark_subprog_changes_pkt_data(struct bpf_verifier_env *env, int off)'] })

.verify('<p><code>apps/ch21-lab/run.sh verify</code>（節錄）：</p><pre>==&gt; verif.bpf.o ok_check: 載入成功\ninvalid access to packet, off=12 size=1, R1(id=0,off=12,r=0)\n==&gt; verif.bpf.o no_check: Permission denied\ninvalid access to packet, off=14 size=1, R2(id=0,off=14,r=14)\n==&gt; verif.bpf.o off_by_one: Permission denied\n==&gt; verif.bpf.o no_null: 載入成功\nR0 invalid mem access \'map_value_or_null\'\n==&gt; verif.bpf.o no_null_var: Permission denied</pre><p>GDB：<code>check_packet_access: off=12 size=1 reg-&gt;range=14</code>。三個目標都看到了：越界、空指標、未歸還的引用。</p>')
.next('到目前為止每個值要嘛是指標，要嘛是「0～255 的某個數」。分支一多，路徑數會爆炸。下回看 verifier 怎麼用範圍和比較把它壓下來。')
.emit();
