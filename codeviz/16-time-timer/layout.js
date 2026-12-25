'use strict';
// 共用地圖：由上往下排，連線都是垂直線。
// 上半是排入（呼叫端 → 算格號 → 掛進 wheel），下半是到期：tick 往上叫起 softirq，softirq 往上摘格子、往下呼叫 callback。
// tick 和 callback 錯開兩排，字才不會縮到 13px 以下；tick 的線從 callback 左邊通過。
// 高度壓在 9 列內，桌機上才看得到下面的格子圖。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'caller', label: '呼叫端：mod_timer()', kind: 'code', at: [0, 0], span: [4.7, 0.75] },
    { id: 'idx', label: 'calc_wheel_index() → enqueue_timer()', kind: 'code', at: [0, 1.65], span: [4.7, 0.75] },
    { id: 'wheel', label: 'timer_base：pending_map + vectors[576]', kind: 'mem', at: [0, 3.3], span: [4.7, 1.1], value: true },
    { id: 'run', label: '__run_timers()（softirq）', kind: 'code', at: [0, 5.3], span: [4.7, 0.75] },
    { id: 'tick', label: 'tick：run_local_timers()', kind: 'code', at: [0, 8.15], span: [3.1, 0.75] },
    { id: 'cb', label: 'timer 的 callback', kind: 'code', at: [2.3, 6.95], span: [2.4, 1.1], value: true },
  ],
  links: [
    { id: 'add', from: 'caller', to: 'idx', kind: 'call', label: '算格號' },
    { id: 'put', from: 'idx', to: 'wheel', kind: 'mem-w', label: '掛上去' },
    { id: 'raise', from: 'tick', to: 'run', kind: 'signal', off: 0.4, label: '到期了' },
    { id: 'take', from: 'run', to: 'wheel', kind: 'mem-w', label: '摘下到期格' },
    { id: 'fire', from: 'run', to: 'cb', kind: 'call', label: '呼叫' },
  ],
};
