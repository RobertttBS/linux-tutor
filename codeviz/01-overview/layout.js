'use strict';
module.exports = {
  boxes: [
    { id: 'app', label: 'user 程式 (EL0)', kind: 'code', at: [0, 0], span: [3, 1.2] },
    { id: 'entry', label: 'system call 入口', kind: 'code', at: [0, 2], span: [3, 1.2] },
    { id: 'vfs', label: 'VFS：vfs_read', kind: 'code', at: [0, 4], span: [3, 1.6], value: true },
    { id: 'file', label: 'struct file', kind: 'struct', at: [3.6, 1], span: [3.6, 2.4], fields: ['f_op', 'f_inode', 'f_pos'] },
    { id: 'inode', label: 'struct inode', kind: 'struct', at: [3.6, 6.4], span: [3.6, 1.8], fields: ['i_fop', 'i_mode'] },
    { id: 'fops', label: 'file_operations', kind: 'struct', at: [7.8, 1], span: [4.2, 2.4], fields: ['read', 'read_iter', 'owner'] },
    { id: 'shmem', label: '檔案系統 (tmpfs)', kind: 'code', at: [8.4, 4.4], span: [3.4, 1.6], value: true },
  ],
  links: [
    { id: 'svc', from: 'app', to: 'entry', kind: 'call', label: 'svc' },
    { id: 'call', from: 'entry', to: 'vfs', kind: 'call' },
    { id: 'getf', from: 'vfs', to: 'file', kind: 'mem-r' },
    { id: 'fop', from: 'file', to: 'fops', kind: 'mem-r', label: 'f_op' },
    { id: 'copy', from: 'file', to: 'inode', kind: 'mem-r', label: '抄 i_fop' },
    { id: 'set', from: 'shmem', to: 'inode', kind: 'mem-w', label: '填 i_fop' },
    { id: 'jump', from: 'vfs', to: 'shmem', kind: 'call', label: 'read_iter' },
  ],
};
