# build: b1
# qemu: -M virt,gic-version=3
# 開機完、執行 /init 之前，看固定向量表裡登記了誰
tbreak run_init_process
continue
set $i = 0
while $i < 10
  printf "ch08 vec %d %s: ", $i, softirq_to_name[$i]
  output/a softirq_vec[$i].action
  echo \n
  set $i = $i + 1
end
