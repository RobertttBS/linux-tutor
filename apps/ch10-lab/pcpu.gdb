# 由 pcpu.sh 使用
tbreak *(__arm64_exit_to_kernel_mode+60)
continue
set $regs = (struct pt_regs *)$x0
set $g = $regs->pcpu_gprs
set $p = $g & 31
set $o = ($g >> 5) & 31
set $a = ($g >> 10) & 31
printf "ch10 interrupted inside a PCPU GPR critical section: yes=%d\n", $g != 0
printf "gprs=0x%x pcp=x%d off=x%d addr=x%d pc=0x%lx\n", $g, $p, $o, $a, $regs->pc
info symbol $regs->pc
x/6i $regs->pc - 16
printf "ch10 off reg holds this cpu's offset: %d\n", $regs->regs[$o] == __per_cpu_offset[$_thread-1]
if $a != 31
  printf "ch10 addr reg == pcp + off: %d\n", $regs->regs[$a] == $regs->regs[$p] + $regs->regs[$o]
end
