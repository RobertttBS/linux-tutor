# build: b1
# qemu: -append preempt=lazy
# fair class 要求重排時（resched_curr_lazy），實際設的是哪個旗標
python
import gdb
class B(gdb.Breakpoint):
    done = False
    def stop(self):
        if B.done:
            return False
        older = gdb.newest_frame().older()
        if older is None or older.name() != 'resched_curr_lazy':
            return False
        if int(gdb.parse_and_eval('((struct rq *)$x0)->curr->pid')) == 0:
            return False
        B.done = True
        return True
B('__resched_curr', type=gdb.BP_HARDWARE_BREAKPOINT)
gdb.execute('continue')
print('ch06 preempt_dynamic_mode=%d' % int(gdb.parse_and_eval('preempt_dynamic_mode')))
print('ch06 resched_curr_lazy -> tif bit %d' % (int(gdb.parse_and_eval('$x1')) & 0xffffffff))
end
