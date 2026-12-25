# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch22-sqpoll.cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on -device virtio-blk-device,drive=d0
# 先跑 apps/ch22-lab/build.sh。SQPOLL 時，是哪個 thread 在提交；閒置多久（jiffies）。
set print address off
break io_submit_sqes
continue
python
import gdb
cur = gdb.parse_and_eval("((struct task_struct *)$SP_EL0)->comm").string()
print("ch22 io_submit_sqes 在 %s 裡執行（名字去掉 pid），nr=%d" % (cur.rsplit("-", 1)[0], int(gdb.parse_and_eval("nr"))))
print("ch22 sq_thread_idle=%d jiffies，CONFIG_HZ=%d" % (int(gdb.parse_and_eval("ctx->sq_thread_idle")), 250))
