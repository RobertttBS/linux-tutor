# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu max -initrd /var/tmp/linux-tutor-ch24-mmio.cpio
# 先跑 apps/ch24-lab/build.sh。mmio 情境的每一次 trap：原因（EC）、handler 的回傳值、MMIO 走哪裡。
# IRQ exit 的次數和時序有關，不印。
set print address off
set print thread-events off
python
gdb.execute("tbreak kvm_arch_vcpu_ioctl_run")
gdb.execute("continue")
gdb.execute("hbreak handle_exit")
seen = None
n = 0
while n < 6:
    gdb.execute("continue")
    vcpu = gdb.parse_and_eval("(struct kvm_vcpu *)$x0")
    code = int(gdb.parse_and_eval("(int)$x1")) & 0xf
    if code != 2:          # ARM_EXCEPTION_TRAP
        continue
    ec = int(vcpu["arch"]["fault"]["esr_el2"]) >> 26
    key = int(vcpu["stat"]["exits"])
    if key == seen:        # QEMU 在中斷返回後可能重停在同一個硬體斷點
        continue
    seen = key
    gdb.execute("finish", to_string=True)
    ret = int(gdb.parse_and_eval("(int)$x0"))
    reason = int(vcpu["run"]["exit_reason"]) if ret == 0 else -1
    print("ch24 trap EC=0x%02x handle_exit=%d%s" % (ec, ret, "" if ret else " exit_reason=%d" % reason))
    n += 1
end
