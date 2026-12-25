# build: b3
set print address off
source apps/ch19-lab/boot.py
tbreak tcp_write_xmit
continue
set $tp = (struct tcp_sock *)$x0
set $sk = (struct sock *)$x0
printf "ch19 write_xmit cwnd=%u ssthresh=%u mss=%u packets_out=%u snd_wnd=%u\n", $tp->snd_cwnd, $tp->snd_ssthresh, $tp->mss_cache, $tp->packets_out, $tp->snd_wnd
printf "ch19 write_xmit pacing_status=%d pacing_shift=%d limit_output=%d gso_max_segs=%d\n", $sk->sk_pacing_status, $sk->sk_pacing_shift, init_net.ipv4.sysctl_tcp_limit_output_bytes, $sk->sk_gso_max_segs
python bt("write_xmit", 4)
tbreak tcp_wfree
continue
python bt("tcp_wfree", 4)
tbreak tcp_rcv_established
continue
set $sk = (struct sock *)$x0
set $tp = (struct tcp_sock *)$x0
set $skb = (struct sk_buff *)$x1
set $cb = (struct tcp_skb_cb *)$skb->cb
printf "ch19 rcv_established len=%u pred_set=%d seq_is_rcv_nxt=%d rx_dst_cached=%d\n", $skb->len, $tp->pred_flags != 0, $cb->seq == $tp->rcv_nxt, $sk->sk_rx_dst != 0
printf "ch19 rcv_established truesize_gt_forward_alloc=%d forward_alloc=%d\n", (int)$skb->truesize > $sk->sk_forward_alloc, $sk->sk_forward_alloc
tbreak tcp_queue_rcv
continue
python bt("tcp_queue_rcv", 3)
python quit_qemu()
