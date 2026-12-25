'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project.js');
const T = trace({
  kind: 'intro',
  title: 'io_uring 的角色',
  gist: '兩個共享的環讓應用程式一次交很多工作，之後再收結果。',
  variant: VARIANT,
  scale: '概念圖。',
});
T.panel({ id: 'map', type: 'diagram', title: '誰讀誰寫', layout: require('./layout') });
const st = (text, o) => T.step(null, text, Object.assign({ exec: 'concept' }, o, { P: { map: { active: o.active || [], focus: o.focus || [] } } }));
st('傳統 <code>read()</code> 一次一件，資料沒到時整個 thread 睡著。', { short: '問題', simple: '一件一件做，等的時候什麼都不能做。', focus: ['user'] });
st('<b>SQ</b>（提交環）：應用程式寫、kernel 讀。每筆叫 SQE。', { short: 'SQ', simple: '一個放工作單的環。', focus: ['sq'], active: ['fill'] });
st('<b>CQ</b>（完成環）：kernel 寫、應用程式讀。每筆叫 CQE，用 <code>user_data</code> 認出是哪個請求。順序不保證。', { short: 'CQ', simple: '一個放結果的環。', focus: ['cq'], active: ['reap'] });
st('<code>io_uring_enter()</code> 告訴 kernel「去看 SQ」。一次可以交很多件。', { short: 'enter', simple: '敲一次門，交一疊工作。', active: ['enter', 'take'] });
st('資料不在時，kernel 在 folio 上掛 callback。沒有 thread 為它睡覺。', { short: 'callback', simple: '等待只佔一張便條。', active: ['arm', 'irq'] });
st('想一想。', { short: '題一', simple: '收結果要不要進 kernel？', focus: ['cq'],
  ask: 'CQ 裡已經有結果。應用程式要呼叫系統呼叫才拿得到嗎？',
  answer: '不用。CQ 是共享記憶體，用 acquire load 讀 <code>cq.tail</code> 就看得到。（使用 DEFER_TASKRUN 時要先 enter，CQE 才會寫進來。）' });
st('想一想。', { short: '題二', simple: '非同步是不是一定有另一個 thread？', focus: ['rw'],
  ask: 'page cache 命中的讀取，有另一個 thread 幫忙做嗎？',
  answer: '沒有。提交的 thread 在 <code>io_uring_enter</code> 裡就做完了。',
  link: { href: stepOf(path.join(__dirname, 'overview.html'), '提交'), label: '看總覽' } });
T.emit(path.join(__dirname, 'intro.html'));
