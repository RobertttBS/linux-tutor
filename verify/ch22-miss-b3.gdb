# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch22-paths.cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on,throttling.iops-total=1 -device virtio-blk-device,drive=d0
# 先跑 apps/ch22-lab/build.sh。同一個 READ SQE：page cache 命中和沒命中各走哪些函式。
# 磁碟限速 1 IOPS（QEMU 用真實時間計），第一次嘗試時資料一定還在路上。
# 不能在送出 I/O 和鎖 folio 之間下斷點：停在那裡的時間裡磁碟就讀完了。
set print address off
python
import gdb
W = ["io_read", "io_queue_async", "io_arm_poll_handler", "io_queue_iowq",
     "io_async_buf_func", "io_req_task_submit", "io_complete_rw"]
def ud():
    return int(gdb.parse_and_eval("$req->cqe.user_data"))
def arg(expr):
    return gdb.parse_and_eval(expr)
last = {}
class B(gdb.Breakpoint):
    def __init__(s, fn):
        super().__init__(fn, internal=False); s.fn = fn
    def stop(s):
        try:
            if s.fn in ("io_read",):
                req = arg("req")
            elif s.fn in ("io_queue_async", "io_arm_poll_handler", "io_queue_iowq"):
                req = arg("req")
            elif s.fn == "io_async_buf_func":
                w = arg("wait->private").cast(gdb.lookup_type("struct io_kiocb").pointer())
                print("ch22 ud=%d io_async_buf_func in_task=%d" % (int(w["cqe"]["user_data"]), in_task())); return False
            elif s.fn == "io_req_task_submit":
                req = arg("tw_req.req")
            else:
                return False
        except gdb.error as e:
            print("error", s.fn, e); return False
        u = int(req["cqe"]["user_data"])
        if u not in (1, 2):
            return False
        extra = ""
        if s.fn == "io_read":
            cur[0] = u
            extra = " nonblock=%d" % (1 if int(arg("issue_flags")) & (1 << 31) else 0)
        line = "ch22 ud=%d %s%s" % (u, s.fn, extra)
        if last.get("l") != line:
            print(line)
        last["l"] = line
        return False
cur = [0]
def in_task():
    cur_t = gdb.parse_and_eval("((struct task_struct *)$SP_EL0)")
    cnt = int(cur_t["thread_info"]["preempt"]["count"])
    return 0 if cnt & 0x00ffff00 else 1
end
python
for f in W:
    B(f)
end
# fsync（user_data=4）時 A、B 都做完了
break io_fsync
continue
