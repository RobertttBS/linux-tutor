# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch23-user.cpio
# 先跑 apps/ch23-lab/build.sh。三次 sethostname 的權限檢查，和寫進去的 uid_map。
set print address off
set print thread-events off
source apps/ch23-lab/gdb.py
python
def sethost(tag):
    go("__arm64_sys_sethostname")
    go("cap_capable")
    cred = gdb.parse_and_eval("(struct cred *)$x0")
    tl = ev("((struct user_namespace *)$x1)->ns.__ns_ref.refs.counter") and ev("((struct user_namespace *)$x1)->level")
    cl, cap = int(cred["user_ns"]["level"]), ev("$x2")
    eff = int(cred["cap_effective"]["val"]) >> cap & 1
    ret = int(finish())
    print("ch23 user %s: target_ns->level=%d cred->user_ns->level=%d cap=%d in_cap_effective=%d cap_capable=%d" % (tag, tl, cl, cap, eff, ret))
sethost("before")
go("create_user_ns")
new = gdb.parse_and_eval("(struct cred *)$x0")
finish()
u = new["user_ns"]
print("ch23 user create_user_ns level=%d owner=%d parent->level=%d" % (int(u["level"]), int(u["owner"]["val"]), int(u["parent"]["level"])))
sethost("unshared-user")
sethost("unshared-uts")
go("map_write", "$x4 == 7")
done = False
while not done:
    m = gdb.parse_and_eval("(struct uid_gid_map *)$x5")
    r = int(finish())
    if r > 0:
        e = m["extent"][0]
        print("ch23 user uid_map first=%d lower_first=%d count=%d" % (int(e["first"]), int(e["lower_first"]), int(e["count"])))
        done = True
    else:
        print("ch23 user map_write ret=%d" % r)
        go("map_write", "$x4 == 7")
end
