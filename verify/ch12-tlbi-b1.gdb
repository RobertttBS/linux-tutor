# build: b1
# ptep_clear_flush() 裡實際的 TLB 指令；VMA 相關結構大小
python
import gdb, re
gdb.execute("tbreak run_init_process", to_string=True)
gdb.execute("continue", to_string=True)
for l in gdb.execute("disassemble ptep_clear_flush", to_string=True).splitlines():
    m = re.search(r":\s+(tlbi|dsb)\s+(.*)$", l)
    if m:
        print("ch12 ptep_clear_flush: %s %s" % (m.group(1), " ".join(m.group(2).split())))
for t in ("vm_area_struct", "mm_struct", "anon_vma", "anon_vma_chain", "vm_fault"):
    print("ch12 sizeof(struct %s) = %d" % (t, int(gdb.parse_and_eval("sizeof(struct %s)" % t))))
for f in ("vm_start", "vm_refcnt", "vm_lock_seq"):
    print("ch12 offsetof(vm_area_struct, %s) = %d" % (f, int(gdb.parse_and_eval("(long)&((struct vm_area_struct *)0)->%s" % f))))
end
