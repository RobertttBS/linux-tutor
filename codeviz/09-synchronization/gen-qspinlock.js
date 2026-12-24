'use strict';
const path = require('path');
const assert = require('assert');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: '三顆 CPU 排隊搶同一把 qspinlock',
  gist: '第一個直接拿，第二個在鎖上留記號，之後的人各在自己的節點上排隊，依序交接。',
  lanes: ['CPU0', 'CPU1', 'CPU2', 'CPU3'], variant: VARIANT + '；非 PREEMPT_RT、非 paravirt',
  scale: '4 顆 CPU，各拿一次，到達順序固定（跟 apps/ch09-sync 的 test=qspin 相同）',
  up: { href: 'overview.html', label: '回總覽' },
  notes: ['照原始碼移植 slowpath 的判斷並實際執行。交錯順序由產生器指定。',
    '不含 pv、virt_spin_lock、超過 4 層巢狀、pending 交接中的有限次等待。',
    '鎖字的值和實機量測相同：0x000001、0x000101、0x0c0101、0x100101、0x100001、0x000000。'] });
const Q = 'kernel/locking/qspinlock.c';
const G = 'include/asm-generic/qspinlock.h';
T.fn('fast', { file: G, name: 'queued_spin_lock()', start: 108 });
T.fn('rel', { file: G, name: 'queued_spin_release()', start: 124 });
T.fn('slow', { file: Q, name: 'queued_spin_lock_slowpath()', start: 152 });
T.anchors({
  fast: ['fast', 112, 'atomic_try_cmpxchg_acquire(&lock->val, &val, _Q_LOCKED_VAL)'],
  rel: ['rel', 129, 'smp_store_release(&lock->locked, 0);'],
  contended: ['slow', 181, 'if (val & ~_Q_LOCKED_MASK)'],
  setp: ['slow', 189, 'val = queued_fetch_set_pending_acquire(lock);'],
  pwait: ['slow', 219, 'smp_cond_load_acquire(&lock->locked, !VAL);'],
  ptake: ['slow', 226, 'clear_pending_set_locked(lock);'],
  idx: ['slow', 238, 'idx = node->count++;'],
  xchg: ['slow', 299, 'old = xchg_tail(lock, tail);'],
  link: ['slow', 310, 'WRITE_ONCE(prev->next, node);'],
  nwait: ['slow', 313, 'arch_mcs_spin_lock_contended(&node->locked);'],
  head: ['slow', 350, 'val = atomic_cond_read_acquire(&lock->val'],
  claim: ['slow', 375, 'atomic_try_cmpxchg_relaxed(&lock->val, &val, _Q_LOCKED_VAL)'],
  setl: ['slow', 384, 'set_locked(lock);'],
  hand: ['slow', 392, 'arch_mcs_spin_unlock_contended(&next->locked);'],
});

// ---- 移植的狀態 ----
const LOCKED = 1, PENDING = 1 << 8, LP_MASK = 0xffff, TAIL_MASK = 0xffff0000;
const encodeTail = (cpu, idx) => (((cpu + 1) << 18) | (idx << 16)) >>> 0;
let val = 0;
const node = { 2: { locked: 0, next: null }, 3: { locked: 0, next: null } };
const cpu = ['—', '—', '—', '—'];
const hex = v => '0x' + (v >>> 0).toString(16).padStart(6, '0');

T.panel({ id: 'map', type: 'diagram', title: '鎖字、節點和四顆 CPU', layout: require('./layout') });
T.panel({ id: 'word', type: 'kv', title: '鎖字' });
const snap = (hl = {}) => {
  const tail = val >>> 16;
  const values = {
    c0: cpu[0], c1: cpu[1], c2: cpu[2], c3: cpu[3],
    'lk.tail': tail ? `CPU${(tail >> 2) - 1}，idx ${tail & 3}` : '0',
    'lk.pend': String((val >>> 8) & 0xff), 'lk.locked': String(val & 0xff),
  };
  for (const n of [2, 3]) { values[`n${n}.l`] = String(node[n].locked); values[`n${n}.next`] = node[n].next ? `→ CPU${node[n].next} 節點` : 'NULL'; }
  return { map: { values, active: hl.active || [], focus: hl.focus || [] }, word: { val: hex(val), 'tail | pending | locked': `${hex(val & TAIL_MASK)} | ${(val >>> 8) & 0xff} | ${val & 0xff}` } };
};
const st = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { lane, short, simple, exec: 'run', P: snap(hl), ...o });

T.phase('① 四顆 CPU 陸續到達');
assert(val === 0); val = LOCKED; cpu[0] = '持有鎖';
st('fast', 0, 'CPU0 拿鎖', '鎖是空的，一步就拿到。', '整個字是 0，<code>cmpxchg</code> 成功改成 1。帶 acquire。', { active: ['w0'], focus: ['lk.locked', 'c0'] });
cpu[1] = '進 slowpath';
st('contended', 1, 'CPU1 檢查', '第二個來的人發現只有持有者，還不用排隊。', 'CPU1 的 <code>cmpxchg</code> 失敗，帶著舊值 1 進 slowpath。<code>val &amp; ~_Q_LOCKED_MASK</code> 是 0，沒有 pending、沒有佇列。', { focus: ['lk.pend', 'lk.tail'] });
let old = val; val |= PENDING; assert(old === 1); cpu[1] = 'pending';
st('setp', 1, 'CPU1 設 pending', '他在鎖上留一個記號：下一個是我。', '<code>fetch_or</code> 原子地設 pending，拿回舊值 <code>0x000001</code>。舊值裡沒有別的競爭者，繼續走這條路。', { active: ['w1'], focus: ['lk.pend'] });
assert(hex(val) === '0x000101');
st('pwait', 1, 'CPU1 等', '然後盯著持有欄位，等它歸零。', '<code>smp_cond_load_acquire(&amp;lock-&gt;locked, !VAL)</code>。它只讀，不寫。', { active: ['r1'], focus: ['lk.locked'] });
cpu[2] = '進 slowpath';
st('contended', 2, 'CPU2 看到有人', '第三個發現已經有人在等，只能排隊。', '讀到 <code>0x000101</code>：pending 非 0，<code>goto queue</code>。', { focus: ['lk.pend'] }, { ask: 'CPU2 能不能也設 pending？', answer: '不能。pending 只有一個位置，鎖字是 <code>0x000101</code>，代表已經有下一位。' });
node[2] = { locked: 0, next: null }; const t2 = encodeTail(2, 0);
st('idx', 2, 'CPU2 拿節點', '他拿出自己這顆 CPU 預留的排隊節點。', '<code>qnodes[0]</code>，<code>count</code> 由 0 變 1。初始化 <code>locked=0, next=NULL</code>，再 <code>smp_wmb()</code>。', { focus: ['n2'] });
old = val & TAIL_MASK; val = ((val & LP_MASK) | t2) >>> 0; assert(old === 0); cpu[2] = '隊首';
assert(hex(val) === '0x0c0101');
st('xchg', 2, 'CPU2 成隊尾', '再來的人用自己的節點排隊；前面沒人的就是隊首。', `<code>xchg_tail()</code> 放進 <code>encode_tail(2, 0)</code> = <code>${hex(t2)}</code>，換回舊 tail 0。`, { active: ['w2'], focus: ['lk.tail'] }, { deep: 'tail 是 <code>(cpu + 1) &lt;&lt; 18 | idx &lt;&lt; 16</code>。CPU 編號加 1，是為了讓 0 表示沒有佇列。', cite: ['kernel/locking/qspinlock.h', 'tail  = (cpu + 1) << _Q_TAIL_CPU_OFFSET;'] });
st('head', 2, 'CPU2 盯鎖字', '隊首等持有者和「下一位」都離開。', '等到 <code>!(VAL &amp; _Q_LOCKED_PENDING_MASK)</code>。佇列排在 pending 之後。', { active: ['r2'], focus: ['lk.pend', 'lk.locked'] });
cpu[3] = '進 slowpath'; const t3 = encodeTail(3, 0); node[3] = { locked: 0, next: null };
old = val & TAIL_MASK; val = ((val & LP_MASK) | t3) >>> 0; assert(old === t2); assert(hex(val) === '0x100101');
st('xchg', 3, 'CPU3 成隊尾', '第四個直接排到隊尾，同時得知前一位是誰。', '<code>xchg_tail()</code> 回傳舊 tail（CPU2）。鎖字的 tail 現在指向 CPU3。', { active: ['w3'], focus: ['lk.tail'] });
node[2].next = 3;
st('link', 3, 'CPU3 接上', '他把自己接到前一位的後面。', '<code>decode_tail()</code> 由舊 tail 算出 CPU2 的節點，寫它的 <code>next</code>。', { active: ['link'], focus: ['n2.next'] });
cpu[3] = '排第二';
st('nwait', 3, 'CPU3 盯自己', '之後只看自己的節點，不再碰鎖。', '<code>arch_mcs_spin_lock_contended(&amp;node-&gt;locked)</code>。放鎖時它的 cache line 不會被打擾。', { active: ['spin3'], focus: ['n3.l'] });

T.phase('② 依序交接');
val = (val & ~0xff) >>> 0; cpu[0] = '已放鎖'; assert(hex(val) === '0x100100');
st('rel', 0, 'CPU0 放鎖', '放鎖只改持有欄位，其他欄位不動。', '一個 byte 的 <code>smp_store_release</code>。pending 和 tail 保留。', { active: ['w0'], focus: ['lk.locked'] }, { ask: 'CPU0 放鎖後，先拿到的是 CPU1 還是 CPU2？', answer: 'CPU1。pending 仍是 1，CPU2 的等待條件（locked 和 pending 都是 0）不成立。' });
val = ((val & TAIL_MASK) | LOCKED) >>> 0; cpu[1] = '持有鎖'; assert(hex(val) === '0x100001');
st('ptake', 1, 'CPU1 接手', '下一位把記號換成持有。', '一次 16 bit 寫入：<code>(pending 1, locked 0)</code> 換成 <code>(0, 1)</code>。tail 在另外 16 bit，不受影響。', { active: ['w1'], focus: ['lk.pend', 'lk.locked'] });
val = (val & ~0xff) >>> 0; cpu[1] = '已放鎖';
st('rel', 1, 'CPU1 放鎖', '第二位做完，鎖只剩排隊的人。', '鎖字剩下 tail。隊首的等待條件成立了。', { active: ['w1'], focus: ['lk.locked'] });
assert((val & LP_MASK) === 0 && (val & TAIL_MASK) !== t2);
val = (val | LOCKED) >>> 0; cpu[2] = '持有鎖'; assert(hex(val) === '0x100001');
st('setl', 2, 'CPU2 拿鎖', '隊首看到後面還有人，只改持有欄位。', `tail（<code>${hex(val & TAIL_MASK)}</code>）不是自己的 <code>${hex(t2)}</code>，不能清掉。只呼叫 <code>set_locked()</code>。`, { active: ['w2'], focus: ['lk.locked', 'lk.tail'] });
node[3].locked = 1; cpu[3] = '隊首';
st('hand', 2, 'CPU2 交棒', '拿到鎖的當下，就通知下一位升為隊首。', '寫 <code>next-&gt;locked</code>。之後 CPU2 的節點就還回去了，放鎖時不用再管佇列。', { active: ['hand'], focus: ['n3.l'] });
st('head', 3, 'CPU3 盯鎖字', '新隊首改盯鎖字，等持有者離開。', '這時 CPU2 還拿著鎖，<code>locked=1</code>。', { active: ['w3'], focus: ['lk.locked'] });
val = (val & ~0xff) >>> 0; cpu[2] = '已放鎖';
st('rel', 2, 'CPU2 放鎖', '第三位放鎖。', '鎖字只剩 CPU3 的 tail。', { active: ['w2'], focus: ['lk.locked'] });
assert((val & TAIL_MASK) === t3); old = val; val = LOCKED; cpu[3] = '持有鎖';
st('claim', 3, 'CPU3 清隊尾', '最後一位發現後面沒人，順便把佇列清掉。', `<code>(val &amp; _Q_TAIL_MASK) == tail</code>，<code>cmpxchg</code> 把 <code>${hex(old)}</code> 換成 <code>${hex(val)}</code>。`, { active: ['w3'], focus: ['lk.tail', 'lk.locked'] }, { ask: '為什麼這裡要用 cmpxchg，不能直接寫 1？', answer: '讀到值之後，可能有新的 CPU 剛設了 pending 或換了 tail。直接寫會把它蓋掉。' });
val = 0; cpu[3] = '已放鎖';
st('rel', 3, 'CPU3 放鎖', '最後一位放鎖，鎖字回到全空。', '回到 <code>0x000000</code>，下一次又走快路徑。', { active: ['w3'], focus: ['lk'] });
T.emit(path.join(__dirname, 'qspinlock.html'));
