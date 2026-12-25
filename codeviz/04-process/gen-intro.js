'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'fork：誰被複製，誰被共用',
  gist: '目錄複製、資料共用、寫入時才分家。', variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const c = (s, simple, text, map, o) => T.step(null, text, { exec: 'concept', short: s, simple, ...o, P: { map } });
c('位址空間', '每個行程有一份位址區間的目錄。', '<code>mm_struct</code> 持有一棵存 VMA 的 maple tree。VMA 說明哪段位址合法、能不能寫、背後是什麼。', { focus: ['pmm'] });
c('page table', 'page table 把虛擬位址對到實體頁，還記錄能不能寫。', '目錄是「應該怎樣」，page table 是「目前硬體看到的樣子」。page table 可以是空的，存取時 fault 再填。', { focus: ['ppt', 'ram'] });
c('TLB', 'CPU 會快取翻譯結果。', '改了 PTE 的權限之後，必須讓 TLB 裡的舊內容失效。', { focus: ['tlb'] });
c('fork', '建立子行程時複製目錄，不複製資料頁。', '<code>dup_mmap()</code> 複製 VMA，需要的部分複製 page table 並改唯讀。', { active: ['dupvma', 'wrp', 'setc'], focus: ['fork'] });
c('寫入', '誰先寫，誰付複製的代價。', '寫唯讀的 COW 頁會 fault，<code>do_wp_page()</code> 決定複製或重用。', { active: ['cp', 'newpte'], focus: ['fault'] });
c('考考你 1', '唯讀有兩種原因。', 'PTE 不可寫，不一定代表這段記憶體不准寫。', { focus: ['pmm'] },
  { ask: 'kernel 怎麼分辨「真的不准寫」和「COW」？', answer: '看 VMA。VMA 允許寫而 PTE 不可寫，就是 kernel 自己拿掉的權限。VMA 不允許寫就送 <code>SIGSEGV</code>。' });
c('考考你 2', '下一頁看完整路徑。', 'fork 之後父行程寫一頁會怎樣？', { focus: ['ppt'] },
  { ask: '父行程寫自己的變數，也會 fault 嗎？', answer: '會。fork 把父的 PTE 也改成唯讀了。', link: { href: 'overview.html', label: '下一頁：完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
