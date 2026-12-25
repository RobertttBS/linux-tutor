'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'page cache 與回收：先建立畫面',
  gist: '檔案內容先留在記憶體；不夠時把不太會再用的丟掉，丟之前確認磁碟上有一份。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['細節和實測在 code-story Ch13。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
T.step(null, '每個檔案（inode）有一個 <code>address_space</code>。裡面的 XArray 用「檔案裡的第幾頁」找到記憶體裡的 <code>folio</code>。', { exec: 'concept', short: '快取', simple: '用檔案和頁號就找得到內容。', P: P(['xa', 'folio'], ['look']) });
T.step(null, '沒找到就配一個 folio、插進 XArray、向磁碟要內容。<code>read()</code> 和 <code>mmap</code> 共用這一份。', { exec: 'concept', short: '讀入', simple: '找不到才去磁碟拿。', P: P(['folio'], ['ins', 'io']) });
T.step(null, '寫入只改記憶體並標成髒。背景的 flusher 之後把它寫回磁碟。', { exec: 'concept', short: '寫回', simple: '先記帳，晚點再寫下去。', P: P(['disk'], ['wb']) });
T.step(null, '每個 folio 掛在 LRU 串列上。新的放 inactive，再次被用才升到 active。', { exec: 'concept', short: '分類', simple: '分成試用中和留用兩堆。', P: P(['in', 'ac'], ['lru', 'up']) });
T.step(null, '記憶體不夠時，回收從 inactive 尾端摘。丟掉後在 XArray 原位留一個 shadow。anon 頁沒有檔案可退，要先寫到 swap。', { exec: 'concept', short: '回收', simple: '丟最不像會再用的，留張紙條。', ask: '一個乾淨的檔案頁被回收，需要先寫磁碟嗎？', answer: '不需要。磁碟上已經有同樣的內容。髒的檔案頁要等 flusher 寫完；anon 頁要寫到 swap。', P: P(['in', 'xa'], ['scan', 'drop']) });
T.step(null, '全部丟過仍拿不到頁，才由 OOM killer 殺一個行程。', { exec: 'concept', short: 'OOM', simple: '真的沒辦法才殺人。', ask: '記憶體幾乎用滿、大多是檔案快取，會發生 OOM 嗎？', answer: '一般不會。乾淨的檔案快取丟得掉。OOM 出現在可丟可換的都用完時。', link: { href: stepOf(path.join(__dirname, 'folio.html'), '第一次讀'), label: '下一頁：跟著一個 folio 走一生' }, P: P(['rc']) });
T.emit(path.join(__dirname, 'intro.html'));
