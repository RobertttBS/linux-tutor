# build: b1
# qemu: -cpu max
# 同一個 ihold()：alternatives 套用前（start_kernel）與開機完成後（run_init_process）
hbreak start_kernel
continue
printf "ch09 max before: ihold+8 = 0x%08x  ldaddal@+20 = 0x%08x\n", *(unsigned int *)((char *)ihold + 8), *(unsigned int *)((char *)ihold + 20)
echo ch09 insn: 
x/i (char *)ihold + 8
delete
hbreak run_init_process
continue
printf "ch09 max after:  ihold+8 = 0x%08x\n", *(unsigned int *)((char *)ihold + 8)
echo ch09 insn: 
x/i (char *)ihold + 8
