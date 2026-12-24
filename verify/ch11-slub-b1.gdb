# build: b1
# 幾個常見 cache 的物件大小、每個 slab 的 order 和物件數、sheaf 容量
tbreak run_init_process
continue
define show
  set $s = $arg0
  printf "ch11 %-16s size=%u order=%u objs=%u sheaf_capacity=%u\n", $s->name, $s->size, $s->oo.x >> 16, $s->oo.x & 0xffff, $s->sheaf_capacity
end
show kmalloc_caches[0][6]
show kmalloc_caches[0][8]
show kmalloc_caches[0][12]
show task_struct_cachep
show vm_area_cachep
show kmem_cache
printf "ch11 KMALLOC_NORMAL index 1..2 = %s %s\n", kmalloc_caches[0][1]->name, kmalloc_caches[0][2]->name
