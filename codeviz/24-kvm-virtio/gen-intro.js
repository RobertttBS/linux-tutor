'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'virtio：先建立畫面',
  gist: 'guest 和裝置用幾塊共享記憶體交換工作，不靠一個一個暫存器對話。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['只講 split virtqueue。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
const s = (short, simple, text, P_, extra) => T.step(null, text, Object.assign({ exec: 'concept', short, simple, P: P_ }, extra));
s('兩端', '一邊提出要求，一邊完成要求。', 'guest 裡的 <b>virtio driver</b> 是提出的一方。<b>裝置端</b>在 host：QEMU 的裝置模型，或 kernel 裡的 vhost。', P(['drv', 'dev']));
s('描述', '要求寫成「哪幾段記憶體」。', '<b>descriptor</b> 記位址、長度、能不能寫。多段用 <code>next</code> 串起來。資料本身不搬。', P(['desc'], ['fill']));
s('待辦', '待辦清單只有提出的一方能寫。', '<b>available ring</b>：driver 寫，裝置讀。', P(['avail'], ['pub']));
s('完成', '完成清單只有另一方能寫。', '<b>used ring</b>：裝置寫，driver 讀。', P(['used'], ['wu']), { ask: '兩個環為什麼不用鎖？', answer: '每個欄位只有一個寫者。只需要 barrier 保證「內容先於索引」。' });
s('通知', '敲門和中斷是僅有的兩次打擾。', 'driver 寫 MMIO 敲門；裝置做完用中斷回報。雙方都可以說「暫時別叫我」。', P(['kvm', 'vgic'], ['kick', 'irq']), { ask: '通知為什麼值得省？', answer: '在虛擬機裡，敲門是一次退出，中斷要注入並讓 guest 處理。', link: { href: 'overview.html', label: '下一頁：跟著一個要求走' } });
T.emit(path.join(__dirname, 'intro.html'));
