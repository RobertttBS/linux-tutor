# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu max -initrd /var/tmp/linux-tutor-ch24-mmio.cpio
# 先跑 apps/ch24-lab/build.sh。VHE：進出 guest 前後 CPU 在哪一層，HCR_EL2.TGE、VBAR_EL2 怎麼換。
set print address off
set print thread-events off
python
def reg(n):
    return int(gdb.parse_and_eval("$" + n)) & (2**64 - 1)
def show(where):
    hcr = reg("HCR_EL2")
    print("ch24 vhe %-24s EL%d TGE=%d VM=%d vttbr_set=%d vbar=%s" % (where, (reg("cpsr") >> 2) & 3,
          (hcr >> 27) & 1, hcr & 1, reg("VTTBR_EL2") != 0,
          gdb.execute("info symbol %d" % reg("VBAR_EL2"), to_string=True).split()[0]))
gdb.execute("tbreak kvm_arch_vcpu_ioctl_run")
gdb.execute("continue")
show("kvm_arch_vcpu_ioctl_run")
import subprocess
# DWARF 裡 nVHE 那份 entry.S 也叫 __guest_enter，直接用 nm 取 VHE 那份的位址
nm = dict((l.split()[2], l.split()[0]) for l in subprocess.check_output(["nm", gdb.current_progspace().filename], text=True).splitlines() if len(l.split()) == 3)
gdb.execute("tbreak *0x" + nm["__guest_enter"])
gdb.execute("continue")
show("__guest_enter")
gdb.execute("tbreak *0x" + nm["__guest_exit"])
gdb.execute("continue")
show("__guest_exit")
gdb.execute("tbreak handle_exit")
gdb.execute("continue")
show("handle_exit")
end
