'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: '喚醒：誰碰誰的資料',
  gist: '每顆 CPU 管自己的隊伍，要給別人工作就放收件匣再敲門。', variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const c = (s, simple, text, map, o) => T.step(null, text, { exec: 'concept', short: s, simple, ...o, P: { map } });
c('隊伍', '每顆 CPU 有自己的待跑隊伍和自己的鎖。', '<code>struct rq</code> 是 per-CPU 資料。改它要拿它的 <code>__lock</code>。', { focus: ['rq'] });
c('任務', '任務身上記著狀態、所屬 CPU、在不在隊伍上。', '<code>__state</code>、<code>task_cpu()</code>、<code>on_rq</code>。喚醒端靠它們決定走哪條路。', { focus: ['task'] });
c('收件匣', '別的 CPU 不直接插隊伍，先放進收件匣。', '<code>call_single_queue</code> 是一條 lockless list，多個 CPU 可以同時推。', { active: ['push'], focus: ['list'] });
c('敲門', '用處理器之間的中斷叫對方來拿。', 'IPI 經中斷控制器送到目標 CPU。', { active: ['send', 'irq'], focus: ['ipi'] });
c('接手', '對方用自己的鎖把任務排進自己的隊伍。', '<code>sched_ttwu_pending()</code> 在目標 CPU 上跑，rq 的資料留在它的 cache。', { active: ['drain', 'enq'], focus: ['target'] });
c('考考你 1', '誰動手入隊很重要。', '為什麼不讓喚醒者直接改目標的隊伍？', { focus: ['rq'] },
  { ask: '直接改會多花什麼？', answer: '目標 CPU 的鎖和隊伍的 cache line 會被拉到喚醒者那邊，之後又要拉回去。' });
c('考考你 2', '下一頁看完整路徑。', '目標 CPU 正忙且和喚醒者共享 cache 時，kernel 選另一種做法。', { focus: ['list'] },
  { ask: '那種情況誰入隊？', answer: '喚醒者自己拿目標的 rq 鎖入隊，需要立即搶佔時送 reschedule IPI。', link: { href: 'overview.html', label: '下一頁：完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
