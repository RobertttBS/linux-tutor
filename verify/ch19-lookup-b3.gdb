# build: b3
set print address off
source apps/ch19-lab/boot.py
tbreak tcp_v4_rcv
continue
printf "ch19 sizeof socket=%lu sock=%lu inet_sock=%lu inet_connection_sock=%lu tcp_sock=%lu\n", sizeof(struct socket), sizeof(struct sock), sizeof(struct inet_sock), sizeof(struct inet_connection_sock), sizeof(struct tcp_sock)
printf "ch19 sizeof tcp_request_sock=%lu tcp_timewait_sock=%lu\n", sizeof(struct tcp_request_sock), sizeof(struct tcp_timewait_sock)
printf "ch19 ehash_buckets=%u lhash2_buckets=%u\n", init_net.ipv4.tcp_death_row.hashinfo->ehash_mask + 1, init_net.ipv4.tcp_death_row.hashinfo->lhash2_mask + 1
python ctx("first tcp_v4_rcv")
# SYN：ehash 找不到，改找 listener
tbreak __inet_lookup_listener
continue
finish
printf "ch19 SYN listener state=%d prot=%s\n", ((struct sock *)$x0)->__sk_common.skc_state, ((struct sock *)$x0)->__sk_common.skc_prot->name
# 之後兩個 segment：SYN-ACK 給 client，第三個 ACK 給半開的連線
tbreak __inet_lookup_established
continue
finish
printf "ch19 SYNACK ehash state=%d\n", ((struct sock *)$x0)->__sk_common.skc_state
tbreak __inet_lookup_established
continue
finish
printf "ch19 ACK ehash state=%d prot=%s\n", ((struct sock *)$x0)->__sk_common.skc_state, ((struct sock *)$x0)->__sk_common.skc_prot->name
tbreak tcp_sendmsg
continue
set $sk = (struct sock *)$x0
printf "ch19 sendmsg prot=%s ops_is_inet_stream=%d file_private_is_socket=%d\n", $sk->__sk_common.skc_prot->name, $sk->sk_socket->ops == &inet_stream_ops, $sk->sk_socket->file->private_data == $sk->sk_socket
python bt("sendmsg", 8)
python quit_qemu()
