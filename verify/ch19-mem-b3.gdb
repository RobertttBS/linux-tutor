# build: b3
set print address off
source apps/ch19-lab/boot.py
tbreak __sk_mem_raise_allocated
continue
set $sk = (struct sock *)$x0
printf "ch19 raise size=%d amt_pages=%d kind=%d state=%d\n", (int)$x1, (int)$x2, (int)$x3, $sk->__sk_common.skc_state
printf "ch19 tcp_mem=%ld %ld %ld page=4096 pcpu_rsv=%d\n", sysctl_tcp_mem[0], sysctl_tcp_mem[1], sysctl_tcp_mem[2], net_hotdata.sysctl_mem_pcpu_rsv
printf "ch19 tcp_rmem=%d %d %d\n", init_net.ipv4.sysctl_tcp_rmem[0], init_net.ipv4.sysctl_tcp_rmem[1], init_net.ipv4.sysctl_tcp_rmem[2]
printf "ch19 tcp_wmem=%d %d %d\n", init_net.ipv4.sysctl_tcp_wmem[0], init_net.ipv4.sysctl_tcp_wmem[1], init_net.ipv4.sysctl_tcp_wmem[2]
printf "ch19 sk rcvbuf=%d sndbuf=%d forward_alloc=%d bypass=%d memcg_set=%d\n", $sk->sk_rcvbuf, $sk->sk_sndbuf, $sk->sk_forward_alloc, $sk->__sk_common.skc_bypass_prot_mem, $sk->sk_memcg != 0
python bt("raise", 5)
python quit_qemu()
