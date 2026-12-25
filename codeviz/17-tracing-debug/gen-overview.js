'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: 'kprobe 從註冊到命中',
  gist: '把一條指令換成斷點，原指令搬到旁邊執行，再用第二個斷點回來。',
  lanes: ['註冊', '命中', '移除'], variant: VARIANT, scale: '敘述用；位址寫成 F、S 代號',
  up: { href: 'intro.html', label: '回入門' },
  notes: ['只畫使用 slot 的指令。模擬執行的指令、重入、kretprobe 不在此頁。'] });
const R = 'kernel/kprobes.c', K = 'arch/arm64/kernel/probes/kprobes.c';
T.fn('reg', { file: R, name: '__register_kprobe()', start: 2092 });
T.fn('brk', { file: K, name: 'kprobe_brk_handler()', start: 354 });
T.fn('brk2', { file: K, name: 'kprobe_ss_brk_handler()', start: 398 });
T.fn('unreg', { file: K, name: 'arch_disarm_kprobe()', start: 156 });
T.anchors({
  prep: ['reg', 2114, 'ret = prepare_kprobe(p);'],
  arm: ['reg', 2124, 'ret = arm_kprobe(p);'],
  pre: ['brk', 388, 'if (!p->pre_handler || !p->pre_handler(p, regs))'],
  ss: ['brk', 389, 'setup_singlestep(p, regs, kcb, 0);'],
  brk2: ['brk2', 407, 'post_kprobe_handler(cur, kcb, regs);'],
  off: ['unreg', 161, 'aarch64_insn_patch_text(&addr, &insn, 1);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰改了什麼', layout: require('./layout') });
const v = { 'text.i0': '原指令', 'text.i1': 'nop', 'slot.s0': '—', 'slot.s1': '—', 'cpu.pc': 'F', 'cpu.daif': '開', 'cpu.fpc': '—', 'cpu.fdaif': '—', 'kcb.cur': 'NULL', 'kcb.st': '—', 'kcb.saved': '—', exc: '—', user: '—' };
const s = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { exec: 'narr', lane, short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 註冊');
v['slot.s0'] = '原指令'; v['slot.s1'] = 'brk #0x6';
s('prep', 0, '備好 slot', '先把原指令搬到旁邊，後面放回程斷點。', '<code>register_kprobe()</code>（經 <code>__register_kprobe()</code>）檢查位址可不可探，複製指令到 slot。', { active: ['fill'], focus: ['slot.s0'] });
v['text.i0'] = 'brk #0x4';
s('arm', 0, '換成斷點', '再把原地的指令換成斷點。', '<code>arm_kprobe()</code> 最後走到 <code>aarch64_insn_patch_text()</code>，用 <code>stop_machine</code> 讓所有 CPU 停下來改。', { active: ['patch'], focus: ['text.i0'] });
T.phase('② 命中');
v.exc = '第一次例外'; v.user = 'pre_handler'; v['kcb.cur'] = 'p'; v['cpu.pc'] = 'F'; v['cpu.daif'] = '全遮'; v['cpu.fpc'] = 'F'; v['cpu.fdaif'] = '開';
s('pre', 1, 'pre_handler', '某顆處理器跑到那個位置，撞上斷點。', '第一次例外：查到探針，呼叫 <code>pre_handler</code>。', { active: ['call'], focus: ['user'] }, { drill: { page: 'kprobe-hit.html', short: '撞到斷點', label: '逐步看兩次例外' } });
v['cpu.fpc'] = 'S'; v['cpu.fdaif'] = '全遮'; v.user = '—'; v['kcb.st'] = 'HIT_SS'; v['kcb.saved'] = '開';
s('ss', 1, '去 slot 執行', '改掉返回位置，讓原指令在旁邊執行。', '把例外框裡的返回位址改成 slot，並遮掉中斷。例外返回時才生效。', { active: ['setpc'], focus: ['cpu.fpc', 'cpu.fdaif'] });
v.exc = '第二次例外'; v.user = 'post_handler'; v['cpu.pc'] = 'S+4'; v['cpu.fpc'] = 'F+4'; v['cpu.fdaif'] = '開'; v['kcb.st'] = 'HIT_SSDONE';
s('brk2', 1, '回原流程', '第二個斷點把控制權拿回來，接回原函式的下一條。', '第二次例外：還原中斷遮罩，把返回位址改成 <code>F+4</code>，再呼叫 <code>post_handler</code>。它回來之後才清掉 <code>current</code>。', { active: ['call', 'setpc'], focus: ['cpu.fpc'] });
T.phase('③ 移除');
v.exc = '—'; v.user = '—'; v['kcb.cur'] = 'NULL'; v['kcb.st'] = '—'; v['kcb.saved'] = '—'; v['cpu.pc'] = 'F+4'; v['cpu.daif'] = '開'; v['cpu.fpc'] = '—'; v['cpu.fdaif'] = '—'; v['text.i0'] = '原指令';
s('off', 2, '寫回原指令', '移除時把原指令寫回去。', '<code>arch_disarm_kprobe()</code> 寫回 <code>p-&gt;opcode</code>。之後等寬限期，確定沒人還在用 slot 才回收。', { active: ['patch'], focus: ['text.i0'] });
T.emit(path.join(__dirname, 'overview.html'));
