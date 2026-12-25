# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch22-defer.cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on -device virtio-blk-device,drive=d0
# 先跑 apps/ch22-lab/build.sh。同一個 pipe read，預設和 DEFER_TASKRUN 的完成各走哪條路。
set print address off
break do_pipe2
python
import gdb
def who():
    return gdb.parse_and_eval("((struct task_struct *)$SP_EL0)->comm").string()
def in_task():
    c = int(gdb.parse_and_eval("((struct task_struct *)$SP_EL0)->thread_info.preempt.count"))
    return 0 if c & 0x00ffff00 else 1
class B(gdb.Breakpoint):
    def stop(s):
        f = gdb.newest_frame()
        if who() != "uring":
            return False
        n, up = f.name(), []
        g = f.older()
        while g and len(up) < 12:
            up.append(g.name()); g = g.older()
        extra = ""
        if n == "io_req_local_work_add" or n == "io_req_normal_work_add":
            via = [x for x in up if x in ("io_poll_wake", "pipe_write", "anon_pipe_write")]
            extra = " in_task=%d 來自 %s" % (in_task(), " <- ".join(via))
        if n == "__io_run_local_work":
            via = [x for x in up if x in ("__arm64_sys_io_uring_enter", "do_notify_resume", "task_work_run")]
            if "__arm64_sys_io_uring_enter" not in via:
                return False
            extra = " 來自 %s" % " <- ".join(via)
        if n == "tctx_task_work":
            via = [x for x in up if x in ("do_notify_resume", "task_work_run", "__arm64_sys_write", "exit_to_user_mode_loop")]
            extra = " 來自 %s" % " <- ".join(via)
        print("ch22 %s%s" % (n, extra))
        return False
for x in ("io_req_local_work_add", "io_req_normal_work_add", "tctx_task_work", "__io_run_local_work"):
    B(x)
end
continue
delete 1
continue
