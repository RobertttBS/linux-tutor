# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch21-okv.cpio
# 先跑 apps/ch21-lab/build.sh。verifier 看 ok_check：邊界檢查怎麼變成 range，讀取時怎麼用它。
set print address off
python import gdb
break bpf_check if $_streq((*prog)->aux->name, "ok_check")
continue
printf "ch21 bpf_check: name=%s insn_cnt=%u\n", (*prog)->aux->name, (*prog)->len
tbreak find_good_pkt_pointers
continue
printf "ch21 find_good_pkt_pointers: umax=%llu right_open=%d\n", (unsigned long long)(dst_reg->r64.base + dst_reg->r64.size), (int)range_right_open
tbreak check_packet_access
continue
printf "ch21 check_packet_access: off=%d size=%d reg->range=%d\n", off, size, reg->range
