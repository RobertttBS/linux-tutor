# build: b1
# 停在第一次「rbtree 加上 curr 至少 3 個可選」的挑選，用同樣的公式在 GDB 裡重算一次
python
import gdb
def se_of(node):
    t = gdb.lookup_type('struct sched_entity')
    off = [f for f in t.fields() if f.name == 'run_node'][0].bitpos // 8
    return gdb.Value(int(node) - off).cast(t.pointer())
def s64(x):
    x = int(x) & (2**64 - 1)
    return x - 2**64 if x >= 2**63 else x
def walk(node, out):
    if not int(node):
        return
    walk(node['rb_left'], out)
    out.append(se_of(node))
    walk(node['rb_right'], out)

class B(gdb.Breakpoint):
    done = False
    def stop(self):
        if B.done:
            return False
        f = gdb.selected_frame()
        rq = f.read_register('x0').cast(gdb.lookup_type('struct rq').pointer())
        cfs = rq['cfs']
        if int(cfs['h_nr_queued']) < 3:
            return False
        B.done = True
        return True
B('*set_next_task_fair', type=gdb.BP_HARDWARE_BREAKPOINT)
gdb.execute('continue')

rq = gdb.selected_frame().read_register('x0').cast(gdb.lookup_type('struct rq').pointer())
cfs = rq['cfs']
ents = []
walk(cfs['tasks_timeline']['rb_root']['rb_node'], ents)
dls = [s64(int(e['deadline']) - int(cfs['zero_vruntime'])) for e in ents]
print('ch06 rbtree in-order is sorted by deadline: %d' % (dls == sorted(dls)))
def check(node):
    if not int(node):
        return (None, True)
    se = se_of(node)
    m = s64(int(se['vruntime']) - int(cfs['zero_vruntime']))
    ok = True
    for c in ('rb_left', 'rb_right'):
        cm, cok = check(node[c])
        ok = ok and cok
        if cm is not None:
            m = min(m, cm)
    return (m, ok and m == s64(int(se['min_vruntime']) - int(cfs['zero_vruntime'])))
print('ch06 every node: min_vruntime == min of its subtree: %d' % check(cfs['tasks_timeline']['rb_root']['rb_node'])[1])
curr = cfs['curr']
W = int(cfs['sum_weight']); S = s64(cfs['sum_w_vruntime'])
print('ch06 sum_weight == sum of tree entity weights (curr not counted): %d' % (
    W == sum(int(e['h_load']['weight']) for e in ents if int(e) != int(curr))))
end
