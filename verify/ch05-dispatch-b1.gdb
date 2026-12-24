# build: b1
hbreak __arm64_sys_write
continue
set $r = (struct pt_regs *)$x0
printf "ch05 __arm64_sys_write: orig_x0=%lu regs[2]=%lu syscallno=%d\n", $r->orig_x0, $r->regs[2], $r->syscallno
echo ch05 sys_call_table[64] = 
output sys_call_table[64]
echo \n
echo ch05 sys_call_table[0x1d8] = 
output sys_call_table[0x1d8]
echo \n
printf "ch05 table bytes=%lu entries=%lu\n", sizeof(sys_call_table), sizeof(sys_call_table)/sizeof(sys_call_table[0])
