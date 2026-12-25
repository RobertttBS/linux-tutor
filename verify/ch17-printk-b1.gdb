# build: b1
# 開機完成時：console loglevel、ring buffer 大小、console 旗標
set print address off
tbreak run_init_process
continue
printf "ch17 console_printk current=%d default=%d minimum=%d boot_default=%d\n", console_printk[0], console_printk[1], console_printk[2], console_printk[3]
printf "ch17 log_buf_len=%u desc_count=%lu text_ring=%lu\n", log_buf_len, 1UL << prb->desc_ring.count_bits, 1UL << prb->text_data_ring.size_bits
set $c = (struct console *)((char *)console_list.first - (unsigned long)&((struct console *)0)->node)
printf "ch17 console %s%d flags=0x%x CON_NBCON=%d write_atomic=%d write_thread=%d kthread=%d\n", $c->name, $c->index, $c->flags, ($c->flags & CON_NBCON) != 0, $c->write_atomic != 0, $c->write_thread != 0, $c->kthread != 0
printf "ch17 printk_kthreads_running=%d\n", printk_kthreads_running
