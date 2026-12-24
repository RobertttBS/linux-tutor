# build: b1
# 讀端函式與 this_cpu 序列的機器指令（位址和跳躍目標去掉）
tbreak start_kernel
continue
python
import re
for fn in ("__rcu_read_lock", "__rcu_read_unlock", "__srcu_read_lock", "__srcu_read_unlock"):
    for line in gdb.execute("disassemble " + fn, to_string=True).splitlines():
        m = re.search(r">:\s+(.*)$", line)
        if not m:
            continue
        ins = re.sub(r"\s+", " ", m.group(1).split("//")[0]).strip()
        ins = re.sub(r" ?0x[0-9a-f]{12,} <.*>", " <addr>", ins)
        if ins != "nop":
            print("ch10 %s: %s" % (fn, ins))
end
