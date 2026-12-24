# build: b1
hbreak vfs_read
continue
printf "ch01 jump_entry size=%d, entries in vmlinux=%ld\n", (int)sizeof(struct jump_entry), ((long)&__stop___jump_table - (long)&__start___jump_table) / sizeof(struct jump_entry)
printf "ch01 sched_switch tracepoint key count=%d\n", __tracepoint_sched_switch.key.key.enabled.counter
printf "ch01 loop_init in init section: %d\n", (char *)loop_init >= (char *)&__init_begin && (char *)loop_init < (char *)&__init_end
