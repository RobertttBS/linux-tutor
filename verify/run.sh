#!/bin/sh
# 在 Mac 上執行：verify/run.sh [名稱…]      重跑 GDB 量測，跟 *.expected 比對
#        UPDATE=1 verify/run.sh 名稱        把這次輸出存成 expected（先確認差異合理）
# 每個 <名稱>.gdb 第一行「# build: <id>」指定 build；第二行可寫「# qemu: <參數>」。
# 只比對以 ch<數字> 開頭的輸出行和錯誤行。
cd "$(dirname "$0")/.." || exit 1
if [ -z "$IN_VM" ]; then exec tools/vm.sh env IN_VM=1 UPDATE="$UPDATE" verify/run.sh "$@"; fi
[ $# -gt 0 ] || set -- $(cd verify && ls *.gdb 2>/dev/null | sed 's/\.gdb$//')
[ $# -gt 0 ] || { echo "沒有任何量測"; exit 1; }
tmp=$(mktemp -d); port=$((20000 + $$ % 20000)); rc=0   # 每次執行用不同的埠，多個 agent 可同時跑
for n in "$@"; do
  case $n in ch20-*) [ -f /var/tmp/linux-tutor-ch20-veth.cpio ] || apps/ch20-lab/build.sh >/dev/null || exit 1 ;; ch21-*) [ -f /var/tmp/linux-tutor-ch21-jit.cpio ] || apps/ch21-lab/build.sh >/dev/null || exit 1 ;; esac
  f=verify/$n.gdb; id=$(sed -n '1s/^# build: //p' "$f"); extra=$(sed -n '2s/^# qemu: //p' "$f")
  port=$((port+1))
  # shellcheck disable=SC2086
  tools/qemu.sh "$id" -S -gdb tcp:127.0.0.1:$port $extra </dev/null >"$tmp/$n.qemu" 2>&1 & q=$!
  sleep 2
  timeout 120 gdb -batch -ex 'set pagination off' -ex "target remote 127.0.0.1:$port" -x "$f" "$HOME/build/$id/vmlinux" >"$tmp/$n.log" 2>&1
  kill $q 2>/dev/null; wait $q 2>/dev/null
  grep -E '^ch[0-9]|^Error|error' "$tmp/$n.log" >"$tmp/$n.out"
  [ -n "$UPDATE" ] && cp "$tmp/$n.out" "verify/$n.expected"
  if [ -s "verify/$n.expected" ] && diff "verify/$n.expected" "$tmp/$n.out"; then echo "ok    $n"
  else echo "FAIL  $n（完整輸出：$tmp/$n.log）"; rc=1; fi
done
exit $rc
