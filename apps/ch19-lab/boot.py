# verify/ch19-*.gdb 共用：run.sh 開的 QEMU 沒有帶使用者空間程式，
# 所以先 detach，自己開一台把 tcplab 當 /test 的 QEMU 再接上去。腳本最後要 `kill`。
import gdb, os, shutil, subprocess, tempfile, time

gdb.execute("detach")
d = tempfile.mkdtemp(prefix="ch19gdb.")
subprocess.run(["gcc", "-static", "-O2", "-o", d + "/tcplab", "apps/ch19-lab/tcplab.c"], check=True)
sock = d + "/gdb.sock"
subprocess.Popen("exec timeout 150 tools/qemu.sh b3 -S -gdb unix:%s,server=on,wait=off "
                 "</dev/null >%s/qemu.log 2>&1" % (sock, d),
                 shell=True, env=dict(os.environ, TEST=d + "/tcplab"))
for _ in range(100):
    if os.path.exists(sock):
        break
    time.sleep(0.1)
gdb.execute("target remote " + sock)

def ctx(tag):
    c = int(gdb.parse_and_eval("((struct task_struct *)$SP_EL0)->thread_info.preempt.count"))
    print("ch19 %s in_serving_softirq=%d" % (tag, (c >> 8) & 1))

def bt(tag, n=8):
    f, names = gdb.newest_frame(), []
    while f and len(names) < n:
        names.append(f.name() or "?")
        f = f.older()
    print("ch19 %s bt %s" % (tag, " <- ".join(names)))

def ev(e):
    return int(gdb.parse_and_eval(e))

def quit_qemu():
    try:
        gdb.execute("kill")
    except gdb.error:
        pass
    shutil.rmtree(d, ignore_errors=True)
