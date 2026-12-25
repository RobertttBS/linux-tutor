'use strict';
const path = require('path');
const { trace, VARIANT, stepOf } = require('./project');
const T = trace({ kind: 'intro', title: '裝置、驅動、kernel 各做什麼', variant: VARIANT,
  gist: '硬體清單產生裝置，module 帶來驅動，kernel 負責配對和排隊。', scale: '兩個自己加的假裝置' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const v = { dt: '板子的清單', core: '配對與排序', udev: '載入 module', 'dsup.drv': 'NULL', 'dsup.data': '—', 'dcon.drv': 'NULL', 'dcon.res': '空', drsup: 'module', drcon: 'module', pend: '空', act: '空' };
const s = (short, simple, text, hl, o = {}) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
s('硬體清單', '板子上有什麼，寫在一份跟程式分開的清單裡。', 'arm64 用 device tree。節點有 <code>compatible</code>、<code>reg</code> 等屬性。', { focus: ['dt'] });
s('裝置物件', 'kernel 替清單上的每一項建一個裝置。', '<code>tutor-sup</code> 和 <code>tutor-con</code> 是兩個 <code>platform_device</code>。建立時沒有驅動。', { active: ['new', 'newc'], focus: ['dsup', 'dcon'] });
s('驅動', '驅動是會照顧某一類裝置的程式，常常後來才載入。', '兩個 module 各帶一個 <code>platform_driver</code>。', { active: ['reg'], focus: ['drsup', 'drcon'] });
s('配對與初始化', 'kernel 比對型號，配上就叫驅動初始化裝置。', '這個初始化函式叫 <code>probe</code>。', { active: ['pcon'], focus: ['drcon'] });
s('相依', '一個裝置可能要等另一個先好。', '消費者要讀供應者的 <code>drvdata</code>。供應者沒好時回 <code>-EPROBE_DEFER</code>。', { active: ['look'], focus: ['dsup.data'] });
s('等待清單', '等的裝置排在清單上，有人成功就全部重試。', 'pending 清單和 active 清單。', { active: ['put', 'mv'], focus: ['pend', 'act'] });
s('測驗一', '裝置出現時如果還沒有驅動，什麼都不會壞。', '裝置留在匯流排上等。', { focus: ['dcon'] }, { ask: '開機時兩個裝置都建好了，但沒有任何 module。probe 會被呼叫嗎？', answer: '不會。沒有 driver 可以比對。<code>dcon.driver</code> 是 <code>NULL</code>。' });
s('測驗二', '排隊的裝置要靠別人成功才會被叫醒。', '觸發點是任何一次 bind 成功。', { focus: ['pend'] }, { ask: '消費者回了 -EPROBE_DEFER 之後，誰讓它再跑一次？', answer: '任何裝置 bind 成功都會觸發。pending 清單整串搬到 active。另外，新註冊的 driver 也會掃到它。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '讀節點'), label: '下一頁：完整流程' } });
T.emit(path.join(__dirname, 'intro.html'));
