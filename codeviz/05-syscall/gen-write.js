'use strict';
const path = require('path');
const fs = require('fs');
const { trace, VARIANT } = require('./project');
const E = 'arch/arm64/kernel/entry.S', C = 'arch/arm64/kernel/entry-common.c', S = 'arch/arm64/kernel/syscall.c', RW = 'fs/read_write.c';
const T = trace({ kind: 'detail', title: '一次 write()：從 svc 到 eret',
  gist: 'CPU 只換權限和位置；kernel 把使用者的暫存器存到自己的 stack，做完事再原樣放回去。',
  variant: VARIANT,
  scale: 'write(1, buf, 6)。pt_regs 的位置用離它開頭的 byte 數表示。假設寫入成功、沒有待辦工作。',
  model: 'Arm ARM 的 exception entry／ERET 行為（ELR_EL1、SPSR_EL1、ESR_EL1、換用 SP_EL1）；數值對照 B1 上的 GDB 量測 verify/ch05-entry-b1、ch05-dispatch-b1',
  notes: ['不走 seccomp、ptrace、signal、reschedule。', 'B1 在這台機器上 VBAR_EL1 指向 vectors，不走 KPTI trampoline。', 'kernel 位址不固定寫出；fd 背後的檔案實作不展開。'],
  up: { href: 'overview.html', label: '回完整路徑' } });

const lines = f => fs.readFileSync('/Volumes/LinuxSrc/linux/' + f, 'utf8').split('\n');
const find = (f, text, from = 1) => {
  const L = lines(f);
  for (let i = from - 1; i < L.length; i++) if (L[i].includes(text)) return i + 1;
  throw new Error('no line: ' + f + ' ' + text);
};
const FN = {};
const fn = (key, file, name, startText, endText) => {
  const start = find(file, startText);
  const end = endText && find(file, endText, start);
  FN[key] = { file, start };
  T.fn(key, { file, name, start, ...(end ? { end } : {}) });
};
fn('vectors', E, 'vectors', 'SYM_CODE_START(vectors)', 'SYM_CODE_END(vectors)');
fn('ventry', E, 'kernel_ventry 巨集', '.macro kernel_ventry,', 'el\\el\\ht\\()_\\regsize\\()_\\label');
fn('kentry', E, 'kernel_entry 巨集', '.macro\tkernel_entry, el', 'alternative_if_not ARM64_HAS_GIC_PRIO_MASKING');
fn('eh', E, 'entry_handler 巨集', '.macro entry_handler el:req', 'SYM_CODE_END(el\\el');
fn('kexit', E, 'kernel_exit 巨集', '.macro\tkernel_exit, el', '\teret');
fn('rtu', E, 'ret_to_user', 'SYM_CODE_START_LOCAL(ret_to_user)', 'SYM_CODE_END(ret_to_user)');
fn('sync', C, 'el0t_64_sync_handler()', 'asmlinkage void noinstr el0t_64_sync_handler(');
fn('svc', C, 'el0_svc()', 'static void noinstr el0_svc(struct pt_regs *regs)');
fn('exitc', C, 'arm64_syscall_exit_to_user_mode()', 'static __always_inline void arm64_syscall_exit_to_user_mode(');
fn('common', S, 'el0_svc_common()', 'static void el0_svc_common(');
fn('invoke', S, 'invoke_syscall()', 'static void invoke_syscall(');
fn('write', RW, 'sys_write()', 'SYSCALL_DEFINE3(write,');
fn('ksys', RW, 'ksys_write()', 'ssize_t ksys_write(unsigned int fd');
const anchors = {};
const A = (key, f, text) => { const n = find(FN[f].file, text, FN[f].start); anchors[key] = [f, n, lines(FN[f].file)[n - 1].trim()]; };
A('slot', 'vectors', 'kernel_ventry\t0, t, 64, sync');
A('sub', 'ventry', 'sub\tsp, sp, #PT_REGS_SIZE');
A('ovf', 'ventry', 'tbnz\tx0, #THREAD_SHIFT, 0f');
A('stp', 'kentry', 'stp\tx0, x1, [sp, #16 * 0]');
A('clear', 'kentry', 'clear_gp_regs');
A('swap', 'kentry', 'msr\tsp_el0, tsk');
A('elr', 'kentry', 'mrs\tx22, elr_el1');
A('sppc', 'kentry', 'stp\tlr, x21, [sp, #S_LR]');
A('pc', 'kentry', 'stp\tx22, x23, [sp, #S_PC]');
A('nosys', 'kentry', 'str\tw21, [sp, #S_SYSCALLNO]');
A('arg', 'eh', 'mov\tx0, sp');
A('esr', 'sync', 'unsigned long esr = read_sysreg(esr_el1);');
A('tosvc', 'sync', 'el0_svc(regs);');
A('enter', 'svc', 'arm64_syscall_enter_from_user_mode(regs);');
A('daif', 'svc', 'local_daif_restore(DAIF_PROCCTX);');
A('orig', 'common', 'regs->orig_x0 = regs->regs[0];');
A('work', 'common', 'if (has_syscall_work(flags)) {');
A('idx', 'invoke', 'syscall_fn = syscall_table[array_index_nospec(scno, sc_nr)];');
A('wr', 'write', 'return ksys_write(fd, buf, count);');
A('vfs', 'ksys', 'ret = vfs_write(fd_file(f), buf, count, ppos);');
A('retv', 'invoke', 'syscall_set_return_value(current, regs, 0, ret);');
A('irqoff', 'exitc', 'local_irq_disable();');
A('mask', 'exitc', 'local_daif_mask();');
A('rtu', 'rtu', 'kernel_exit 0');
A('usp', 'kexit', 'msr\tsp_el0, x23');
A('setret', 'kexit', 'msr\telr_el1, x21');
A('ldp', 'kexit', 'ldp\tx0, x1, [sp, #16 * 0]');
A('pop', 'kexit', 'add\tsp, sp, #PT_REGS_SIZE\t\t// restore sp');
A('eret', 'kexit', 'eret');
T.anchors(anchors);

T.panel({ id: 'map', type: 'diagram', title: '誰在做事', layout: require('./layout') });
T.panel({ id: 'mem', type: 'ds', title: 'kernel stack 頂端的 pt_regs（共 336 bytes）' });
T.panel({ id: 'cpu', type: 'kv', title: 'CPU 暫存器', wide: true });

/* ---- port ---- */
const SIZE = 336, ELR = '0x4155a4';
const cpu = { EL: 'EL0', DAIF: '中斷開著', SP: 'user sp', SP_EL0: 'user sp', ELR_EL1: '舊值', SPSR_EL1: '舊值', ESR_EL1: '舊值',
  x0: '1', x1: 'buf', x2: '6', x8: '64', PC: 'svc 指令' };
const regs = { r0: null, r1: null, r2: null, r8: null, sp: null, pc: null, pstate: null, orig: null, nr: null };
let sp = SIZE, onStack = false;
// 列不標大小、字儘量短：表格加上右邊的 SP 標籤（同下方面板的 SP）要在 390px 內放得下，不然自動捲動會切掉欄位名稱。
const cell = (id, at, label, v) => ({ id, at, label, val: v === null ? '舊值' : String(v), cls: v === null || sp === SIZE ? 'ff' : 'good' });
const snap = (hl = {}) => ({
  map: { active: hl.act || [], focus: hl.focus || [], values: {
    user: cpu.EL === 'EL0' ? '執行中' : '停住', cpu: cpu.EL, vec: hl.vec || '—', entry: hl.entry || '—',
    stack: regs.r0 === null ? 'pt_regs 未寫' : sp === SIZE ? 'pt_regs 已作廢' : 'pt_regs 有效', table: hl.table || '—', c: hl.c || '—', fn: hl.fn || '—', ubuf: '6 bytes' } },
  mem: { items: [ { id: 's', shape: 'memory', label: '位移（byte）',
    rows: [ cell('r0', 0, 'regs[0]（x0）', regs.r0), cell('r1', 8, 'regs[1]（x1）', regs.r1), cell('r2', 16, 'regs[2]（x2）', regs.r2),
      { id: 'mid', at: 24, label: 'regs[3..7]', val: '', cls: 'home' }, cell('r8', 64, 'regs[8]（x8）', regs.r8),
      { id: 'mid2', at: 72, label: 'regs[9..30]', val: '', cls: 'home' }, cell('sp', 248, 'sp', regs.sp), cell('pc', 256, 'pc', regs.pc),
      cell('pstate', 264, 'pstate', regs.pstate), cell('orig', 272, 'orig_x0', regs.orig), cell('nr', 280, 'syscallno', regs.nr),
      { id: 'rest', at: 284, label: '其他欄位', val: '', cls: 'home' },
      { id: 'top', at: 336, label: 'stack 頂端', val: '', cls: 'ff' } ],
    ptrs: onStack ? { SP: sp } : {} } ], focus: (hl.cells || []).map(c => 's/' + c) },
  cpu: { ...cpu },
});
const st = (a, text, o, hl) => T.step(a, text, { exec: 'run', ...o, P: snap(hl) });

T.phase('① 硬體：svc');
T.step('slot', '<code>write(1, buf, 6)</code> 的系統呼叫號碼 64 放在 <code>x8</code>，參數在 <code>x0</code>–<code>x2</code>。執行 <code>svc #0</code>：CPU 把下一條指令位址存進 <code>ELR_EL1</code>、PSTATE 存進 <code>SPSR_EL1</code>、原因存進 <code>ESR_EL1</code>，升到 EL1，遮住中斷，換用 <code>SP_EL1</code>。',
  { exec: 'model', short: 'svc', simple: '使用者程式發出請求，CPU 記下回程資訊並升高權限。', deep: '硬體沒有存任何通用暫存器。量到 <code>ELR_EL1=0x4155a4</code>、<code>SPSR_EL1=0x20000000</code>、<code>ESR_EL1=0x56000000</code>（EC=0x15）。',
    P: (Object.assign(cpu, { EL: 'EL1', DAIF: '遮住', SP: 'SP_EL1＝stack 頂端', ELR_EL1: ELR, SPSR_EL1: '0x20000000', ESR_EL1: '0x56000000', PC: 'VBAR_EL1+0x400' }), onStack = true,
      snap({ act: ['svc'], focus: ['cpu'], cells: ['top'] })) });

T.phase('② 進入：存暫存器');
sp -= SIZE; cpu.SP = 'pt_regs 開頭';
st('sub', 'PC 在 <code>vectors+0x400</code> 這一格（EL0、64-bit、同步例外）。第一件事是 <code>sp -= 336</code>，預留一份 <code>pt_regs</code>。',
  { short: '留空間', simple: '先在 kernel 自己的 stack 上挖一塊空間。' }, { act: ['jump'], focus: ['vec'], vec: '0x400 那一格' });
st('ovf', '<code>tbnz</code> 檢查 <code>sp</code> 的 bit 14。合法的 stack 上它是 0，所以往下跳到 <code>el0t_64_sync</code>。',
  { short: '查溢位', simple: '確認空間沒有超出 stack。', ask: '為什麼檢查一個 bit 就能知道 stack 有沒有溢位？', answer: 'stack 大小 16 KiB、對齊 32 KiB。範圍內位址的 bit 14 是 0，往下掉出去就變 1。',
    cite: ['arch/arm64/include/asm/memory.h', '#define THREAD_ALIGN'] }, { focus: ['vec'], vec: '0x400 那一格' });
cpu.PC = 'el0t_64_sync（組語）';
Object.assign(regs, { r0: cpu.x0, r1: cpu.x1, r2: cpu.x2, r8: cpu.x8 });
st('stp', '<code>kernel_entry 0</code> 用一串 <code>stp</code> 把 <code>x0</code>–<code>x29</code> 寫進 <code>pt_regs</code>。',
  { short: '存 GPR', simple: '把使用者的暫存器抄下來。' }, { act: ['br', 'save'], focus: ['stack'], entry: 'kernel_entry', cells: ['r0', 'r1', 'r2', 'r8'] });
cpu.x0 = cpu.x1 = cpu.x2 = cpu.x8 = '0（已清）';
st('clear', '存完之後 <code>clear_gp_regs</code> 把 <code>x0</code>–<code>x29</code> 清成 0。之後要參數只能從 <code>pt_regs</code> 讀。',
  { short: '清 GPR', simple: '抄完就把暫存器清乾淨。' }, { focus: ['entry'], entry: '清暫存器' });
cpu.SP_EL0 = 'current（task_struct）';
st('swap', 'EL1 用不到 <code>SP_EL0</code>：先把 user sp 讀到 <code>x21</code>，再把 <code>current</code> 寫進 <code>SP_EL0</code>。',
  { short: '裝 current', simple: '借一個閒置的暫存器記住目前是哪個任務。', deep: '量到進入 C 之後 <code>SP_EL0</code> 就是目前任務的 <code>task_struct</code>。' }, { focus: ['entry'], entry: '裝 current' });
regs.sp = 'user sp';
st('sppc', '<code>x21</code>（user sp）和 <code>lr</code> 寫進 <code>pt_regs</code>。', { short: '存 sp', simple: '使用者的 stack 位置也抄下來。' }, { act: ['save'], focus: ['stack'], entry: '存 sp', cells: ['sp'] });
Object.assign(regs, { pc: ELR, pstate: '0x20000000' });
st('pc', '<code>ELR_EL1</code> 和 <code>SPSR_EL1</code> 寫進 <code>regs->pc</code>、<code>regs->pstate</code>。系統暫存器只有一份，之後再來一個例外就會蓋掉。',
  { short: '存 pc', simple: '回程資訊也要搬到 stack 上。' }, { act: ['save'], focus: ['stack'], entry: '存 ELR/SPSR', cells: ['pc', 'pstate'] });
regs.nr = -1;
st('nosys', '<code>syscallno</code> 先填 <code>NO_SYSCALL</code>（-1）。是系統呼叫的話，後面才改。', { short: '預設 -1', simple: '先假設這不是系統呼叫。' }, { act: ['save'], focus: ['stack'], entry: '填 -1', cells: ['nr'] });
cpu.x0 = 'regs（= sp）';
cpu.PC = 'kernel 的 C 程式';
st('arg', '<code>x0 = sp</code>，呼叫 <code>el0t_64_sync_handler(regs)</code>。組語到此為止。', { short: '進 C', simple: '把存好的那塊交給 C 程式。' }, { act: ['toc'], focus: ['c'], c: 'regs' });

T.phase('③ C：分派與執行');
cpu.x0 = cpu.x1 = cpu.x2 = cpu.x8 = 'C 程式使用中';
st('esr', '讀 <code>ESR_EL1</code>，取 EC 欄位。', { short: '讀原因', simple: '看是什麼原因進來的。' }, { focus: ['c'], c: 'EC=0x15' });
st('tosvc', 'EC 是 <code>0x15</code>（64-bit SVC）：進 <code>el0_svc()</code>。缺頁會走同一個入口、不同的 case。', { short: 'SVC', simple: '是系統呼叫，走系統呼叫那條路。' }, { focus: ['c'], c: 'el0_svc' });
st('enter', '<code>enter_from_user_mode</code> 先告訴 lockdep、context tracking 和 tracing：現在在 kernel 了。', { short: '記帳', simple: '先讓 kernel 內部的記錄知道狀態改了。', deep: '這三項看設定：lockdep 和中斷追蹤要開 <code>CONFIG_PROVE_LOCKING</code> 這類除錯設定（<code>B2</code> 有）；RCU 那項要 <code>CONFIG_CONTEXT_TRACKING_USER</code>，而且通常要在開機時啟用 <code>nohz_full</code>。<code>B1</code> 都沒開，這裡是空的，但順序規則不變。' }, { focus: ['c'], c: '記帳' });
cpu.DAIF = '中斷開著';
st('daif', '記帳完成才打開中斷。從這裡起這段可以被中斷、被 preempt。', { short: '開中斷', simple: '狀態記好了，重新允許中斷。' }, { focus: ['cpu'], c: '可被打斷' });
regs.orig = regs.r0; regs.nr = Number(regs.r8);
st('orig', '<code>orig_x0 = regs[0]</code>、<code>syscallno = regs[8]</code>。<code>regs[0]</code> 等一下要放回傳值，第一個參數得另存一份給 restart 用。',
  { short: 'orig_x0', simple: '回傳值會蓋掉第一個參數，所以先備份。' }, { focus: ['stack'], c: 'nr=64', cells: ['orig', 'nr'] });
st('work', '看 thread flags 有沒有 <code>_TIF_SYSCALL_WORK</code>（seccomp、ptrace、audit、tracepoint）。本例沒有，直接分派。', { short: '查旗標', simple: '沒有人要旁聽這次請求。' }, { focus: ['c'], c: 'flags 乾淨' });
st('idx', '64 小於表的大小，用 <code>array_index_nospec()</code> 夾住索引後取出函式指標，呼叫它。',
  { short: '查表', simple: '用號碼查出要執行的函式。', deep: 'B1 上表有 473 項，<code>sys_call_table[64]</code> 是 <code>__arm64_sys_write</code>。', ask: '已經有 <code>scno &lt; sc_nr</code> 的 <code>if</code>，為什麼還要 <code>array_index_nospec</code>？', answer: 'CPU 可能在比較完成前就推測執行，用超界的號碼去讀表。它用資料相依把推測中的索引也壓回範圍內。' },
  { act: ['look', 'call'], focus: ['table'], table: '[64]', c: 'nr=64', fn: '進入' });
st('wr', 'wrapper 從 <code>pt_regs</code> 取參數：<code>fd</code> 讀 <code>orig_x0</code>，<code>buf</code> 和 <code>count</code> 讀 <code>regs[1]</code>、<code>regs[2]</code>。',
  { short: '取參數', simple: '參數從剛才抄下的那份讀。', cite: ['arch/arm64/include/asm/syscall_wrapper.h', 'define SC_ARM64_REGS_TO_ARGS', 49] }, { focus: ['fn', 'stack'], fn: 'fd=1 count=6', cells: ['orig', 'r1', 'r2'] });
T.step('vfs', '<code>ksys_write()</code> 找到 fd 1 的 <code>struct file</code>，交給 <code>vfs_write()</code>。真正讀 <code>buf</code> 的是檔案的實作，用 <code>copy_from_user()</code> 這一族。',
  { exec: 'narr', short: '寫出', simple: '找到目標檔案，把使用者的資料讀進來寫出去。', P: snap({ act: ['rd'], focus: ['fn', 'ubuf'], fn: 'vfs_write' }) });
regs.r0 = '6';
st('retv', '回傳值 6 寫進 <code>regs->regs[0]</code>。不是寫 CPU 的 <code>x0</code>。', { short: '回傳值', simple: '結果寫回抄下的那份暫存器裡。' }, { focus: ['stack'], c: 'ret=6', cells: ['r0'] });

T.phase('④ 返回');
cpu.DAIF = '遮住';
st('irqoff', '回使用者空間前先關中斷，接著檢查 thread flags。有 signal 或 reschedule 就在這裡處理，再重查一次。本例沒有。', { short: '查待辦', simple: '走之前看有沒有待辦事項。' }, { focus: ['c'], c: '無待辦' });
st('mask', '遮住全部例外，做最後的狀態切換。這段做完後，不能再呼叫一般 kernel 程式，也不能再觸發例外。', { short: '全遮', simple: '最後一段不准任何打擾。' }, { focus: ['cpu'], c: '返回組語' });
cpu.PC = 'ret_to_user（組語）';
cpu.x0 = cpu.x1 = cpu.x2 = cpu.x8 = 'C 留下的值';
st('rtu', 'C 函式返回到組語的 <code>ret_to_user</code>，執行 <code>kernel_exit 0</code>。', { short: 'ret_to_user', simple: '回到組語，開始還原。' }, { focus: ['entry'], entry: 'kernel_exit' });
cpu.SP_EL0 = 'user sp';
st('usp', '<code>SP_EL0</code> 改回 <code>regs->sp</code>。從這一刻起不能再用 <code>current</code>。', { short: '還 sp', simple: '把使用者的 stack 位置裝回去。' }, { act: ['load'], focus: ['stack'], entry: '還原', cells: ['sp'] });
st('setret', '<code>regs->pc</code>、<code>regs->pstate</code> 寫回 <code>ELR_EL1</code>、<code>SPSR_EL1</code>。signal 之類要改返回點，改的就是 <code>pt_regs</code>。', { short: '裝回程', simple: '回程資訊放回硬體看得到的地方。' }, { act: ['load'], focus: ['stack'], entry: '還原', cells: ['pc', 'pstate'] });
cpu.x0 = regs.r0; cpu.x1 = regs.r1; cpu.x2 = regs.r2; cpu.x8 = regs.r8;
st('ldp', '<code>ldp</code> 把暫存器載回 CPU。<code>x0</code> 拿到的是剛才寫的 6。', { short: '還 GPR', simple: '暫存器原樣放回，只有結果那格不同。' }, { act: ['load'], focus: ['stack'], entry: '還原', cells: ['r0', 'r1', 'r2', 'r8'] });
sp += SIZE; cpu.SP = 'SP_EL1＝stack 頂端';
st('pop', '<code>sp += 336</code>。<code>pt_regs</code> 的內容還在記憶體裡，但已經不算數。', { short: '收空間', simple: '把挖的空間收回。' }, { focus: ['stack'], entry: '收 stack', cells: ['top'] });
Object.assign(cpu, { EL: 'EL0', DAIF: '中斷開著', SP: 'user sp', PC: ELR }); onStack = false;
T.step('eret', '<code>eret</code>：PC 取 <code>ELR_EL1</code>，PSTATE 取 <code>SPSR_EL1</code>。回到 EL0，接著執行 <code>svc</code> 的下一條指令。',
  { exec: 'model', short: 'eret', simple: '降回原權限，從停下的地方繼續。', deep: '量到 <code>eret</code> 之後 <code>pc=0x4155a4</code>、<code>PSTATE=0x20000000</code>，和進入時一樣。<code>SSBS</code>（bit 12）在某些執行中會是 1，這裡不計。', P: snap({ act: ['eret'], focus: ['user'] }) });
T.emit(path.join(__dirname, 'write.html'));
