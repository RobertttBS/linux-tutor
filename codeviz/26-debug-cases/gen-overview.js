'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: 'KASAN 怎麼認出 use-after-free',
  gist: '釋放時在影子表做記號並扣住物件，下次有人讀它就靠記號認出來。',
  lanes: ['配置', '釋放', '使用與回報'], variant: VARIANT, scale: '敘述用；只看一個物件',
  up: { href: 'intro.html', label: '回入門' },
  notes: ['不畫 OOB 那條路、tag 模式、vmalloc 與 page 配置。'] });
const C = 'mm/kasan/common.c', Q = 'mm/kasan/quarantine.c', R = 'mm/kasan/report.c';
T.fn('km', { file: C, name: '__kasan_kmalloc()', start: 416 });
T.fn('fr', { file: C, name: '__kasan_slab_free()', start: 278 });
T.fn('qp', { file: Q, name: 'kasan_quarantine_put()', start: 185 });
T.fn('rep', { file: R, name: 'kasan_report()', start: 571 });
T.anchors({
  km: ['km', 430, 'poison_kmalloc_redzone(cache, object, size, flags);'],
  fr: ['fr', 299, 'poison_slab_object(cache, object, init);'],
  q: ['fr', 309, 'if (kasan_quarantine_put(cache, object))'],
  comp: ['rep', 584, 'complete_report_info(&info);'],
  pr: ['rep', 586, 'print_report(&info);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰寫了什麼', layout: require('./layout') });
const v = { mod: '—', 'glob.last': 'NULL', 'obj.o0': '', 'obj.o16': '', 'obj.o24': '', 'obj.o28': '', 'sh.s0': '??', 'sh.s3': '??', 'sh.s6': '??', 'meta.at': '—', 'meta.ft': '—', 'qua.q': '空', 'rep.bt': '—', 'rep.loc': '—' };
const s = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { exec: 'narr', lane, short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 配置');
v.mod = 'note_add'; v['sh.s0'] = '00'; v['sh.s3'] = '00'; v['sh.s6'] = 'fc'; v['meta.at'] = 'note_add';
s('km', 0, '標出可用範圍', '配置時記下可用範圍和是誰配置的。', '<code>__kasan_kmalloc()</code> 劃出 redzone，並存配置的 stack。', { active: ['poison', 'rec'], focus: ['sh.s6', 'meta.at'] });
T.phase('② 釋放');
v.mod = 'note_del'; v['glob.last'] = '舊'; v['sh.s0'] = 'fa'; v['sh.s3'] = 'fb'; v['sh.s6'] = 'fb'; v['meta.ft'] = 'note_del';
s('fr', 1, '做記號', '影子表整排改成已釋放，並記下誰放的。', '<code>poison_slab_object()</code> 寫 <code>fb</code>，有紀錄時第 0 格是 <code>fa</code>。', { active: ['poison', 'rec'], focus: ['sh.s0', 'sh.s3', 'meta.ft'] }, { drill: { page: 'uaf.html', short: '整塊標成已釋放', label: '逐步看 shadow 與回報' } });
v['qua.q'] = 'alice';
s('q', 1, '扣住', '這塊記憶體暫時不給別人用。', '進 quarantine 的物件不回 freelist。上限有限，太久以後的 use-after-free 仍可能漏掉。', { active: ['hold'], focus: ['qua.q'] }, { cite: [Q, 'QUARANTINE_FRACTION', 267] });
T.phase('③ 使用與回報');
v.mod = 'last_show'; v['obj.o24'] = '讀 4'; v['rep.bt'] = 'use-after-free';
s('comp', 2, '判讀', '讀之前檢查影子，發現禁止就蒐集資料。', '<code>kasan_report()</code> 依影子值定類型，取出兩段紀錄。', { active: ['chk', 'fill'], focus: ['sh.s3', 'rep.bt'] });
v['rep.loc'] = '24 bytes inside';
s('pr', 2, '印出來', '回報寫出誰在用、誰配置、誰釋放。', '<code>print_report()</code> 印三段 stack、物件位置和影子表。', { focus: ['rep.bt', 'rep.loc'] });
T.emit(path.join(__dirname, 'overview.html'));
