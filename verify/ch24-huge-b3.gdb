# build: b3
# qemu: -M virt,virtualization=on,gic-version=3 -cpu max -initrd /var/tmp/linux-tutor-ch24-huge.cpio
# 先跑 apps/ch24-lab/build.sh。同樣的程式，host 記憶體改用 MADV_HUGEPAGE：一次對映 2 MiB。
set print address off
set print thread-events off
python
gdb.execute("tbreak kvm_arch_vcpu_ioctl_run")
gdb.execute("continue")
gdb.execute("hbreak kvm_s2_fault_map")
gdb.execute("hbreak kvm_pgtable_stage2_map")
seen = set()
while len(seen) < 2:
    gdb.execute("continue")
    if gdb.selected_frame().name() == "kvm_s2_fault_map":
        continue
    ipa, size, prot = (int(gdb.parse_and_eval("$x%d" % i)) for i in (1, 2, 4))
    if ipa in seen:
        continue
    seen.add(ipa)
    print("ch24 s2 map ipa=0x%x size=0x%x R=%d W=%d X=%d" % (ipa, size, (prot >> 2) & 1, (prot >> 1) & 1, prot & 1))
end
