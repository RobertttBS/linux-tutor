# Ch18 實測紀錄（B3，QEMU TCG，virtio-net-pci + user netdev，2 vCPU）

指令：`apps/ch18-lab/measure.sh rx|tx|steer`。中斷次數、合併大小每次開機不同，只看量級。

## rx

```
linux-tutor boot ok: 7.4.0
  16:          0          0  GICv2m-PCI-MSIX-0000:00:01.0    0 Edge      virtio0-config
  17:          0          0  GICv2m-PCI-MSIX-0000:00:01.0    1 Edge      virtio0-input.0
  18:          2          0  GICv2m-PCI-MSIX-0000:00:01.0    2 Edge      virtio0-output.0
gro=1
[grostat] tcp_v4_rcv=981 merged=979 with_frag_list=0 max_len=21920 max_nr_frags=15 max_frag_list=0
[gro-on] bytes=16777216 rx_packets=11496 rx_irq=982
napi_poll=2936 work_sum=11496 work0=1954 work1-7=13 work8-63=969 work64=0
  napi 00000000d47ee3c9 polls=1954 work=0
  napi 00000000f24a7542 polls=982 work=11496
netif_receive_skb=983 bytes=16816614 merged(len>1500)=979 max_len=21940
gro=0
[grostat] tcp_v4_rcv=11494 merged=0 with_frag_list=0 max_len=0 max_nr_frags=0 max_frag_list=0
[gro-off] bytes=16777216 rx_packets=11494 rx_irq=958
napi_poll=2556 work_sum=11494 work0=1598 work1-7=322 work8-63=636 work64=0
  napi 00000000d47ee3c9 polls=1598 work=0
  napi 00000000f24a7542 polls=958 work=11494
netif_receive_skb=11494 bytes=17236988 merged(len>1500)=0 max_len=1500
gro=1
--- threaded
  250 0        [napi/eth0-0]
  251 0        [napi/eth0-513]
[grostat] tcp_v4_rcv=733 merged=731 with_frag_list=124 max_len=58420 max_nr_frags=17 max_frag_list=2
[threaded] bytes=16777216 rx_packets=11494 rx_irq=732
napi_poll=2124 work_sum=11494 work0=1392 work1-7=42 work8-63=690 work64=0
  napi 00000000d47ee3c9 polls=1392 work=0
  napi 00000000f24a7542 polls=732 work=11494
netif_receive_skb=733 bytes=16806548 merged(len>1500)=731 max_len=58440
   1392 napi/eth0-0
    732 napi/eth0-513
00003386 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000014 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000001 00000000 00000000
```

## tx

```
linux-tutor boot ok: 7.4.0
rx-0  tx-0
qdisc:
qdisc pfifo_fast 0: root refcnt 2 bands 3 priomap  1 2 2 2 1 2 0 0 1 1 1 1 1 1 1 1
bql limit_before=90
start_xmit=7302
skb_xmit_done=3993
virtnet_poll_tx=3826
netif_tx_wake_queue=0
net_dev_start_xmit=7302 max_len=1514 gso=0 ip_summed0=7302
              nc-210     [000] b..2.     7.628304: start_xmit <-dev_hard_start_xmit
              nc-210     [000] D.h..     7.628609: skb_xmit_done <-vring_interrupt
              nc-210     [000] b.s3.     7.629663: start_xmit <-dev_hard_start_xmit
              nc-210     [000] d.H5.     7.629877: skb_xmit_done <-vring_interrupt
              nc-210     [000] ..s1.     7.629877: virtnet_poll_tx <-__napi_poll
              nc-210     [000] ..s1.     7.631405: virtnet_poll_tx <-__napi_poll
              nc-210     [000] b..2.     7.634726: start_xmit <-dev_hard_start_xmit
              nc-210     [000] d.h..     7.641401: skb_xmit_done <-vring_interrupt
              nc-210     [000] ..s..     7.641454: virtnet_poll_tx <-__napi_poll
              nc-210     [000] b..2.     7.645419: start_xmit <-dev_hard_start_xmit
              nc-210     [000] d.h..     7.645697: skb_xmit_done <-vring_interrupt
              nc-210     [000] ..s..     7.645906: virtnet_poll_tx <-__napi_poll
bql limit_after=49210 inflight=0
tx0_xdp_tx=0
tx0_xdp_tx_drops=0
tx0_kicks=4593
tx0_tx_timeouts=0
```

## steer

```
linux-tutor boot ok: 7.4.0
--- loopback
            ping-206     [000] b....     6.845865: loopback_xmit <-dev_hard_start_xmit
            ping-206     [000] b....     6.846082: __netif_rx <-loopback_xmit
            ping-206     [000] b....     6.846092: netif_rx_internal <-__netif_rx
            ping-206     [000] b....     6.846111: enqueue_to_backlog <-netif_rx_internal
            ping-206     [000] ..s1.     6.846340: process_backlog <-__napi_poll
            ping-206     [000] ..s1.     6.846394: __netif_receive_skb <-process_backlog
            ping-206     [000] b.s2.     6.848191: loopback_xmit <-dev_hard_start_xmit
            ping-206     [000] b.s2.     6.848215: __netif_rx <-loopback_xmit
            ping-206     [000] b.s2.     6.848216: netif_rx_internal <-__netif_rx
            ping-206     [000] b.s2.     6.848217: enqueue_to_backlog <-netif_rx_internal
            ping-206     [000] ..s1.     6.848434: __netif_receive_skb <-process_backlog
--- rps_cpus=0
  17:          1          0  GICv2m-PCI-MSIX-0000:00:01.0    1 Edge      virtio0-input.0
16777216
  17:        910          0  GICv2m-PCI-MSIX-0000:00:01.0    1 Edge      virtio0-input.0
cpu[000]=910
00000391 00000000 00000002 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000001 00000000 00000000
--- rps_cpus=2
  17:        910          0  GICv2m-PCI-MSIX-0000:00:01.0    1 Edge      virtio0-input.0
16777216
  17:       1847          0  GICv2m-PCI-MSIX-0000:00:01.0    1 Edge      virtio0-input.0
cpu[001]=943
00000391 00000000 00000002 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000
000003af 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000 000003a7 00000000 00000000 00000001 00000000 00000000
      NET_RX:       3397        937
```

## skbdemo（apps/ch18-lab/lab.sh）

```
--- pull=50
build    len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=0 dataref=0x1 page_ref=2
clone    same_head=1 same_data=1 header_cloned(clone)=1
orig     len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=1 dataref=0x2 page_ref=2
clone    len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=1 dataref=0x2 page_ref=2
cow_head ret=0 new_head=1
may_pull(50) ok=1 new_head=0
clone    len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=0 dataref=0x1 page_ref=3
orig     len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=1 dataref=0x1 page_ref=3
copy     len=1100 headlen=1100 data_len=0 nr_frags=0 cloned=0 dataref=0x1 page_ref=3
after free page_ref=1
--- pull=200
（前 6 行同上，除了 may_pull(200) ok=1 new_head=0）
clone    len=1100 headlen=200 data_len=900 nr_frags=1 cloned=0 dataref=0x1 page_ref=3
--- pull=50 release=1
build    len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=0 dataref=0x1 page_ref=2
clone    same_head=1 same_data=1 header_cloned(clone)=0
orig     len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=1 dataref=0x40000002 page_ref=2
cow_head ret=0 new_head=0
may_pull(50) ok=1 new_head=0
copy     len=1100 headlen=1100 data_len=0 nr_frags=0 cloned=0 dataref=0x1 page_ref=2
```
