# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch20-veth.cpio
# 先跑 apps/ch20-lab/build.sh。redirect 兩階段：排入 per-CPU bulk queue，之後一次送出。
set print address off
python
import gdb
def chain(n=6):
    f, out = gdb.newest_frame(), []
    while f and len(out) < n:
        out.append(f.name()); f = f.older()
    return " <- ".join(out)
end
tbreak xdp_do_redirect
continue
python print("ch20 第一階段入口: " + chain(3))
set $ctx = ((struct task_struct *)$SP_EL0)->bpf_net_context
printf "ch20 helper 留下的 ri: map_type=%d tgt_index=%llu flags=%u\n", $ctx->ri.map_type, $ctx->ri.tgt_index, $ctx->ri.flags
tbreak bq_enqueue
continue
python print("ch20 排入: " + chain(3))
printf "ch20 目標=%s 來源=%s\n", dev->name, dev_rx->name
tbreak __dev_flush
continue
python print("ch20 第二階段: " + chain(4))
tbreak bq_xmit_all
continue
printf "ch20 bq_xmit_all count=%u dev=%s flags=%u\n", bq->count, bq->dev->name, flags
# 之後只停在一次送超過 1 個的時候（live frames 那一組）
break bq_xmit_all if bq->count > 1
continue
printf "ch20 批次 count=%u flags=%u\n", bq->count, flags
python print("ch20 批次呼叫者: " + chain(3))
continue
printf "ch20 批次 count=%u flags=%u\n", bq->count, flags
continue
printf "ch20 批次 count=%u flags=%u\n", bq->count, flags
