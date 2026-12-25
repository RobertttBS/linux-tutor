# build: b3
set print address off
source apps/ch19-lab/boot.py
tbreak tcp_sendmsg
continue
python
h = gdb.parse_and_eval("tcp_cong_list")
t = gdb.lookup_type("struct tcp_congestion_ops")
off = [f for f in t.strip_typedefs().fields() if f.name == "list"][0].bitpos // 8
n = h["next"]
while n != h.address:
    ca = gdb.Value(int(n) - off).cast(t.pointer())
    print("ch19 ca %-6s cong_avoid=%d cong_control=%d" % (ca["name"].string(), int(ca["cong_avoid"]) != 0, int(ca["cong_control"]) != 0))
    n = n["next"]
end
printf "ch19 ca_priv=%lu bictcp=%lu bbr=%lu dctcp=%lu\n", sizeof(((struct inet_connection_sock *)0)->icsk_ca_priv), sizeof(struct bictcp), sizeof(struct bbr), sizeof(struct dctcp)
tbreak cubictcp_cong_avoid
continue
set $tp = (struct tcp_sock *)$x0
printf "ch19 cubic first cong_avoid cwnd=%u ssthresh=%u\n", $tp->snd_cwnd, $tp->snd_ssthresh
python bt("cubic", 4)
tbreak bbr_main
continue
set $sk = (struct sock *)$x0
printf "ch19 bbr_main pacing_status=%d\n", $sk->sk_pacing_status
python bt("bbr", 4)
# init 在連線建立後才跑，之後的 cong_control 才看得到 pacing 旗標
tbreak bbr_main
continue
set $sk = (struct sock *)$x0
printf "ch19 bbr_main(2nd) pacing_status=%d\n", $sk->sk_pacing_status
python quit_qemu()
