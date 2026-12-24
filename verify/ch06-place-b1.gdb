# build: b1
# PLACE_LAG：喚醒放回去以後，它在新平均值上的 lag 應該等於睡前記下的 vlag
python
import gdb
def s64(x):
    x = int(x) & (2**64 - 1)
    return x - 2**64 if x >= 2**63 else x
class B(gdb.Breakpoint):
    done = False
    def stop(self):
        if B.done:
            return False
        f = gdb.selected_frame()
        cfs = f.read_register('x0').cast(gdb.lookup_type('struct cfs_rq').pointer())
        se = f.read_register('x1').cast(gdb.lookup_type('struct sched_entity').pointer())
        curr = cfs['curr']
        others = int(cfs['sum_weight']) > 0 or (int(curr) and int(curr['on_rq']))
        if abs(int(se['vlag'])) < 100000 or not others or int(curr) == int(se):
            return False
        B.done = True
        return True
B('*place_entity', type=gdb.BP_HARDWARE_BREAKPOINT)
gdb.execute('continue')
f = gdb.selected_frame()
cfs = f.read_register('x0').cast(gdb.lookup_type('struct cfs_rq').pointer())
se = f.read_register('x1').cast(gdb.lookup_type('struct sched_entity').pointer())
vlag = int(se['vlag'])
# 停在呼叫端的下一條指令
ret = int(f.read_register('x30'))
gdb.execute('tbreak *%d' % ret)
gdb.execute('continue', to_string=True)
w = int(se['h_load']['weight']); zero = int(cfs['zero_vruntime'])
key = s64(int(se['vruntime']) - zero)
W = int(cfs['sum_weight']) + w; S = s64(cfs['sum_w_vruntime']) + key * w
curr = cfs['curr']
if int(curr) and int(curr['on_rq']):
    cw = int(curr['h_load']['weight']); W += cw
    S += s64(int(curr['vruntime']) - zero) * cw
lag_after = S / W - key
print('ch06 place: lag after enqueue == saved vlag (within 0.1%%): %d' % (abs(lag_after - vlag) <= abs(vlag) * 0.001 + 2))
print('ch06 place: without inflation the lag would shrink by factor W/(W+w) = %.2f' % ((W - w) / W))
gdb.write('info vlag=%d lag_after=%d w=%d W=%d\n' % (vlag, lag_after, w, W))
end
