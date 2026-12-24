'use strict';
const path = require('path');
const fs = require('fs');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一次系統呼叫的全程',
  gist: '升權限、存暫存器、查表執行、原樣放回、降權限。',
  variant: VARIANT, scale: '敘述用', up: { href: 'intro.html', label: '回入門' }, notes: ['只走成功的路徑。', '不含 compat（32-bit）系統呼叫。'] });
const E = 'arch/arm64/kernel/entry.S', C = 'arch/arm64/kernel/entry-common.c', S = 'arch/arm64/kernel/syscall.c';
const L = f => fs.readFileSync('/Volumes/LinuxSrc/linux/' + f, 'utf8').split('\n');
const find = (f, t, from = 1) => { const l = L(f); for (let i = from - 1; i < l.length; i++) if (l[i].includes(t)) return i + 1; throw new Error('no line ' + t); };
const anchors = {};
const add = (key, file, name, startText, endText, text) => {
  const start = find(file, startText), end = endText && find(file, endText, start);
  T.fn(key, { file, name, start, ...(end ? { end } : {}) });
  const n = find(file, text, start);
  anchors[key] = [key, n, L(file)[n - 1].trim()];
};
add('vec', E, 'vectors', 'SYM_CODE_START(vectors)', 'SYM_CODE_END(vectors)', 'kernel_ventry\t0, t, 64, sync');
add('save', E, 'kernel_entry 巨集', '.macro\tkernel_entry, el', 'alternative_if_not ARM64_HAS_GIC_PRIO_MASKING', 'stp\tx0, x1, [sp, #16 * 0]');
add('sync', C, 'el0t_64_sync_handler()', 'asmlinkage void noinstr el0t_64_sync_handler(', null, 'el0_svc(regs);');
add('invoke', S, 'invoke_syscall()', 'static void invoke_syscall(', null, 'syscall_fn = syscall_table[array_index_nospec');
add('ret', S, 'invoke_syscall()（回傳）', 'static void invoke_syscall(', null, 'syscall_set_return_value(current, regs, 0, ret);');
add('work', C, 'arm64_syscall_exit_to_user_mode()', 'static __always_inline void arm64_syscall_exit_to_user_mode(', null, 'syscall_exit_to_user_mode_prepare(regs);');
add('eret', E, 'kernel_exit 巨集', '.macro\tkernel_exit, el', '\teret', 'eret');
T.anchors(anchors);
T.panel({ id: 'map', type: 'diagram', title: '誰在做事', layout: require('./layout') });
const s = (a, short, label, simple, text, map) => T.step(a, text, { exec: 'narr', short, simple, P: { map },
  ...(label ? { drill: { page: 'write.html', short: label, label: '逐步看暫存器與 stack' } } : {}) });
T.phase('① 進入');
s('vec', 'svc', 'svc', '使用者程式發出請求，CPU 記下回程資訊並升高權限。', '<code>svc #0</code> 讓 CPU 升到 EL1，跳到 <code>VBAR_EL1</code> 向量表的同步例外那一格。', { active: ['svc', 'jump'], focus: ['cpu', 'vec'] });
s('save', '存暫存器', '存 GPR', '把使用者的暫存器抄下來。', '<code>kernel_entry</code> 把暫存器和回程資訊存成 <code>pt_regs</code>，放在目前任務的 kernel stack 頂端。', { active: ['save'], focus: ['stack'] });
T.phase('② 執行');
s('sync', '分派', 'SVC', '是系統呼叫，走系統呼叫那條路。', 'C 程式讀 <code>ESR_EL1</code> 決定是哪一種例外。', { active: ['toc'], focus: ['c'] });
s('invoke', '查表', '查表', '用號碼查出要執行的函式。', '用 <code>x8</code> 的號碼查 <code>sys_call_table</code>，呼叫對應函式。', { active: ['look', 'call'], focus: ['table', 'fn'] });
s('ret', '回傳值', '回傳值', '結果寫回抄下的那份暫存器裡。', '回傳值寫進 <code>regs->regs[0]</code>。', { focus: ['stack'] });
T.phase('③ 返回');
s('work', '查待辦', '查待辦', '走之前看有沒有待辦事項。', '回 user 前處理 signal、reschedule 等待辦。', { focus: ['c'] });
s('eret', 'eret', 'eret', '降回原權限，從停下的地方繼續。', '還原暫存器後 <code>eret</code> 回 EL0。', { active: ['eret'], focus: ['user'] });
T.emit(path.join(__dirname, 'overview.html'));
