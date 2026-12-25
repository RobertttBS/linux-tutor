'use strict';
// 本章共用地圖：上排是寄與審，下排是往上併與往回送
module.exports = {
  boxes: [
    { id: 'me', label: '作者的本機 repo', kind: 'code', at: [0, 0], span: [3.4, 1.8], value: true },
    { id: 'list', label: 'mailing list', kind: 'bus', at: [4.3, 0], span: [3.4, 1.8], value: true },
    { id: 'rev', label: 'reviewer / 測試者', kind: 'code', at: [8.6, 0], span: [3.4, 1.8], value: true },
    { id: 'sub', label: 'maintainer 的樹', kind: 'mem', at: [4.3, 3.2], span: [3.4, 1.8], value: true },
    { id: 'next', label: 'linux-next', kind: 'mem', at: [8.6, 3.2], span: [3.4, 1.8], value: true },
    { id: 'main', label: 'mainline', kind: 'mem', at: [4.3, 6.4], span: [3.4, 1.8], value: true },
    { id: 'stable', label: 'stable X.Y.Z', kind: 'mem', at: [8.6, 6.4], span: [3.4, 1.8], value: true },
  ],
  links: [
    { id: 'send', from: 'me', to: 'list', kind: 'signal', label: 'send-email' },
    { id: 'review', from: 'rev', to: 'list', kind: 'signal', label: '回信' },
    { id: 'fetch', from: 'me', to: 'list', kind: 'signal', label: 'v2', off: 0.85 },
    { id: 'apply', from: 'sub', to: 'list', kind: 'signal', label: 'git am' },
    { id: 'integ', from: 'next', to: 'sub', kind: 'signal', label: '整合' },
    { id: 'pull', from: 'main', to: 'sub', kind: 'signal', label: 'pull' },
    { id: 'back', from: 'stable', to: 'main', kind: 'signal', label: 'cherry-pick' },
  ],
};
