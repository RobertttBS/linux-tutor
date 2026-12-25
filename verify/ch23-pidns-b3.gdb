# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-pidns.cpio
# 先跑 apps/ch23-lab/build.sh。PID namespace 的 init 結束時清場。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("zap_pid_ns_processes")
ns = gdb.parse_and_eval("(struct pid_namespace *)$x0")
a = int(ns["pid_allocated"])
print("ch23 pidns zap level=%d pids=%d PIDNS_ADDING=%d bt=%s" % (int(ns["level"]), a & 0x7fffffff, a >> 31 & 1, bt(3)))
end
