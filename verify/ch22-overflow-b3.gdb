# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch22-overflow.cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on -device virtio-blk-device,drive=d0
# 先跑 apps/ch22-lab/build.sh。CQ 8 格、交 20 個 NOP 不收：多出來的去哪裡。
set print address off
python
import gdb
n = {"add": 0, "flush": 0}
class A(gdb.Breakpoint):
    def stop(s):
        n["add"] += 1
        o = gdb.parse_and_eval("ocqe")
        if n["add"] in (1, 12):
            print("ch22 io_cqring_add_overflow 第 %d 次 ud=%d ocqe 配到=%d cq.tail=%d" % (n["add"], int(o["cqe"]["user_data"]), int(o) != 0, int(gdb.parse_and_eval("ctx->rings->cq.tail"))))
        return False
class F(gdb.Breakpoint):
    def stop(s):
        n["flush"] += 1
        print("ch22 __io_cqring_overflow_flush 第 %d 次：cq.head=%d cq.tail=%d" % (n["flush"], int(gdb.parse_and_eval("ctx->rings->cq.head")), int(gdb.parse_and_eval("ctx->rings->cq.tail"))))
        return n["flush"] >= 2
A("io_cqring_add_overflow"); F("__io_cqring_overflow_flush")
end
continue
python print("ch22 overflow 總次數=%d" % n["add"])
