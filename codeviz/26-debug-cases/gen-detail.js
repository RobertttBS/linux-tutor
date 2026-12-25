'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: 'use-after-free：從配置到回報的每一欄',
  gist: '釋放時在影子表做記號並扣住物件，下次有人讀它就靠記號認出來，再把事先記下的兩段經歷印出來。',
  lanes: ['module', 'allocator 與 KASAN', '回報'], variant: VARIANT,
  scale: '只看一個 note 物件（48 bytes，放在 kmalloc-64）。實際位址不畫，shadow 只畫這個物件的 8 格。',
  model: '依原始碼移植的 shadow 狀態機。編譯器插入的 inline 檢查不在原始碼裡，依 build 產出的回報（__asan_report_load4_noabort）推定。',
  notes: ['情境假設 OOB 已修掉，或開機加了 kasan_multi_shot；否則第一份回報會是 add 的越界，這份不會印。', '不畫 text 那塊 kmalloc、KASAN tag 模式、SLUB 的 per-CPU 快取。', '實際輸出在 apps/ch26-kasan/output-kasan-multi-b2.txt。'],
  up: { href: 'overview.html', label: '回總覽' } });
const C = 'mm/kasan/common.c', G = 'mm/kasan/generic.c', R = 'mm/kasan/report.c', RG = 'mm/kasan/report_generic.c', Q = 'mm/kasan/quarantine.c', N = 'apps/ch26-kasan/notes.c';
T.fn('add', { file: N, name: 'note_add()', start: 38 });
T.fn('del', { file: N, name: 'note_del()', start: 60 });
T.fn('show', { file: N, name: 'last_show()', start: 108 });
T.fn('red', { file: C, name: 'poison_kmalloc_redzone()', start: 385 });
T.fn('pois', { file: C, name: 'poison_slab_object()', start: 255 });
T.fn('free', { file: C, name: '__kasan_slab_free()', start: 278 });
T.fn('finfo', { file: G, name: 'kasan_save_free_info()', start: 588 });
T.fn('put', { file: Q, name: 'kasan_quarantine_put()', start: 185 });
T.fn('load', { file: RG, name: 'DEFINE_ASAN_REPORT_LOAD()', start: 364 });
T.fn('rep', { file: R, name: 'kasan_report()', start: 571 });
T.fn('en', { file: R, name: 'report_enabled()', start: 129 });
T.fn('type', { file: RG, name: 'get_shadow_bug_type()', start: 74 });
T.fn('comp', { file: RG, name: 'kasan_complete_mode_report_info()', start: 160 });
T.fn('pr', { file: R, name: 'print_report()', start: 471 });
T.fn('desc', { file: R, name: 'describe_object_addr()', start: 293 });
T.anchors({
  alloc: ['add', 41, 'struct note *n = kzalloc_obj(*n);'],
  unp: ['red', 405, 'kasan_poison((void *)redzone_start, redzone_end - redzone_start,'],
  asave: ['red', 413, 'kasan_save_alloc_info(cache, (void *)object, flags);'],
  kfree: ['del', 68, 'kfree(n);'],
  poison: ['pois', 262, 'kasan_poison(object, round_up(cache->object_size, KASAN_GRANULE_SIZE),'],
  ftrack: ['finfo', 599, 'kasan_save_track(&free_meta->free_track, 0);'],
  fmark: ['finfo', 602, '*(u8 *)kasan_mem_to_shadow(object) = KASAN_SLAB_FREE_META;'],
  hold: ['free', 309, 'if (kasan_quarantine_put(cache, object))'],
  queue: ['put', 213, 'qlist_put(q, &meta->quarantine_link, cache->size);'],
  again: ['add', 41, 'struct note *n = kzalloc_obj(*n);'],
  read: ['show', 113, 'last->opens, last->name, last->text);'],
  load: ['load', 367, 'kasan_report(addr, size, false, _RET_IP_);'],
  enabled: ['en', 133, 'return !test_and_set_bit(KASAN_BIT_REPORTED, &kasan_flags);'],
  btype: ['type', 114, 'bug_type = "slab-use-after-free";'],
  cp: ['comp', 173, 'memcpy(&info->alloc_track, &alloc_meta->alloc_track,'],
  cpf: ['comp', 179, 'memcpy(&info->free_track, &free_meta->free_track,'],
  print: ['pr', 482, 'print_address_description(addr, tag, info);'],
  where: ['desc', 328, 'pr_err("The buggy address is located %d bytes %s of'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰寫了什麼', layout: require('./layout') });
T.panel({ id: 'sh', type: 'grid', title: '這個物件的 8 個 shadow 位元組' });
T.panel({ id: 'st', type: 'kv', title: '指標與紀錄' });

// ---- 移植 ----
const FREE = 0xfb, FREE_META = 0xfa, RZ = 0xfc;
const shadow = [null, null, null, null, null, null, null, null];
let last = 'NULL', alloc = '—', freed = '—', q = '空', bt = '—', loc = '—', reported = 0, access = null, owner = '—';
const hex = v => v === null ? '??' : v.toString(16).padStart(2, '0');
const unpoison = size => { for (let i = 0; i < 8; i++) shadow[i] = i < Math.floor(size / 8) ? 0 : (i === Math.floor(size / 8) && size % 8 ? size % 8 : RZ); };
const poisonFree = () => shadow.fill(FREE);
const saveFree = who => { freed = who; shadow[0] = FREE_META; };
const poisoned = (off, n) => { const g = Math.floor(off / 8), v = shadow[g]; return v >= 0x80 || (v > 0 && (off % 8) + n > v); };
const snap = (hl = {}) => ({
  map: { active: hl.active || [], focus: hl.focus || [], values: {
    'mod': hl.mod || '—', 'glob.last': last, 'obj.o0': owner, 'obj.o16': '', 'obj.o24': access === 24 ? '讀 4' : '', 'obj.o28': '',
    'sh.s0': hex(shadow[0]), 'sh.s3': hex(shadow[3]), 'sh.s6': hex(shadow[6]), 'meta.at': alloc, 'meta.ft': freed, 'qua.q': q, 'rep.bt': bt, 'rep.loc': loc } },
  sh: { cols: ['0', '1', '2', '3', '4', '5', '6', '7'], rows: [
    { h: 'offset', c: [0, 8, 16, 24, 32, 40, 48, 56].map(n => [String(n), 'home']) },
    { h: 'shadow', c: shadow.map((v, i) => [hex(v), access !== null && i === Math.floor(access / 8) ? 'need' : (v === null ? 'home' : v >= 0x80 ? 'moved' : 'home')]) } ] },
  st: { 'last': last, 'alloc_track': alloc, 'free_track': freed, 'quarantine': q, 'KASAN 已回報過': reported ? '是' : '否' },
});
const st = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { lane, short, simple, exec: 'run', ...o, P: snap(hl) });
const NK = 'alice';

T.phase('① 配置');
st('alloc', 0, '要一塊記憶體', '程式要一塊放得下一則筆記的記憶體。', '<code>note_add()</code> 配置 <code>struct note</code>，大小 48 bytes，落在 <code>kmalloc-64</code>。', { mod: 'note_add', active: ['call'] });
unpoison(48); owner = NK;
st('unp', 1, '標出可用範圍', '影子表記下前 48 格可用，剩下的是禁區。', 'KASAN 把要求的 48 bytes 設為可存取，對齊後的剩餘部分寫 <code>KASAN_SLAB_REDZONE</code>（<code>fc</code>）。', { active: ['poison'], focus: ['sh.s0', 'sh.s6'] }, { cite: [C, 'The redzone has byte-level precision for the generic mode.', 392] });
alloc = 'note_add';
st('asave', 1, '記下誰配置的', '順手記下是誰、在哪裡要走這塊記憶體。', '<code>kasan_save_alloc_info()</code> 存下配置當時的 stack。之後回報的 <code>Allocated by</code> 就是它。', { active: ['rec'], focus: ['meta.at'] });
last = NK;

T.phase('② 釋放');
st('kfree', 0, '釋放', '程式不要它了，還回去；另一個指標沒有清掉。', '<code>note_del()</code> 呼叫 <code>kfree(n)</code>。先前 <code>open</code> 設定的 <code>last</code> 仍指著它。', { mod: 'note_del', active: ['call', 'ptr'], focus: ['glob.last'] },
  { ask: '這時沿 last 去讀，硬體會擋下來嗎？', answer: '不會。這塊記憶體仍然映射著。擋下它的只有編譯器插入的 shadow 檢查；沒開 KASAN 就默默讀到舊值，或新主人的值。' });
poisonFree(); owner = '（已釋放）';
st('poison', 1, '整塊標成已釋放', '影子表整排改成「已釋放」。', '<code>poison_slab_object()</code> 把整個物件大小（64 bytes，8 格）寫成 <code>KASAN_SLAB_FREE</code>（<code>fb</code>）。', { active: ['poison'], focus: ['sh.s0', 'sh.s3', 'sh.s6'] });
freed = 'note_del';
st('ftrack', 1, '記下誰釋放的', '再記下是誰把它放掉的。', '<code>kasan_save_free_info()</code> 存下釋放當時的 stack。', { active: ['rec'], focus: ['meta.ft'] },
  { deep: '紀錄放在 <code>struct kasan_free_meta</code>。物件夠大時，它直接蓋在物件開頭，所以釋放後的前幾個欄位不再是原值；後面的 <code>opens</code>、<code>name</code> 沒被它動到。', cite: [G, 'if (sizeof(struct kasan_free_meta) <= cache->object_size) {'] });
saveFree('note_del');
st('fmark', 1, '第一格做記號', '第一格換一個值，表示「釋放紀錄有效」。', '第 0 格改成 <code>KASAN_SLAB_FREE_META</code>（<code>fa</code>）。回報端靠它決定要不要讀 free track。所以實際回報看到 <code>fa fb fb fb …</code>。', { active: ['poison'], focus: ['sh.s0'] });
st('hold', 1, '不馬上回收', '這塊記憶體先扣著，不給下一個人。', '<code>__kasan_slab_free()</code> 把物件交給 quarantine。回傳 <code>true</code>，SLUB 就不把它放回 freelist。', { active: ['hold'], focus: ['qua.q'] });
q = NK;
st('queue', 1, '排進佇列', '它排進佇列，之後佇列太滿才會真的還回去。', '<code>qlist_put()</code> 放進 per-CPU 佇列，滿了併入全域佇列。超過上限時最舊的一批才 <code>___cache_free()</code>。', { active: ['hold'], focus: ['qua.q'] }, { cite: [Q, '___cache_free(cache, object, _THIS_IP_);'] });
st('again', 0, '下一次配置', '下一個人要記憶體，拿到的是別塊。', '接著 <code>add carol</code>。被扣住的物件不在 freelist，所以新的 <code>note</code> 是另一塊。沒開 KASAN 的 <code>B1</code> 上，carol 會拿到 alice 這塊。', { mod: 'note_add', focus: ['qua.q'] });

T.phase('③ 非法讀取');
access = 24;
st('read', 0, '用舊指標讀', '程式沿著沒清掉的指標去讀一個欄位。', '<code>last_show()</code> 讀 <code>last-&gt;opens</code>：物件內偏移 24，4 bytes。', { mod: 'last_show', active: ['ptr', 'call'], focus: ['obj.o24'] });
if (!poisoned(24, 4)) throw new Error('model: offset 24 should be poisoned');
st('load', 2, '檢查不通過', '讀之前先看影子表，看到禁止，就進回報。', '編譯器插在讀取前的檢查讀到 <code>fb</code>，呼叫 <code>__asan_report_load4_noabort()</code>，再進 <code>kasan_report()</code>。檢查一格影子只管 8 bytes，24 落在第 3 格。', { mod: 'last_show', active: ['chk'], focus: ['sh.s3'] }, { exec: 'model' });
reported = 1;
st('enabled', 2, '只准第一份', '整次開機預設只印第一份。', '<code>report_enabled()</code> 用 <code>test_and_set_bit()</code> 占住名額。開了 <code>kasan_multi_shot</code> 就跳過這個限制。', { focus: ['sh.s3'] });
bt = 'use-after-free';
st('btype', 2, '決定錯誤名稱', '看出事那格的值，決定這叫什麼錯。', '影子值 <code>fb</code> 或 <code>fa</code> 對應 <code>slab-use-after-free</code>。回報第一行的類型就是這樣來的。', { active: ['fill'], focus: ['rep.bt', 'sh.s3'] });
st('cp', 2, '取出配置紀錄', '把當初記下的配置經過拿出來。', '依物件起點找到 <code>alloc_track</code> 複製進回報。', { active: ['rec'], focus: ['meta.at'] });
st('cpf', 2, '取出釋放紀錄', '第一格是那個記號，就把釋放經過也拿出來。', '物件起點的 shadow 是 <code>fa</code>（<code>KASAN_SLAB_FREE_META</code>），才複製 <code>free_track</code>。', { active: ['rec'], focus: ['meta.ft', 'sh.s0'] });
st('print', 2, '印 stack', '先印現在的呼叫路徑，再印兩段舊紀錄。', '順序是現在的 call trace、<code>Allocated by</code>、<code>Freed by</code>、物件描述、記憶體頁、影子表。', { focus: ['rep.bt', 'meta.at', 'meta.ft'] });
loc = '24 bytes inside';
st('where', 2, '描述相對位置', '最後說明出事位置在物件的哪裡。', '<code>is located 24 bytes inside of freed 64-byte region</code>。24 就是 <code>opens</code> 的偏移，拿 <code>pahole</code> 或結構定義即可對回欄位。', { focus: ['rep.loc', 'obj.o24'] },
  { ask: '如果回報寫的是 16 bytes inside，讀的是哪個欄位？', answer: 'text 指標。node 佔 0–15，text 在 16。' });
T.emit(path.join(__dirname, 'uaf.html'));
