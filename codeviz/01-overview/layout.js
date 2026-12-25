'use strict';
// 兩頁共用的地圖：由上往下排成一欄，相鄰的方塊才有連線，連線都是垂直線。
// 只有 vfs → file 跳過兩個方塊，走右邊的空道；空道要比標籤「CPU 讀 RAM」寬。
// 總高 11.76 列，不要再加高：1200×900 的視窗不捲動就看得到最下面的 file_operations。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'app', label: 'user 程式 (EL0)', kind: 'code', at: [0, 0], span: [4.7, 0.65] },
    { id: 'entry', label: '系統呼叫入口', kind: 'code', at: [0, 1.27], span: [4.7, 0.65] },
    { id: 'vfs', label: 'VFS：vfs_read', kind: 'code', at: [0, 2.54], span: [4.7, 0.85], value: true },
    { id: 'shmem', label: '檔案系統 (tmpfs)', kind: 'code', at: [0, 4.01], span: [3.3, 0.85], value: true },
    { id: 'inode', label: 'struct inode', kind: 'struct', at: [0, 5.48], span: [3.3, 1.44], fields: ['i_fop', 'i_mode'] },
    { id: 'file', label: 'struct file', kind: 'struct', at: [0, 7.54], span: [4.7, 1.8], fields: ['f_op', 'f_inode', 'f_pos'] },
    { id: 'fops', label: 'file_operations', kind: 'struct', at: [0, 9.96], span: [4.7, 1.8], fields: ['read', 'read_iter', 'owner'] },
  ],
  links: [
    { id: 'svc', from: 'app', to: 'entry', kind: 'call', verb: '例外指令', label: 'svc' },
    { id: 'call', from: 'entry', to: 'vfs', kind: 'call' },
    { id: 'getf', from: 'vfs', to: 'file', kind: 'mem-r', off: 0.87 },
    { id: 'fop', from: 'file', to: 'fops', kind: 'mem-r', label: 'f_op' },
    { id: 'copy', from: 'file', to: 'inode', kind: 'mem-r', label: '抄 i_fop' },
    { id: 'set', from: 'shmem', to: 'inode', kind: 'mem-w', label: '填 i_fop' },
    { id: 'jump', from: 'vfs', to: 'shmem', kind: 'call', label: 'read_iter' },
  ],
};
