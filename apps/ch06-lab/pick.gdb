# 記錄 CPU 1 上三個 hog 之間連續的挑選。由 trace.sh 使用。
set pagination off
python
import gdb, json

def se_of(node):
    t = gdb.lookup_type('struct sched_entity')
    off = [f for f in t.fields() if f.name == 'run_node'][0].bitpos // 8
    return gdb.Value(int(node) - off).cast(t.pointer())

def comm(se):
    t = gdb.lookup_type('struct task_struct')
    off = [f for f in t.fields() if f.name == 'se'][0].bitpos // 8
    return gdb.Value(int(se) - off).cast(t.pointer())['comm'].string()

def s64(x):
    x = int(x) & (2**64 - 1)
    return x - 2**64 if x >= 2**63 else x

def walk(node, depth, side, out):
    if not int(node):
        return
    walk(node['rb_left'], depth + 1, 'L', out)
    out.append((se_of(node), depth, side))
    walk(node['rb_right'], depth + 1, 'R', out)

def snap(rq, p, typ):
    cfs = rq['cfs']
    curr = cfs['curr']
    ents = []
    tree = []
    walk(cfs['tasks_timeline']['rb_root']['rb_node'], 0, 'root', tree)
    ents = [(s, d, side, False) for s, d, side in tree]
    if int(curr) and int(curr['on_rq']):
        ents.append((curr, -1, 'curr', True))
    W = int(cfs['sum_weight'])
    S = s64(cfs['sum_w_vruntime'])
    zero = int(cfs['zero_vruntime'])
    if int(curr) and int(curr['on_rq']):
        w = int(curr['h_load']['weight'])
        W += w
        S += s64(int(curr['vruntime']) - zero) * w
    rows = []
    for s, d, side, iscurr in ents:
        v = int(s['vruntime'])
        rows.append(dict(name=comm(s), depth=d, side=side, curr=iscurr, v=v,
            dl=int(s['deadline']), minv=int(s['min_vruntime']),
            w=int(s['h_load']['weight']), slice=int(s['slice']), vprot=int(s['vprot']),
            eligible=S >= s64(v - zero) * W, sum=int(s['sum_exec_runtime'])))
    pse = p['se']
    return dict(chosen=p['comm'].string(), type=typ, zero=zero, S=S, W=W, rows=rows,
                clock=int(rq['clock_task']), sum_weight=int(cfs['sum_weight']))

class B(gdb.Breakpoint):
    n = 0
    out = []
    def stop(self):
        rq = gdb.selected_frame().read_register('x0').cast(gdb.lookup_type('struct rq').pointer())
        p = gdb.selected_frame().read_register('x1').cast(gdb.lookup_type('struct task_struct').pointer())
        typ = int(gdb.selected_frame().read_register('x2')) & 0xffffffff
        if int(rq['cpu']) != 1 or int(rq['cfs']['h_nr_queued']) != 3 or not p['comm'].string().startswith('hog'):
            return False
        B.n += 1
        if B.n <= 100:
            return False
        rec = snap(rq, p, typ)
        if B.out and B.out[-1]['clock'] == rec['clock'] and B.out[-1]['chosen'] == rec['chosen']:
            return False
        B.out.append(rec)
        return len(B.out) >= 40

B('*set_next_task_fair', type=gdb.BP_HARDWARE_BREAKPOINT)
gdb.execute('continue')
json.dump(B.out, open('/tmp/ch06-pick.json', 'w'))
print('ch06 snapshots', len(B.out))
def rel(x, zero):
    return s64(x - zero)
bad = sum(1 for r in B.out if min((x for x in r['rows'] if x['eligible']), key=lambda x: rel(x['dl'], r['zero']))['name'] != r['chosen'])
print('ch06 picks that differ from earliest eligible deadline:', bad)
end
kill
