# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-mem-max.cpio
# 先跑 apps/ch23-lab/build.sh。超過 memory.max：回收、重試、memcg OOM。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("try_to_free_mem_cgroup_pages")
m = gdb.parse_and_eval("(struct mem_cgroup *)$x0")
print("ch23 mem first reclaim: cgroup=%s usage=%d max=%d nr_pages=%d bt=%s" % (m["css"]["cgroup"]["kn"]["name"].string(), int(m["memory"]["usage"]["counter"]), int(m["memory"]["max"]), ev("$x1"), bt(3)))
n = 1
class Count(gdb.Breakpoint):
    def stop(self):
        global n
        n += 1
        return False
c = Count("try_to_free_mem_cgroup_pages", internal=True)
go("mem_cgroup_out_of_memory")
c.delete()
m = gdb.parse_and_eval("(struct mem_cgroup *)$x0")
print("ch23 mem oom: reclaim_calls>16=%d order=%d margin=%d bt=%s" % (n > 16, ev("$x2"), int(m["memory"]["max"]) - int(m["memory"]["usage"]["counter"]), bt(2)))
print("info reclaim_calls=%d" % n)
go("oom_kill_process")
oc = gdb.parse_and_eval("(struct oom_control *)$x0")
v = oc["chosen"]
print("ch23 mem oom_kill_process victim=%s same_as_current=%d memcg=%s totalpages=%d" % (v["comm"].string(), int(v) == int(cur("")), oc["memcg"]["css"]["cgroup"]["kn"]["name"].string(), int(oc["totalpages"])))
end
