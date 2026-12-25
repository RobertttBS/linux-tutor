'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project.js');
const S = 'kernel/bpf/syscall.c', V = 'kernel/bpf/verifier.c';
const T = trace({
  kind: 'overview',
  title: '一支 eBPF 程式從 bpf() 到可以執行',
  gist: 'kernel 複製程式、模擬每條路徑、改寫指令、翻成機器碼，最後交回一個檔案描述子。',
  lanes: ['user', 'syscall', 'verifier', 'JIT'],
  variant: VARIANT,
  scale: '方塊裡的值是示意，取自 ok_check / count 兩支實驗程式。',
  notes: ['attach 到掛載點不在本頁。'],
  up: { href: 'intro.html', label: '回心智模型' },
});
T.fn('load', { file: S, name: 'bpf_prog_load()', start: 2952 });
T.fn('bc', { file: V, name: 'bpf_check()', start: 24008 });
T.fn('dc', { file: V, name: 'do_check()', start: 20647 });
T.anchors({
  alloc: ['load', 3113, 'if (copy_from_bpfptr(prog->insns,'],
  type: ['load', 3163, 'err = find_prog_type(type, prog);'],
  check: ['load', 3174, 'err = bpf_check(&prog, attr, uattr, attr_log);'],
  res: ['bc', 24149, 'ret = check_and_resolve_insns(env);'],
  cfg: ['bc', 24169, 'ret = bpf_check_cfg(env);'],
  live: ['bc', 24220, 'ret = bpf_compute_live_registers(env);'],
  main: ['bc', 24241, 'ret = do_check_main(env);'],
  loop: ['dc', 20815, 'err = do_check_insn(env, &do_print_state);'],
  prune: ['dc', 20723, 'err = bpf_is_state_visited(env, env->insn_idx);'],
  depth: ['bc', 24261, 'ret = check_max_stack_depth(env);'],
  ctx: ['bc', 24281, 'ret = bpf_convert_ctx_accesses(env);'],
  misc: ['bc', 24284, 'ret = bpf_do_misc_fixups(env);'],
  jit: ['bc', 24354, 'env->prog = __bpf_prog_select_runtime(env, env->prog, &ret);'],
  fd: ['load', 3206, 'err = bpf_prog_new_fd(prog);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在做什麼', layout: require('./layout') });
const v = {};
function st(a, lane, text, o) {
  Object.assign(v, o.v || {});
  T.step(a, text, { exec: 'narr', lane, short: o.short, simple: o.simple, deep: o.deep, drill: o.drill,
    P: { map: { active: o.links || [], focus: o.focus || [], values: { ...v } } } });
}
T.phase('① 收下');
st('alloc', 1, '<code>bpf_prog_load()</code> 把指令複製進 kernel。之後使用者改自己的緩衝區沒有影響。', { short: '複製指令',
  simple: '先把程式複製一份到 kernel 裡。', links: ['copy'], v: { libbpf: '已做完 CO-RE 改寫', insns: 'ok_check：11 條' } });
st('type', 1, '依 program type 取得 <code>ops</code>：它決定能呼叫哪些函式、context 哪些欄位可讀。', { short: '型別',
  simple: '依用途決定這支程式能做什麼。', focus: ['sys'], v: { sys: 'BPF_PROG_TYPE_XDP' } });
st('check', 1, '交給 <code>bpf_check()</code>。通過才會往下。', { short: '送驗', simple: '交給檢查器。', links: ['check'] });
T.phase('② 驗證');
st('res', 2, '解析 map fd、子程式和 kfunc。map fd 換成 kernel 位址。', { short: '解析', simple: '把外部參照換成 kernel 裡的東西。', links: ['read'], v: { ver: '解析參照' } });
st('cfg', 2, '檢查控制流：跳躍落在程式內、沒有走不到的指令。', { short: '控制流', simple: '先確認流程圖是完好的。', links: ['read'], v: { ver: '檢查控制流' } });
st('live', 2, '靜態分析每條指令之後哪些暫存器還會被讀，供 pruning 用。', { short: '靜態分析', simple: '先算出哪些值以後用不到。', links: ['read'], v: { ver: 'liveness' } });
st('main', 2, '開始逐路徑模擬。', { short: '開始模擬', simple: '照每一條路走一遍，但只記「是什麼」。', links: ['upd'], v: { ver: '模擬', 'cur.R1': 'ctx', todo: '空', seen: '無' } });
st('loop', 2, '每條指令更新暫存器型別與範圍；分支排進 stack。', { short: '逐指令',
  simple: '每一步都更新對暫存器的認識，認不出安全就拒絕。', links: ['upd'], v: { 'cur.R1': 'pkt(r=14)' },
  drill: { page: 'verifier.html', short: '開始', label: '逐條走一支 XDP 程式' } });
st('prune', 2, '走到修剪點（跳躍目標等）先比對存過的舊狀態。被舊狀態涵蓋就不再往下走。', { short: '比對舊狀態',
  simple: '走過的情況就不重走。', links: ['look'], v: { seen: '舊狀態' } });
st('depth', 2, '沿呼叫圖加總 stack 深度，和上限比較。', { short: 'stack 深度', simple: '確認 stack 用量有上限。', focus: ['ver'], v: { ver: '檢查 stack' } });
T.phase('③ 改寫與翻譯');
st('ctx', 3, '改寫 context 存取：虛擬欄位換成 kernel 結構的欄位。', { short: 'ctx 改寫', simple: '把假的欄位換成真的。', links: ['go'], v: { rew: 'ctx 改寫' } });
st('misc', 3, '展開可內建的 helper（例如 array 查找），其他 helper 編號換成函式位址。', { short: '其他改寫', simple: '把常用的呼叫直接展開。', focus: ['rew'], v: { rew: 'inline / 填位址' } });
st('jit', 3, 'JIT 翻成 arm64，放進唯讀可執行的頁面。', { short: 'JIT', simple: '翻成處理器直接執行的指令。', links: ['emit'], v: { rew: 'JIT', image: 'count：184 byte' } });
T.phase('④ 交回');
st('fd', 1, '登記 id，安裝 fd 回給使用者。fd 是一個引用；最後一個引用消失時程式才釋放。', { short: '回傳 fd',
  simple: '回給使用者一個握把。', links: ['ret'], v: { fd: 'fd（引用 +1）' } });
T.emit('overview.html');
