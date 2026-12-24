#!/bin/sh
# 在 Mac 上執行：apps/ch01-lab/kbuild.sh
# 比對原始碼、B1 的 .config 和實際編出來的 .o。只讀原始碼與 build 目錄。
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh bash -c '
src=/Volumes/LinuxSrc/linux; cd $HOME/build/b1 || exit 1
built=0
for o in $(find . -name "*.o" -not -path "./scripts/*"); do [ -f $src/${o%.o}.c ] && built=$((built+1)); done
echo "ch01 .c in source tree=$(find $src -name "*.c" | wc -l) compiled into B1=$built"
echo "ch01 .config =y: $(grep -c "=y\$" .config) =m: $(grep -c "=m\$" .config)"
grep -E "CONFIG_(EXT4_FS|EXT4_FS_POSIX_ACL|BTRFS_FS|FS_VERITY|FS_DAX)[ =]" .config | sed "s/^/ch01 /"
grep -E "CONFIG_(EXT4_FS|BTRFS_FS)(_MODULE)? " include/generated/autoconf.h | sed "s/^/ch01 /"
echo "ch01 fs/ext4: .c=$(ls $src/fs/ext4/*.c | wc -l) .o=$(ls fs/ext4/*.o | wc -l)"
ls fs/ext4/acl.o fs/ext4/verity.o 2>&1 | sed "s/^/ch01 /"
echo "ch01 fs/btrfs .o=$(find fs/btrfs -name "*.o" 2>/dev/null | wc -l)"
'
