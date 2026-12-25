'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const KP = 'kernel/kprobes.c';
const AK = 'arch/arm64/kernel/probes/kprobes.c';
const DE = 'arch/arm64/kernel/probes/decode-insn.c';
const FP = 'kernel/trace/fprobe.c';
const DOC = 'Documentation/trace/kprobes.rst';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('<p>ftrace 靠編譯器預留的 NOP，所以只能插在函式入口；tracepoint 只在作者挑的位置。想看函式中間某個分支走了哪邊、某一刻暫存器是什麼，需要能插在任意指令上的探針。這回用 build <code>B3</code>（有 <code>CONFIG_KPROBES</code> 和 <code>CONFIG_FPROBE</code>）。</p>')

.section('在幾乎任意一條指令上插一個斷點', {
  goal: '執行期指定「函式加偏移」，之後每次執行到那裡都先跑我的程式。',
  problem: '沒有預留的洞。唯一能做的是把目標指令換掉。arm64 的指令固定 4 位元組，所以換一條指令不會蓋到下一條。但不是每個位置都能換。' })
.p('使用者填一個 <code>struct kprobe</code>（位置加 <code>pre_handler</code>），呼叫 <code>register_kprobe()</code>。註冊前先檢查位置安不安全：')
.code({ file: KP, fn: 'static int check_kprobe_address_safe(struct kprobe *p,', from: '/* Ensure it is not in reserved area. */', to: 'is_cfi_preamble_symbol((unsigned long)p->addr)) {', title: 'check_kprobe_address_safe()（節錄：拒絕清單）',
  focus: { bl: 'within_kprobe_blacklist((unsigned long) p->addr) ||', jl: 'jump_label_text_reserved(p->addr, p->addr) ||', bug: 'find_bug((unsigned long)p->addr) ||' } })
.p('拒絕的理由都是「這裡已經有人在管」或「探到這裡會遞迴」：例外入口和 <code>NOKPROBE_SYMBOL()</code> 標記的函式（黑名單）、static key 要改寫的指令、<code>WARN</code>／<code>BUG</code> 的 <code>brk</code>。另一條在更前面：ftrace 要改寫的那條指令。')
.code({ file: KP, fn: 'static int check_ftrace_location(struct kprobe *p)', focus: { loc: 'if (ftrace_location(addr) == addr) {', inv: 'return -EINVAL;' } })
.p('arm64 沒有 <code>KPROBES_ON_FTRACE</code>，所以探「ftrace 的那條指令」直接失敗。用自己的 module 函式試四個偏移：')
.fig({ type: 'table', id: 'off', title: '在 kp_target 上註冊', cols: ['偏移', '原本的指令', '結果'], rows: [
    { id: 'o0', cells: ['+0', '<code>aa1e03e9</code>（mov x9, x30）', '成功'], cls: 'ok' },
    { id: 'o4', cells: ['+4', '<code>d503201f</code>（ftrace 的 NOP）', '<code>-22</code>（EINVAL）'], cls: 'bad' },
    { id: 'o8', cells: ['+8', '<code>8b000400</code>（add）', '成功'], cls: 'ok' },
    { id: 'o12', cells: ['+12', '<code>91000400</code>（add 立即數）', '成功'], cls: 'ok' } ] })
.aside('<p>函式名字要在 kallsyms 找得到。被內聯掉的函式沒有自己的位址，掛不上去；被編譯器改名成 <code>foo.isra.0</code> 之類的也要用新名字。掛之前查 <code>/proc/kallsyms</code>。</p>', { kind: 'warn', title: '常見卡點' })
.conclude('kprobe 幾乎哪裡都能掛，<b>但 kernel 明確維護一份「不能掛」的條件</b>。寫例外入口或除錯基礎設施的函式要標 <code>NOKPROBE_SYMBOL()</code>。',
  { proof: '<code>register off=0 ret=0</code>、<code>off=4 ret=-22</code>、<code>off=8 ret=0</code>。', cite: [DOC, 'Kprobes checks the given probe address against the blacklist and'] })

.section('斷點留著，原指令搬到別處執行', {
  goal: '原本那條指令照樣生效，而且斷點從不拿掉。',
  problem: '最簡單的做法：命中時換回原指令、單步、再換成斷點。可是換回去的那一瞬間，別的 CPU 執行同一個函式就直接穿過，漏掉事件。' })
.p('先看斷點拿掉的那段時間，CPU 1 會遇到什麼：')
.fig({ type: 'timeline', id: 'miss', title: '斷點拿掉的那一刻，別的 CPU 就溜過去了',
  alt: '假設命中後換回原指令，CPU 1 在這段時間執行同一處，不會進例外，事件就漏掉。實際上斷點一直留著，兩顆 CPU 都會命中',
  width: 390, height: 324, legend: '上半是假設的做法，kernel 沒有這樣做。不按比例。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, size: 14, anchor: 'start', label: '假設：命中後把原指令換回去' },
    a0: { shape: 'text', x: 8, y: 54, size: 14, anchor: 'start', label: '探點' },
    a1: { shape: 'bar', x: 66, y: 54, w: 84, h: 28, label: '斷點', tone: 'warn' },
    a2: { shape: 'bar', x: 154, y: 54, w: 136, h: 28, label: '原指令' },
    a3: { shape: 'bar', x: 294, y: 54, w: 90, h: 28, label: '斷點', tone: 'warn' },
    b0: { shape: 'text', x: 8, y: 94, size: 14, anchor: 'start', label: 'CPU 0' },
    b1: { shape: 'bar', x: 100, y: 94, w: 50, h: 28, label: '命中', tone: 'ok' },
    b2: { shape: 'bar', x: 154, y: 94, w: 136, h: 28, label: '原地跑原指令' },
    c0: { shape: 'text', x: 8, y: 134, size: 14, anchor: 'start', label: 'CPU 1' },
    c1: { shape: 'bar', x: 190, y: 134, w: 72, h: 28, label: '直接通過', tone: 'red' },
    r1: { shape: 'text', x: 270, y: 134, size: 14, anchor: 'start', label: '漏掉一次', tone: 'red' },
    h2: { shape: 'text', x: 8, y: 188, size: 14, anchor: 'start', label: '實際：斷點一直留著' },
    d0: { shape: 'text', x: 8, y: 224, size: 14, anchor: 'start', label: '探點' },
    d1: { shape: 'bar', x: 66, y: 224, w: 318, h: 28, label: '斷點', tone: 'warn' },
    e0: { shape: 'text', x: 8, y: 264, size: 14, anchor: 'start', label: 'CPU 0' },
    e1: { shape: 'bar', x: 100, y: 264, w: 50, h: 28, label: '命中', tone: 'ok' },
    e2: { shape: 'bar', x: 154, y: 264, w: 136, h: 28, label: '到別處跑原指令' },
    f0: { shape: 'text', x: 8, y: 304, size: 14, anchor: 'start', label: 'CPU 1' },
    f1: { shape: 'bar', x: 190, y: 304, w: 72, h: 28, label: '命中', tone: 'ok' } },
  edges: {}, hot: ['c1', 'f1'] })
.p('所以探點上的斷點不能拿掉，原指令要另外找地方執行。')
.p('註冊時就把原指令<b>複製到另一塊可執行記憶體</b>（XOL slot，execute out of line），後面緊接第二個斷點：')
.code({ file: AK, fn: 'static void __kprobes arch_prepare_ss_slot(struct kprobe *p)', focus: { c: 'aarch64_insn_patch_text_nosync(addr, le32_to_cpu(p->opcode));', s: 'aarch64_insn_patch_text_nosync(addr + 1, BRK64_OPCODE_KPROBES_SS);', r: 'p->ainsn.xol_restore = (unsigned long) p->addr +' } })
.p('探 <code>kp_target+0</code> 時，一次命中會這樣繞一圈：')
.fig({ type: 'tree', id: 'xol', title: '繞去旁邊跑一條，再回到下一條',
  alt: '探點 kp_target+0 是 brk。第一次例外後改到 slot 執行抄來的原指令，slot 的第二條 brk 引發第二次例外，回到 kp_target+4 繼續',
  width: 390, height: 262, legend: '探點在 kp_target+0。兩塊記憶體不相鄰，間距沒有畫出來。灰色那格的內容沒有改，之後照常執行。',
  items: {
    h1: { shape: 'text', x: 30, y: 18, size: 14, anchor: 'start', label: 'kp_target' },
    h2: { shape: 'text', x: 244, y: 18, size: 14, anchor: 'start', label: 'slot（另一塊記憶體）' },
    l0: { shape: 'text', x: 4, y: 66, size: 13, anchor: 'start', label: '+0' },
    l4: { shape: 'text', x: 4, y: 136, size: 13, anchor: 'start', label: '+4' },
    l8: { shape: 'text', x: 4, y: 206, size: 13, anchor: 'start', label: '+8' },
    p0: { shape: 'box', x: 92, y: 66, w: 124, h: 48, label: 'brk #0x4', sub: '探點', tone: 'warn' },
    p4: { shape: 'box', x: 92, y: 136, w: 124, h: 48, label: 'nop', sub: '從這裡繼續', tone: 'ok' },
    p8: { shape: 'box', x: 92, y: 206, w: 124, h: 48, label: 'add', tone: 'mute' },
    s0: { shape: 'box', x: 314, y: 66, w: 124, h: 48, label: 'mov x9, x30', sub: '抄來的原指令', tone: 'accent' },
    s4: { shape: 'box', x: 314, y: 136, w: 124, h: 48, label: 'brk #0x6', sub: '第二個斷點', tone: 'warn' } },
  edges: { a: { from: 'p0', to: 's0', label: '例外 1' }, b: { from: 's0', to: 's4' }, c: { from: 's4', to: 'p4', label: '例外 2' } }, hot: ['a', 'c'] })
.p('slot 的位址記在 <code>xol_insn</code>，回來的位址記在 <code>xol_restore</code>。中間什麼時候跑 handler，下一節再看。')
.p('但有些指令不能搬，常見的原因有兩種。第一種是結果跟所在位址有關：<code>b</code>、<code>bl</code> 的目標是<b>相對 PC</b> 的，讀 literal 的也是。第二種是會自己改 pc：<code>ret</code> 的目標在暫存器裡，搬走也不會算錯，但它一跳走就碰不到 slot 的第二個 <code>brk</code>，kernel 收不了尾。解碼器先分類：', { cite: [DE, 'Instructions reading or modifying the PC won\'t work from the XOL'] })
.code({ file: DE, fn: 'static bool __kprobes aarch64_insn_is_steppable(u32 insn)', from: 'if (aarch64_insn_uses_literal(insn) ||', to: 'aarch64_insn_is_mops(insn))', title: 'aarch64_insn_is_steppable()（節錄：不能搬的類別）', focus: { lit: 'if (aarch64_insn_uses_literal(insn) ||', ex: 'aarch64_insn_is_exclusive(insn) ||' } })
.p('以分支指令 <code>b</code> 為例，看它搬家後跳到哪裡：')
.fig({ type: 'tree', id: 'rel', title: '「往前跳 0x40」搬家後就跳錯地方',
  alt: 'b 指令記的是距離。在探點執行會跳到 F+0x40；假設抄到 slot 執行，會跳到 S+0x40，那裡不是要去的程式',
  width: 390, height: 210, legend: 'F 是探點位址，S 是 slot 位址，0x40 是舉例。下排是假設，kernel 不會把分支指令放進 slot。',
  items: {
    h1: { shape: 'text', x: 8, y: 18, size: 14, anchor: 'start', label: '在探點執行' },
    a: { shape: 'box', x: 90, y: 62, w: 160, h: 48, label: 'b +0x40', sub: '位址 F' },
    at: { shape: 'box', x: 302, y: 62, w: 160, h: 48, label: 'F+0x40', sub: '要去的地方', tone: 'ok' },
    h2: { shape: 'text', x: 8, y: 120, size: 14, anchor: 'start', label: '假設：抄到 slot 執行' },
    b: { shape: 'box', x: 90, y: 166, w: 160, h: 48, label: 'b +0x40', sub: '位址 S', tone: 'warn' },
    bt: { shape: 'box', x: 302, y: 166, w: 160, h: 48, label: 'S+0x40', sub: '不相干的位置', tone: 'red' } },
  edges: { x: { from: 'a', to: 'at' }, y: { from: 'b', to: 'bt' } }, hot: ['bt', 'y'] })
.p('指令一個位元都沒變，目標卻變了。所以同一個函式在這段節錄之前，已經先把分支指令排除。')
.p('不能搬但好模擬的（<code>b</code>、<code>bl</code>、<code>cbz</code>、<code>adr</code>、<code>ret</code>、讀 literal 的 <code>ldr</code>…）用 C 函式<b>直接改暫存器和 pc</b>，不配 slot。兩者都不行就拒絕註冊。<code>ldxr</code>／<code>stxr</code> 之間也不能探：單步的例外會讓 exclusive 失敗，迴圈永遠不結束。')
.conclude('<b>手法：原地只放轉向的指令，原內容搬去別處執行</b>；搬不動的就用軟體模擬。',
  { proof: '探 +0 後讀到 <code>+0=d4200080</code>（<code>brk</code>），保存的 <code>opcode=aa1e03e9</code>，slot 內容是 <code>aa1e03e9 d42000c0</code>。', cite: [DE, '* Instructions which load PC relative literals are not going to work'] })

.section('用兩次例外走完一次命中', {
  goal: '知道 handler 在什麼情境下執行，因此裡面什麼不能做。',
  problem: '一次命中要做三件事：跑使用者的 pre_handler、執行原指令、回到下一條指令。中間不能被中斷或搬到別顆 CPU，否則「目前是哪個探針」的狀態就亂了。' })
.p('第一個 <code>brk</code> 進到這裡：')
.code({ file: AK, fn: 'kprobe_brk_handler(struct pt_regs *regs, unsigned long esr)', from: 'p = get_kprobe((kprobe_opcode_t *) addr);', to: 'return DBG_HOOK_HANDLED;', title: 'kprobe_brk_handler()（節錄）',
  focus: { find: 'p = get_kprobe((kprobe_opcode_t *) addr);', nest: 'if (cur_kprobe) {', pre: 'if (!p->pre_handler || !p->pre_handler(p, regs))', ss: 'setup_singlestep(p, regs, kcb, 0);' } })
.p('<code>setup_singlestep()</code> 不是真的開硬體單步。它只把例外返回位址改成 slot，並<b>遮掉所有中斷類例外</b>（DAIF）：')
.code({ file: AK, fn: 'static void __kprobes setup_singlestep(struct kprobe *p,', from: 'if (p->ainsn.xol_insn) {', to: 'arch_simulate_insn(p, regs);', title: 'setup_singlestep()（節錄）', focus: { m: 'kprobes_save_local_irqflag(kcb, regs);', ip: 'instruction_pointer_set(regs, slot);', sim: 'arch_simulate_insn(p, regs);' } })
.p('slot 裡的原指令執行完，碰到第二個 <code>brk</code>。handler 確認 <code>pc</code> 正是 <code>slot+4</code>，恢復中斷遮罩，把 <code>pc</code> 設回探點的下一條：')
.code({ file: AK, fn: 'kprobe_ss_brk_handler(struct pt_regs *regs, unsigned long esr)', focus: { chk: '((unsigned long)&cur->ainsn.xol_insn[1] == addr)) {', irq: 'kprobes_restore_local_irqflag(kcb, regs);', post: 'post_kprobe_handler(cur, kcb, regs);' } })
.fig({ type: 'flow', id: 'hit', title: '一次命中', nodes: [
    { id: 'a', label: 'brk #0x4', sub: '探點', kind: 'code', col: 1, row: 1 },
    { id: 'b', label: 'pre_handler', sub: '你的程式', kind: 'hook', col: 2, row: 1 },
    { id: 'c', label: '原指令', sub: '在 slot，中斷遮住', kind: 'mem', col: 2, row: 2 },
    { id: 'd', label: 'brk #0x6', sub: 'slot+4', kind: 'code', col: 1, row: 2 },
    { id: 'e', label: '下一條指令', sub: '探點+4', kind: 'ok', col: 1, row: 3 } ],
  edges: [ { from: 'a', to: 'b', kind: 'call', label: '例外 1' }, { from: 'b', to: 'c', kind: 'pass' }, { from: 'c', to: 'd', kind: 'call', label: '例外 2' }, { from: 'd', to: 'e', kind: 'pass', label: 'post_handler 後' } ] })
.p('handler 跑在例外裡，搶佔是關的。文件列的規則：<b>不可睡眠</b>（不拿 mutex、不做 I/O），也<b>避免 printk</b>，改用 <code>trace_printk()</code>，否則可能在被探的程式握著 console 相關的鎖時死結。handler 自己又踩到探針時不再遞迴呼叫，只把 <code>nmissed</code> 加一。', { walk: { href: '../../codeviz/17-tracing-debug/kprobe-hit.html', label: '逐步看：兩次例外各改了什麼' } })
.aside('<p>本章的測試 module 在 <code>pre_handler</code> 裡用了 <code>pr_info()</code>，而且只印第一次，是為了示範。真正的探針照上面的規則寫。</p>', { kind: 'note' })
.conclude('一次 kprobe 命中是<b>兩次例外</b>（模擬的指令是一次）。handler 的限制等同 atomic context。',
  { proof: '<code>pre: pc=kp_target+0x0 x0=13 irqs_disabled=1 preemptible=0</code>、<code>post: pc=kp_target+0x4</code>。GDB 停在兩個 handler，<code>ESR</code> 的 comment 依序是 <code>0x4</code>、<code>0x6</code>。', cite: [DOC, 'Furthermore, probe handlers should avoid calling printk() or pr_*().'] })

.section('換任意指令時把所有 CPU 叫停', {
  goal: '裝上和拿掉斷點時，沒有 CPU 讀到半新半舊的指令。',
  problem: 'ftrace 改的是固定的 NOP 和 bl。kprobe 要換的是任意一條指令，換的當下別的 CPU 可能正要執行它。' })
.p('arm64 的 kprobe 用比 ftrace 更重的做法：')
.code({ file: AK, fn: 'void __kprobes arch_arm_kprobe(struct kprobe *p)', focus: { p: 'aarch64_insn_patch_text(&addr, &insn, 1);' } })
.code({ file: 'arch/arm64/kernel/patching.c', fn: 'static int __kprobes aarch64_insn_patch_text_cb(void *arg)', focus: { m: 'if (atomic_inc_return(&pp->cpu_count) == num_online_cpus()) {', w: 'ret = aarch64_insn_patch_text_nosync(pp->text_addrs[i],', spin: 'cpu_relax();', isb: 'isb();' } })
.p('這個 callback 經 <code>stop_machine</code> 在<b>每一顆 CPU</b> 上同時執行。最後到的那顆動手改，其他人原地等，改完各做一次 <code>isb()</code> 丟掉已預取的指令。所以註冊和移除很貴，而且會打擾整台機器。')
.p('兩顆 CPU 的時間排起來是這樣：')
.fig({ type: 'timeline', id: 'stop', title: '全部停下來，只有一顆動手換指令',
  alt: 'CPU 1 先停下來等 CPU 0。兩顆都停下後一起關中斷，最後到的 CPU 0 換指令，CPU 1 原地等。換好後 CPU 1 做一次 isb，兩顆才一起繼續',
  width: 390, height: 232, legend: '以兩顆 CPU 為例，不按比例。「最後到」是關中斷之後再數一次，和誰最後停下無關，哪一顆都有可能。',
  items: {
    n1: { shape: 'text', x: 150, y: 14, size: 14, label: '都停下了' },
    n2: { shape: 'text', x: 258, y: 14, size: 14, label: '換好了' },
    v1: { shape: 'vline', x: 150, y: 96, h: 140 },
    v2: { shape: 'vline', x: 258, y: 96, h: 140 },
    a0: { shape: 'text', x: 4, y: 52, size: 14, anchor: 'start', label: 'CPU 0' },
    a1: { shape: 'bar', x: 56, y: 52, w: 92, h: 28, label: '原本的工作' },
    a2: { shape: 'bar', x: 152, y: 52, w: 104, h: 28, label: '換指令', tone: 'accent' },
    a3: { shape: 'bar', x: 260, y: 52, w: 50, h: 28, label: '等' },
    a4: { shape: 'bar', x: 314, y: 52, w: 72, h: 28, label: '繼續', tone: 'ok' },
    b0: { shape: 'text', x: 4, y: 100, size: 14, anchor: 'start', label: 'CPU 1' },
    b1: { shape: 'bar', x: 56, y: 100, w: 44, h: 28, label: '工作' },
    b2: { shape: 'bar', x: 104, y: 100, w: 44, h: 28, label: '等' },
    b3: { shape: 'bar', x: 152, y: 100, w: 104, h: 28, label: '原地等', tone: 'warn' },
    b4: { shape: 'bar', x: 260, y: 100, w: 50, h: 28, label: 'isb', tone: 'accent' },
    b5: { shape: 'bar', x: 314, y: 100, w: 72, h: 28, label: '繼續', tone: 'ok' },
    c0: { shape: 'text', x: 4, y: 148, size: 14, anchor: 'start', label: '中斷' },
    c1: { shape: 'bar', x: 152, y: 148, w: 158, h: 28, label: '兩顆都關著' },
    t1: { shape: 'text', x: 4, y: 190, size: 14, anchor: 'start', label: '這次最後到的是 CPU 0，由它動手改。' },
    t2: { shape: 'text', x: 4, y: 214, size: 14, anchor: 'start', label: '換的時候，CPU 1 只在原地等，不會跑到那條指令。', tone: 'ok' } },
  edges: {}, hot: ['a2', 'b3'] })
.p('沒有 CPU 會在換到一半時執行那條指令，代價是每顆 CPU 都要停下手上的工作。')
.aside('<p>移除時 <code>unregister_kprobe()</code> 還要等 RCU 寬限期，確定沒有 CPU 還在 handler 或 slot 裡，才能釋放。module 卸載前必須先 unregister。</p>', { kind: 'deep' })
.conclude('<b>手法：改得了的範圍越廣，同步成本越高</b>。註冊 kprobe 一次叫停全機，別在熱路徑上反覆註冊。',
  { proof: '<code>removed: +0=aa1e03e9 +4=d503201f +8=8b000400</code>：移除後指令與註冊前完全相同。', cite: ['arch/arm64/kernel/patching.c', 'return stop_machine_cpuslocked(aarch64_insn_patch_text_cb, &patch,'] })

.section('只看函式進出時走不發例外的路', {
  goal: '大量函式的進入與返回都能掛 callback，而且不為每次呼叫付例外的代價。',
  problem: '多數需求只是「看參數和回傳值」。用 kprobe 做，入口要兩次例外，返回還要改寫返回位址。掛上幾百個函式時，成本和註冊時間都很可觀。' })
.p('<code>fprobe</code> 直接疊在 ftrace 上：入口就是上一回的 <code>bl</code>，返回用 function graph 的機制攔。沒有 <code>exit_handler</code> 的只掛入口；有的話走這條：')
.code({ file: FP, fn: 'static int fprobe_fgraph_entry(struct ftrace_graph_ent *trace,', near: 536, from: 'ret_ip = ftrace_regs_get_return_address(fregs);', to: 'return used != 0;', skip: [['data_size = fp->entry_data_size;', 'data = NULL;'], ['/* Terminate the list', '*(u64 *)&fgraph_data[used] = 0;']], title: 'fprobe_fgraph_entry()（節錄：呼叫 entry_handler）',
  focus: { h: 'ret = __fprobe_handler(func, ret_ip, fp, fregs, data);', keep: 'if (!ret && fp->exit_handler) {', use: 'return used != 0;' } })
.p('入口和出口之間要傳的資料（例如參數）放在 <code>entry_data_size</code> 宣告的空間，由 kernel 替每次呼叫保留。')
.p('這裡有兩層回傳值，方向相反。先看表：')
.fig({ type: 'table', id: 'rv', title: '兩層回傳值，意思相反', cols: ['誰回傳', '回 0', '回非 0'], rows: [
    { cells: ['fprobe 的 <code>entry_handler</code>（你寫的）', '會呼叫 <code>exit_handler</code>', '取消 <code>exit_handler</code>'] },
    { cells: ['function graph 的 entry callback（<code>fprobe_fgraph_entry</code>）', '不攔這次返回', '攔返回'] } ] })
.p('你只需要管第一列。第二列是上面程式碼最後的 <code>return used != 0;</code>，給 function graph 機制看的。')
.p('<code>entry_handler</code> 取消返回 callback 時不計入 <code>nmissed</code>。', { cite: ['Documentation/trace/fprobe.rst', 'will be cancelled.'] })
.fig({ type: 'table', id: 'vs', title: '怎麼選', cols: ['', 'tracepoint', 'fprobe', 'kprobe'], rows: [
    { cells: ['能放哪裡', '作者挑的點', '可 ftrace 的函式進出', '幾乎任意指令'] },
    { cells: ['命中機制', 'b 到冷區', 'bl 到 ftrace 跳板', '兩次 brk 例外'] },
    { cells: ['裝卸成本', '改分支點', '改函式入口', 'stop_machine'] },
    { cells: ['拿到什麼', '整理好的欄位', '參數、返回值', '全部暫存器'] } ] })
.p('這張表也是選擇順序：<b>能用 tracepoint 就用它</b>，函式層級用 fprobe，只有需要函式中間的狀態才用 kprobe。eBPF 程式掛的也是這幾種點（第二輪 eBPF 章）。')
.aside('<p>不想寫 module 時，tracefs 的 <code>kprobe_events</code> 和 <code>dynamic_events</code>（fprobe 用 <code>f:</code> 開頭的行）可以直接用文字定義探針並抓參數。開機參數 <code>kprobe_event=</code> 能在開機早期就掛上。</p>', { kind: 'deep' })
.conclude('fprobe 用 ftrace 的入口取代例外，<b>函式層級的觀察選它</b>。',
  { proof: '同一個函式上 fprobe 生效時第二條指令是 <code>9515cca3</code>（<code>bl</code>），第一、三條不變；<code>fprobe exit: arg=13 ret=40</code>。', cite: ['Documentation/trace/fprobe.rst', 'instrumentation for multiple functions with single handler. This document'] })

.verify('<p>跑 <code>apps/ch17-kprobe</code>（完整輸出 <code>apps/ch17-kprobe/output-b3.txt</code>）和 <code>verify/run.sh ch17-kprobe-b3</code>：</p>' +
 '<pre>ch17 register off=0 ret=0\nch17 armed: +0=d4200080 +4=d503201f +8=8b000400\nch17 saved opcode=aa1e03e9 slot=yes\nch17 slot: aa1e03e9 d42000c0\nch17 kp_target(13)=40 pre=1 post=1\nch17 removed: +0=aa1e03e9 +4=d503201f +8=8b000400\nch17 register off=4 ret=-22\nch17 fprobe on: +0=aa1e03e9 +4=9515cca3 +8=8b000400\nch17 fprobe exit: arg=13 ret=40</pre>' +
 '<pre>ch17 brk1 probed_insn=d4200080\nch17 brk1 pc:0xffff8000800f2870 &lt;kernel_clone&gt;\nch17 brk1 esr_comment=0x4 x0_is_args=1 daif=0x0\nch17 brk2 esr_comment=0x6 slot+0=aa1e03e9 slot+4=d42000c0 daif=0x3c0\nch17 brk2 pc_is_slot_plus4=1</pre>' +
 '<p>第二次例外時 <code>daif=0x3c0</code>，四類例外都遮住。第一次例外來自一般的 <code>kernel_clone</code>，<code>daif=0</code>。</p>')
.next('前三種工具回答「程式做了什麼」。記憶體寫壞是另一類問題：出事的地方和犯錯的地方相隔很遠。下一回看 KASAN 和 KFENCE 怎麼在犯錯的當下抓住它。')
.emit();
