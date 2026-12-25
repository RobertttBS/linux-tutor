# build: b3
# qemu: -netdev user,id=n0 -device virtio-net-pci,netdev=n0,romfile= -initrd /var/tmp/linux-tutor-ch20-copy.cpio
# 先跑 apps/ch20-lab/build.sh。AF_XDP copy 模式收第一個 ARP reply。
set print address off
python
import gdb
def chain(n=6):
    f, out = gdb.newest_frame(), []
    while f and len(out) < n:
        out.append(f.name()); f = f.older()
    return " <- ".join(out)
end
tbreak xp_assign_dev
continue
printf "ch20 xp_assign_dev queue=%u flags=0x%x (XDP_COPY=0x2 NEED_WAKEUP=0x8)\n", queue_id, flags
printf "ch20 pool chunk_size=%u headroom=%u heads_cnt=%u frame_len=%u\n", pool->chunk_size, pool->headroom, pool->heads_cnt, pool->frame_len
printf "ch20 dev xdp_features=0x%x\n", netdev->xdp_features
tbreak __xsk_generic_xmit
continue
python print("ch20 TX copy: " + chain(4))
tbreak virtnet_xdp_handler
continue
python print("ch20 RX: " + chain(4))
printf "ch20 xdp_buff headroom=%u len=%u frame_sz=%u mem.type=%d\n", (unsigned)(xdp->data - xdp->data_hard_start), (unsigned)(xdp->data_end - xdp->data), xdp->frame_sz, xdp->rxq->mem.type
tbreak __xsk_rcv
continue
python print("ch20 copy: " + chain(4))
printf "ch20 __xsk_rcv len=%u zc=%d fq_cached_cons=%u rx_cached_prod=%u rx_prod=%u\n", len, xs->zc, xs->pool->fq->cached_cons, xs->rx->cached_prod, xs->rx->ring->producer
tbreak __xdp_return
continue
python print("ch20 歸還 kernel buffer: " + chain(3))
printf "ch20 mem_type=%d napi_direct=%d\n", mem_type, napi_direct
tbreak __xsk_map_flush
continue
python print("ch20 flush: " + chain(3))
set $xs = (struct xdp_sock *)((char *)flush_list->next - (long)&((struct xdp_sock *)0)->flush_node)
printf "ch20 flush 前 rx: cached_prod=%u ring->producer=%u  fq: cached_cons=%u ring->consumer=%u\n", $xs->rx->cached_prod, $xs->rx->ring->producer, $xs->pool->fq->cached_cons, $xs->pool->fq->ring->consumer
finish
printf "ch20 flush 後 rx: cached_prod=%u ring->producer=%u  fq: cached_cons=%u ring->consumer=%u\n", $xs->rx->cached_prod, $xs->rx->ring->producer, $xs->pool->fq->cached_cons, $xs->pool->fq->ring->consumer
