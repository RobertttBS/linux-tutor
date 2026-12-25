# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch22-rings.cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on -device virtio-blk-device,drive=d0
# 先跑 apps/ch22-lab/build.sh。8 個 NOP 一次交進去：ring 的大小、核心看到的 index、每個請求在哪裡完成。
set print address off
break io_submit_sqes
continue
printf "ch22 sq_entries=%u cq_entries=%u sizeof(io_uring_sqe)=%d sizeof(io_uring_cqe)=%d sizeof(io_kiocb)=%d\n", ctx->sq_entries, ctx->cq_entries, (int)sizeof(struct io_uring_sqe), (int)sizeof(struct io_uring_cqe), (int)sizeof(struct io_kiocb)
printf "ch22 io_submit_sqes: nr=%u sq.tail=%u sq.head=%u cached_sq_head=%u\n", nr, ctx->rings->sq.tail, ctx->rings->sq.head, ctx->cached_sq_head
delete
python
import gdb
class B(gdb.Breakpoint):
    def __init__(s, fn):
        super().__init__(fn); s.n = 0
    def stop(s):
        s.n += 1
        return False
a = B("io_nop")
class I(gdb.Breakpoint):
    def stop(s):
        r = gdb.parse_and_eval("req")
        f = int(gdb.parse_and_eval("issue_flags")) & 0xffffffff
        if int(r["cqe"]["user_data"]) in (100, 107):
            print("ch22 io_issue_sqe ud=%d NONBLOCK=%d COMPLETE_DEFER=%d INLINE=%d uring_lock_held=%d" % (
                int(r["cqe"]["user_data"]), f >> 31 & 1, f & 1, f >> 4 & 1,
                1 if int(r["ctx"]["uring_lock"]["owner"]["counter"]) else 0))
        return False
I("io_issue_sqe")
end
break __io_submit_flush_completions
continue
python print("ch22 第一次 flush 前：io_nop 已呼叫 %d 次，cq.tail=%d" % (a.n, int(gdb.parse_and_eval("ctx->rings->cq.tail"))))
finish
printf "ch22 flush 之後 cq.tail=%u sq.head=%u\n", ctx->rings->cq.tail, ctx->rings->sq.head
