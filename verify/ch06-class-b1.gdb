# build: b1
# 開機後第一次 kernel_execve 時停住：看 sched_class 在記憶體裡的順序和幾個全域值
tbreak kernel_execve
continue
python
import gdb
names = ['stop', 'dl', 'rt', 'fair', 'idle']
addr = {n: int(gdb.parse_and_eval('(unsigned long)&%s_sched_class' % n)) for n in names}
order = sorted(names, key=lambda n: addr[n])
size = int(gdb.parse_and_eval('sizeof(struct sched_class)'))
print('ch06 sched_class by address: ' + ' < '.join(order))
print('ch06 highest is stop: %d, lowest is after idle: %d' % (
    int(gdb.parse_and_eval('(unsigned long)__sched_class_highest')) == addr['stop'],
    int(gdb.parse_and_eval('(unsigned long)__sched_class_lowest')) > addr['idle']))
for v in ['sysctl_sched_base_slice', 'sysctl_sched_rt_runtime', 'sysctl_sched_rt_period', 'preempt_dynamic_mode']:
    print('ch06 %s=%d' % (v, int(gdb.parse_and_eval(v))))
for f in ['dl_runtime', 'dl_period', 'dl_server', 'dl_defer']:
    print('ch06 cpu0 fair_server.%s=%d' % (f, int(gdb.parse_and_eval('((struct rq *)((unsigned long)&runqueues + __per_cpu_offset[0]))->fair_server.%s' % f))))
end
