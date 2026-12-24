# build: b1
# 第一次 DELAY_DEQUEUE：睡覺的 task 不 eligible，留在樹上
hbreak kernel/sched/fair.c:6561
continue
python
import gdb
se = None
f = gdb.selected_frame()
while f:
    for name in ('se', 'p'):
        try:
            v = f.read_var(name)
            if v.is_optimized_out:
                continue
            if name == 'p':
                v = v['se']; se = v
            elif se is None:
                se = v.dereference()
        except (ValueError, gdb.error):
            pass
    if se is not None:
        break
    f = f.older()
off = [x for x in gdb.lookup_type('struct task_struct').fields() if x.name == 'se'][0].bitpos // 8
p = gdb.Value(int(se.address) - off).cast(gdb.lookup_type('struct task_struct').pointer())
print('ch06 delayed: __state!=0: %d, on_rq=%d, p->on_rq=%d, vlag<0: %d' % (
    int(p['__state']) != 0, int(se['on_rq']), int(p['on_rq']), int(se['vlag']) < 0))
end
