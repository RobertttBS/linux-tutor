'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const fs = require('fs');
const lines = f => fs.readFileSync('/Volumes/LinuxSrc/linux/' + f, 'utf8').split('\n');
const F = 'mm/page_alloc.c';
const L = lines(F);
const find = (t, from = 1) => { for (let i = from - 1; i < L.length; i++) if (L[i].includes(t)) return i + 1; throw new Error('no line ' + t); };
const s = {
  alloc: find('struct page *__alloc_frozen_pages_noprof(gfp_t gfp, unsigned int order,'),
  rm: find('struct page *rmqueue(struct zone *preferred_zone,') - 2,
  small: find('struct page *__rmqueue_smallest(struct zone *zone, unsigned int order,') - 1,
  freef: find('static void __free_frozen_pages(struct page *page, unsigned int order,'),
  one: find('static inline void __free_one_page(struct page *page,'),
};
const T = trace({ kind: 'overview', title: '一次配置和釋放經過哪些地方',
  gist: '先看快取有沒有貨，沒有才到按大小分層的倉庫切一塊；還回來時能併就併。',
  variant: VARIANT, scale: '只畫主線，數值是示意。',
  notes: ['per-CPU page list 和 slowpath 的細節在 code-story 回 3、回 4。'] });
T.fn('alloc', { file: F, name: '__alloc_frozen_pages_noprof()', start: s.alloc });
T.fn('rm', { file: F, name: 'rmqueue()', start: s.rm });
T.fn('small', { file: F, name: '__rmqueue_smallest()', start: s.small });
T.fn('freef', { file: F, name: '__free_frozen_pages()', start: s.freef });
T.fn('one', { file: F, name: '__free_one_page()', start: s.one });
T.anchors({
  fast: ['alloc', find('page = get_page_from_freelist(alloc_gfp, order, fastpath_alloc_flags, &ac);', s.alloc), 'page = get_page_from_freelist(alloc_gfp, order, fastpath_alloc_flags, &ac);'],
  choose: ['rm', find('if (likely(pcp_allowed_order(order))) {', s.rm), 'if (likely(pcp_allowed_order(order))) {'],
  split: ['small', find('page_del_and_expand(zone, page, order, current_order,', s.small), 'page_del_and_expand(zone, page, order, current_order,'],
  back: ['freef', find('pcp = pcp_spin_trylock(zone->per_cpu_pageset);', s.freef), 'pcp = pcp_spin_trylock(zone->per_cpu_pageset);'],
  merge: ['one', find('buddy = find_buddy_page_pfn(page, pfn, order, &buddy_pfn);', s.one), 'buddy = find_buddy_page_pfn(page, pfn, order, &buddy_pfn);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: (() => { const L = require('./layout'); const at = { alloc: [0, 3.8], free: [8.4, 3.8] }; return {
  boxes: [...L.boxes.map(x => at[x.id] ? { ...x, at: at[x.id], span: [3.6, 1.8] } : x), { id: 'pcp', label: 'per-CPU page list', kind: 'mem', at: [4.3, 2.2], span: [3.4, 1.4] }],
  links: [...L.links, { id: 'cp', from: 'caller', to: 'pcp', kind: 'mem-w', label: '小 order' }, { id: 'pf', from: 'pcp', to: 'free', kind: 'call', label: '超過 high' }] }; })() });
const P = (o) => ({ map: { active: o.active, focus: o.focus || [], values: o.v || {} } });
T.step('fast', '配置器入口先走一輪快速路徑 <code>get_page_from_freelist()</code>。', { exec: 'narr', short: '入口', simple: '先照備援順序找一塊還有餘裕的區域。', P: P({ active: ['ca'] }) });
T.step('choose', '小的 order 走每 CPU 快取，大的直接到 buddy；快取空了或鎖拿不到也到 buddy。', { exec: 'narr', short: '分流', simple: '小塊先看自己的快取。', P: P({ active: ['ca'], focus: ['pcp'] }) });
T.step('split', '<code>__rmqueue_smallest()</code> 找到夠大的塊，<code>expand()</code> 切下需要的部分。', { exec: 'narr', short: '切分', simple: '先找夠大又有貨的最小一層，再把大塊砍半。', drill: { page: 'buddy.html', short: 'A 找貨', label: '逐步看切分與合併' }, P: P({ active: ['take'], focus: ['area'] }) });
T.step('back', '釋放時小 order 先放回 pcp，超過 <code>high</code> 才成批還 buddy。', { exec: 'narr', short: '還快取', simple: '歸還時先放回自己的快取。', P: P({ active: ['cp'], focus: ['pcp'] }) });
T.step('merge', '<code>__free_one_page()</code> 反覆找 buddy 併上去。', { exec: 'narr', short: '合併', simple: '歸還時，先算出能跟它合併的鄰居，空著就併。', drill: { page: 'buddy.html', short: 'A 歸還', label: '逐步看切分與合併' }, P: P({ active: ['look', 'put'], focus: ['page', 'area'] }) });
T.emit(path.join(__dirname, 'overview.html'));
