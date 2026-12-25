# build: b1
# bind 完成時：裝置身上掛了哪些 devm 資源（依登記順序），以及它依賴哪些供應者
set print address off
python
import gdb
def walk(head, typ, member):
    t = gdb.lookup_type(typ)
    off = int(gdb.Value(0).cast(t.pointer()).dereference()[member].address)
    n = head['next']
    while int(n) != int(head.address):
        yield gdb.Value(int(n) - off).cast(t.pointer()).dereference()
        n = n['next']
def sym(addr):
    s = gdb.execute('info symbol %d' % int(addr), to_string=True)
    return s.split(' in section')[0].split(' + ')[0].strip()
class Bound(gdb.Breakpoint):
    seen = set()
    def stop(self):
        dev = gdb.parse_and_eval('dev').dereference()
        name = dev['kobj']['name'].string()
        if name not in ('9030000.pl061', 'gpio-keys') or name in self.seen:
            return False
        self.seen.add(name)
        print('ch15 bound %s kref=%d' % (name, int(dev['kobj']['kref']['refcount']['refs']['counter']) > 1))
        for i, n in enumerate(walk(dev['devres_head'], 'struct devres_node', 'entry')):
            rel = sym(n['release'])
            if rel == 'dr_node_release':
                t = gdb.lookup_type('struct devres')
                rel = sym(n.address.cast(t.pointer()).dereference()['release'])
            elif rel == 'devm_action_release':
                t = gdb.lookup_type('struct devres_action')
                rel = 'action ' + sym(n.address.cast(t.pointer()).dereference()['action']['action'])
            print('ch15   devres %d %s' % (i, rel))
        for l in walk(dev['links']['suppliers'], 'struct device_link', 'c_node'):
            print('ch15   supplier %s status=%s flags=0x%x' % (l['supplier'].dereference()['kobj']['name'].string(), l['status'], int(l['flags'])))
        return False
Bound('driver_bound')
end
tbreak run_init_process
continue
printf "ch15 reached init\n"
