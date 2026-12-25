# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch20-veth.cpio
# 先跑 apps/ch20-lab/build.sh。XDP 在 veth 上的兩個掛點：native（veth 的 NAPI 裡）和 generic（stack 裡）。
set print address off
python
import gdb
def chain(n=6):
    f, out = gdb.newest_frame(), []
    while f and len(out) < n:
        out.append(f.name()); f = f.older()
    return " <- ".join(out)
end
tbreak veth_xdp_rcv_skb
continue
python print("ch20 native: " + chain(4))
printf "ch20 native 進來的 skb headroom=%u XDP_PACKET_HEADROOM=256\n", (unsigned)(skb->data - skb->head)
tbreak skb_pp_cow_data
continue
python print("ch20 native 複製: " + chain(3))
tbreak do_xdp_generic
continue
python print("ch20 generic: " + chain(3))
printf "ch20 generic xdp_prog 是否非 NULL=%d skb_headroom=%u\n", xdp_prog != 0, (unsigned)((*pskb)->data - (*pskb)->head)
