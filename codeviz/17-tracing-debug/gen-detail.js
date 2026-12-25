'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: '一次 kprobe 命中：兩次例外',
  gist: '把一條指令換成斷點，原指令搬到旁邊執行，再用第二個斷點回來。',
  lanes: ['註冊', '被探的 CPU', '第一次例外', '第二次例外'], variant: VARIANT,
  scale: '探點是一個小函式的第 1 條指令 mov x9, x30。第 2 條是 ftrace 的 NOP，kprobe 掛不上去（-EINVAL）。位址寫成 F、S 代號。',
  model: 'Arm ARM 的行為：brk 產生同步例外，ELR 指向 brk 本身；例外返回時由 ELR、SPSR 恢復 pc 與 DAIF。',
  notes: ['只畫使用 slot 的指令（INSN_GOOD）；需要模擬的跳躍類指令不在此頁。', '不含重入、fault handler、kretprobe、多個探針同址、jump optimization（arm64 沒有）。', '實測值見 apps/ch17-kprobe 與 verify/ch17-kprobe-b3。'],
  up: { href: 'overview.html', label: '回總覽' } });
const K = 'arch/arm64/kernel/probes/kprobes.c', D = 'arch/arm64/kernel/debug-monitors.c', E = 'arch/arm64/kernel/entry-common.c';
T.fn('prep', { file: K, name: 'arch_prepare_ss_slot()', start: 59 });
T.fn('arm', { file: K, name: 'arch_arm_kprobe()', start: 148 });
T.fn('exc', { file: E, name: 'el1_brk64()', start: 480 });
T.fn('disp', { file: D, name: 'call_el1_break_hook()', start: 207 });
T.fn('brk', { file: K, name: 'kprobe_brk_handler()', start: 354 });
T.fn('ss', { file: K, name: 'setup_singlestep()', start: 224 });
T.fn('save', { file: K, name: 'kprobes_save_local_irqflag()', start: 210 });
T.fn('brk2', { file: K, name: 'kprobe_ss_brk_handler()', start: 398 });
T.fn('post', { file: K, name: 'post_kprobe_handler()', start: 282 });
T.fn('sync', { file: E, name: 'el1h_64_sync_handler()', start: 501 });
T.anchors({
  take: ['sync', 539, 'case ESR_ELx_EC_BRK64:'],
  exit: ['exc', 488, 'arm64_exit_el1_dbg(regs, state);'],
  copy: ['prep', 82, 'aarch64_insn_patch_text_nosync(addr, le32_to_cpu(p->opcode));'],
  copy2: ['prep', 83, 'aarch64_insn_patch_text_nosync(addr + 1, BRK64_OPCODE_KPROBES_SS);'],
  armw: ['arm', 153, 'aarch64_insn_patch_text(&addr, &insn, 1);'],
  entry: ['exc', 486, 'do_el1_brk64(esr, regs);'],
  disp: ['disp', 233, 'if (esr_brk_comment(esr) == KPROBES_BRK_IMM)'],
  find: ['brk', 363, 'p = get_kprobe((kprobe_opcode_t *) addr);'],
  setcur: ['brk', 378, 'set_current_kprobe(p);'],
  pre: ['brk', 388, 'if (!p->pre_handler || !p->pre_handler(p, regs))'],
  mask: ['save', 214, 'regs->pstate |= DAIF_MASK;'],
  setpc: ['ss', 244, 'instruction_pointer_set(regs, slot);'],
  chk: ['brk2', 405, '((unsigned long)&cur->ainsn.xol_insn[1] == addr)) {'],
  rest: ['brk2', 406, 'kprobes_restore_local_irqflag(kcb, regs);'],
  back: ['post', 286, 'instruction_pointer_set(regs, cur->ainsn.xol_restore);'],
  posth: ['post', 297, 'cur->post_handler(cur, regs, 0);'],
  done: ['post', 299, 'reset_current_kprobe();'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰改了什麼', layout: require('./layout') });
T.panel({ id: 'mem', type: 'grid', title: '兩處記憶體的內容' });
T.panel({ id: 'st', type: 'kv', title: '暫存器與探針狀態' });

// ---- 移植：記憶體、例外框、per-CPU 狀態 ----
const BRK = 'brk #0x4', SSBRK = 'brk #0x6', ORIG = 'mov x9,x30';
const text = { 'F+0': ORIG, 'F+4': 'nop', 'F+8': 'add ...' };
const slot = ['—', '—'];
const cpu = { pc: 'F+0', daif: '開' };
const regs = { pc: '—', daif: '—' };
const kcb = { cur: 'NULL', status: '—', saved: '—' };
const p = { addr: 'F+0', opcode: ORIG, xol_restore: 'F+4' };
const user = { v: '—' }, exc = { v: '—' };
const off = a => ({ 'F+0': 0, 'F+4': 1, 'F+8': 2 })[a];
const snap = (hl = {}) => ({
  map: { active: hl.active || [], focus: hl.focus || [], values: {
    'text.i0': text['F+0'], 'text.i1': text['F+4'], 'slot.s0': slot[0], 'slot.s1': slot[1],
    'cpu.pc': cpu.pc, 'cpu.daif': cpu.daif, 'cpu.fpc': regs.pc, 'cpu.fdaif': regs.daif, 'kcb.cur': kcb.cur, 'kcb.st': kcb.status, 'kcb.saved': kcb.saved, exc: exc.v, user: user.v } },
  mem: { cols: ['+0', '+4', '+8'], rows: [
    { h: 'F（函式）', c: ['F+0', 'F+4', 'F+8'].map(a => [text[a], a === cpu.pc ? 'moved' : (text[a] === BRK ? 'need' : 'home')]) },
    { h: 'S（slot）', c: [[slot[0], cpu.pc === 'S+0' ? 'moved' : 'home'], [slot[1], cpu.pc === 'S+4' ? 'moved' : 'home'], null] } ] },
  st: { 'CPU pc': cpu.pc, 'CPU DAIF（中斷遮罩）': cpu.daif, '例外框 pc': regs.pc, '例外框 DAIF': regs.daif,
    'current_kprobe': kcb.cur, 'kprobe_status': kcb.status, 'saved_irqflag': kcb.saved, 'p->opcode': p.opcode, 'p->ainsn.xol_restore': p.xol_restore },
});
const st = (a, lane, short, simple, textHtml, hl, o = {}) => T.step(a, textHtml, { lane, short, simple, exec: 'run', ...o, P: snap(hl) });
const take = () => { regs.pc = cpu.pc; regs.daif = cpu.daif; cpu.daif = '全遮'; };
const eret = () => { cpu.pc = regs.pc; cpu.daif = regs.daif; regs.pc = '—'; regs.daif = '—'; };

T.phase('① 註冊');
slot[0] = p.opcode;
st('copy', 0, '搬原指令', '先把原本那條指令抄到旁邊。', '<code>arch_prepare_ss_slot()</code> 把 <code>p-&gt;opcode</code> 寫進 slot 的 +0。slot 在另一頁可執行記憶體。', { active: ['fill'], focus: ['slot.s0'] });
slot[1] = SSBRK;
st('copy2', 0, '接第二個斷點', '抄好的指令後面放一個回程用的斷點。', 'slot 的 +4 寫 <code>brk #0x6</code>。執行完原指令一定會撞到它。', { active: ['fill'], focus: ['slot.s1'] });
text['F+0'] = BRK;
st('armw', 0, '裝斷點', '最後才把原地的指令換成斷點。', '<code>arch_arm_kprobe()</code> 把 <code>F+0</code> 換成 <code>brk #0x4</code>。slot 必須先準備好，因為換上去的瞬間就可能有 CPU 撞到。', { active: ['patch'], focus: ['text.i0'] }, { cite: [K, '*before* the kprobe BRK is written'] });

T.phase('② 第一次例外');
cpu.pc = 'F+0';
st('take', 1, '撞到斷點', '某顆處理器跑到那個位置。', 'CPU 執行到 <code>F+0</code>，取到的是 <code>brk #0x4</code>，不是原指令。', { active: ['fetch'], focus: ['cpu.pc', 'text.i0'] }, { exec: 'model' });
take(); exc.v = 'EC=BRK64';
st('entry', 2, '進例外', '處理器停下來，把現場存起來再進 kernel 的處理程式。', '硬體把 pc、PSTATE 存起來，遮掉中斷。<code>el1_brk64()</code> 呼叫 <code>do_el1_brk64()</code>。例外框的 pc 指向 <code>brk</code> 本身。', { active: ['trap'], focus: ['exc', 'cpu.fpc', 'cpu.fdaif'] }, { exec: 'model' });
exc.v = '編號 0x4 → kprobe';
st('disp', 2, '依編號分派', '斷點指令帶一個編號，處理程式靠它知道是誰放的。', '<code>esr_brk_comment(esr)</code> 取出 <code>brk</code> 的立即數：0x4 交給 <code>kprobe_brk_handler()</code>。BUG、KASAN、kgdb 用別的編號。', { focus: ['exc'] });
st('find', 2, '查探針', '用出事的位址查出是哪一根探針。', '<code>get_kprobe(F+0)</code> 在 hash 表裡找到 <code>p</code>。', { focus: ['exc', 'text.i0'] });
kcb.cur = 'p'; kcb.status = 'HIT_ACTIVE';
st('setcur', 2, '記下目前探針', '在這顆處理器上記下「正在處理哪一根」。', '寫 per-CPU 的 <code>current_kprobe</code>，狀態 <code>KPROBE_HIT_ACTIVE</code>。此時若又撞到另一根探針，走重入路徑。', { active: ['state'], focus: ['kcb.cur', 'kcb.st'] });
user.v = 'pre_handler(regs)';
st('pre', 2, '跑你的程式', '這時呼叫使用者掛的函式，它看得到當時的暫存器。', '<code>p-&gt;pre_handler(p, regs)</code>。回傳 0 表示照常執行原指令。跑在例外裡，不可睡眠。', { active: ['call'], focus: ['user'] },
  { ask: '這時 regs 裡的 pc 是哪個位址？', answer: '<code>F+0</code>，也就是探點本身（看例外框 pc 那一列），不是 slot。' });
kcb.status = 'HIT_SS'; kcb.saved = regs.daif; regs.daif = '全遮';
st('mask', 2, '遮中斷', '原指令要在別處執行，這段時間不能被打斷。', '<code>saved_irqflag</code> 記下原本的 DAIF（開），再把<b>例外框</b>裡的 DAIF 全部設起來。返回後中斷仍然是遮住的。', { active: ['state', 'setpc'], focus: ['kcb.saved', 'cpu.fdaif'] },
  { cite: [K, 'Mask all of DAIF while executing the instruction out-of-line'] });
regs.pc = 'S+0';
st('setpc', 2, '改返回位址', '改掉「回去哪裡」，不是回原地，是去旁邊那份。', '<code>instruction_pointer_set(regs, slot)</code>。只改記憶體裡的例外框，例外返回時才生效。', { active: ['setpc'], focus: ['cpu.fpc'] });

T.phase('③ 在 slot 執行');
eret(); exc.v = '—'; user.v = '—';
st('exit', 1, '返回到 slot', '例外結束，處理器接著在旁邊那份指令上跑。', 'CPU 的 pc 是 <code>S+0</code>，DAIF 全遮。執行 <code>mov x9, x30</code>，效果和在原地一樣。', { active: ['run'], focus: ['slot.s0', 'cpu.pc', 'cpu.daif'] }, { exec: 'model',
  ask: '為什麼 ret、bl 這種指令不能這樣搬？', answer: '它們會改 pc。<code>bl</code> 的目標和返回位址都從所在位址算出來，搬走就算錯。<code>ret</code> 的目標在暫存器裡，不會算錯，但它一跳走就碰不到 slot 後面的 <code>brk #0x6</code>，kernel 收不了尾。這類指令改用 C 函式模擬。' });
cpu.pc = 'S+4';
st('take', 1, '撞到第二個斷點', '原指令做完，馬上撞到放在後面的斷點。', '下一條是 <code>brk #0x6</code>。', { active: ['run'], focus: ['slot.s1'] }, { exec: 'model' });

T.phase('④ 第二次例外與返回');
take(); exc.v = '編號 0x6';
st('chk', 3, '確認是自己的', '第二次例外先確認這個斷點真的是剛才那份放的。', '<code>kprobe_ss_brk_handler()</code> 檢查三件事：有 current、狀態是 <code>HIT_SS</code>、pc 等於 <code>&amp;xol_insn[1]</code>（<code>S+4</code>）。', { active: ['trap'], focus: ['exc', 'cpu.fpc'] });
regs.daif = kcb.saved;
st('rest', 3, '還原中斷遮罩', '把剛才記下的中斷狀態放回去。', '例外框的 DAIF 還原成 <code>saved_irqflag</code>。', { active: ['setpc'], focus: ['kcb.saved', 'cpu.fdaif'] });
regs.pc = p.xol_restore;
st('back', 3, '指回下一條', '把返回位址指到原函式的下一條指令。', '<code>xol_restore</code> 是註冊時算好的 <code>p-&gt;addr + 4</code>。', { active: ['setpc'], focus: ['cpu.fpc'] }, { cite: [K, 'p->ainsn.xol_restore = (unsigned long) p->addr +'] });
kcb.status = 'HIT_SSDONE'; user.v = 'post_handler(regs)';
st('posth', 3, '跑後置函式', '原指令已經執行過，這時可以看它造成的結果。', '狀態改成 <code>KPROBE_HIT_SSDONE</code>，呼叫 <code>post_handler</code>。此時例外框的 pc 已是 <code>F+4</code>。', { active: ['call'], focus: ['user'] });
kcb.cur = 'NULL'; user.v = '—';
st('done', 3, '清掉狀態', '這顆處理器忘掉剛才的探針。', '<code>reset_current_kprobe()</code> 把 <code>current_kprobe</code> 設回 NULL。', { active: ['state'], focus: ['kcb.cur'] });
eret(); exc.v = '—';
st('exit', 1, '回到原流程', '回到原函式繼續跑，像什麼都沒發生。', 'CPU 從 <code>F+4</code> 繼續，中斷開啟。原地仍然是 <code>brk #0x4</code>，下一次呼叫再走一遍。', { focus: ['cpu.pc', 'cpu.daif', 'text.i0'] }, { exec: 'model' });
T.emit(path.join(__dirname, 'kprobe-hit.html'));
