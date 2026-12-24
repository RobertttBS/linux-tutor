'use strict';
const { trace, stepOf } = require('./project');
const path = require('path');
const T = trace({
  kind: 'intro', title: 'Ch3 開機：有哪些角色',
  gist: '開機是一顆 CPU 從什麼都沒有，逐步替自己和別人準備好執行環境。',
  variant: 'Linux 7.4（87b69755cfd3），arm64，build B1，QEMU virt',
  scale: '示意圖；方塊大小不代表記憶體大小',
});
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const c = (text, o) => { const { active, focus, ...rest } = o; T.step(null, text, Object.assign({ exec: 'concept', P: { map: { active: active || [], focus: focus || [] } } }, rest)); };
c('<b>bootloader</b> 把 kernel 映像和 device tree（FDT）放進 RAM，再跳進映像開頭。它保證 MMU 是關的。',
  { short: 'bootloader', simple: '有一個前置程式把 kernel 和硬體描述放進記憶體。', active: ['jump'], focus: ['bl', 'fdt'] });
c('<b>開機 CPU</b> 一次只有一顆在跑。其他 CPU 停在韌體裡等人叫。',
  { short: 'CPU0', simple: '一開始只有一顆處理器在做事。', focus: ['cpu0', 'cpu1'] });
c('<b>page table</b> 決定虛擬位址到實體位址。開機要先後用兩套：位址不變的 idmap，和正式的 <code>swapper_pg_dir</code>。',
  { short: 'page table', simple: '位址對照表要做兩次：一張過渡用，一張正式用。', active: ['mkpt'], focus: ['pgt'] });
c('<b>init_task</b>（PID 0）是編譯時就做好的 task，開機流程就在它身上跑。',
  { short: 'PID 0', simple: '開機流程本身就是第零號工作。', focus: ['t0', 'cpu0.cur'] });
c('它建立 <b>PID 1</b> 和 <b>PID 2 kthreadd</b>，然後變成 idle。PID 1 走訪 <b>initcall 表</b>，最後執行 <code>/init</code>。',
  { short: 'PID 1、2', simple: '第零號生出兩個幫手，第一號做完初始化後變成使用者程式。', active: ['mk1'], focus: ['t1', 't2', 'ic', 'user'] });
c('先想一下，再看答案。',
  { short: '猜一題', simple: '想想看開機時哪些事需要先做。', ask: '開 MMU 的下一條指令要怎麼抓得到？', answer: '靠 idmap：page table 方塊裡的第一張表讓虛擬位址等於實體位址。' });
c('再想一題。',
  { short: '再猜一題', simple: '想想看使用者程式從哪裡冒出來。', ask: '<code>/init</code> 是新建的 process 嗎？', answer: '不是。圖上 exec 箭頭從 PID 1 出發：同一個 task 換掉位址空間。',
    link: { href: stepOf(path.join(__dirname, 'overview.html'), '交棒'), label: '下一頁：走一遍開機路徑' } });
T.emit(__dirname + '/intro.html');
