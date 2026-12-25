'use strict';
const { P, r, series } = require('./_common.js');
const V = 'kernel/bpf/verifier.c';
const AM = 'kernel/bpf/arraymap.c';
const HT = 'kernel/bpf/hashtab.c';
const RB = 'kernel/bpf/ringbuf.c';

P.chapter({ series, n: 6 })
.recall('上回說到，程式翻成機器碼，可以快速執行。可是暫存器和 stack 每次都從頭開始。要累積統計、要把事件交出去，資料得放在程式外面。')

.section('用同一組介面裝各種資料結構', {
  goal: '程式和 user space 用固定的操作存取 map，實作可以是任何結構。',
  problem: '需要的結構很多：陣列、hash、per-CPU、佇列、環形緩衝。每一種都寫一套系統呼叫和 helper 是不可維護的。' })
.p('每個 map 型別實作一張 <code>struct bpf_map_ops</code>。系統呼叫和 helper 都經過它：')
.code({ file: 'include/linux/bpf.h', fn: 'struct bpf_map_ops {', from: '/* funcs callable from userspace and from eBPF programs */', to: 'void *(*map_lookup_percpu_elem)(struct bpf_map *map, void *key, u32 cpu);', title: 'struct bpf_map_ops（節錄）',
  focus: { l: 'void *(*map_lookup_elem)(struct bpf_map *map, void *key);', u: 'long (*map_update_elem)(struct bpf_map *map, void *key, void *value, u64 flags);' } })
.p('注意 <code>lookup</code> 回傳的是<b>指向儲存區內部的指標</b>，不是複製品。程式直接讀寫它。這很快，但讓併發責任落在程式身上。')
.p('程式裡的 map fd 只在載入時有意義。verifier 把它換成 map 的核心位址，並替 map 加一個引用，記進程式的 <code>used_maps</code>：')
.code({ file: V, fn: 'static int __add_used_map(struct bpf_verifier_env *env, struct bpf_map *map)', from: 'bpf_map_inc(map);', to: 'env->used_maps[env->used_map_cnt++] = map;', title: '__add_used_map()（節錄）', focus: { i: 'bpf_map_inc(map);' } })
.fig({ type: 'flow', id: 'own', title: '誰握著 map', nodes: [
    { id: 'u', label: 'user space 的 map fd', kind: 'note', col: 1, row: 1 },
    { id: 'p', label: 'prog->aux->used_maps', kind: 'mem', col: 2, row: 1 },
    { id: 'm', label: 'struct bpf_map', sub: 'refcnt', kind: 'mem', col: 1, row: 2, span: 2 } ],
  edges: [ { from: 'u', to: 'm', kind: 'data' }, { from: 'p', to: 'm', kind: 'data' } ],
  caption: 'loader 結束、關掉 map fd，只要程式還在，map 就還在。' })
.conclude('<b>手法：固定的操作表加上引用計數。</b>新增一種 map 不用改呼叫端。',
  { proof: '<code>bpftool prog show name count</code> 有 <code>map_ids</code> 欄位。', cite: [V, 'bpf_map_inc(map);'] })

.section('陣列：啟動時全部配好', {
  goal: '查找是 O(1)，而且永遠不會在執行期配置記憶體。',
  problem: '程式可能在中斷裡執行，配置記憶體不可靠。索引是小整數時，不需要任何查找結構。' })
.code({ file: AM, fn: 'static void *array_map_lookup_elem(struct bpf_map *map, void *key)', focus: { c: 'if (unlikely(index >= array->map.max_entries))', r: 'return array->value + (u64)array->elem_size * (index & array->index_mask);' } })
.p('元素建立時全部存在，不能刪除。所以指標永遠有效，第 2 回的「常數 key 免 NULL 檢查」才成立。<code>&amp; index_mask</code> 和第 5 回一樣是防推測執行。')
.p('統計常用 per-CPU 版本。每顆 CPU 一份，回傳自己那份：')
.code({ file: AM, fn: 'static void *percpu_array_map_lookup_elem(struct bpf_map *map, void *key)', focus: { t: 'return this_cpu_ptr(array->pptrs[index & array->index_mask]);' } })
.p('BPF 程式執行時不會換 CPU（<code>bpf_prog_run()</code> 開頭有 <code>cant_migrate()</code>），所以拿到的是自己那顆 CPU 的格子。但<b>不會換 CPU 不等於不會被插隊</b>。B3 是 <code>CONFIG_PREEMPT=y</code>。在 process context 跑的程式（例如 cgroup 掛載點只用 <code>rcu_read_lock_dont_migrate()</code>，以及 sleepable 程式）可以被搶占。另一個 task 在同一顆 CPU 跑同一支程式，<code>*v += 1</code> 的讀改寫就可能互相蓋掉。中斷裡的程式用同一個 map 也一樣。')
.p('所以只有確定同一顆 CPU 上沒有人能插進這段讀改寫時，才用普通的 <code>+=</code>。不確定、可搶占或 sleepable 時，用 <code>__sync_fetch_and_add()</code>。格子仍是每顆 CPU 一份，原子操作幾乎沒有跨 CPU 爭用。user space 讀它時拿到一個陣列，一顆 CPU 一格，自己加總。')
.conclude('<b>手法：讀多寫多的計數器用 per-CPU，讀的時候才彙總</b>（Ch10 的 per-CPU）。',
  { proof: '<code>run.sh maps</code>：執行 3 次後 <code>percpu cpu0=3</code>、<code>cpu1=0</code>。', cite: ['include/linux/filter.h', 'cant_migrate();', 796] })

.section('hash 查找不拿鎖，靠記號發現走錯桶', {
  goal: '讀的一方完全不用鎖。',
  problem: '查找很頻繁。刪掉的元素又可能馬上被拿去放進另一個桶。一個沒拿鎖的讀者走到一半，節點被搬走，就會走到別的鏈上。' })
.p('每個 bucket 是一個 <code>hlist_nulls</code> 鏈（Ch10）。鏈尾不是 NULL，而是一個帶著桶號的記號。走到鏈尾時核對：')
.code({ file: HT, fn: 'lookup_nulls_elem_raw(struct hlist_nulls_head *head, u32 hash, void *key,', focus: { m: 'if (unlikely(get_nulls_value(n) != (hash & (n_buckets - 1))))', g: 'goto again;' } })
.p('尾端記號和預期的桶號不同，代表途中被帶到別的鏈。重走一次。')
.fig({ type: 'flow', id: 'nul', title: '鏈尾的記號告訴你自己在哪一桶', nodes: [
    { id: 'b', label: 'bucket 3', kind: 'mem', col: 1, row: 1 }, { id: 'e1', label: '元素 A', kind: 'mem', col: 1, row: 2 }, { id: 'e2', label: '元素 B', kind: 'mem', col: 1, row: 3 }, { id: 'n', label: '尾端記號 3', kind: 'ok', col: 1, row: 4 } ],
  edges: [ { from: 'b', to: 'e1', kind: 'data' }, { from: 'e1', to: 'e2', kind: 'data' }, { from: 'e2', to: 'n', kind: 'data' } ],
  caption: '走完看到的記號不是 3，就從 head 重走。' })
.conclude('<b>手法：讀者不加鎖，改用「事後可驗證」的結構，錯了重試。</b>',
  { proof: '原始碼。需要併發刪除才會觸發 <code>goto again</code>，本章未實測。', cite: [HT, 'WARN_ON_ONCE(!bpf_rcu_lock_held());', 883] })

.section('更新時換一個新元素，不原地改', {
  goal: '更新途中，查找這個 key 的人一直找得到元素。',
  problem: '先拿掉舊元素再插新的，中間查找會落空。原地覆寫 value 則讓讀者看到寫到一半的內容。' })
.code({ file: HT, fn: 'static long htab_map_update_elem(struct bpf_map *map, void *key, void *value,', from: 'ret = htab_lock_bucket(b, &flags);', to: 'htab_unlock_bucket(b, flags);', toNear: 1470,
  skip: [['if (unlikely(l_old && (map_flags & BPF_F_LOCK))) {', 'l_new = alloc_htab_elem(htab, key, value, key_size, hash, false, false,']], title: 'htab_map_update_elem()（節錄）',
  focus: { lk: 'ret = htab_lock_bucket(b, &flags);', add: 'hlist_nulls_add_head_rcu(&l_new->hash_node, head);', del: 'hlist_nulls_del_rcu(&l_old->hash_node);' } })
.p('順序是：先把新元素插在頭，再拿掉舊的。走這條鏈的查找找得到其中一個。寫端之間靠 per-bucket 的 <code>rqspinlock</code>。')
.p('<b>但這不是 RCU 更新，不保證讀者看到完整的值。</b>預配置的 map 裡，換下來的舊元素放進本 CPU 的 <code>extra_elems</code>，下一次更新<b>立刻</b>拿來重寫，沒有等 grace period。手上還握著舊指標的讀者，可能讀到寫到一半的另一筆資料。per-CPU hash 更新既有 key、<code>BPF_F_LOCK</code>、array map 則直接原地改。value 需要一致時，用 <code>bpf_spin_lock</code> 加 <code>BPF_F_LOCK</code>，或自己放序號核對。')
.p('<code>rqspinlock</code> 是可能<b>失敗</b>的鎖：偵測到死鎖或逾時就回錯誤。BPF 程式可以跑在任何地方，包括正持有同一把鎖的路徑上。所以呼叫端要處理 <code>bpf_map_update_elem()</code> 的錯誤。')
.p('元素從哪裡來？預設是建立 map 時<b>預先配置</b>好的。更新既有 key 時用 per-CPU 的備用元素，不必碰 freelist。下面是配置端：')
.code({ file: HT, fn: 'static struct htab_elem *alloc_htab_elem(struct bpf_htab *htab, void *key,', from: 'if (prealloc) {', to: 'bpf_map_inc_elem_count(&htab->map);', title: 'alloc_htab_elem()（節錄：預配置）',
  focus: { ex: 'pl_new = this_cpu_ptr(htab->extra_elems);', pop: 'l = __pcpu_freelist_pop(&htab->freelist);', full: 'return ERR_PTR(-E2BIG);' } })
.conclude('<b>手法：「先加新、再拿舊」保住查找不落空</b>。元素立即重用，所以值的一致性要另外處理；容量上限在建立時就定死。',
  { proof: 'GDB <code>verify/run.sh ch21-maps-b3</code>：<code>n_buckets=64 elem_size=32 max_entries=64 ... prealloc=1</code>。', cite: [HT, 'WRITE_ONCE(*this_cpu_ptr(htab->extra_elems), l_old);'] })

.section('認清刪除後指標的保證很弱', {
  goal: '寫程式時不假設 lookup 回來的指標一直指向同一個 key。',
  problem: '讀端沒有引用計數。刪除和重用之間沒有等待。' })
.code({ file: HT, fn: 'static void free_htab_elem(struct bpf_htab *htab, struct htab_elem *l)', focus: { push: 'pcpu_freelist_push(&htab->freelist, &l->fnode);', free: 'htab_elem_free(htab, l);' } })
.p('預配置的 map 直接放回 freelist。非預配置的走 <code>bpf_mem_alloc</code>，元素同樣先回到 per-CPU 的快取，可以立刻被下一次配置拿走。記憶體在 grace period 之後才可能真正還給系統。')
.fig({ type: 'memory', id: 'reuse', title: '同一塊 element 的兩個時刻', states: [
    { name: 'lookup 剛回來', note: 'key=7 的值', regions: [ { id: 'k', label: 'key = 7', w: 3, cls: 'ok' }, { id: 'v', label: 'value of 7', w: 5, cls: 'ok' } ], ptrs: [ { id: 'p', label: '程式手上的指標', at: 'v' } ] },
    { name: '別人 delete(7) 後 update(9)', note: '指標沒動，內容換了主人', regions: [ { id: 'k', label: 'key = 9', w: 3, cls: 'bad' }, { id: 'v', label: 'value of 9', w: 5, cls: 'bad' } ], ptrs: [ { id: 'p', label: '程式手上的指標', at: 'v' } ] } ] })
.p('這跟 Ch11 的 <code>SLAB_TYPESAFE_BY_RCU</code> 是同一類保證：<b>記憶體還是同型別，身分不保證</b>。需要強保證時，把鎖放進 value（<code>bpf_spin_lock</code>）或在 value 裡放自己的序號核對。')
.conclude('lookup 回傳的指標<b>不會 fault</b>，但不保證仍屬於你查的那個 key。',
  { proof: '原始碼。重用的時序本章未實測：兩支程式分別跑在兩顆 CPU 上反覆刪插可確認。', cite: ['kernel/bpf/memalloc.c', '__llist_add(llnode, &c->free_llist);', 878] })

.section('讓事件依序交給 user space，不複製兩次', {
  goal: '程式產生變長事件，user space 依序讀到。',
  problem: '每顆 CPU 一個緩衝區的舊做法浪費記憶體，事件順序也亂。先寫到 stack 再整包複製又多一次拷貝。' })
.p('<code>BPF_MAP_TYPE_RINGBUF</code> 是所有 CPU 共用的一個環。介面分兩步：<code>reserve</code> 拿到環內的指標，填資料，再 <code>submit</code>。')
.code({ file: RB, fn: 'static void *__bpf_ringbuf_reserve(struct bpf_ringbuf *rb, u64 size)', from: 'if (raw_res_spin_lock_irqsave(&rb->spinlock, flags))', to: 'return (void *)hdr + BPF_RINGBUF_HDR_SZ;',
  skip: [['pend_pos = rb->pending_pos;', 'rb->pending_pos = pend_pos;'], ['if (unlikely(rb->overwrite_mode)) {', 'hdr = (void *)rb->data + (prod_pos & rb->mask);', 493, 525]], title: '__bpf_ringbuf_reserve()（節錄）',
  focus: { h: 'hdr->len = size | BPF_RINGBUF_BUSY_BIT;', pos: 'smp_store_release(&rb->producer_pos, new_prod_pos);' } })
.p('鎖只保護「分配位置」。填資料在鎖外進行。header 的 BUSY bit 告訴讀者「這筆還沒寫完」。<code>smp_store_release</code> 保證讀者看到新的 <code>producer_pos</code> 時，一定已經看到 BUSY bit。')
.code({ file: RB, fn: 'static void bpf_ringbuf_commit(void *sample, u64 flags, bool discard)', from: 'new_len = hdr->len ^ BPF_RINGBUF_BUSY_BIT;', to: 'irq_work_queue(&rb->work);', toNear: 584,
  focus: { x: 'xchg(&hdr->len, new_len);', w: 'else if (cons_pos == rec_pos && !(flags & BPF_RB_NO_WAKEUP))' }, title: 'bpf_ringbuf_commit()（節錄）' })
.p('提交只是清掉 BUSY bit。喚醒讀者的條件很省：讀者剛好停在這一筆時才喚醒。讀者讀到 BUSY 的記錄就停住，即使後面的記錄已經提交。所以順序依 <code>reserve</code> 的順序。')
.fig({ type: 'memory', id: 'rb', title: '三筆記錄之後的環', regions: [
    { id: 'h1', label: 'hdr len=8', w: 2, cls: 'info' }, { id: 'd1', label: 'pid, seq=1', w: 3, cls: 'data' },
    { id: 'h2', label: 'hdr', w: 2, cls: 'info' }, { id: 'd2', label: 'seq=2', w: 3, cls: 'data' },
    { id: 'h3', label: 'hdr', w: 2, cls: 'info' }, { id: 'd3', label: 'seq=3', w: 3, cls: 'data' },
    { id: 'free', label: '空', w: 5, cls: 'dim' } ],
  ptrs: [ { id: 'c', label: 'consumer_pos = 0', at: 'h1' }, { id: 'pp', label: 'producer_pos = 48', at: 'free' } ],
  caption: '每筆 8 byte header 加 8 byte 資料，對齊到 8。資料頁在虛擬位址上映射兩次，所以跨尾端的記錄仍是連續的。' })
.aside('<p><code>reserve</code> 回來的指標有引用語意：每一條路徑都要 <code>submit</code> 或 <code>discard</code>，否則 verifier 拒絕（第 2 回）。NMI 裡拿不到鎖時 reserve 會失敗，即使環沒滿。</p>', { kind: 'deep' })
.conclude('<b>手法：鎖只管「劃地盤」，寫入和發布用旗標加記憶體順序。</b>',
  { proof: '<code>ch21-maps-b3</code>：reserve 後 <code>producer_pos=16 hdr-&gt;len=0x80000008</code>，commit 後 <code>hdr-&gt;len=0x8</code>。', cite: [RB, 'xchg(&hdr->len, new_len);'] })

.section('讓讀者直接讀核心的緩衝區，又改不壞它', {
  goal: 'user space 不靠系統呼叫就能讀事件，而且破壞不了核心的寫入位置。',
  problem: '每讀一筆就做一次系統呼叫太貴。把緩衝區 mmap 出去就省掉了。但若使用者能改 <code>producer_pos</code> 或 header，核心的分配邏輯會被操縱。' })
.p('所以兩個位置放在不同的頁，可以給不同權限。可寫映射只准第一頁：')
.code({ file: RB, fn: 'static int ringbuf_map_mmap_kern(struct bpf_map *map, struct vm_area_struct *vma)', focus: { w: 'if (vma->vm_flags & VM_WRITE) {', one: 'if (vma->vm_pgoff != 0 || vma->vm_end - vma->vm_start != PAGE_SIZE)' } })
.p('第一頁只有 <code>consumer_pos</code>。其他頁唯讀。user space 就算亂改 <code>consumer_pos</code>，最多讓自己收不到資料或讀到舊資料。')
.p('libbpf 的消費迴圈是這個協定的另一半：')
.code({ file: 'tools/lib/bpf/ringbuf.c', fn: 'static int64_t ringbuf_process_ring(struct ring *r, size_t n)', from: 'prod_pos = smp_load_acquire(r->producer_pos);', to: 'cons_pos += roundup_len(len);', title: 'ringbuf_process_ring()（節錄）',
  focus: { p: 'prod_pos = smp_load_acquire(r->producer_pos);', l: 'len = smp_load_acquire(len_ptr);', b: 'if (len & BPF_RINGBUF_BUSY_BIT)' } })
.p('兩個 <code>acquire</code> 各配核心的一個釋放端。讀 <code>producer_pos</code> 配 <code>smp_store_release(&amp;rb-&gt;producer_pos, …)</code>。讀 <code>len</code> 配 <code>xchg(&amp;hdr-&gt;len, …)</code>：看到 BUSY 清掉時，資料一定寫完了。')
.fig({ type: 'memory', id: 'perm', title: 'mmap 出去的頁', regions: [
    { id: 'm1', label: 'consumer_pos', sub: '可讀寫', w: 3, cls: 'ok' }, { id: 'm2', label: 'producer_pos', sub: '唯讀', w: 3, cls: 'info' },
    { id: 'm3', label: '資料', sub: '唯讀', w: 5, cls: 'data' }, { id: 'm4', label: '資料（再映一次）', sub: '唯讀', w: 5, cls: 'dim' } ] })
.conclude('<b>手法：用頁權限劃出信任邊界</b>，讀寫端各只能改自己的位置。',
  { proof: '<code>lab.c</code> 只用一個可寫頁（consumer）加唯讀映射就讀出三筆記錄。', cite: [RB, 'smp_store_release(&rb->producer_pos, new_prod_pos);'] })

.verify('<p><code>apps/ch21-lab/run.sh maps</code>：</p><pre>retval=2\nhash[7]=3\npercpu cpu0=3\npercpu cpu1=0\nproducer_pos=48 consumer_pos=0\nrecord @0 len=8 busy=0 seq=1\nrecord @16 len=8 busy=0 seq=2\nrecord @32 len=8 busy=0 seq=3</pre><p>三次執行的狀態累積下來了：hash 加到 3，per-CPU 只有跑的那顆 CPU 有值，ringbuf 依序三筆。</p>')
.emit();
