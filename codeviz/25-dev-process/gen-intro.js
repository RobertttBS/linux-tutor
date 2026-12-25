'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'patch 的旅程：先認識角色',
  gist: '一個修改靠寄信傳遞，經過層層負責人，才進到大家用的版本。', variant: VARIANT, scale: '概念頁。', notes: ['細節與實測在 code-story Ch25。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
const st = (short, simple, text, P_, extra) => T.step(null, text, Object.assign({ exec: 'concept', short, simple, P: P_ }, extra));
st('作者與信箱', '你的修改寫成一封信，寄到公開的討論信箱。', '作者在本機 commit，用 email 把 patch 寄到子系統的 mailing list。', P(['me', 'list'], ['send']));
st('審查', '任何人都能回信挑毛病或表示同意。', '回覆用穿插引用的方式。同意的人給 <code>Reviewed-by:</code> 之類的一行。', P(['rev', 'list'], ['review']));
st('負責人', '管這塊程式的人收下修改，放進自己的版本庫。', '這個版本庫叫子系統樹（subsystem tree）。收的人也簽名。', P(['sub'], ['apply']),
  { ask: '一封 patch 只寄給了 Linus。這是正常的路嗎？', answer: '通常不是。要找子系統的 maintainer 和 list；地圖上進 mainline 的路是由 maintainer 的樹被 pull。' });
st('試合併', '另有一個地方把大家準備好的修改先合在一起試。', '這就是 <code>linux-next</code>。', P(['next'], ['integ']));
st('主線與舊版本', '修改先進主線，需要的話再抄回已經發行的舊版本。', '舊版本的修正版叫 stable。', P(['main', 'stable'], ['pull', 'back']),
  { ask: '一個 bug 只在舊版本修，主線沒修。stable 會收嗎？', answer: '不會。修正必須先存在 mainline，再往回抄。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '指出元兇'), label: '下一頁：每一站加了什麼' } });
T.emit(path.join(__dirname, 'intro.html'));
