'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const DD = 'drivers/base/dd.c', OFP = 'drivers/of/platform.c';
const T = trace({ kind: 'overview', title: '從 device tree 節點到重試成功', lanes: ['開機', 'insmod con', 'insmod sup', 'workqueue'], variant: VARIANT + '；開機參數 fw_devlink=off',
  gist: '裝置先建好，驅動後來才到；缺東西就排隊，有人成功就重試。', up: { href: 'intro.html', label: '回入門' },
  scale: '方塊上的值是示意；順序依實驗 off 情境的 dmesg', notes: ['用 fw_devlink=off，讓相依檢查落在 driver 的 probe。預設值下 core 會先擋住，probe 不會被呼叫（code-story 第 5 回）。', '錯誤路徑、非同步 probe 不畫。'] });
T.fn('ofc', { file: OFP, name: 'of_platform_device_create_pdata()', start: 151 });
T.fn('add', { file: 'drivers/base/core.c', name: 'device_add()', start: 3645 });
T.fn('bad', { file: 'drivers/base/bus.c', name: 'bus_add_driver()', start: 746 });
T.fn('att', { file: DD, name: '__driver_attach()', start: 1240 });
T.fn('pm', { file: 'drivers/base/platform.c', name: 'platform_match()', start: 1437 });
T.fn('rp', { file: DD, name: 'really_probe()', start: 653 });
T.fn('cdp', { file: DD, name: 'call_driver_probe()', start: 622 });
T.fn('dpd', { file: DD, name: 'driver_probe_device()', start: 893 });
T.fn('db', { file: DD, name: 'driver_bound()', start: 447 });
T.fn('trg', { file: DD, name: 'driver_deferred_probe_trigger()', start: 177 });
T.fn('wk', { file: DD, name: 'deferred_probe_work_func()', start: 82 });
T.anchors({
  alloc: ['ofc', 165, 'dev = of_device_alloc(np, bus_id, parent);'],
  odadd: ['ofc', 176, 'if (of_device_add(dev) != 0) {'],
  bus: ['add', 3730, 'error = bus_add_device(dev);'],
  reg: ['bad', 780, 'klist_add_tail(&priv->knode_bus, &sp->klist_drivers);'],
  att: ['att', 1254, 'ret = driver_match_device(drv, dev);'],
  match: ['pm', 1447, 'if (of_driver_match_device(dev, drv))'],
  setd: ['rp', 682, 'device_set_driver(dev, drv);'],
  call: ['cdp', 627, 'ret = dev->bus->probe(dev);'],
  fail: ['rp', 773, 'device_unbind_cleanup(dev);'],
  addd: ['dpd', 901, 'driver_deferred_probe_add(dev);'],
  bound: ['db', 465, 'driver_deferred_probe_trigger();'],
  splice: ['trg', 189, 'list_splice_tail_init(&deferred_probe_pending_list,'],
  retry: ['wk', 125, 'bus_probe_device_deferred(dev);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在做什麼', layout: require('./layout') });
const v = { dt: '兩個節點', core: '開機中', udev: '—', 'dsup.drv': '—', 'dsup.data': '—', 'dcon.drv': '—', 'dcon.res': '空', drsup: '未載入', drcon: '未載入', pend: '空', act: '空' };
const s = (a, lane, short, simple, text, hl) => T.step(a, text, { exec: 'narr', lane, short, simple, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 節點變成裝置');
s('alloc', 0, '讀節點', '開機時讀硬體描述，替這兩個節點各準備一個裝置物件。', '<code>of_device_alloc()</code> 把 <code>reg</code> 轉成資源，把 <code>of_node</code> 指回節點。', { active: ['mk'], focus: ['dt'] });
v.core = 'device_add';
s('odadd', 0, '加入系統', '裝置物件交給 kernel 登記。', '<code>of_device_add()</code> 呼叫 <code>device_add()</code>。兩個裝置都這樣建立。', { active: ['new', 'newc'], focus: ['dsup', 'dcon'] });
s('bus', 0, '掛上匯流排', '裝置排進匯流排清單；這時沒有任何驅動。', '<code>bus_add_device()</code> 之後裝置出現在 <code>/sys/bus/platform/devices</code>。', { focus: ['dsup', 'dcon'] });
T.phase('② 消費者的驅動先到');
v.udev = 'insmod con.ko'; v.drcon = '已載入'; v.core = 'bus_add_driver';
s('reg', 1, '註冊', '驅動先把自己登記起來，再去找裝置。', '<code>bus_add_driver()</code> 先掛進清單，再呼叫 <code>driver_attach()</code>。', { active: ['reg'], focus: ['drcon'] });
v.core = 'match';
s('att', 1, '掃描', '把匯流排上的裝置一個一個拿來比。', '<code>__driver_attach()</code> 對每個裝置呼叫 match。', { focus: ['dcon'] });
s('match', 1, '比對成功', '型號字串相同，這顆裝置歸它管。', '<code>platform_match()</code> 先比 device tree 的 <code>compatible</code>。', { focus: ['dcon', 'drcon'] });
v['dcon.drv'] = 'con（暫定）';
s('setd', 1, '暫定', '先記下是誰在處理這顆裝置。', '<code>really_probe()</code> 在呼叫 probe 之前就設好 <code>dev-&gt;driver</code>。', { focus: ['dcon.drv'] });
v['dcon.res'] = 'step 1'; v.drcon = 'probe 中';
s('call', 1, '呼叫 probe', '驅動開始初始化，拿了第一樣資源。', '<code>bus-&gt;probe</code> 是 <code>platform_probe()</code>，它再呼叫 driver 的 probe。', { active: ['pcon', 'look'], focus: ['dsup.data'] });
T.phase('③ 缺東西，退回並排隊');
v['dcon.res'] = '空'; v['dcon.drv'] = 'NULL'; v.drcon = '回 -517';
s('fail', 1, '退回', '供應者還沒準備好，已拿的東西全部還掉。', 'probe 回 <code>-EPROBE_DEFER</code>。<code>device_unbind_cleanup()</code> 倒序釋放 devm 並清掉 <code>driver</code>。', { focus: ['dcon'] });
v.pend = 'tutor-con'; v.core = '—';
s('addd', 1, '排隊', '這不是失敗，只是晚點再來。', '<code>driver_probe_device()</code> 把裝置掛到 pending 清單。', { active: ['put'], focus: ['pend'] });
T.phase('④ 供應者到了，重試成功');
v.udev = 'insmod sup.ko'; v.drsup = 'probe 中'; v['dsup.drv'] = 'sup'; v['dsup.data'] = 'magic=42';
s('call', 2, 'sup 綁定', '供應者的驅動載入，初始化成功。', 'sup 的 probe 設好 <code>drvdata</code>，回傳 0。', { active: ['reg', 'psup'], focus: ['dsup.data'] });
v.drsup = 'bound';
s('bound', 2, '觸發', '有人成功了，叫所有排隊的裝置再試。', '<code>driver_bound()</code> 呼叫 <code>driver_deferred_probe_trigger()</code>。', { focus: ['dsup'] });
v.pend = '空'; v.act = 'tutor-con';
s('splice', 2, '搬清單', '整串搬到處理中的清單，交給背景工作。', 'pending 接到 active 尾端，然後 <code>queue_work()</code>。', { active: ['mv'], focus: ['act'] });
v.act = '空'; v.drcon = 'probe 中'; v['dcon.drv'] = 'con';
s('retry', 3, '重試', '背景工作再呼叫一次消費者的驅動。', '<code>deferred_probe_work_func()</code> 解鎖後呼叫 <code>bus_probe_device_deferred()</code>。', { active: ['re'], focus: ['dcon'] });
v['dcon.res'] = 'step 1–3'; v.drcon = 'bound';
s('call', 3, '成功', '這次供應者在了，初始化做完。', '<code>really_probe()</code> 走到 <code>driver_bound()</code>；devm 清單留著三筆。', { active: ['look'], focus: ['dcon.res', 'dsup.data'] });
T.emit(path.join(__dirname, 'overview.html'));
