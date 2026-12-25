# build: b3
# qemu: -netdev user,id=n0 -device virtio-net-device,netdev=n0
# 開機時打開 ip_auto_config（DHCP），跟著第一個送出和第一個收到的封包看 skb 的指標。
set print address off
tbreak ip_auto_config
continue
set var ic_enable = 1
printf "ch18 sizeof sk_buff=%lu skb_shared_info=%lu net_device=%lu napi_struct=%lu\n", sizeof(struct sk_buff), sizeof(struct skb_shared_info), sizeof(struct net_device), sizeof(struct napi_struct)
define show
  printf "ch18 %-22s head+data=%-4ld headlen=%-4u len=%-4u data_len=%u tail=%u end=%u nr_frags=%u\n", $arg0, $skb->data - $skb->head, $skb->len - $skb->data_len, $skb->len, $skb->data_len, $skb->tail, $skb->end, ((struct skb_shared_info *)($skb->head + $skb->end))->nr_frags
end
tbreak __dev_queue_xmit
continue
set $skb = (struct sk_buff *)$x0
set $d = $skb->dev
show "__dev_queue_xmit"
printf "ch18 dev=%s num_tx_queues=%u real_num_tx=%u real_num_rx=%u\n", $d->name, $d->num_tx_queues, $d->real_num_tx_queues, $d->real_num_rx_queues
printf "ch18 qdisc=%s features_sg=%d features_hwcsum=%d\n", $d->_tx[0].qdisc->ops->id, ($d->features & 1) != 0, ($d->features & (1 << 3)) != 0
tbreak start_xmit
continue
set $skb = (struct sk_buff *)$x0
show "start_xmit"
define ctx
  set $c = ((struct task_struct *)$SP_EL0)->thread_info.preempt.count
  printf "ch18 %-22s in_hardirq=%d in_serving_softirq=%d\n", $arg0, (($c >> 24) & 0xf) != 0, (($c >> 8) & 1)
end
tbreak skb_recv_done
continue
ctx "skb_recv_done"
tbreak virtnet_poll
continue
ctx "virtnet_poll"
printf "ch18 virtnet_poll budget=%d\n", (int)$x1
tbreak gro_receive_skb
continue
set $skb = (struct sk_buff *)$x1
show "gro_receive_skb"
printf "ch18 protocol=0x%04x mac_header+%u network_header+%u head_frag=%d\n", (($skb->protocol & 0xff) << 8) | ($skb->protocol >> 8), $skb->mac_header, $skb->network_header, $skb->head_frag
set $want = $skb
tbreak ip_list_rcv
continue
set $skb = (struct sk_buff *)((struct list_head *)$x0)->next
show "ip_list_rcv"
printf "ch18 same skb=%d\n", $skb == $want
tbreak ip_rcv_finish_core
tbreak ic_bootp_recv
continue
python
import gdb
f = gdb.newest_frame(); names = []
while f and len(names) < 14:
    names.append(f.name()); f = f.older()
print("ch18 bt " + " <- ".join(n for n in names if n))
end
