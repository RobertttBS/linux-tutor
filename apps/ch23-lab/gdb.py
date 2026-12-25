# verify/ch23-*.gdb 共用。只印跟時序無關的事。
import gdb
TASK = "((struct task_struct *)$SP_EL0)"
BOX = '$_streq(%s->comm, "box")' % TASK

def ev(e):
    return int(gdb.parse_and_eval(e))

def cur(e):
    return gdb.parse_and_eval(TASK + e)

def bt(n=5):
    f, names = gdb.newest_frame(), []
    while f and len(names) < n:
        names.append(f.name() or "?")
        f = f.older()
    return " <- ".join(names)

def go(where, cond=None):
    c = BOX if cond is None else "%s && (%s)" % (BOX, cond)
    gdb.execute("tbreak %s if %s" % (where, c))
    gdb.execute("continue")

def finish():
    gdb.execute("finish", to_string=True)
    return gdb.history(0)

def finish_void():
    gdb.execute("finish", to_string=True)

def cgname(css_cgroup):
    return gdb.parse_and_eval("((struct cgroup *)%d)->kn->name" % int(css_cgroup)).string() or "/"
