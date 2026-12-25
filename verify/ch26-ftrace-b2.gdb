# build: b2
# qemu: -initrd /var/tmp/linux-tutor-ch26-ftrace-b2.cpio
# 案例四：在 module 的函式上下中斷點，數固定工作量（10 個請求）裡各被呼叫幾次。
# 停在第一次讀 stats：不等腳本後段（kmemleak 要睡 24 秒），慢的機器也不會超過 run.sh 的時限
set print address off
set $handle = 0
set $flush = 0
set $put = 0
tbreak do_init_module
continue
printf "ch26 module=%s num_ftrace_callsites=%u\n", mod->name, mod->num_ftrace_callsites
python gdb.execute("add-symbol-file " + __import__("os").environ["HOME"] + "/build/ch26-lab/b2/bug/batch.ko " + str(int(gdb.parse_and_eval("(unsigned long)mod->mem[0].base"))), to_string=True)
break batch_handle
commands
  silent
  set $handle = $handle + 1
  continue
end
break batch_flush
commands
  silent
  set $flush = $flush + 1
  continue
end
break batch_put
commands
  silent
  set $put = $put + 1
  continue
end
tbreak stats_show
continue
printf "ch26 batch_handle=%d batch_flush=%d batch_put=%d\n", $handle, $flush, $put
