'use strict';
const { P, r, series } = require('./_common.js');
const FX = 'kernel/bpf/fixups.c';
const AM = 'kernel/bpf/arraymap.c';
const FL = 'net/core/filter.c';
const JIT = 'arch/arm64/net/bpf_jit_comp.c';

P.chapter({ series, n: 5 })
.recall('上回說到，程式通過了驗證。verifier 在過程中也記下了每條指令的指標型別。這些紀錄現在用來改寫指令，最後翻成機器碼。')

.section('把給使用者看的結構換成核心的結構', {
  goal: '程式用穩定的虛擬欄位寫，執行時讀的是真正的核心欄位。',
  problem: 'XDP 程式寫 <code>ctx-&gt;rx_queue_index</code>。<code>ctx</code> 的型別 <code>struct xdp_md</code> 是 UAPI，要永遠不變。核心內部傳的是 <code>struct xdp_buff</code>，隨時可以改版。' })
.p('<code>bpf_convert_ctx_accesses()</code> 走過每條指令。verifier 記著「這條讀的是 context」的話，就呼叫該 program type 的 <code>convert_ctx_access</code>，把一條指令換成若干條：')
.code({ file: FL, fn: 'static u32 xdp_convert_ctx_access(enum bpf_access_type type,', from: 'case offsetof(struct xdp_md, data):', to: 'case offsetof(struct xdp_md, data_meta):',
  focus: { d: 'offsetof(struct xdp_buff, data));' }, title: 'xdp_convert_ctx_access()（節錄）' })
.p('<code>rx_queue_index</code> 更遠：核心裡它在 <code>xdp_buff-&gt;rxq-&gt;queue_index</code>，所以一條 load 變兩條。用 <code>bpftool prog dump xlated</code> 看得到結果：')
.fig({ type: 'table', id: 'xl', title: 'count 程式的改寫（xlated）', cols: ['原始意思', '核心改成'], rows: [
    { cells: ['讀 <code>ctx-&gt;rx_queue_index</code>（UAPI offset 16）', '<code>r1 = *(u64 *)(r1 +32)</code> 然後 <code>r1 = *(u32 *)(r1 +8)</code>'], cls: 'hot' },
    { cells: ['載入 map fd', '<code>r1 = map[id:1]</code>（實際是 map 的核心位址）'] },
    { cells: ['呼叫 <code>bpf_map_lookup_elem</code>', '展開成下一節的幾條指令'], cls: 'hot' } ] })
.p('改指令會讓跳躍偏移、行號表、子程式起點全部移位。所有改寫都經過 <code>bpf_patch_insn_data()</code>，它負責調整。在核心寫改寫 pass 時不要直接搬指令陣列。')
.conclude('<b>手法：對外的介面和內部的結構分開，用載入時的改寫接起來。</b>執行期沒有轉接層成本。',
  { proof: 'xlated 第 0、1 條就是 <code>(79) r1 = *(u64 *)(r1 +32)</code>、<code>(61) r1 = *(u32 *)(r1 +8)</code>。', cite: [FX, 'int bpf_convert_ctx_accesses(struct bpf_verifier_env *env)'] })

.section('讓可能會 fault 的讀取不會弄垮核心', {
  goal: '追蹤程式沿指標讀核心結構，指標壞掉時得到 0，而不是 oops。',
  problem: '有 BTF 型別的指標（例如 <code>task-&gt;mm-&gt;exe_file</code>）可以直接用 <code>-&gt;</code> 讀。型別對了，但中間某一層可能是 NULL 或已經釋放。這不是靜態能完全排除的。' })
.p('verifier 對「解參考可能 fault」的指標型別做一個改寫：把一般的 load 換成 <code>BPF_PROBE_MEM</code>。')
.code({ file: FX, fn: 'int bpf_convert_ctx_accesses(struct bpf_verifier_env *env)', from: 'if (bpf_is_ptr_to_mem_or_btf_id(ptr_type) &&', to: 'env->prog->aux->num_exentries++;', toNear: 1163, title: 'bpf_convert_ctx_accesses() 的 default 分支（節錄）',
  focus: { p: 'insn->code = BPF_LDX | BPF_PROBE_MEM |', e: { has: 'env->prog->aux->num_exentries++;', near: 1163 } } })
.p('<code>num_exentries</code> 是給 JIT 的數量：它要在機器碼旁邊產生一張 exception table，每個危險的 load 一筆。fault 時核心查表、把目的暫存器清 0、跳到下一條。')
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
.p('兩條分支差在 <code>index_mask</code> 那一行。<code>bypass_spec_v1</code> 為假（沒有 <code>CAP_PERFMON</code>）時，除了比較上限，還用遮罩把索引限制住，推測執行也越不出去。root 載入的程式走另一條。')
.p('對得上 xlated 的輸出：<code>r1 += 304</code>（<code>offsetof(struct bpf_array, value)</code>）、<code>if r0 &gt;= 0x4</code>、<code>r0 &lt;&lt;= 3</code>。')
.fig({ type: 'struct', id: 'arr', name: 'struct bpf_array（示意）', fields: [
    { id: 'a-map', name: 'map', type: 'struct bpf_map', note: '型別、max_entries、ops', cls: 'info' },
    { gap: '到 offset 304' },
    { id: 'a-val', name: 'value[0]', note: '元素一個接一個', cls: 'hot' },
    { id: 'a-val1', name: 'value[1]', note: 'value[0] + elem_size', cls: 'data' } ] })
.p('沒有內建展開的 helper 保留呼叫。最後的步驟把指令裡的 helper 編號換成函式位址的相對值：<code>insn-&gt;imm = BPF_CALL_IMM(fn-&gt;func)</code>。這就是編號只在載入前有意義的原因。')
.conclude('<b>手法：型別在載入時已知，就把泛型的間接呼叫特化掉。</b>',
  { proof: 'xlated 第 7～13 條是展開的查找，沒有 <code>call</code>。', cite: [FX, 'insn->imm = BPF_CALL_IMM(fn->func);'] })

.section('把改好的虛擬指令翻成 arm64', {
  goal: '得到一段可以直接呼叫的機器碼。',
  problem: '跳躍偏移和程式總長互相依賴：要先知道每條虛擬指令會翻成幾條 arm64 指令，才能算跳躍距離。機器碼的頁面又不能同時可寫可執行。' })
.p('<code>bpf_check()</code> 最後呼叫 <code>__bpf_prog_select_runtime()</code>，走到 <code>bpf_int_jit_compile()</code>。它跑多趟：')
.code({ file: JIT, fn: 'struct bpf_prog *bpf_int_jit_compile(struct bpf_verifier_env *env, struct bpf_prog *prog)', from: '/* Pass 1: Estimate the maximum image size.', to: 'ro_header = bpf_jit_binary_pack_alloc(image_size, &ro_image_ptr,',
  focus: { p: 'if (build_prologue(&ctx, was_classic))', b: 'if (build_body(env, &ctx, extra_pass))', a: 'ro_header = bpf_jit_binary_pack_alloc(image_size, &ro_image_ptr,' }, title: 'Pass 1（節錄）' })
.p('第一趟不寫任何東西，只數指令。第二趟記下每條虛擬指令落在哪個位置。第三趟依位置填跳躍偏移並寫入。寫的是另一塊可寫緩衝區，最後 <code>bpf_jit_binary_pack_finalize()</code> 複製到只能執行的位置。')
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

.section('讓機器碼像一般核心函式一樣被呼叫', {
  goal: '進出 BPF 程式不破壞核心的呼叫慣例，也能被追蹤和串接。',
  problem: 'BPF 的暫存器對到 callee-saved 暫存器，核心的呼叫者期望它們不變。freplace 之類的功能還要在程式入口動手腳。' })
.p('prologue 做的事依序是：kCFI 雜湊、BTI 標記、保留一個 <code>nop</code>、簽 LR、存 FP/LR 和用到的 callee-saved 暫存器、配置 BPF stack。前兩項看組態：<code>CONFIG_CFI</code> 和 <code>CONFIG_ARM64_BTI_KERNEL</code> 開了才會發出指令。B3 兩個都沒開，只有 <code>CONFIG_ARM64_PTR_AUTH_KERNEL=y</code>，所以 dump 裡看得到 PAC，看不到 <code>bti</code>。')
.code({ file: JIT, fn: 'static int build_prologue(struct jit_ctx *ctx, bool ebpf_from_cbpf)', from: 'emit_kcfi(is_main_prog ? cfi_bpf_hash : cfi_bpf_subprog_hash, ctx);', to: 'emit(A64_PUSH(A64_FP, A64_LR, A64_SP), ctx);',
  focus: { bti: 'emit_bti(A64_BTI_JC, ctx);', nop: 'emit(A64_NOP, ctx);', sign: 'emit(A64_PACIASP, ctx);', push: 'emit(A64_PUSH(A64_FP, A64_LR, A64_SP), ctx);' }, title: 'build_prologue()（節錄）' })
.p('對照 <code>count</code> 的前幾條：<code>mov x9, x30</code>、<code>nop</code>、<code>paciasp</code>、<code>stp x29, x30, [sp, #-16]!</code>。<code>nop</code> 是預留的 patch 點。結尾的 <code>autiasp</code> 驗證 LR 簽章。')
.fig({ type: 'chain', id: 'call', items: [
    { id: 'c1', fn: 'bpf_prog_run()', depth: 0 }, { id: 'c2', fn: 'bpf_prog_xxx_count  (prologue)', depth: 1, cls: 'hot' }, { id: 'c3', fn: '函式本體', depth: 2 }, { id: 'c4', fn: 'epilogue: x8 → x0, ret', depth: 1 } ] })
.conclude('JIT 出來的程式遵守核心的函式慣例：有框架指標，保護指令（本 build 只有 PAC）跟著核心組態走。',
  { proof: 'expected 的第 0～9 條與 36～42 條。', cite: [JIT, 'emit(A64_MOV(1, A64_R(0), r0), ctx);'] })

.section('讓機器碼改不動、猜不中、查得到名字', {
  goal: '產生出來的程式碼不能被事後改寫，除錯時看得出是哪支程式。',
  problem: 'JIT 是「在核心裡生出新的可執行碼」。攻擊者最想要的就是這個。另外，堆疊回溯裡出現一段沒有符號的位址，沒人查得出來源。' })
.p('多支小程式共用大頁面（prog pack），節省 iTLB。頁面是 read-only + executable。沒用到的部分填滿會立刻 fault 的指令：')
.code({ file: JIT, fn: 'static void jit_fill_hole(void *area, unsigned int size)', focus: { f: '*ptr++ = cpu_to_le32(AARCH64_BREAK_FAULT);' } })
.p('所以跳進空隙是當場 oops，不是執行到上一支程式的殘碼。寫入只能走 <code>bpf_arch_text_copy()</code>。')
.p('每支程式還登記一個 kallsyms 符號，格式是 <code>bpf_prog_&lt;tag&gt;_&lt;name&gt;</code>。<code>tag</code> 是指令內容的雜湊。perf、ftrace、oops 的 backtrace 都看得到它。<code>bpftool prog show</code> 印的 <code>tag</code> 就是同一個值。')
.fig({ type: 'memory', id: 'pack', title: '一個 prog pack（示意）', regions: [
    { id: 'p1', label: 'prog A', w: 3, cls: 'ok' }, { id: 'h1', label: 'BRK', sub: '填洞', w: 1, cls: 'bad' }, { id: 'p2', label: 'count', sub: '184 byte', w: 3, cls: 'hot' }, { id: 'h2', label: 'BRK …', w: 5, cls: 'bad' } ],
  caption: '整頁是 RX。分配單位是 64 byte 的 chunk。' })
.conclude('<b>手法：W^X。</b>先在可寫緩衝區生好，一次複製到唯讀可執行區；之後不再修改。',
  { proof: '原始碼。<code>bpftool prog show name count</code> 印出 <code>tag 97f5644f5ac7c461</code>。kallsyms 裡的符號本章未查：在 guest 裡 <code>grep bpf_prog_ /proc/kallsyms</code> 可確認。', cite: ['kernel/bpf/core.c', 'ptr = bpf_arch_text_copy(ro_header, rw_header, rw_header->size);'] })

.verify('<p><code>bpftool prog show</code>：<code>xlated 152B  jited 184B</code>。19 條虛擬指令（152 byte）變成 46 條 arm64 指令（184 byte）。</p><pre>ch21 jited: len=19 jited_len=184 stack_depth=8\n10  ldr x0, [x0, #32]\n19  ldr w8, [x1]\n20  cmp x8, #0x4\n30  ldxr x0, [x8]\n32  stlxr w12, x11, [x8]\n42  ret</pre><p>改寫和翻譯後的指令，每一段都能對回原始 C 的一行。</p>')
.next('程式能快速執行了。但每次執行的暫存器和 stack 都歸零。下回看 map：資料放在哪，多顆 CPU 怎麼共用。')
.emit();
