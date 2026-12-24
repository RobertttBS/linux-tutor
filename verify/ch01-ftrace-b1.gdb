# build: b1
python import subprocess
hbreak vfs_read
continue
x/3i vfs_read
printf "ch01 running vfs_read+0 = %08x, +4 = %08x\n", ((unsigned int *)vfs_read)[0], ((unsigned int *)vfs_read)[1]
