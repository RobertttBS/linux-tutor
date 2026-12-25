# build: b1
# comm=init 的第一次 fault，和前 40 次 fault 走哪一把鎖；ASID 位元數
python
import gdb
def v(e): return int(gdb.parse_and_eval(e))
gdb.execute("tbreak do_page_fault if $_streq(((struct task_struct *)$SP_EL0)->comm, \"init\")", to_string=True)
gdb.execute("continue", to_string=True)
mm = v("((struct task_struct *)$SP_EL0)->mm")
esr = v("$x1")
print("ch12 first fault of comm=init: EC=%#x FSC=%#x WnR=%d" % ((esr >> 26) & 0x3f, esr & 0x3f, (esr >> 6) & 1))
m = "((struct mm_struct *)%d)" % mm
print("ch12 init mm: map_count=%d ASID bits in use=%d context.id & 0xffff != 0: %d" % (v(m + "->map_count"), v("asid_bits"), (v(m + "->context.id.counter") & 0xffff) != 0))
gdb.execute("hbreak handle_mm_fault if $_streq(((struct task_struct *)$SP_EL0)->comm, \"init\")", to_string=True)
seen, n, locked, retried = set(), 0, 0, 0
while n < 40:
    gdb.execute("continue", to_string=True)
    addr, flags = v("$x1"), v("$x2")
    key = (addr, flags)
    if key in seen:
        continue
    seen.add(key)
    n += 1
    if flags & (1 << 12):
        locked += 1
    if flags & (1 << 5):
        retried += 1
# 次數每次開機差一點，只比對下限
print("info: FAULT_FLAG_VMA_LOCK=%d TRIED=%d" % (locked, retried))
print("ch12 first 40 faults of init: more than 30 used FAULT_FLAG_VMA_LOCK: %d, FAULT_FLAG_TRIED seen: %d" % (locked > 30, retried > 0))
end
