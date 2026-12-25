# build: b2
# qemu: -initrd /var/tmp/linux-tutor-ch26-kasan-b2.cpio
# 案例二：第一份 KASAN 回報的參數與 shadow 位元組，以及回報之後的全域狀態
set print address off
tbreak kasan_report if $_streq(((struct task_struct *)$SP_EL0)->comm, "test")
continue
set $sh = (unsigned char *)(($x0 >> 3) + 0xdfff800000000000)
printf "ch26 report: size=%lu write=%d addr_align16=%lu\n", $x1, $x2 & 1, $x0 & 7
printf "ch26 shadow at addr: %02x %02x %02x %02x\n", $sh[0], $sh[1], $sh[2], $sh[3]
printf "ch26 before: debug_locks=%d tainted=%lu\n", debug_locks, tainted_mask
tbreak kernel_power_off
continue
printf "ch26 after: debug_locks=%d taint_B=%d kasan_reported=%lu\n", debug_locks, (tainted_mask >> 5) & 1, kasan_flags & 1
