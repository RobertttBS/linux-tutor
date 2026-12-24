# build: b1
hbreak update_vsyscall if vdso_k_time_data->clock_data[0].clock_mode != 0
continue
set $vc = &vdso_k_time_data->clock_data[0]
set $seq0 = $vc->seq
printf "ch05 before: seq even=%d clock_mode=%d mult=%u shift=%u\n", $vc->seq % 2 == 0, $vc->clock_mode, $vc->mult, $vc->shift
printf "ch05 sizeof(struct vdso_clock)=%lu CNTFRQ=%lu Hz, ns per cycle=%u\n", sizeof(*$vc), $CNTFRQ_EL0, $vc->mult >> $vc->shift
set $cyc0 = $vc->cycle_last
finish
printf "ch05 after: seq - before = %u, cycle_last advanced %d\n", $vc->seq - $seq0, $vc->cycle_last > $cyc0
