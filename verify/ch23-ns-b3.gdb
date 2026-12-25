# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-ns.cpio
# 先跑 apps/ch23-lab/build.sh。clone 建 namespace、配 PID、setns 換 namespace。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
go("create_new_namespaces", "$x0 != 0")
flags = ev("$x0")
old = cur("->nsproxy").dereference()
print("ch23 ns create_new_namespaces flags=%#x bt=%s" % (flags, bt(3)))
new = finish().dereference()
for f in ["mnt_ns", "uts_ns", "ipc_ns", "pid_ns_for_children", "net_ns", "cgroup_ns"]:
    print("ch23 ns nsproxy->%s %s" % (f, "same" if int(new[f]) == int(old[f]) else "new"))
go("alloc_pid")
pid = finish()
lv = int(pid["level"])
print("ch23 ns alloc_pid level=%d numbers[1].nr=%d numbers[0].nr>1=%d" % (lv, int(pid["numbers"][1]["nr"]), int(pid["numbers"][0]["nr"]) > 1))
go("switch_task_namespaces", "$x1 != 0")
o, n = cur("->nsproxy").dereference(), gdb.parse_and_eval("(struct nsproxy *)$x1").dereference()
print("ch23 ns setns bt=%s" % bt(3))
for f in ["uts_ns", "net_ns", "mnt_ns"]:
    print("ch23 ns setns %s %s" % (f, "same" if int(o[f]) == int(n[f]) else "changed"))
print("ch23 ns setns hostname %s -> %s" % (o["uts_ns"]["name"]["nodename"].string(), n["uts_ns"]["name"]["nodename"].string()))
end
