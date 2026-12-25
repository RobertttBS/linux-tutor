echo "exec 之後：uid=$(id -u) $(grep CapEff /proc/self/status | tr '\t' ' ')"
echo "0 $1 1" > /proc/self/uid_map; echo "寫 uid_map rc=$?"
