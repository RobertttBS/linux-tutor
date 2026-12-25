# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu max -initrd /var/tmp/linux-tutor-ch24-fault.cpio
# 先跑 apps/ch24-lab/build.sh。guest 第一次碰到新 page：guest abort → user_mem_abort → 建 stage-2 對映。
set print address off
set print thread-events off
python
gdb.execute("tbreak kvm_arch_vcpu_ioctl_run")
gdb.execute("continue")
gdb.execute("hbreak kvm_s2_fault_map")
gdb.execute("hbreak kvm_pgtable_stage2_map")
seen = set()
while len(seen) < 3:
    gdb.execute("continue")
    if gdb.selected_frame().name() == "kvm_s2_fault_map":
        continue
    ipa, size, prot = (int(gdb.parse_and_eval("$x%d" % i)) for i in (1, 2, 4))
    if ipa in seen:
        continue
    seen.add(ipa)
    print("ch24 s2 map ipa=0x%x size=0x%x R=%d W=%d X=%d" % (ipa, size, (prot >> 2) & 1, (prot >> 1) & 1, prot & 1))
end
