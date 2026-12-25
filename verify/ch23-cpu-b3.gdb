# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-cpu.cpio
# 先跑 apps/ch23-lab/build.sh。cpu.max：記帳時發現沒額度，task 回 user 前才離開 runqueue。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("throttle_cfs_rq")
print("ch23 cpu throttle_cfs_rq bt=%s" % bt(3))
go("throttle_cfs_rq_work")
p = cur("")
print("ch23 cpu work: throttled=%d on_rq=%d bt=%s" % (int(p["throttled"]), int(p["se"]["on_rq"]), bt(3)))
pa = int(p)
gdb.execute("tbreak unthrottle_cfs_rq")
gdb.execute("continue")
cfs = gdb.parse_and_eval("(struct cfs_rq *)$x0")
p = gdb.parse_and_eval("(struct task_struct *)%d" % pa)
print("ch23 cpu at unthrottle: throttled=%d on_rq=%d" % (int(p["throttled"]), int(p["se"]["on_rq"])))
print("ch23 cpu unthrottle: in limbo list=%d" % (int(cfs["throttled_limbo_list"]["next"]) != int(cfs["throttled_limbo_list"].address)))
t = bt(8)
# 本地直接呼叫，或經 IPI 在該 CPU 上做
print("ch23 cpu unthrottle via period timer or its IPI=%d" % ("distribute_cfs_runtime" in t or "__cfsb_csd_unthrottle" in t))
end
