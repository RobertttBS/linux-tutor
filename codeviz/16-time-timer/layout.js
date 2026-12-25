'use strict';
// 共用地圖：呼叫端、排入、wheel、tick 與 softirq
module.exports = {
  boxes: [
    { id: 'caller', label: '呼叫端：mod_timer()', kind: 'code', at: [0, 0], span: [5.5, 1.6] },
    { id: 'tick', label: 'tick：run_local_timers()', kind: 'code', at: [6.5, 0], span: [5.5, 1.6] },
    { id: 'idx', label: 'calc_wheel_index()', kind: 'code', at: [0, 3], span: [5.5, 1.8] },
    { id: 'run', label: '__run_timers()（softirq）', kind: 'code', at: [6.5, 3], span: [5.5, 1.8] },
    { id: 'wheel', label: 'timer_base：pending_map + vectors[576]', kind: 'mem', at: [0, 6.4], span: [5.5, 2], value: true },
    { id: 'cb', label: 'timer 的 callback', kind: 'code', at: [6.5, 6.4], span: [5.5, 2], value: true },
  ],
  links: [
    { id: 'add', from: 'caller', to: 'idx', kind: 'call', label: '算格號' },
    { id: 'put', from: 'idx', to: 'wheel', kind: 'mem-w', label: '掛上去' },
    { id: 'raise', from: 'tick', to: 'run', kind: 'signal', label: '到期了' },
    { id: 'take', from: 'run', to: 'wheel', kind: 'mem-r', label: '摘下到期格' },
    { id: 'fire', from: 'run', to: 'cb', kind: 'call', label: '呼叫' },
  ],
};
