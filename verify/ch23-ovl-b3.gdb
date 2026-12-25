# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-rootfs.cpio
# 先跑 apps/ch23-lab/build.sh。overlayfs 的 copy-up、whiteout，和 pivot_root。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("ovl_copy_up_one")
d = gdb.parse_and_eval("(struct dentry *)$x1")
print("ch23 ovl copy_up name=%s flags&O_ACCMODE=%d bt=%s" % (d["__d_name"]["name"].string(), ev("$x2") & 3, bt(4)))
go("ovl_whiteout")
print("ch23 ovl whiteout bt=%s" % bt(3))
go("path_pivot_root")
r = int(finish())
print("ch23 ovl path_pivot_root=%d" % r)
end
