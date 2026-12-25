'use strict';
// 明細：verifier 逐條走 ok_check，再走拿掉檢查的 no_check。
// 移植的是暫存器型別與 range 的推導；錨點是 v7.4 原始碼。
const { trace, VARIANT } = require('./project.js');
const F = 'kernel/bpf/verifier.c';
const T = trace({
  kind: 'detail',
  title: 'verifier 走一支「先檢查邊界再讀」的 XDP 程式',
  gist: '不執行程式，只記錄每個暫存器是什麼，讀封包之前必須已經比較過長度。',
  variant: VARIANT + '；以 root 載入',
  scale: '兩支實驗程式 ok_check（11 條）和 no_check（apps/ch21-lab/verif.bpf.c）；封包示意只畫前 16 byte。',
  notes: ['暫存器只列 R0～R3；R10 與 stack 沒用到。',
    '狀態由本頁的小型移植算出，和 log_level=2 的輸出對照過：指令順序、pkt(r=14)、兩次 safe、processed 13 insns。',
    '沒有涵蓋：範圍運算、precise 回溯、迴圈。'],
  up: { href: 'overview.html', label: '回總覽' },
});
T.fn('dc', { file: F, name: 'do_check()', start: 20647 });
T.fn('di', { file: F, name: 'do_check_insn()', start: 20360 });
T.fn('lm', { file: F, name: 'check_mem_access()', start: 7284 });
T.fn('cp', { file: F, name: 'check_packet_access()', start: 5333 });
T.fn('me', { file: F, name: '__check_mem_access()', start: 4785 });
T.fn('cj', { file: F, name: 'check_cond_jmp_op()', start: 18953 });
T.fn('fg', { file: F, name: 'find_good_pkt_pointers()', start: 18110 });
T.fn('al', { file: F, name: 'check_alu_op()', start: 17921 });
T.anchors({
  count: ['dc', 20680, 'account_processed_insn(env);'],
  disp: ['dc', 20815, 'err = do_check_insn(env, &do_print_state);'],
  alu: ['di', 20369, 'return check_alu_op(env, insn);'],
  load: ['di', 20372, 'return check_load_mem(env, insn, false,'],
  unk: ['lm', 7449, 'mark_reg_unknown(env, regs, value_regno);'],
  pkt: ['lm', 7447, 'err = check_packet_access(env, reg, argno, off, size, false);'],
  region: ['cp', 5343, 'err = check_mem_region_access(env, reg, argno, off, size, reg->range, zero_size_allowed);'],
  bad: ['me', 4806, 'invalid access to packet, off=%d size=%d'],
  push: ['cj', 19122, 'other_branch = push_stack(env, *insn_idx + insn->off + 1, *insn_idx, false);'],
  range: ['fg', 18183, 'reg->range = max(reg->range, new_range);'],
  look: ['dc', 20723, 'err = bpf_is_state_visited(env, env->insn_idx);'],
  safe: ['dc', 20727, '/* found equivalent state, can prune the search */'],
  exit: ['di', 20450, 'return process_bpf_exit_full(env, do_print_state, false);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰讀誰寫', layout: require('./layout'), show: ['insns', 'ver', 'cur', 'todo', 'seen'] });
T.panel({ id: 'pkt', type: 'ds', title: '封包：verifier 認定讀得到的部分', legend: '綠色是已證明讀得到。封包實際長度在載入時不知道。' });
T.panel({ id: 'prog', type: 'grid', title: '程式', wide: true });
T.panel({ id: 'regs', type: 'grid', title: '暫存器狀態', wide: true });

const OK = ['w0 = 1', 'r2 = *(u32 *)(r1 + 4)', 'r1 = *(u32 *)(r1 + 0)', 'r3 = r1', 'r3 += 14',
  'if r3 > r2 goto pc+4', 'r1 = *(u8 *)(r1 + 12)', 'w0 = 2', 'if w1 == 0x8 goto pc+1', 'w0 = 3', 'exit'];
const NO = ['r1 = *(u32 *)(r1 + 0)', 'r1 = *(u8 *)(r1 + 12)', '…'];
const s = { prog: OK, pc: 0, regs: {}, todo: [], seen: null, n: 0, readable: 0, verdict: '' };
const unset = { t: '—', v: '' };
function reset(prog) {
  Object.assign(s, { prog, pc: 0, todo: [], seen: null, n: 0, readable: 0, verdict: '' });
  s.regs = { R0: { ...unset }, R1: { t: 'ctx', v: '' }, R2: { ...unset }, R3: { ...unset } };
}
const show = (r) => r.t === '—' ? '—' : r.t === 'pkt' ? `pkt(r=${r.r}${r.imm ? ',imm=' + r.imm : ''})` : r.t === 'scalar' ? r.v : r.t;
function snap(h = {}) {
  const values = {
    insns: `指令 ${s.pc}`, ver: `processed ${s.n}`,
    todo: s.todo.length ? s.todo.map((x) => '→' + x.to).join(' ') : '空',
    seen: s.seen === null ? '無' : `指令 ${s.seen}`,
  };
  for (const k of ['R0', 'R1', 'R2', 'R3']) values['cur.' + k] = show(s.regs[k]);
  return {
    map: { active: h.links || [], focus: h.focus || [], values },
    pkt: { items: [{ id: 'bytes', shape: 'array', label: 'data[0..15]',
      cells: Array.from({ length: 16 }, (_, i) => [String(i), (i < s.readable ? 'good' : 'ff') + (h.byte === i ? (i < s.readable ? ' hr' : ' hr bad') : '')]),
      index: false }] },
    prog: { cols: ['指令', ''], rows: s.prog.map((x, i) => ({ h: String(i), c: [[x, i === s.pc ? 'moved' : 'home'], null] })) },
    regs: { cols: ['狀態'], rows: ['R0', 'R1', 'R2', 'R3'].map((k) => ({ h: k, c: [[show(s.regs[k]), (h.w || []).includes(k) ? 'good hw' : 'home']] })) },
  };
}
const st = (a, text, o) => T.step(a, text, { exec: o.exec || 'run', short: o.short, simple: o.simple, deep: o.deep, ask: o.ask, answer: o.answer, cite: o.cite, P: snap(o.h) });
const visit = (pc) => { s.pc = pc; s.n++; };

reset(OK);
T.phase('① 有檢查');
st('count', '模擬開始。只有 <code>R1</code> 有值：它是 context 指標。封包可讀長度是 0。', { short: '開始',
  simple: '每一步更新對暫存器的認識。起點是什麼都不知道。', h: { focus: ['cur.R1'] } });
visit(0); s.regs.R0 = { t: 'scalar', v: '1' };
st('alu', '<code>w0 = 1</code>。常數寫進 <code>R0</code>，型別是純量，值確定。', { short: '0 常數',
  simple: '常數的值完全知道。', h: { links: ['upd'], w: ['R0'] } });
visit(1); s.regs.R2 = { t: 'pkt_end', v: '' };
st('load', '讀 context 的 <code>data_end</code> 欄位。XDP 的存取檢查宣告這個欄位讀出來是指標，不是整數，所以 <code>R2</code> 變成 <code>pkt_end</code>。', { short: '1 data_end',
  simple: '讀到的是封包結尾的位置。', h: { links: ['upd'], w: ['R2'] },
  cite: ['net/core/filter.c', 'info->reg_type = PTR_TO_PACKET_END;', 9698] });
visit(2); s.regs.R1 = { t: 'pkt', r: 0 };
st('load', '讀 <code>data</code>。<code>R1</code> 從 context 指標變成封包指標，<code>r=0</code> 表示還沒證明任何 byte 可讀。', { short: '2 data',
  simple: '讀到封包開頭，但還不知道後面有多長。', h: { links: ['upd'], w: ['R1'] } });
visit(3); s.regs.R3 = { ...s.regs.R1 };
st('alu', '<code>r3 = r1</code>。整個描述照抄，兩者同一個 <code>id</code>。', { short: '3 複製',
  simple: '複製指標時，關於它的知識也一起複製。', h: { links: ['upd'], w: ['R3'] } });
visit(4); s.regs.R3 = { t: 'pkt', r: 0, imm: 14 };
st('alu', '<code>r3 += 14</code>。指標加常數仍是指標，多記一個固定偏移 <code>imm=14</code>。', { short: '4 加 14',
  simple: '指標往後移 14，仍然記得它指向封包。', h: { links: ['upd'], w: ['R3'] } });
visit(5); s.todo.push({ to: 10, from: 5, regs: { ...s.regs, R3: { ...s.regs.R3 } } });
st('push', '<code>if r3 &gt; r2</code>。結果載入時不知道，兩邊都要驗。「成立」那邊（指令 10）排進 stack，先往下走「不成立」。', { short: '5 分岔',
  simple: '兩種結果都可能，一條先記下來等一下走。', h: { links: ['push'], focus: ['todo'] },
  ask: '往下走的這一邊，verifier 學到什麼？', answer: '往下代表 data+14 沒有超過 data_end，下一步 range 變成 14。' });
s.readable = 14; s.regs.R1 = { t: 'pkt', r: 14 }; s.regs.R3 = { t: 'pkt', r: 14, imm: 14 };
st('range', '在不成立的那一邊，<code>data+14 &lt;= data_end</code>。所有同 <code>id</code> 的封包指標把 <code>range</code> 提高到 14：<code>R1</code> 和 <code>R3</code> 都是。', { short: '5 range=14',
  simple: '比較過之後，前 14 個 byte 讀得到。', h: { links: ['upd'], w: ['R1', 'R3'] },
  deep: '跳走的那一邊沒有可讀長度：<code>R1</code> 的 <code>range</code> 仍是 0。<code>mark_pkt_end()</code> 另把比較用的 <code>R3</code> 標成 <code>BEYOND_PKT_END</code>。', cite: [F, 'mark_pkt_end(other_branch, insn->dst_reg, true);', 18757] });
visit(6);
st('pkt', '讀 <code>r1 + 12</code>。<code>R1</code> 是封包指標，走 <code>check_packet_access()</code>。', { short: '6 存取檢查',
  simple: '要讀第 13 個 byte，先查可讀長度。', h: { links: ['read'], byte: 12, focus: ['cur.R1'] } });
st('region', '要求 <code>off + size &lt;= range</code>：12 + 1 &lt;= 14，通過。', { short: '6 通過',
  simple: '13 不超過 14，可以讀。', h: { byte: 12, focus: ['cur.R1'] } });
s.regs.R1 = { t: 'scalar', v: '0..255' };
st('unk', '讀出來的內容來自網路，什麼都可能。<code>R1</code> 變成 0～255 的純量。', { short: '6 內容未知',
  simple: '讀到的內容只知道是一個 byte。', h: { links: ['upd'], w: ['R1'] } });
visit(7); s.regs.R0 = { t: 'scalar', v: '2' };
st('alu', '<code>w0 = 2</code>。', { short: '7 常數', simple: '回傳值改成放行。', h: { links: ['upd'], w: ['R0'] } });
visit(8); s.todo.push({ to: 10, from: 8, regs: { ...s.regs } });
st('push', '<code>if w1 == 0x8</code>。又分兩邊，跳到 10 的那邊排進 stack。', { short: '8 分岔',
  simple: '又一個分岔，再記一條。', h: { links: ['push'], focus: ['todo'] } });
visit(9); s.regs.R0 = { t: 'scalar', v: '3' };
st('alu', '<code>w0 = 3</code>。', { short: '9 常數', simple: '回傳值改成原路送回。', h: { links: ['upd'], w: ['R0'] } });
visit(10); s.seen = 10;
st('look', '指令 10 是跳躍目標。第一次到，而且距離上次存檔夠遠，把目前狀態存下來。', { short: '10 存狀態',
  simple: '在會合點記下目前的樣子。', h: { links: ['save'], focus: ['seen'] } });
st('exit', '<code>exit</code>。這條路徑走完，從 stack 拿下一條。', { short: '10 exit',
  simple: '第一條路走到底，沒有問題。', h: { focus: ['ver'] } });
let b = s.todo.pop(); s.regs = { ...b.regs, R1: { t: 'scalar', v: '0..255' } }; visit(10);
st('safe', '取出「8 跳到 10」。這裡 <code>R0=2</code>，存下的是 <code>R0=3</code>。XDP 不限制回傳值範圍，<code>R0</code> 沒有被標成精確；<code>R1</code>～<code>R3</code> 之後不再讀。所以舊狀態蓋得住它：<code>from 8 to 10: safe</code>。', { short: '第二條 safe',
  simple: '第二條路和走過的一樣安全，不用再走。', h: { links: ['look'], focus: ['seen', 'todo'] },
  cite: ['kernel/bpf/states.c', 'if (!rold->precise && exact == NOT_EXACT)'] });
b = s.todo.pop(); s.regs = { ...b.regs, R3: { t: 'pkt', r: 'BEYOND_PKT_END', imm: 14 }, R1: { t: 'pkt', r: 0 } }; s.readable = 0; visit(10);
st('safe', '取出「5 跳到 10」。這邊沒有學到可讀長度：<code>R1</code> 的 <code>range</code> 是 0，<code>R3</code> 是 <code>BEYOND_PKT_END</code>。但它只回傳，不讀封包。一樣 <code>safe</code>。總共 <code>processed 13 insns</code>。', { short: '第三條 safe',
  simple: '封包太短的那條路不讀任何東西，也安全。', h: { links: ['look'], focus: ['seen', 'todo'] } });

reset(NO);
T.phase('② 拿掉檢查');
visit(0); s.regs.R1 = { t: 'pkt', r: 0 };
st('load', '<code>no_check</code> 直接讀 <code>data</code>。<code>R1</code> 是 <code>pkt(r=0)</code>。沒有比較指令，<code>range</code> 沒有任何機會變大。', { short: '無檢查 0',
  simple: '拿掉長度比較之後，可讀長度停在 0。', h: { links: ['upd'], w: ['R1'] },
  ask: '下一條讀 data+12，verifier 會在哪一步拒絕？', answer: '存取檢查那一步：12 + 1 大於 range 0。畫面上 R1 顯示 pkt(r=0)。' });
visit(1);
st('pkt', '讀 <code>r1 + 12</code>，走同一個存取檢查。', { short: '無檢查 1',
  simple: '要讀第 13 個 byte。', h: { links: ['read'], byte: 12 } });
s.verdict = 'reject';
st('bad', '12 + 1 &gt; 0。印出 <code>invalid access to packet, off=12 size=1</code>（<code>r=0</code>），整支程式載入失敗。後面的指令不再模擬。', { short: '拒絕',
  simple: '讀不到保證，整支程式被拒絕。', h: { byte: 12, focus: ['ver'] },
  deep: '拒絕的依據是「這條路徑上沒有證明」，和執行時的封包實際長度無關。' });
T.emit('verifier.html');
