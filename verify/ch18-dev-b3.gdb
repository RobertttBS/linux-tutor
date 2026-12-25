# build: b3
# qemu: -netdev user,id=n0 -device virtio-net-device,netdev=n0
# virtio_net 註冊、掛 NAPI、開啟網卡時，各自拿著哪把鎖。
set print address off
break register_netdevice
continue
# loopback 比 virtio 網卡早註冊，跳過不是 eth 的裝置
while $_streq(((struct net_device *)$x0)->name, "eth%d") == 0
  continue
end
set $d = (struct net_device *)$x0
printf "ch18 register_netdevice name=%s rtnl_held=%d\n", $d->name, rtnl_mutex.owner.counter != 0
printf "ch18 num_tx_queues=%u num_rx_queues=%u ops_locked_request=%d queue_mgmt_ops=%d\n", $d->num_tx_queues, $d->num_rx_queues, $d->request_ops_lock, $d->queue_mgmt_ops != 0
delete
tbreak ip_auto_config
continue
set var ic_enable = 1
tbreak virtnet_open
continue
set $d = (struct net_device *)$x0
printf "ch18 virtnet_open rtnl_held=%d instance_lock_held=%d\n", rtnl_mutex.owner.counter != 0, $d->lock.owner.counter != 0
set $n = (struct napi_struct *)0
python
import gdb
d = gdb.parse_and_eval("$d")
head = d["napi_list"]
p = head["next"]
u8 = gdb.lookup_type("char").pointer()
napi_t = gdb.lookup_type("struct napi_struct")
off = 0
for f in napi_t.fields():
    if f.name == "dev_list":
        off = f.bitpos // 8
addr = head.address
while p != addr:
    n = (p.cast(u8) - off).cast(napi_t.pointer()).dereference()
    info = gdb.execute("info symbol %d" % int(n["poll"]), to_string=True).split()[0]
    print("ch18 napi poll=%s weight=%d threaded=%d" % (info, int(n["weight"]), 1 if n["thread"] else 0))
    p = p.dereference()["next"]
end
tbreak __dev_queue_xmit
continue
set $d = ((struct sk_buff *)$x0)->dev
printf "ch18 qdisc=%s txq_state=%lu\n", $d->_tx[0].qdisc->ops->id, $d->_tx[0].state
