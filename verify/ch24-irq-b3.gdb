# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu max -initrd /var/tmp/linux-tutor-ch24-irqfd.cpio
# 先跑 apps/ch24-lab/build.sh。user 寫 irqfd 之後，SPI 32 怎麼一路走到 list register。
set print address off
set print thread-events off
python
def reg(n):
    return int(gdb.parse_and_eval("$" + n)) & (2**64 - 1)
gdb.execute("tbreak irqfd_wakeup")
gdb.execute("continue")
print("ch24 irq irqfd_wakeup")
for f in ["vgic_irqfd_set_irq", "kvm_vgic_inject_irq", "vgic_queue_irq_unlock", "vgic_v3_populate_lr"]:
    gdb.execute("tbreak " + f)
gdb.execute("tbreak irqfd_inject")
for i in range(4):
    gdb.execute("continue")
    fr = gdb.selected_frame().name()
    extra = ""
    if fr == "kvm_vgic_inject_irq":
        extra = " intid=%d level=%d" % (reg("x2") & 0xffffffff, reg("x3") & 1)
    if fr == "vgic_v3_populate_lr":
        irq = gdb.parse_and_eval("(struct vgic_irq *)$x1")
        lr_no = reg("x2") & 0xffffffff
        vcpu = gdb.parse_and_eval("(struct kvm_vcpu *)$x0")
        gdb.execute("finish", to_string=True)
        v = int(vcpu["arch"]["vgic_cpu"]["vgic_v3"]["vgic_lr"][lr_no])
        extra = " intid=%d LR%d: vINTID=%d pending=%d group1=%d" % (int(irq["intid"]), lr_no, v & 0xffffffff, (v >> 62) & 1, (v >> 60) & 1)
    print("ch24 irq %s%s" % (fr, extra))
end
