'use strict';
const path = require('path');
const { trace, find, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一次冷讀：從 open 到磁碟再回來',
  gist: '名字先變成目錄項目，資料先找快取；快取沒有才組出請求送給磁碟，完成後叫醒等的人。',
  variant: VARIANT, scale: '只畫主線，方框裡的值是本章實驗的數字或示意。', notes: ['錯誤路徑、切割、scheduler 在 code-story 第 3 回到第 5 回。'] });
const add = (key, file, name, sig, text) => {
  const start = find(file, sig);
  T.fn(key, { file, name, start });
  T.anchors({ [key]: [key, find(file, text, start), text] });
};
add('open', 'fs/open.c', 'do_sys_openat2()', 'static int do_sys_openat2(int dfd, const char __user *filename,', 'return FD_ADD(how->flags, do_file_open(dfd, name, &op));');
add('walk', 'fs/namei.c', 'walk_component()', 'static __always_inline const char *walk_component(struct nameidata *nd, int flags)', 'dentry = lookup_fast(nd);');
add('dopen', 'fs/open.c', 'do_dentry_open()', 'static int do_dentry_open(struct file *f,', 'f->f_op = fops_get(inode->i_fop);');
add('vread', 'fs/read_write.c', 'vfs_read()', 'ssize_t vfs_read(struct file *file, char __user *buf, size_t count, loff_t *pos)', 'ret = new_sync_read(file, buf, count, pos);');
add('pages', 'mm/filemap.c', 'filemap_get_pages()', 'static int filemap_get_pages(struct kiocb *iocb, size_t count,', 'page_cache_sync_ra(&ractl, last_index - index);');
add('ra', 'fs/ext4/readpage.c', 'ext4_mpage_readpages()', 'static int ext4_mpage_readpages(struct inode *inode, struct fsverity_info *vi,', 'bio->bi_iter.bi_sector = first_block << (blkbits - 9);');
add('plug', 'block/blk-mq.c', 'blk_mq_submit_bio()', 'void blk_mq_submit_bio(struct bio *bio)', 'blk_add_rq_to_plug(plug, rq);');
add('rq', 'block/blk-mq.c', 'blk_mq_dispatch_rq_list()', 'bool blk_mq_dispatch_rq_list(struct blk_mq_hw_ctx *hctx, struct list_head *list,', 'ret = q->mq_ops->queue_rq(hctx, &bd);');
add('irq', 'drivers/block/virtio_blk.c', 'virtblk_done()', 'static void virtblk_done(struct virtqueue *vq)', 'blk_mq_complete_request(req);');
add('end', 'fs/ext4/readpage.c', '__read_end_io()', 'static void __read_end_io(struct bio *bio)', 'folio_end_read(fi.folio, bio->bi_status == 0);');
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const v = {};
const P = (active, focus = [], set = {}) => { Object.assign(v, set); return { map: { active, focus, values: { ...v } } }; };
const st = (a, text, short, simple, p, extra = {}) => T.step(a, text, { exec: 'narr', short, simple, P: p, ...extra });
st('open', '<code>openat()</code> 進來。先保留 fd 編號；檔案開好後才 <code>fd_install()</code>，別人才看得到。', 'openat', '使用者要打開一個檔案。', P(['sys'], ['vfs']));
st('walk', '逐段查 dentry cache。命中不寫共享資料；沒中才問 ext4。', 'path walk', '一層一層把名字查成目錄項目。', P(['look'], ['dc'], { dc: '/mnt/a/b/c/data' }), { drill: { page: 'walk.html', short: '起點', label: '逐步看 RCU-walk 退回' } });
st('dopen', '<code>do_dentry_open()</code> 把 inode 的函式表抄到 <code>struct file</code>。', '定表', '開檔時就決定之後找誰讀。', P([], ['vfs', 'fs'], { vfs: 'f_op = ext4' }));
st('vread', '<code>read()</code> 依 <code>f_op</code> 分流，ext4 交給通用的 <code>filemap_read()</code>。', 'read', '讀取先走通用流程。', P(['sys'], ['vfs']));
st('pages', '找 page cache。沒有就發起預讀。', '查快取', '手邊有就直接給，沒有才去拿。', P(['page'], ['pc'], { pc: '沒有' }));
st('ra', '通用的預讀已經配好 folio、放進快取。ext4 取出它們，把檔案位移換成 sector，組出 <code>bio</code>。', '組 bio', '檔案系統說出資料在磁碟哪裡。', P(['fill', 'bio'], ['fs'], { pc: 'folio 上鎖', fs: '4 個資料 bio' }));
st('plug', '<code>bio</code> 變成 <code>request</code>，先留在 plug 裡合併。', 'plug', '相鄰的要求先黏在一起。', P(['bio'], ['blk'], { blk: '46 bio → 15 request' }));
st('rq', '離開 plug 後派給 driver 的 <code>queue_rq()</code>。', '派送', '排到位置後交給磁碟。', P(['io'], ['dev'], { dev: 'tag 認領' }));
st('irq', '完成中斷。回到適當的 CPU 收尾。', '中斷', '磁碟說做完了。', P(['irq'], ['blk']));
st('end', '<code>bio</code> 的完成函式（ext4 的 <code>__read_end_io()</code>）呼叫 <code>folio_end_read()</code>：設 uptodate、解鎖、喚醒讀者，<code>read()</code> 把資料複製出去。', '喚醒', '叫醒等資料的人。', P(['wake'], ['pc'], { pc: 'uptodate' }));
T.emit(path.join(__dirname, 'overview.html'));
