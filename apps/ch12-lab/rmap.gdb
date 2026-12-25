# 追 try_to_unmap_one：同一個 folio 被哪幾個 mm 映射（用 gdb.sh 跑）
python
import gdb
def v(e): return int(gdb.parse_and_eval(e))
gdb.execute('hbreak try_to_unmap_one if $_streq(((struct vm_area_struct *)$x1)->vm_mm->owner->comm, "vm")', to_string=True)
seen, out = set(), []
while len(out) < 5:
    gdb.execute("continue", to_string=True)
    folio, vma, addr = v("$x0"), v("$x1"), v("$x2")
    mm = v("((struct vm_area_struct *)%d)->vm_mm" % vma)
    if not out:
        if v("((struct folio *)%d)->_mapcount.counter" % folio) != 4:
            continue
        first, faddr = folio, addr
    if folio != first or (mm, addr) in seen:
        continue
    seen.add((mm, addr))
    m = "((struct mm_struct *)%d)" % mm
    f = "((struct folio *)%d)" % folio
    out.append(1)
    print("ch12 rmap pid=%d asid=%d same_address=%d folio_mapcount=%d vma->anon_vma=%#x folio anon_vma=%#x" % (
        v(m + "->owner->pid"), v(m + "->context.id.counter") & 0xffff, addr == faddr,
        v(f + "->_mapcount.counter") + 1, v("((struct vm_area_struct *)%d)->anon_vma" % vma), v("(unsigned long)%s->mapping - 1" % f)))
end
