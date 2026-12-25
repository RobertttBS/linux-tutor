'use strict';
const path = require('path');
const { trace } = require('./project');
const layout = require('./layout');

const T = trace({
  kind: 'overview',
  title: '從 read() 一路找到檔案系統的函式',
  gist: '檔案系統先把自己的函式表放到檔案上，之後讀檔只要照著指標呼叫。',
  lanes: ['user', 'kernel 共同層', '檔案系統'],
  variant: 'Linux 7.4（87b69755cfd3），arm64，build B1',
  scale: '格子裡的值是示意。實例是 initramfs 上的 /init（tmpfs）。',
  notes: ['不含權限檢查、LSM、fsnotify、page cache 內部。', '字元裝置的 open 會用 replace_fops() 換掉 f_op，這裡不展開。'],
});
T.fn('new', { file: 'mm/shmem.c', name: 'shmem inode 初始化', start: 3307, end: 3389 });
T.fn('open', { file: 'fs/open.c', name: 'do_dentry_open()', start: 939, end: 1043 });
T.fn('inv', { file: 'arch/arm64/kernel/syscall.c', name: 'invoke_syscall()', start: 38, end: 58 });
T.fn('ksys', { file: 'fs/read_write.c', name: 'ksys_read()', start: 685 });
T.fn('vfs', { file: 'fs/read_write.c', name: 'vfs_read()', start: 534 });
T.fn('sync', { file: 'fs/read_write.c', name: 'new_sync_read()', start: 463 });
T.fn('shm', { file: 'mm/shmem.c', name: 'shmem_file_read_iter()', start: 3590 });
T.anchors({
  set: ['new', 3365, 'inode->i_fop = &shmem_file_operations;'],
  copy: ['open', 977, 'f->f_op = fops_get(inode->i_fop);'],
  tbl: ['inv', 49, 'syscall_fn = syscall_table[array_index_nospec(scno, sc_nr)];'],
  fd: ['ksys', 687, 'CLASS(fd_pos, f)(fd);'],
  chk: ['vfs', 547, 'if (file->f_op->read)'],
  isync: ['vfs', 550, 'ret = new_sync_read(file, buf, count, pos);'],
  call: ['sync', 473, 'ret = filp->f_op->read_iter(&kiocb, &iter);'],
  run: ['shm', 3612, 'error = shmem_get_folio(inode, index, 0, &folio, SGP_READ);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰把指標放在哪裡', layout });

const v = { 'file.f_op': '—', 'inode.i_fop': '—', 'fops.read': '—', 'fops.read_iter': '—', vfs: '—', shmem: '—' };
const P = (active, focus, extra = {}) => { Object.assign(v, extra); return { map: { active, focus, values: { ...v } } }; };

T.phase('① 建立 inode');
T.step('set', '<code>shmem</code> 建立一般檔案的 inode 時，把自己的表 <code>shmem_file_operations</code> 寫進 <code>inode-&gt;i_fop</code>。', {
  lane: 2, exec: 'narr', short: '填 i_fop', simple: '檔案系統在檔案上貼好「讀它要用哪些函式」。',
  P: P(['set'], ['inode.i_fop'], { 'inode.i_fop': '&shmem_file_operations', 'fops.read': ['NULL', 'ff'], 'fops.read_iter': 'shmem_file_read_iter' }) });
T.phase('② open');
T.step('copy', '<code>do_dentry_open()</code> 把 <code>i_fop</code> 抄進新的 <code>struct file</code> 的 <code>f_op</code>。<code>fops_get()</code> 同時對提供表的 module 加參考。', {
  lane: 1, exec: 'narr', short: '抄到 f_op', simple: '打開檔案時，把那張表的位置抄到這次開啟的紀錄上。',
  P: P(['copy'], ['file.f_op'], { 'file.f_op': '&shmem_file_operations' }) });
T.phase('③ read');
T.step('tbl', '使用者執行 <code>svc</code>。<code>invoke_syscall()</code> 用號碼查 <code>sys_call_table</code>，跳到 <code>__arm64_sys_read</code>。', {
  lane: 1, exec: 'narr', short: '進 kernel', simple: '讀檔請求從唯一的入口進到 kernel。',
  P: P(['svc', 'call'], ['entry'], { vfs: '等待' }) });
T.step('fd', '<code>ksys_read()</code> 用 fd 查到 <code>struct file</code>，再呼叫 <code>vfs_read()</code>。', {
  lane: 1, exec: 'narr', short: '找到 file', simple: '用編號找到剛才打開時建立的紀錄。',
  P: P(['getf'], ['file'], { vfs: 'fd → file' }) });
T.step('chk', '<code>vfs_read()</code> 先看 <code>f_op-&gt;read</code>。它是 <code>NULL</code>，所以不走這條。', {
  lane: 1, exec: 'narr', short: '看 read', simple: '先看表上有沒有舊式的讀取函式，這裡沒有。',
  ask: 'f_op->read 是 NULL。接下來會怎樣？', answer: '走 <code>else if (file-&gt;f_op-&gt;read_iter)</code>，因為圖上 <code>read_iter</code> 有值。',
  P: P(['fop'], ['fops.read'], { vfs: 'read == NULL' }) });
T.step('isync', '有 <code>read_iter</code>，改呼叫 <code>new_sync_read()</code>。它把使用者 buffer 包成 <code>iov_iter</code>。', {
  lane: 1, exec: 'narr', short: '改走新介面', simple: '改用新式讀取，先把目的地包裝好。',
  P: P(['fop'], ['fops.read_iter'], { vfs: 'new_sync_read' }) });
T.step('call', '這一行是間接呼叫。指標的值在第 ① 步決定：<code>shmem_file_read_iter</code>。', {
  lane: 1, exec: 'narr', short: '間接呼叫', simple: '照著表上的指標跳過去，這時才知道實際是哪個函式。',
  deep: '<code>filp-&gt;f_op-&gt;read_iter(&amp;kiocb, &amp;iter)</code> 兩次載入指標，再跳到暫存器裡的位址。靜態搜尋只能列出候選。',
  cite: ['fs/read_write.c', 'ret = filp->f_op->read_iter(&kiocb, &iter);'],
  P: P(['jump'], ['shmem'], { shmem: 'shmem_file_read_iter' }) });
T.step('run', '進到 tmpfs 的實作，開始找 page cache 裡的頁。', {
  lane: 2, exec: 'narr', short: '檔案系統執行', simple: '最後由檔案系統自己的程式把資料拿出來。',
  P: P([], ['shmem'], { shmem: '取 folio' }) });
T.emit(path.join(__dirname, 'overview.html'));
