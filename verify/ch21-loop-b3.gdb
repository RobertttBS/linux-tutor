# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch21-linear.cpio
# 先跑 apps/ch21-lab/build.sh。一百萬圈的迴圈：verifier 算出圈數、把暫存器放寬。
set print address off
python import gdb
tbreak bpf_widen_scev_regs
continue
printf "ch21 widen: header=%d min_header_count=%u max_header_count=%u\n", st->insn_idx, iters->min_header_count, iters->max_header_count
finish
tbreak bpf_prog_new_fd
continue
printf "ch21 linear: verified_insns=%u len=%u jited=%d\n", prog->aux->verified_insns, prog->len, (int)prog->jited
