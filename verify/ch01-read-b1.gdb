# build: b1
hbreak vfs_read
continue
printf "ch01 vfs_read name=%s\n", file->f_path.dentry->d_name.name
python f=gdb.newest_frame()
python names=[]
python exec("while f: names.append(f.name()); f=f.older()")
python print("ch01 chain: " + " <- ".join(n for n in names if n))
printf "ch01 f_op==shmem_file_operations: %d\n", file->f_op == &shmem_file_operations
printf "ch01 f_op==i_fop: %d\n", file->f_op == file->f_inode->i_fop
printf "ch01 has read=%d has read_iter=%d\n", file->f_op->read != 0, file->f_op->read_iter != 0
hbreak shmem_file_read_iter
continue
printf "ch01 stopped in %s\n", "shmem_file_read_iter"
bt
frame 1
python print("ch01 caller: " + gdb.selected_frame().name())
