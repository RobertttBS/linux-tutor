# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch21-maps.cpio
# 先跑 apps/ch21-lab/build.sh。hash map 的大小、per-CPU 指標、ringbuf 保留與提交。
set print address off
tbreak htab_map_update_elem
continue
set $h = (struct bpf_htab *)map
printf "ch21 htab: n_buckets=%u elem_size=%u max_entries=%u key_size=%u value_size=%u prealloc=%d\n", $h->n_buckets, $h->elem_size, map->max_entries, map->key_size, map->value_size, !(map->map_flags & 1)
tbreak __bpf_ringbuf_reserve
continue
printf "ch21 reserve: size=%lu mask=%llu producer_pos=%lu consumer_pos=%lu\n", size, rb->mask, rb->producer_pos, rb->consumer_pos
set $rb = rb
finish
set $hdr = (struct bpf_ringbuf_hdr *)((char *)$ - 8)
printf "ch21 reserve 之後: producer_pos=%lu hdr->len=0x%x pg_off=%u\n", $rb->producer_pos, $hdr->len, $hdr->pg_off
tbreak bpf_ringbuf_commit
continue
printf "ch21 commit 之前: hdr->len=0x%x\n", ((struct bpf_ringbuf_hdr *)((char *)sample - 8))->len
set $s = sample
finish
printf "ch21 commit 之後: hdr->len=0x%x\n", ((struct bpf_ringbuf_hdr *)((char *)$s - 8))->len
