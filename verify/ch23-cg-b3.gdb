# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-cg.cpio
# 先跑 apps/ch23-lab/build.sh。cgroup 搬移的檢查、css_set 的共用、fork 繼承、pids 上限。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
for i in range(3):
    go("cgroup_migrate_vet_dst")
    dst = gdb.parse_and_eval("(struct cgroup *)$x0")
    name, sc = dst["kn"]["name"].string(), int(dst["subtree_control"])
    r = int(finish())
    print("ch23 cg vet_dst dst=%s subtree_control!=0=%d ret=%d" % (name, sc != 0, r))
go("cgroup_post_fork")
child = int(gdb.parse_and_eval("$x0"))
parent_cs = int(cur("->cgroups"))
finish()
child_cs = int(gdb.parse_and_eval("((struct task_struct *)%d)->cgroups" % child))
print("ch23 cg fork child->cgroups==parent->cgroups=%d" % (child_cs == parent_cs))
go("pids_can_fork")
r = int(finish())
while r == 0:
    go("pids_can_fork")
    r = int(finish())
print("ch23 cg pids_can_fork=%d" % r)
end
