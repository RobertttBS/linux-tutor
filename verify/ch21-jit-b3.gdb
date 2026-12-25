# build: b3
# qemu: -initrd /var/tmp/linux-tutor-ch21-jit.cpio
# 先跑 apps/ch21-lab/build.sh。count 這支程式 JIT 出來的 arm64 指令。
set print address off
python import gdb
break bpf_prog_test_run_xdp if $_streq(prog->aux->name, "count")
continue
printf "ch21 jited: len=%u jited_len=%u stack_depth=%u\n", prog->len, prog->jited_len, prog->aux->stack_depth
python
import re
p = gdb.parse_and_eval("prog")
start = int(p["bpf_func"].cast(gdb.lookup_type("unsigned long")))
n = int(p["jited_len"]) // 4
arch = gdb.selected_frame().architecture()
for i, ins in enumerate(arch.disassemble(start, count=n)):
    asm = ins["asm"].replace("\t", " ")
    asm = re.sub(r"0x[0-9a-f]{12,}( <[^>]*>)?", "<addr>", asm)
    # map 位址每次開機不同，movk 的立即數遮掉
    asm = re.sub(r"^(movk\s+x\d+, )#0x[0-9a-f]+", r"\1#<imm>", asm)
    print("ch21 %3d  %s" % (i, asm))
end
