# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch21-life.cpio
# 先跑 apps/ch21-lab/build.sh。一支程式從載入到釋放，refcnt 怎麼變。
set print address off
python
import gdb
def chain(n=4):
    f, out = gdb.newest_frame(), []
    while f and len(out) < n:
        out.append(f.name()); f = f.older()
    return " <- ".join(out)
end
# count 之前 libbpf 會先載入幾支很小的探測程式，用名字過濾
break bpf_prog_new_fd if $_streq(prog->aux->name, "count")
continue
printf "ch21 new_fd: name=%s len=%u jited=%d jited_len=%u refcnt=%ld\n", prog->aux->name, prog->len, (int)prog->jited, prog->jited_len, prog->aux->refcnt.counter
set $p = prog
delete
break __bpf_prog_put if prog == $p
break bpf_prog_put_deferred if work == &$p->aux->work
python
def st():
    return int(gdb.parse_and_eval("$p->aux->refcnt.counter"))
def stop():
    gdb.execute("continue")
    f = gdb.newest_frame()
    return f.name(), chain(5)
last = None
for i in range(12):
    name, c = stop()
    line = "ch21 %s refcnt=%d  %s" % (name, st(), c)
    if line != last:
        print(line)
    last = line
    if name == "bpf_prog_put_deferred":
        break
end
