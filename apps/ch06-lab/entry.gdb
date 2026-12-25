# 停在 pick_eevdf() 的入口，直接看挑選當下的 curr 和樹；再停在 set_next_task_fair()，看挑中誰。
set pagination off
python
import gdb
T = lambda n: gdb.lookup_type(n)
def off(t, f): return [x for x in T(t).fields() if x.name == f][0].bitpos // 8
O_RN, O_SE = off('struct sched_entity', 'run_node'), off('struct task_struct', 'se')
def se_of(n): return gdb.Value(int(n) - O_RN).cast(T('struct sched_entity').pointer())
def comm(se): return gdb.Value(int(se) - O_SE).cast(T('struct task_struct').pointer())['comm'].string()
def s64(x):
    x = int(x) & (2**64 - 1)
    return x - 2**64 if x >= 2**63 else x
def walk(n, out):
    if int(n):
        walk(n['rb_left'], out); out.append(se_of(n)); walk(n['rb_right'], out)
pend = None; recs = []; seen = 0
class Entry(gdb.Breakpoint):
    def stop(self):
        global pend
        cfs = gdb.selected_frame().read_register('x0').cast(T('struct cfs_rq').pointer())
        if int(cfs['h_nr_queued']) != 3 or int(cfs['rq']['cpu']) != 1:
            return False
        tree = []; walk(cfs['tasks_timeline']['rb_root']['rb_node'], tree)
        c = cfs['curr']; on = int(c) != 0 and int(c['on_rq']) == 1
        zero = int(cfs['zero_vruntime']); W = int(cfs['sum_weight']); S = s64(cfs['sum_w_vruntime'])
        if on:
            w = int(c['h_load']['weight']); W += w; S += s64(int(c['vruntime']) - zero) * w
        elig = lambda e: S >= s64(int(e['vruntime']) - zero) * W
        pend = dict(tree=[comm(e) for e in tree], curr=comm(c) if on else None,
                    in_tree=any(int(e) == int(c) for e in tree), left=elig(tree[0]) if tree else None)
        return False
class Next(gdb.Breakpoint):
    def stop(self):
        global pend, seen
        f = gdb.selected_frame()
        rq = f.read_register('x0').cast(T('struct rq').pointer())
        p = f.read_register('x1').cast(T('struct task_struct').pointer())
        if int(rq['cpu']) != 1 or pend is None or not p['comm'].string().startswith('hog'):
            return False
        seen += 1
        if seen > 100:
            pend['chosen'] = p['comm'].string(); recs.append(pend)
        pend = None
        return len(recs) >= 40
Entry('*pick_eevdf', type=gdb.BP_HARDWARE_BREAKPOINT)
Next('*set_next_task_fair', type=gdb.BP_HARDWARE_BREAKPOINT)
gdb.execute('continue')
sw = [r for r in recs if r['curr'] and r['chosen'] != r['curr']]
print('ch06 entry: 挑選 %d 次；curr 在執行 %d 次；curr 同時在樹裡 %d 次' % (len(recs), sum(r['curr'] is not None for r in recs), sum(r['in_tree'] for r in recs)))
print('ch06 entry: 樹上的 task 數 %s' % sorted({len(r['tree']) for r in recs}))
print('ch06 entry: 換人 %d 次；其中最左節點合格 %d 次、不合格 %d 次；挑中最左節點 %d 次' % (len(sw), sum(r['left'] for r in sw), sum(not r['left'] for r in sw), sum(r['chosen'] == r['tree'][0] for r in sw)))
for r in recs[:8]:
    print('ch06 entry: curr=%s 樹=%s 最左合格=%s -> %s' % (r['curr'], ','.join(r['tree']), r['left'], r['chosen']))
end
kill
