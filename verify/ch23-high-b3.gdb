# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-mem-high.cpio
# 先跑 apps/ch23-lab/build.sh。超過 memory.high：配置者自己回收、睡一下，沒有 OOM。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("__mem_cgroup_handle_over_high")
p = cur("")
print("ch23 high over_high pages>0=%d bt=%s" % (int(p["memcg_nr_pages_over_high"]) > 0, bt(3)))
go("schedule_timeout_killable")
print("ch23 high sleep: jiffies>HZ/100=%d jiffies<=2*HZ=%d bt=%s" % (ev("$x0") > 2, ev("$x0") <= 500, bt(2)))
end
