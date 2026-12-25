# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu cortex-a57 -initrd /var/tmp/linux-tutor-ch24-mmio.cpio
# 先跑 apps/ch24-lab/build.sh。nVHE：host kernel 在 EL1，要用 HVC 請 EL2 的小程式代為切換。
set print address off
set print thread-events off
python
def reg(n):
    return int(gdb.parse_and_eval("$" + n)) & (2**64 - 1)
gdb.execute("tbreak kvm_arch_vcpu_ioctl_run")
gdb.execute("continue")
print("ch24 nvhe kvm_arch_vcpu_ioctl_run EL%d" % ((reg("cpsr") >> 2) & 3))
gdb.execute("tbreak handle_exit")
gdb.execute("continue")
print("ch24 nvhe handle_exit EL%d" % ((reg("cpsr") >> 2) & 3))
import subprocess
syms = {l.split()[2] for l in subprocess.check_output(["nm", gdb.current_progspace().filename], text=True).splitlines() if len(l.split()) == 3}
for s in ["__guest_enter", "__kvm_nvhe___guest_enter", "__kvm_nvhe___kvm_vcpu_run", "__kvm_vcpu_run"]:
    print("ch24 nvhe nm %s: %d" % (s, s in syms))
end
