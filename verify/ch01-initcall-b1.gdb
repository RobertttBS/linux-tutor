# build: b1
hbreak loop_init
continue
printf "ch01 built-in: stopped in loop_init, initcall count=%ld, device level=%ld\n", ((long)&__initcall_end - (long)&__initcall_start) / 4, ((long)&__initcall7_start - (long)&__initcall6_start) / 4
frame 1
python print("ch01 caller 1: " + gdb.selected_frame().name())
frame 2
python print("ch01 caller 2: " + gdb.selected_frame().name())
frame 3
python print("ch01 caller 3: " + gdb.selected_frame().name())
