'use strict';
// 本章共用地圖：由上往下就是 patch 走的方向，連線都是垂直線。箭頭 = patch 或回信往哪裡去，跟 code-story 第 1 回 fan、第 6 回 life 一致。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  legend: { code: '人（和本機 repo）', bus: '信件往來的地方', mem: 'git 樹', sig: '寄信、回信、進到下一棵樹', arrow: '箭頭 = patch 或回信往哪裡去' },
  boxes: [
    { id: 'me', label: '作者的本機 repo', kind: 'code', at: [0, 0], span: [2.25, 0.95], value: true },
    { id: 'rev', label: 'reviewer / 測試者', kind: 'code', at: [2.45, 0], span: [2.25, 0.95], value: true },
    { id: 'list', label: 'mailing list', kind: 'bus', at: [0, 1.75], span: [4.7, 0.95], value: true },
    { id: 'sub', label: 'maintainer 的樹', kind: 'mem', at: [0, 3.5], span: [4.7, 0.95], value: true },
    { id: 'next', label: 'linux-next', kind: 'mem', at: [0, 5.25], span: [2.25, 0.95], value: true },
    { id: 'main', label: 'mainline', kind: 'mem', at: [2.45, 5.25], span: [2.25, 0.95], value: true },
    { id: 'stable', label: 'stable X.Y.Z', kind: 'mem', at: [2.45, 7], span: [2.25, 0.95], value: true },
  ],
  links: [
    { id: 'send', from: 'me', to: 'list', kind: 'signal', verb: '寄信', label: 'send-email', off: 0.35 },
    { id: 'review', from: 'rev', to: 'list', kind: 'signal', verb: '回信', label: '回信' },
    { id: 'fetch', from: 'me', to: 'list', kind: 'signal', verb: '寄信', label: 'v2', off: 0.7 },
    { id: 'apply', from: 'list', to: 'sub', kind: 'signal', verb: '收下', label: 'git am' },
    { id: 'integ', from: 'sub', to: 'next', kind: 'signal', verb: '整合', label: '整合' },
    { id: 'pull', from: 'sub', to: 'main', kind: 'signal', verb: '拉走', label: 'pull' },
    { id: 'back', from: 'main', to: 'stable', kind: 'signal', verb: '抄回', label: 'cherry-pick' },
  ],
};
