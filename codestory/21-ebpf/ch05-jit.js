'use strict';
const { P, r, series } = require('./_common.js');
const FX = 'kernel/bpf/fixups.c';
const AM = 'kernel/bpf/arraymap.c';
const FL = 'net/core/filter.c';
const JIT = 'arch/arm64/net/bpf_jit_comp.c';

P.chapter({ series, n: 5 })
.recall('上回說到，程式通過了驗證。verifier 在過程中也記下了每條指令的指標型別。這些紀錄現在用來改寫指令，最後翻成機器碼。')

.section('把給使用者看的結構換成 kernel 的結構', {
  goal: '程式用穩定的虛擬欄位寫，執行時讀的是真正的 kernel 欄位。',
  problem: 'XDP 程式寫 <code>ctx-&gt;rx_queue_index</code>。<code>ctx</code> 的型別 <code>struct xdp_md</code> 是 UAPI，要永遠不變。kernel 內部傳的是 <code>struct xdp_buff</code>，隨時可以改版。' })
.p('<code>bpf_convert_ctx_accesses()</code> 走過每條指令。verifier 記著「這條讀的是 context」的話，就呼叫該 program type 的 <code>convert_ctx_access</code>，把一條指令換成若干條：')
.code({ file: FL, fn: 'static u32 xdp_convert_ctx_access(enum bpf_access_type type,', from: 'case offsetof(struct xdp_md, data):', to: 'case offsetof(struct xdp_md, data_meta):',
  focus: { d: 'offsetof(struct xdp_buff, data));' }, title: 'xdp_convert_ctx_access()（節錄）' })
.p('<code>rx_queue_index</code> 更遠：kernel 裡它在 <code>xdp_buff-&gt;rxq-&gt;queue_index</code>，所以一條 load 變兩條。上半是程式寫的，下半是 kernel 改寫後真正讀的地方：')
.fig({ type: 'tree', id: 'ctx', title: '程式看到的結構不存在，一次讀取變成兩次',
  alt: '程式以為 ctx 指向 xdp_md，讀偏移 16 的 rx_queue_index。實際上 r1 指向 xdp_buff，先讀偏移 32 的 rxq，再到 xdp_rxq_info 讀偏移 8 的 queue_index',
  width: 390, height: 356, legend: '灰色的 xdp_md 只是一份格式，記憶體裡沒有這個物件。+ 後面是欄位的偏移，xdp_buff 和 xdp_rxq_info 的數字是本 build 的值。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, label: '程式寫的', size: 14, anchor: 'start', tone: 'accent' },
    c: { shape: 'box', x: 54, y: 82, w: 84, h: 44, label: 'ctx' },
    md: { shape: 'box', x: 274, y: 72, w: 210, h: 76, tone: 'mute' },
    mt: { shape: 'text', x: 274, y: 48, label: 'struct xdp_md', size: 13 },
    mf: { shape: 'box', x: 274, y: 82, w: 190, h: 36, label: '+16 rx_queue_index', tone: 'mute' },
    h2: { shape: 'text', x: 8, y: 142, label: 'kernel 改寫後', size: 14, anchor: 'start', tone: 'ok' },
    r: { shape: 'box', x: 54, y: 204, w: 84, h: 44, label: 'r1', sub: '就是 ctx' },
    xb: { shape: 'box', x: 274, y: 194, w: 210, h: 82 },
    xt: { shape: 'text', x: 274, y: 168, label: 'struct xdp_buff', size: 13 },
    xf: { shape: 'box', x: 274, y: 204, w: 190, h: 36, label: '+32 rxq', tone: 'accent' },
    rb: { shape: 'box', x: 274, y: 306, w: 210, h: 80 },
    rt: { shape: 'text', x: 274, y: 328, label: 'struct xdp_rxq_info', size: 13 },
    rf: { shape: 'box', x: 274, y: 292, w: 190, h: 36, label: '+8 queue_index', tone: 'ok' } },
  edges: { a: { from: 'c', to: 'mf', label: '讀 1 次' }, b: { from: 'r', to: 'xf', label: '第 1 次' }, d: { from: 'xf', to: 'rf', label: '第 2 次' } }, hot: ['xf', 'rf'] })
.p('用 <code>bpftool prog dump xlated</code> 看得到這兩次讀取：')
.fig({ type: 'table', id: 'xl', title: 'count 程式的改寫（xlated）', cols: ['原始意思', 'kernel 改成'], rows: [
    { cells: ['讀 <code>ctx-&gt;rx_queue_index</code>（UAPI offset 16）', '<code>r1 = *(u64 *)(r1 +32)</code> 然後 <code>r1 = *(u32 *)(r1 +8)</code>'], cls: 'hot' },
    { cells: ['載入 map fd', '<code>r1 = map[id:1]</code>（實際是 map 的 kernel 位址）'] },
    { cells: ['呼叫 <code>bpf_map_lookup_elem</code>', '展開成下一節的幾條指令'], cls: 'hot' } ] })
.p('改指令會讓跳躍偏移、行號表、子程式起點全部移位。把一條換成多條時，要用 <code>bpf_patch_insn_data()</code>，由它調整這些位置。在 kernel 寫改寫 pass 時不要自己搬指令陣列。條數不變、只換 opcode 或立即數的改寫，直接改原地，下一節就是一例。')
.conclude('<b>手法：對外的介面和內部的結構分開，用載入時的改寫接起來。</b>執行期沒有轉接層成本。',
  { proof: 'xlated 第 0、1 條就是 <code>(79) r1 = *(u64 *)(r1 +32)</code>、<code>(61) r1 = *(u32 *)(r1 +8)</code>。', cite: [[FX, 'int bpf_convert_ctx_accesses(struct bpf_verifier_env *env)'], [FX, 'struct bpf_prog *bpf_patch_insn_data(struct bpf_verifier_env *env, u32 off,']] })

.section('讓可能會 fault 的讀取不會弄垮 kernel', {
  goal: '追蹤程式沿指標讀 kernel 結構，指標壞掉時得到 0，而不是 oops。',
  problem: '有 BTF 型別的指標（例如 <code>task-&gt;mm-&gt;exe_file</code>）可以直接用 <code>-&gt;</code> 讀。型別對了，但中間某一層可能是 NULL 或已經釋放。這不是靜態能完全排除的。' })
.p('verifier 對「解參考可能 fault」的指標型別做一個改寫：把一般的 load 換成 <code>BPF_PROBE_MEM</code>。')
.code({ file: FX, fn: 'int bpf_convert_ctx_accesses(struct bpf_verifier_env *env)', from: 'if (bpf_is_ptr_to_mem_or_btf_id(ptr_type) &&', to: 'env->prog->aux->num_exentries++;', toNear: 1163, title: 'bpf_convert_ctx_accesses() 的 default 分支（節錄）',
  focus: { p: 'insn->code = BPF_LDX | BPF_PROBE_MEM |', e: { has: 'env->prog->aux->num_exentries++;', near: 1163 } } })
.p('<code>num_exentries</code> 是給 JIT 的數量：它要在機器碼旁邊產生一張 exception table，每個危險的 load 一筆。fault 時 kernel 查表、把目的暫存器清 0、跳到下一條。查表後改返回位址的過程，見 Ch5 第 3 回的動畫。')
.p('另一個由 verifier 插入的指令是 <code>BPF_ST_NOSPEC</code>。它擋住 CPU 在推測執行時越過邊界檢查（Spectre）。arm64 的 JIT 把它翻成一個 speculation barrier：')
.code({ file: JIT, fn: 'static int build_insn(const struct bpf_verifier_env *env, const struct bpf_insn *insn,', near: 1440, from: 'case BPF_ST | BPF_NOSPEC:', to: 'emit(A64_ISB, ctx);',
  title: 'build_insn() 的 BPF_NOSPEC（節錄）', focus: { sb: 'emit(A64_SB, ctx);', fb: 'emit(A64_DSB_NSH, ctx);' } })
.conclude('靜態檢查管得到的用檢查。管不到的（指標在執行期失效）用 exception table 兜底。',
  { proof: '未確認：<code>BPF_PROBE_MEM</code> 需要追蹤程式走 BTF 指標。寫一支 <code>tp_btf</code> 讀 <code>task-&gt;mm-&gt;exe_file</code>，看 <code>xlated</code> 的指令碼即可確認。', cite: [FX, '* A pointer which may fault on a dereference must not'] })

.section('能算位址的查找就不要呼叫函式', {
  goal: '最常用的操作不付函式呼叫的成本。',
  problem: 'array map 查找只是「檢查 index、乘元素大小、加基底」。走一次間接呼叫（<code>map-&gt;ops-&gt;map_lookup_elem</code>）的成本比工作本身高。' })
.p('<code>bpf_do_misc_fixups()</code> 遇到 <code>bpf_map_lookup_elem</code> 時，如果那個 map 型別提供 <code>map_gen_lookup</code>，就把呼叫換成它產生的指令：')
.code({ file: AM, fn: 'static int array_map_gen_lookup(struct bpf_map *map, struct bpf_insn *insn_buf)', from: '*insn++ = BPF_ALU64_IMM(BPF_ADD, map_ptr, offsetof(struct bpf_array, value));', to: '*insn++ = BPF_MOV64_IMM(ret, 0);',
  focus: { base: '*insn++ = BPF_ALU64_IMM(BPF_ADD, map_ptr, offsetof(struct bpf_array, value));', sp: '*insn++ = BPF_ALU32_IMM(BPF_AND, ret, array->index_mask);', chk: '*insn++ = BPF_JMP_IMM(BPF_JGE, ret, map->max_entries, 3);' } })
.p('兩條分支差在 <code>index_mask</code> 那一行。<code>bypass_spec_v1</code> 為假時，除了比較上限，還用遮罩把索引限制住，推測執行也越不出去。這個值在<b>建立 map</b> 時就決定，跟誰載入程式無關。在 arm64 上，建立者有 <code>CAP_PERFMON</code>，或系統關掉了 CPU 緩解措施，就為真。本實驗由 root 建立 map，所以走沒有遮罩的那一條。', { cite: [[AM, 'bool bypass_spec_v1 = bpf_bypass_spec_v1(NULL);'], ['include/linux/bpf.h', 'static inline bool bpf_bypass_spec_v1(const struct bpf_token *token)']] })
.p('對得上 xlated 的輸出：<code>r1 += 304</code>（<code>offsetof(struct bpf_array, value)</code>）、<code>if r0 &gt;= 0x4</code>、<code>r0 &lt;&lt;= 3</code>。')
.p('同一個 map，看 key 是 2 和 4 時各會怎樣：')
.fig({ type: 'tree', id: 'idx', title: '查一個 key，只是把位址加起來',
  alt: '元素從 bpf_array 的偏移 304 開始，每個 8 byte。key 是 2 時，位址是 map 加 304 加 2 乘 8。key 是 4 時不小於 max_entries，回 NULL',
  width: 390, height: 262, legend: '這個 map 有 4 個元素，每個 8 byte，[0] 就是 value[0]。長條下面的數字是從開頭算的偏移，前面 304 byte 沒有按比例。',
  items: {
    m: { shape: 'text', x: 8, y: 18, label: 'struct bpf_array', size: 14, anchor: 'start' },
    hd: { shape: 'bar', x: 8, y: 48, w: 120, h: 28, label: 'map 等欄位', tone: 'plain' },
    v0: { shape: 'bar', x: 130, y: 48, w: 62, h: 28, label: '[0]', tone: 'plain' },
    v1: { shape: 'bar', x: 194, y: 48, w: 62, h: 28, label: '[1]', tone: 'plain' },
    v2: { shape: 'bar', x: 258, y: 48, w: 62, h: 28, label: '[2]', tone: 'ok' },
    v3: { shape: 'bar', x: 322, y: 48, w: 62, h: 28, label: '[3]', tone: 'plain' },
    p0: { shape: 'text', x: 14, y: 78, label: '0', size: 13 },
    p1: { shape: 'text', x: 142, y: 78, label: '304', size: 13 },
    p2: { shape: 'text', x: 270, y: 78, label: '320', size: 13 },
    q: { shape: 'box', x: 56, y: 142, w: 96, h: 44, label: 'key = 2', tone: 'accent' },
    f: { shape: 'box', x: 289, y: 142, w: 190, h: 44, label: 'map + 304 + 2 × 8', sub: '2 < 4，算位址', tone: 'accent' },
    q4: { shape: 'box', x: 56, y: 222, w: 96, h: 44, label: 'key = 4', tone: 'warn' },
    f4: { shape: 'box', x: 289, y: 222, w: 190, h: 44, label: 'NULL', sub: '4 >= 4，不算位址', tone: 'warn' } },
  edges: { a: { from: 'q', to: 'f' }, b: { from: 'f', to: 'v2' }, c: { from: 'q4', to: 'f4' } }, hot: ['v2'] })
.p('比上限、乘大小（左移 3 就是乘 8）、加起來，幾條指令就做完，所以不必呼叫函式。前面的「map 等欄位」放型別、<code>max_entries</code> 和 <code>ops</code>。')
.p('沒有內建展開的 helper 保留呼叫。最後的步驟把指令裡的 helper 編號換成函式位址的相對值：<code>insn-&gt;imm = BPF_CALL_IMM(fn-&gt;func)</code>。這就是編號只在載入前有意義的原因。')
.conclude('<b>手法：型別在載入時已知，就把泛型的間接呼叫特化掉。</b>',
  { proof: 'xlated 第 7～13 條是展開的查找，沒有 <code>call</code>。', cite: [FX, 'insn->imm = BPF_CALL_IMM(fn->func);'] })

.section('把改好的虛擬指令翻成 arm64', {
  goal: '得到一段可以直接呼叫的機器碼。',
  problem: '跳躍偏移和程式總長互相依賴：要先知道每條虛擬指令會翻成幾條 arm64 指令，才能算跳躍距離。機器碼的頁面又不能同時可寫可執行。' })
.p('<code>bpf_check()</code> 最後呼叫 <code>__bpf_prog_select_runtime()</code>，走到 <code>bpf_int_jit_compile()</code>。它跑多趟：')
.code({ file: JIT, fn: 'struct bpf_prog *bpf_int_jit_compile(struct bpf_verifier_env *env, struct bpf_prog *prog)', from: '/* Pass 1: Estimate the maximum image size.', to: 'ro_header = bpf_jit_binary_pack_alloc(image_size, &ro_image_ptr,',
  focus: { p: 'if (build_prologue(&ctx, was_classic))', b: 'if (build_body(env, &ctx, extra_pass))', a: 'ro_header = bpf_jit_binary_pack_alloc(image_size, &ro_image_ptr,' }, title: 'Pass 1（節錄）' })
.p('第一趟不寫任何東西，只數指令。第二趟寫好 prologue，並記下每條虛擬指令落在哪個位置。第三趟依位置填跳躍偏移並寫入。寫的是另一塊可寫緩衝區，最後 <code>bpf_jit_binary_pack_finalize()</code> 複製到只能執行的位置。')
.p('用 <code>count</code> 裡的一個跳躍走一次。看「要跳多遠」什麼時候才算得出來，以及機器碼先寫在哪裡：')
.fig({ type: 'anim', id: 'jit', title: '先量長度，再填跳躍，最後才搬去執行',
  alt: '第一趟只數出長度上限，據此配置兩塊記憶體；第二趟定出每條的位置；第三趟算出要跳 8 條並寫進可寫緩衝區；最後複製到唯讀可執行區',
  width: 390, height: 372, legend: '位置是第幾條 arm64 指令，從 prologue 開頭的 0 算起；只畫 count 的其中 4 條虛擬指令。程式碼節錄自一個函式，三行 Pass 註解各代表一趟。第 1 步還沒開始翻，所以沒有重點行。',
  code: { cite: 'arch/arm64/net/bpf_jit_comp.c',
    lines: ['/* Pass 1: Estimate … image size … */', 'ro_header = …_binary_pack_alloc(…);', '/* Pass 2: Determine … position … */', '/* Dont write body … for now */', '/* Pass 3: Adjust … and write … */', '// 在這裡複製；失敗才進 if', 'if (WARN_ON(…_finalize(…))) {', '    goto out_free_hdr;', '}', 'prog->bpf_func = …ctx.ro_image …;'],
    src: ['/* Pass 1: Estimate the maximum image size.', ['ro_header = bpf_jit_binary_pack_alloc(image_size, &ro_image_ptr,', 'sizeof(u64), &header, &image_ptr,', 'jit_fill_hole, was_classic);'], '/* Pass 2: Determine jited position and result for each instruction */', '/* Dont write body instructions to memory for now */', '/* Pass 3: Adjust jump offset and write final image */', [], 'if (WARN_ON(bpf_jit_binary_pack_finalize(ro_header, header))) {', null, null, 'prog->bpf_func = (void *)ctx.ro_image + cfi_get_offset();'] },
  items: {
    h1: { shape: 'text', x: 96, y: 14, label: '虛擬指令', size: 13 },
    h2: { shape: 'text', x: 230, y: 14, label: '位置', size: 13 },
    h3: { shape: 'text', x: 326, y: 14, label: '要跳多遠', size: 13 },
    a: { shape: 'box', x: 96, y: 50, w: 176, h: 36, label: '查不到就跳到放行' },
    b: { shape: 'box', x: 96, y: 96, w: 176, h: 36, label: '準備數字 1' },
    c: { shape: 'box', x: 96, y: 142, w: 176, h: 36, label: '原子加' },
    d: { shape: 'box', x: 96, y: 188, w: 176, h: 36, label: '放行' },
    pa: { shape: 'box', x: 230, y: 50, w: 64, h: 36, label: '？' },
    pb: { shape: 'box', x: 230, y: 96, w: 64, h: 36, label: '？' },
    pc: { shape: 'box', x: 230, y: 142, w: 64, h: 36, label: '？' },
    pd: { shape: 'box', x: 230, y: 188, w: 64, h: 36, label: '？' },
    j: { shape: 'box', x: 326, y: 50, w: 100, h: 36, label: '跳 ？ 條' },
    to: { shape: 'box', x: 326, y: 188, w: 100, h: 36, label: '跳到這裡' },
    n: { shape: 'text', x: 8, y: 228, label: '長度上限：？', size: 14, anchor: 'start' },
    rw: { shape: 'box', x: 83, y: 278, w: 150, h: 52, label: '可寫緩衝區', sub: '還沒寫' },
    ro: { shape: 'box', x: 307, y: 278, w: 150, h: 52, label: '唯讀可執行區', sub: '還沒有這支程式' },
    f: { shape: 'box', x: 307, y: 348, w: 150, h: 36, label: 'prog->bpf_func', tone: 'accent' } },
  edges: { jp: { from: 'j', to: 'to' }, cp: { from: 'rw', to: 'ro' }, fp: { from: 'f', to: 'ro' } },
  hidden: ['rw', 'ro', 'cp', 'fp', 'f'],
  steps: [
    { say: '第 1 條要跳到第 4 條。中間會翻成幾條 arm64 指令還不知道，所以不知道要跳多遠。', hot: ['j', 'jp', 'to'] },
    { say: '第一趟：翻一次但不寫，只數最多會有幾條。', line: 0, set: { n: { label: '長度上限：知道了' } }, hot: ['n'] },
    { say: '有了長度才能配置。兩塊一樣大：一塊可寫、不能執行；一塊可執行、不能寫。', line: 1, show: ['rw', 'ro'], hot: ['rw', 'ro'] },
    { say: '第二趟：定下每條的位置。只先寫好 prologue，本體還不寫，因為往後跳的目標要等走到那裡才有位置。', line: 2, set: { pa: { label: '26', tone: 'ok' }, pb: { label: '28', tone: 'ok' }, pc: { label: '29', tone: 'ok' }, pd: { label: '35', tone: 'ok' }, rw: { sub: '只有 prologue' } }, hot: ['pa', 'pb', 'pc', 'pd'] },
    { say: '第三趟：第 1 條翻成兩條，26 是比較，27 才是跳躍。放行在 35，所以要跳 35 − 27 = 8 條。', line: 4, set: { j: { label: '跳 8 條', tone: 'ok' } }, hot: ['j', 'pd'] },
    { say: '同一趟邊算邊寫進可寫緩衝區。連同開頭、結尾和預留的跳板，共 46 條。', line: 4, set: { rw: { sub: '46 條指令', tone: 'ok' } }, hot: ['rw'] },
    { say: '全部寫好，才整段複製到唯讀可執行區。', line: 6, set: { ro: { sub: '46 條指令', tone: 'ok' } }, show: ['cp'], hot: ['cp', 'ro'] },
    { say: 'bpf_func 指向唯讀可執行區，之後呼叫程式就是跳到這裡。可寫緩衝區在複製完就釋放了。', line: 9, set: { rw: { sub: '已釋放', tone: 'mute' } }, hide: ['cp'], show: ['f', 'fp'], hot: ['f', 'fp'] } ] })
.p('三趟各解決一個問題：長度、位置、跳躍距離。寫的地方和執行的地方分開，所以沒有一塊記憶體同時可寫又可執行。<code>count</code> 沒有子程式；有子程式時，要等再翻一次之後才搬。')
.p('暫存器是一對一的固定對應：')
.fig({ type: 'table', id: 'regmap', title: 'bpf2a64（節錄）', cols: ['BPF', 'arm64', '用途'], rows: [
    { cells: ['R0', 'x8', '回傳值（epilogue 搬到 x0）'] },
    { cells: ['R1～R5', 'x0～x4', '參數，和 AAPCS 一致'] },
    { cells: ['R6～R9', 'x19～x22', 'callee-saved'] },
    { cells: ['R10', 'x25', '唯讀 frame 指標'] } ],
  caption: 'R1～R5 直接對到 x0～x4，所以呼叫 helper 不需要搬暫存器。' })
.p('<code>count</code> 翻出來 46 條 arm64 指令。中段是查找和原子加：')
.p('<code>ldr x0, [x0, #32]</code> / <code>ldr w0, [x0, #8]</code>（context 改寫）<br><code>ldr w8, [x1]</code> / <code>cmp x8, #0x4</code> / <code>b.cs …</code> / <code>lsl x8, x8, #3</code> / <code>add x8, x8, x0</code>（展開的查找）<br><code>ldxr x0, [x8]</code> / <code>add x11, x0, x9</code> / <code>stlxr w12, x11, [x8]</code> / <code>cbnz w12, …</code> / <code>dmb ish</code>（<code>__sync_fetch_and_add</code>）')
.p('整段沒有 <code>bl</code> 或 <code>blr</code>。原子加用 LL/SC 迴圈，因為 QEMU 的 <code>cortex-a57</code> 沒有 LSE（Ch9 同一件事）。')
.aside('<p>直譯器（<code>___bpf_prog_run</code>）在 <code>bpf_jit_enable=0</code> 時使用，<code>CONFIG_BPF_JIT_ALWAYS_ON</code> 會拿掉它。<code>bpf_jit_harden</code> 開啟時，JIT 之前 <code>bpf_jit_blind_constants()</code> 把使用者提供的常數打亂，防止攻擊者把機器碼藏在立即數裡。</p>', { kind: 'deep' })
.conclude('執行時 <code>bpf_prog_run()</code> 直接呼叫 <code>prog-&gt;bpf_func</code>。沒有解譯迴圈。',
  { proof: 'GDB <code>verify/run.sh ch21-jit-b3</code>：<code>len=19 jited_len=184 stack_depth=8</code>，46 條指令逐條列在 expected。', cite: ['include/linux/filter.h', 'ret = dfunc(ctx, prog->insnsi, prog->bpf_func);', 802] })

.section('讓機器碼像一般 kernel 函式一樣被呼叫', {
  goal: '進出 BPF 程式不破壞 kernel 的呼叫慣例，也能被追蹤和串接。',
  problem: 'BPF 的暫存器對到 callee-saved 暫存器，kernel 的呼叫者期望它們不變。freplace 之類的功能還要在程式入口動手腳。' })
.p('prologue 做的事依序是：kCFI 雜湊、BTI 標記、保留一個 <code>nop</code>、簽 LR、存 FP/LR、準備 tail call 計數器、存用到的 callee-saved 暫存器、配置 BPF stack。前兩項看組態：<code>CONFIG_CFI</code> 和 <code>CONFIG_ARM64_BTI_KERNEL</code> 開了才會發出指令。B3 兩個都沒開，只有 <code>CONFIG_ARM64_PTR_AUTH_KERNEL=y</code>，所以 dump 裡看得到 PAC，看不到 <code>bti</code>。')
.p('<b>tail call</b> 是跳到另一支 BPF 程式，不返回。計數器放在 stack 上，<code>x26</code> 指向它。每次跳之前先比較，最多跳 33 次（<code>MAX_TAIL_CALL_CNT</code>），防止程式互相跳轉停不下來。', { cite: [[JIT, 'if ((*tail_call_cnt_ptr) >= MAX_TAIL_CALL_CNT)'], ['include/linux/bpf.h', '#define MAX_TAIL_CALL_CNT 33']] })
.code({ file: JIT, fn: 'static int build_prologue(struct jit_ctx *ctx, bool ebpf_from_cbpf)', from: 'emit_kcfi(is_main_prog ? cfi_bpf_hash : cfi_bpf_subprog_hash, ctx);', to: 'prepare_bpf_tail_call_cnt(ctx);',
  focus: { bti: 'emit_bti(A64_BTI_JC, ctx);', nop: 'emit(A64_NOP, ctx);', sign: 'emit(A64_PACIASP, ctx);', push: 'emit(A64_PUSH(A64_FP, A64_LR, A64_SP), ctx);', tcc: 'prepare_bpf_tail_call_cnt(ctx);' }, title: 'build_prologue()（節錄）' })
.p('對照 <code>count</code> 的前幾條：<code>mov x9, x30</code>、<code>nop</code>、<code>paciasp</code>、<code>stp x29, x30, [sp, #-16]!</code>。接著的 <code>stp xzr, x26, [sp, #-16]!</code> 和 <code>mov x26, sp</code> 把計數器設成 0，並讓 <code>x26</code> 指向它。<code>count</code> 不做 tail call，但主程式一律會準備。<code>nop</code> 是預留的 patch 點。結尾的 <code>autiasp</code> 驗證 LR 簽章。')
.fig({ type: 'chain', id: 'call', items: [
    { id: 'c1', fn: 'bpf_prog_run()', depth: 0 }, { id: 'c2', fn: 'bpf_prog_xxx_count  (prologue)', depth: 1, cls: 'hot' }, { id: 'c3', fn: '函式本體', depth: 2 }, { id: 'c4', fn: 'epilogue: x8 → x0, ret', depth: 1 } ] })
.conclude('JIT 出來的程式遵守 kernel 的函式慣例：有框架指標，保護指令（本 build 只有 PAC）跟著 kernel 組態走。',
  { proof: 'expected 的第 0～9 條與 36～42 條。', cite: [JIT, 'emit(A64_MOV(1, A64_R(0), r0), ctx);'] })

.section('讓機器碼改不動、猜不中、查得到名字', {
  goal: '產生出來的程式碼不能被隨意改寫，除錯時看得出是哪支程式。',
  problem: 'JIT 是「在 kernel 裡生出新的可執行碼」。攻擊者最想要的就是這個。另外，stack 回溯裡出現一段沒有符號的位址，沒人查得出來源。' })
.p('多支小程式擠在同一塊區域（prog pack），不必每支各佔一頁，也少佔 iTLB。這塊區域在單一 NUMA node 的機器上是 2 MiB。arm64 這裡沒有要求大頁面，仍用一般頁面映射。頁面是 read-only + executable。沒用到的部分填滿會立刻 fault 的指令：')
.code({ file: JIT, fn: 'static void jit_fill_hole(void *area, unsigned int size)', focus: { f: '*ptr++ = cpu_to_le32(AARCH64_BREAK_FAULT);' } })
.p('所以跳進空隙是當場 oops，不是執行到上一支程式的殘碼。寫入只能走 <code>bpf_arch_text_copy()</code>。')
.p('每支程式還登記一個 kallsyms 符號，格式是 <code>bpf_prog_&lt;tag&gt;_&lt;name&gt;</code>。<code>tag</code> 是指令內容的雜湊。perf、ftrace、oops 的 backtrace 都看得到它。<code>bpftool prog show</code> 印的 <code>tag</code> 就是同一個值。')
.fig({ type: 'memory', id: 'pack', title: '一個 prog pack（示意）', regions: [
    { id: 'p1', label: 'prog A', w: 3, cls: 'ok' }, { id: 'h1', label: 'BRK', sub: '填洞', w: 1, cls: 'bad' }, { id: 'p2', label: 'count', sub: '184 byte', w: 3, cls: 'hot' }, { id: 'h2', label: 'BRK …', w: 5, cls: 'bad' } ],
  caption: '整塊都是 RX。分配單位是 64 byte 的 chunk。' })
.conclude('<b>手法：W^X。</b>先在可寫緩衝區生好，一次複製到唯讀可執行區；之後只有 kernel 能透過專用介面改。',
  { proof: '原始碼。<code>bpftool prog show name count</code> 印出 <code>tag 97f5644f5ac7c461</code>。kallsyms 裡的符號本章未查：在 guest 裡 <code>grep bpf_prog_ /proc/kallsyms</code> 可確認。', cite: ['kernel/bpf/core.c', 'ptr = bpf_arch_text_copy(ro_header, rw_header, rw_header->size);'] })

.verify('<p><code>bpftool prog show</code>：<code>xlated 152B  jited 184B</code>。19 條虛擬指令（152 byte）變成 46 條 arm64 指令（184 byte）。</p><pre>ch21 jited: len=19 jited_len=184 stack_depth=8\n10  ldr x0, [x0, #32]\n19  ldr w8, [x1]\n20  cmp x8, #0x4\n30  ldxr x0, [x8]\n32  stlxr w12, x11, [x8]\n42  ret</pre><p>改寫和翻譯後的指令，每一段都能對回原始 C 的一行。</p>')
.next('程式能快速執行了。但每次執行的暫存器和 stack 都歸零。下回看 map：資料放在哪，多顆 CPU 怎麼共用。')
.emit();
