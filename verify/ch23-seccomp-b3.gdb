# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-seccomp.cpio
# 先跑 apps/ch23-lab/build.sh。filter 在 syscall 進入時執行；常數 allow 的 syscall 記在 bitmap。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("__seccomp_filter")
nr = ev("$x0")
f = cur("->seccomp.filter").dereference()
bm = f["cache"]["allow_native"]
bit = lambda s: int(bm[s // 64]) >> (s % 64) & 1
print("ch23 seccomp first filtered syscall=%d" % nr)
print("ch23 seccomp cache bit mkdirat(34)=%d getpid(172)=%d" % (bit(34), bit(172)))
end
