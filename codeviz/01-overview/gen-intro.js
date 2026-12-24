'use strict';
const path = require('path');
const { trace, stepOf } = require('./project');
const layout = require('./layout');

const T = trace({
  kind: 'intro',
  title: '函式指標讀檔：先認角色',
  gist: '檔案系統登記一張函式表，每次讀檔都照著表上的指標走。',
  variant: 'Linux 7.4（87b69755cfd3），arm64，build B1',
  scale: '只畫讀檔需要的角色。',
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout });
const snap = (active, focus, values) => ({ map: { active, focus, values } });

T.step(null, '<code>read()</code> 是使用者程式發出的 system call。它只帶一個編號 fd、一塊 buffer 和長度。', {
  exec: 'concept', short: '使用者', simple: '程式只說：從這個編號讀一些資料給我。', P: snap(['svc'], ['app'], {}) });
T.step(null, '核心的入口把請求交給 VFS（virtual file system，虛擬檔案系統層）。VFS 不認得任何具體的檔案系統。', {
  exec: 'concept', short: 'VFS', simple: '中間有一層只處理「檔案」這個共同概念。', P: snap(['call'], ['vfs'], {}) });
T.step(null, '每次開啟檔案會建立一個 <code>struct file</code>。它有一個欄位 <code>f_op</code>。', {
  exec: 'concept', short: 'struct file', simple: '每次開檔都有一張紀錄，上面寫著要用哪一張函式表。', P: snap(['getf'], ['file'], { 'file.f_op': '?' }) });
T.step(null, '函式表的型別是 <code>struct file_operations</code>：每個欄位是一個函式指標。', {
  exec: 'concept', short: '函式表', simple: '表上每一格指向一個做事的函式。', P: snap(['fop'], ['fops'], { 'fops.read_iter': '指向某函式' }) });
T.step(null, 'inode 代表磁碟或記憶體上的檔案本身。它的 <code>i_fop</code> 由建立它的檔案系統填好。', {
  exec: 'concept', short: 'inode', simple: '檔案本身也帶著一份表的位置，打開時抄過去。', P: snap(['set', 'copy'], ['inode'], { 'inode.i_fop': '某張表' }) });
T.step(null, 'tmpfs、ext4、proc 各有自己的表。VFS 的程式只寫一次。', {
  exec: 'concept', short: '多種實作', simple: '換一種檔案系統，只換表，共同層不用改。',
  ask: 'VFS 要怎麼知道這個檔案屬於哪個檔案系統？', answer: '它不需要知道。圖上 <code>f_op</code> 指向的表已經決定了函式。',
  P: snap(['jump'], ['shmem'], {}) });
T.step(null, '接下來用一個實例走一次。', {
  exec: 'concept', short: '下一步', simple: '現在沿著指標走一遍。',
  ask: '同一個行程開了兩個不同檔案系統的檔案，兩次 read() 在 VFS 裡走的程式一樣嗎？', answer: '走到間接呼叫之前都一樣；分岔點是圖上的 <code>read_iter</code> 那一條箭頭。',
  link: { href: stepOf(path.join(__dirname, 'overview.html'), '填 i_fop'), label: '下一頁：實際走一次' },
  P: snap([], ['fops'], {}) });
T.emit(path.join(__dirname, 'intro.html'));
