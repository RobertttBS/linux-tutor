# build: b3
set print address off
source apps/ch19-lab/boot.py
tbreak tcp_add_backlog
continue
set $sk = (struct sock *)$x0
printf "ch19 add_backlog owned=%d state=%d backlog_len=%d rcvbuf=%d sndbuf=%d\n", $sk->sk_lock.owned, $sk->__sk_common.skc_state, $sk->sk_backlog.len, $sk->sk_rcvbuf, $sk->sk_sndbuf
printf "ch19 add_backlog limit=%d\n", 2 * $sk->sk_rcvbuf + $sk->sk_sndbuf / 2 + 65536
python ctx("add_backlog")
tbreak __release_sock if $x0 == (long)$sk
continue
printf "ch19 __release_sock owned=%d backlog_len_nonzero=%d\n", $sk->sk_lock.owned, $sk->sk_backlog.len > 0
python ctx("__release_sock")
python bt("__release_sock", 3)
tbreak tcp_v4_do_rcv if $x0 == (long)$sk
continue
printf "ch19 backlog_rcv owned=%d\n", $sk->sk_lock.owned
python ctx("backlog_rcv")
python bt("backlog_rcv", 3)
# 持有 lock 期間欠下的 ACK（bit 6 = TCP_ACK_DEFERRED）看時序：可能在 release_sock 尾端補做，
# 可能在 __sk_flush_backlog 補做，也可能整輪沒發生。所以用 info 開頭印出，run.sh 不比對。
python
try:
    gdb.execute("tbreak tcp_release_cb if (sk->sk_tsq_flags & 64) != 0")
    gdb.execute("continue")
    print("info release_cb owned=%d" % ev("sk->sk_lock.owned"))
    bt_names, f = [], gdb.newest_frame()
    while f and len(bt_names) < 3:
        bt_names.append(f.name() or "?")
        f = f.older()
    print("info release_cb bt " + " <- ".join(bt_names))
except gdb.error:
    print("info release_cb not observed")
end
python quit_qemu()
