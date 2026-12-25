'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'VFS 與 block 層：先認識角色',
  gist: '上面一層讓所有檔案系統長得一樣，下面一層讓很多處理器一起使用磁碟。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['細節和實測在 code-story Ch14。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
const s = (text, short, simple, p, extra = {}) => T.step(null, text, { exec: 'concept', short, simple, P: p, ...extra });
s('程式只用 <code>open</code>、<code>read</code>。背後是哪種檔案系統，它不知道。', '呼叫端', '程式只認得開和讀。', P(['user']));
s('VFS 是中間層：每種檔案系統填函式表，VFS 依表呼叫。', 'VFS', '同一個入口，換得掉的實作。', P(['vfs', 'fs'], ['ask']));
s('名字查找的結果記在 dentry cache。', 'dcache', '查過的路徑記下來。', P(['dc'], ['look']));
s('檔案內容記在 page cache。讀取先看這裡。', 'page cache', '讀過的內容也記下來。', P(['pc'], ['page']));
s('沒有的資料用 <code>bio</code> 描述：磁碟位置加記憶體片段。', 'bio', '一張寫明哪裡到哪裡的單子。', P(['blk'], ['bio']));
s('<code>blk-mq</code> 把單子分到多個佇列，用 tag 控制在途數量。', 'blk-mq', '很多人排隊，但各排各的。', P(['dev'], ['io']), { ask: '兩個 CPU 同時送 I/O，一定要搶同一把鎖嗎？', answer: '看設定。<code>none</code> 時每個 CPU 有自己的軟體佇列和鎖。掛了 <code>mq-deadline</code> 時，請求進同一個 elevator，共用一把鎖。' });
s('磁碟完成後中斷，一路回到 page cache 叫醒讀者。', '完成', '做完了往回通知。', P(['pc'], ['irq', 'wake']), { link: { href: stepOf(path.join(__dirname, 'overview.html'), 'openat'), label: '下一頁：走一次' } });
T.emit(path.join(__dirname, 'intro.html'));
