# build: b2
# qemu: -initrd /var/tmp/linux-tutor-ch26-ftrace-b2.cpio
# 案例四：在 module 的函式上下中斷點，數跑完整個腳本時各被呼叫幾次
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
tbreak kernel_power_off
continue
printf "ch26 batch_handle=%d batch_flush=%d batch_put=%d\n", $handle, $flush, $put
