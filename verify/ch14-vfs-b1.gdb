# build: b1
# 開機執行 /init 時：VFS 四個物件的大小、dentry 前段欄位位置，和 open("/init") 走到的物件
tbreak run_init_process
continue
printf "ch14 sizeof super_block=%lu inode=%lu dentry=%lu file=%lu\n", sizeof(struct super_block), sizeof(struct inode), sizeof(struct dentry), sizeof(struct file)
printf "ch14 dentry offsets d_seq=%lu d_hash=%lu d_parent=%lu d_name=%lu d_inode=%lu d_shortname=%lu d_lockref=%lu\n", (unsigned long)&((struct dentry *)0)->d_seq, (unsigned long)&((struct dentry *)0)->d_hash, (unsigned long)&((struct dentry *)0)->d_parent, (unsigned long)&((struct dentry *)0)->d_name, (unsigned long)&((struct dentry *)0)->d_inode, (unsigned long)&((struct dentry *)0)->d_shortname, (unsigned long)&((struct dentry *)0)->d_lockref
tbreak do_dentry_open
continue
set $f = (struct file *)$x0
set $d = $f->__f_path.dentry
set $i = $d->d_inode
printf "ch14 open name=%s parent=%s sb->s_type=%s\n", $d->d_shortname.string, $d->d_parent->d_shortname.string, $i->i_sb->s_type->name
printf "ch14 i_mode=0%o i_size>0: %d\n", $i->i_mode, $i->i_size > 0
printf "ch14 i_op: "
info symbol $i->i_op
printf "ch14 i_fop: "
info symbol $i->i_fop
printf "ch14 s_op: "
info symbol $i->i_sb->s_op
printf "ch14 a_ops: "
info symbol $i->i_mapping->a_ops
